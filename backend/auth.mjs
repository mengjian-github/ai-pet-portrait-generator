// Session routes only (/api/auth/me, /api/auth/logout). Google sign-in itself
// — config, start and callback — is the platform's handleShipsiteAuth, mounted
// in worker.mjs before these handlers (owner-accounts.md §Sign-in), so no
// OAuth code lives here and sign-in never depends on this file.
//
// shipsite_sessions holds two row shapes and both stay valid:
//  - the platform module's standard rows: token_hash = SHA-256 hex of the
//    shipsite_session cookie token, user_sub, user_email, expires_at ISO;
//  - this site's legacy rows: id = SHA-256 base64 of the token, subject →
//    portrait_accounts, expires INTEGER (epoch seconds). Existing sessions
//    keep working until they expire naturally.

const lifetime = 30 * 86400;

async function sha256Hex(token) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function sha256Base64(token) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

function sessionHeaders(env) {
  const headers = new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Strict-Transport-Security':'max-age=31536000; includeSubDomains; preload','X-Content-Type-Options':'nosniff'});
  if (env.SHIPSITE_ENVIRONMENT !== 'production') headers.set('X-Robots-Tag','noindex, nofollow');
  return headers;
}

const cookie = (request, name) => (request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
function setCookie(headers, name, value = '', age = 0) {
  headers.append('Set-Cookie', `${name}=${value}; Path=/; Max-Age=${age}; Secure; SameSite=Lax${name.endsWith('_hint')?'':'; HttpOnly'}`);
}

/** The session row a cookie token belongs to, in either shape, unexpired. */
async function findSession(request, env) {
  const token = cookie(request, 'shipsite_session');
  if (!token || !env.DB) return null;
  const nowIso = new Date().toISOString();
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT * FROM shipsite_sessions WHERE token_hash=? OR id=?')
    .bind(await sha256Hex(token), await sha256Base64(token)).first();
  if (!row) return null;
  const valid = (typeof row.expires_at === 'string' && row.expires_at > nowIso) ||
    (Number.isFinite(Number(row.expires)) && Number(row.expires) > nowSec);
  return valid ? row : null;
}

/** The profile for the session's user: platform identities first, the site's own accounts as the legacy fallback. */
async function findProfile(env, row) {
  const sub = row.user_sub || row.subject || null;
  if (!sub) return null;
  for (const table of ['shipsite_auth_identities', 'portrait_accounts']) {
    const subjectCol = table === 'shipsite_auth_identities' ? 'user_sub' : 'subject';
    try {
      const profile = await env.DB.prepare(`SELECT email,name,picture FROM ${table} WHERE ${subjectCol}=?`).bind(sub).first();
      if (profile && (profile.email || profile.name || profile.picture)) return profile;
    } catch { /* table not created yet */ }
  }
  return null;
}

export async function auth(request, env) {
  const path = new URL(request.url).pathname;
  const headers = sessionHeaders(env);
  const json = (body, status = 200) => Response.json(body, { status, headers });
  const logout = path === '/api/auth/logout';
  // Logout works as plain browser navigation (GET, 303 to /) and as fetch (POST, JSON).
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method' }, 405);

  if (logout) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return json({ error: 'origin' }, 403);
    const token = cookie(request, 'shipsite_session');
    if (token && env.DB) await env.DB.prepare('DELETE FROM shipsite_sessions WHERE token_hash=? OR id=?')
      .bind(await sha256Hex(token), await sha256Base64(token)).run();
    setCookie(headers, 'shipsite_session'); setCookie(headers, 'shipsite_session_hint');
    const html = request.headers.get('Accept')?.includes('text/html');
    return html && request.headers.get('X-Requested-With') !== 'fetch' ? new Response(null, { status: 303, headers: new Headers([...headers, ['Location', new URL('/', url.origin).href]]) }) : json({ signedIn: false, ok: true });
  }

  // /api/auth/me (and its /session alias)
  const row = await findSession(request, env);
  if (!row) return json({ signedIn: false }, 401);
  const profile = (await findProfile(env, row)) || {};
  let tier = null;
  try {
    const entitlement = await env.DB.prepare('SELECT tier FROM shipsite_entitlements WHERE user_sub=? AND active=1 ORDER BY granted_at DESC LIMIT 1')
      .bind(row.user_sub || row.subject).first();
    tier = entitlement?.tier || null;
  } catch { /* no entitlements yet: free */ }
  return json({
    signedIn: true,
    user: { email: profile.email || row.user_email || null, name: profile.name || null, picture: profile.picture || null },
    plan: tier || 'free',
    subscription: Boolean(tier),
  });
}
