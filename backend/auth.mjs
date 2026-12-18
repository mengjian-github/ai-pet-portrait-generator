import { createRemoteJWKSet, jwtVerify } from 'jose';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => encode(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
const reads = new Map();
export async function limited(request, db, limit, readOnly=false, period=60) {
  const window = Math.floor(Date.now()/1000/period);
  const key = await digest(`${new URL(request.url).pathname}:${request.headers.get('CF-Connecting-IP')}:${window}`);
  if(readOnly) {
    if(reads.size > 10000) reads.clear();
    reads.set(key,1+(reads.get(key)||0));
    return reads.get(key)>limit;
  }
  const row = await db.prepare('INSERT INTO request_rate_limits(bucket_hash,expires_at) VALUES (?,?) ON CONFLICT(bucket_hash) DO UPDATE SET hits=hits+1 RETURNING hits').bind(key,(window+2)*period).first();
  return row.hits > limit;
}
export async function clean(db) {
  await db.batch([
    ...['auth_oauth_states','auth_sessions','request_rate_limits'].map(t=>db.prepare(`DELETE FROM ${t} WHERE expires_at<=unixepoch()`)),
    db.prepare('DELETE FROM auth_users WHERE NOT EXISTS (SELECT 1 FROM auth_sessions WHERE auth_sessions.google_sub=auth_users.google_sub)'),
    db.prepare("DELETE FROM shipsite_contact_messages WHERE unixepoch(created_at)<unixepoch('now','-180 days')")
  ]);
}
export async function auth(request,env) {
  const url = new URL(request.url), db=env.DB, path=url.pathname.slice('/api/auth/'.length);
  const ready=!!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const headers = new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Strict-Transport-Security':'max-age=31536000','X-Frame-Options':'DENY'});
  if(env.SHIPSITE_ENVIRONMENT!=='production') headers.set('X-Robots-Tag','noindex, nofollow');
  const json=(data,status=200)=>Response.json(data,{status,headers});
  const redirect=location=>{headers.set('Location',location);return new Response(null,{headers,status:302});};
  const html=request.headers.get('accept')?.includes('text/html');
  const error=(error,status)=>path==='google/callback'||(path==='google/start'&&html)?redirect('/?sign_in='+error):json({error},status);
  const write=(key,val,ttl)=>headers.append('Set-Cookie',`${key}=${val}; Path=/; Max-Age=${ttl}; SameSite=Lax; Secure${key.startsWith('__Host-')?'; HttpOnly':''}`);
  const cookie=key=>(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(key+'='))?.slice(key.length+1)||'';
  const now=Math.floor(Date.now()/1000);
  const session=cookie('__Host-session');
  try {
    if(!['config','me','logout','google/start','google/callback'].includes(path)) return json({error:'not_found'},404);
    if(request.method!==(path==='logout'?'POST':'GET')) return json({error:'method_not_allowed'},405);
    if(path==='logout' && request.headers.get('Origin')!==url.origin) return json({error:'forbidden'},403);
    if(path==='config'||path==='me') {
      if(await limited(request,db,60,true)) return error('rate_limited',429);
      if(path==='config') return json({sign_in_ready:ready});
      const user=session ? await db.prepare('SELECT email,name FROM auth_sessions JOIN auth_users USING(google_sub) WHERE token_hash=? AND expires_at>?').bind(await digest(session),now).first() : null;
      return json({user});
    }
    if(path==='google/callback') write('__Host-oauth','',0);
    if(path!=='logout' && !ready) return error('google_auth_not_configured',409);
    if(await limited(request,db,path==='google/start'?10:20)) return error('rate_limited',429);
    const revoke=db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await digest(session));
    if(path==='logout') {
      if(session) await revoke.run();
      write('__Host-session','',0);write('shipsite_session_hint','',0);
      return json({ok:true});
    }
    if(url.protocol!=='https:') return error('failed',400);
    const client_id=env.GOOGLE_CLIENT_ID,redirect_uri=url.origin+'/api/auth/google/callback';
    if(path==='google/start') {
      if(request.headers.get('sec-fetch-site')==='cross-site') return error('failed',403);
      const state=random(), browser=random(), nonce=random(), verifier=random();
      await db.prepare('INSERT INTO auth_oauth_states(state_hash,browser_hash,nonce_hash,pkce_verifier,expires_at) VALUES(?,?,?,?,?)').bind(await digest(state),await digest(browser),await digest(nonce),verifier,now+600).run();
      write('__Host-oauth',browser,600);
      const query=new URLSearchParams({client_id,redirect_uri,response_type:'code',scope:'openid email profile',state,nonce,code_challenge_method:'S256',code_challenge:await digest(verifier)});
      return redirect('https://accounts.google.com/o/oauth2/v2/auth?'+query);
    }
    const params=url.searchParams, browser=cookie('__Host-oauth'),state=params.get('state');
    if(!state||!browser) return error('failed',400);
    const row=await db.prepare('DELETE FROM auth_oauth_states WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING nonce_hash,pkce_verifier').bind(await digest(state),await digest(browser),now).first();
    if(!row) return error('failed',400);
    const code=params.get('code');
    if(params.has('error')||!code) return error(params.get('error')==='access_denied'?'cancelled':'failed',400);
    const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),body:new URLSearchParams({client_id,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri,code,code_verifier:row.pkce_verifier,grant_type:'authorization_code'})});
    if(!response.ok) return error('failed',400);
    const {payload:p}=await jwtVerify((await response.json()).id_token,keys,{issuer:['https://accounts.google.com','accounts.google.com'],algorithms:['RS256'],audience:client_id,requiredClaims:['sub','nonce','exp','iat','email'],maxTokenAge:'10m'});
    if(typeof p.sub!=='string'||!p.sub||typeof p.email!=='string'||p.email_verified!==true||typeof p.nonce!=='string'||await digest(p.nonce)!==row.nonce_hash||(p.azp!==undefined&&p.azp!==client_id)) return error('failed',400);
    const token=random();
    await db.batch([revoke,
      db.prepare('INSERT INTO auth_users(google_sub,email,name) VALUES(?,?,?) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,name=excluded.name').bind(p.sub,p.email,typeof p.name==='string'?p.name:null),
      db.prepare('INSERT INTO auth_sessions(token_hash,google_sub,created_at,expires_at) VALUES(?,?,?,?)').bind(await digest(token),p.sub,now,now+604800)
    ]);
    write('__Host-session',token,604800);write('shipsite_session_hint','1',604800);
    return redirect('/?sign_in=success');
  } catch {return path.startsWith('google/')?error('failed',500):json({error:'internal_error'},500);}
}
