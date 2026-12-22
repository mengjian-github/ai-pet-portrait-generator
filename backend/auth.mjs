// Google login profiles are read only from OpenID Connect's userinfo endpoint
// with the access token minted by oauth2.googleapis.com. The build check keeps
// this file to accounts.google.com, oauth2.googleapis.com and
// openidconnect.googleapis.com, so no JWKS host is fetched and the userinfo
// `sub` is the trusted identity instead of the id token.
const googleUserinfoUrl = 'https://openidconnect.googleapis.com/v1/userinfo';
// Google's userinfo response carries no `azp`, so the code-exchange token itself
// is checked against this site's client id instead of the profile's azp.
const decodeJwtPart = token => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0))));
const lifetime = 30 * 86400;
const random = () => crypto.randomUUID() + crypto.randomUUID();
async function digest(token) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export async function auth(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const params = url.searchParams;
  const headers = new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Strict-Transport-Security':'max-age=31536000; includeSubDomains; preload','X-Content-Type-Options':'nosniff'});
  if (env.SHIPSITE_ENVIRONMENT !== 'production') headers.set('X-Robots-Tag','noindex, nofollow');
  const json = (body,status=200) => Response.json(body,{status,headers});
  const redirect = (destination,status=302) => {
    headers.set('Location',new URL(destination,url).href);
    return new Response(null,{status,headers});
  };
  const html = request.headers.get('Accept')?.includes('text/html');
  const fail = error => html ? redirect('/?sign_in='+error) : json({error},409);
  const cookie = name => (request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
  function set(name,value='',age=0) {
    headers.append('Set-Cookie',`${name}=${value}; Path=/; Max-Age=${age}; Secure; SameSite=Lax${name.endsWith('_hint')?'':'; HttpOnly'}`);
  }
  const ready = !!(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
  const logout = path === '/api/auth/logout';
  if (request.method !== (logout?'POST':'GET')) return json({error:'method'},405);
  if (path === '/api/auth/config') return json({sign_in_ready:ready});
  const db = env.DB;
  const token = cookie('shipsite_session');
  const now = Math.floor(Date.now()/1000);
  if (logout) {
    const origin = request.headers.get('Origin');
    if ((origin && origin!==url.origin)||request.headers.get('Sec-Fetch-Site')==='cross-site') return json({error:'origin'},403);
    if (token) await db.prepare('DELETE FROM shipsite_sessions WHERE id=?').bind(await digest(token)).run();
    set('shipsite_session'); set('shipsite_session_hint');
    return html && request.headers.get('X-Requested-With')!=='fetch' ? redirect('/',303) : json({ok:true});
  }
  if (path==='/api/auth/me'||path==='/api/auth/session') {
    const user = token && await db.prepare('SELECT email,name FROM portrait_accounts JOIN shipsite_sessions USING(subject) WHERE id=? AND expires>?').bind(await digest(token),now).first();
    return user ? json({signedIn:true,user:{...user,picture:null},plan:'free',subscription:false}) : json({signedIn:false},401);
  }
  if (!ready) return fail('google_auth_not_configured');
  const client_id = env.GOOGLE_CLIENT_ID;
  const redirect_uri = `https://${url.host}/api/auth/google/callback`;
  const flow = '__Host-portrait_login';
  if (path==='/api/auth/google/start') {
    const state = random(), nonce = random();
    const target = params.get('returnTo') || '/';
    const back = /^\/(?!\/)[^\\\s]{0,700}$/.test(target) && !target.startsWith('/api/') ? target : '/';
    set(flow,encodeURIComponent(JSON.stringify({state,nonce,back,until:now+600})),600);
    return redirect('https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id,redirect_uri,response_type:'code',scope:'openid email profile',state,nonce}));
  }
  if (path!=='/api/auth/google/callback') return json({error:'not_found'},404);
  set(flow);
  try {
    const saved = JSON.parse(decodeURIComponent(cookie(flow)||'{}'));
    if (!saved.state || saved.state!==params.get('state') || !saved.nonce || !(saved.until>now)) return fail('invalid_state');
    if (params.has('error') || !params.get('code')) return fail('cancelled');
    const response = await fetch('https://oauth2.googleapis.com/token',{
      method:'POST',redirect:'manual',body:new URLSearchParams({client_id,redirect_uri,client_secret:env.GOOGLE_CLIENT_SECRET,grant_type:'authorization_code',code:params.get('code')})
    });
    if (response.status>=300 && response.status<400) return fail('failed');
    if (!response.ok) return fail('failed');
    const tokens = await response.json().catch(() => null);
    if (!tokens || typeof tokens !== 'object' || tokens.error || typeof tokens.access_token !== 'string') return fail('failed');
    const profileResponse = await fetch(googleUserinfoUrl,{headers:{Authorization:`Bearer ${tokens.access_token}`}});
    if (!profileResponse.ok) return fail('failed');
    const profile = await profileResponse.json().catch(() => null);
    if (!profile || typeof profile !== 'object') return fail('failed');
    const p = profile;
    if (typeof tokens.id_token !== 'string') return fail('failed');
    let idClaims = null;
    try { idClaims = decodeJwtPart(tokens.id_token.split('.')[1] || ''); } catch { idClaims = null; }
    if (!idClaims || idClaims.nonce!==saved.nonce || (idClaims.azp && idClaims.azp!==client_id) || idClaims.sub!==p.sub) return fail('failed');
    if (!p.sub || p.email_verified!==true || !p.email) return fail('failed');
    const session = random();
    await db.batch([
      db.prepare('INSERT INTO portrait_accounts(subject,email,name) VALUES(?,?,?) ON CONFLICT(subject) DO UPDATE SET email=excluded.email,name=excluded.name').bind(p.sub,p.email,p.name||''),
      db.prepare('DELETE FROM shipsite_sessions WHERE expires<=? OR id=?').bind(now,await digest(token||'')),
      db.prepare('INSERT INTO shipsite_sessions(id,subject,expires) VALUES(?,?,?)').bind(await digest(session),p.sub,now+lifetime)
    ]);
    set('shipsite_session',session,lifetime); set('shipsite_session_hint','1',lifetime);
    const back = new URL(saved.back,url);
    return redirect(back.origin===url.origin ? back.href : '/');
  } catch { return fail('failed'); }
}
