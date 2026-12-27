import {auth} from "./backend/auth.mjs";
import {handleShipsiteAuth} from "./lib/shipsite-auth.mjs";
import {handleShipsiteRelay} from "./lib/shipsite-relay.mjs";
import { fulfillStripeEvent, payStatus, startCheckout } from "./backend/pay.mjs";
// CSP script-src (CSP_SCRIPT_SRC wrangler var):
//   unset / anything else -> no script-src of either kind (the default). The
//                            enforced header still carries base-uri,
//                            object-src, frame-src, frame-ancestors and
//                            form-action on every response.
//   "enforce"             -> script-src joins the enforced header, by an
//                            explicit per-site decision.
// The default used to be Content-Security-Policy-Report-Only with no report
// endpoint: it enforced nothing, reported nowhere, and every browser logged a
// console error about it on every page, which the QA tester reported as the
// site's defect (Mashup Creator run_0a7bd2d5-2e9-infra-qa, 2026-11-14).
// Enforcing by default is not safe yet: the sites' ad and analytics tags load
// scripts the allowlist cannot foresee, and a blocked script is a broken tool
// or lost revenue that nothing on the page reports.
// The enforce allowlist comes from dist/__shipsite/csp.json (written by the
// postbuild generate-csp-manifest.mjs): per-route sha256 hashes for inline
// scripts plus the sanctioned external script hosts, with 'wasm-unsafe-eval'
// and blob: for the in-browser tools (WebAssembly decoders, blob-URL workers
// and audio worklets). A missing manifest or an unmapped route fails open: no
// script-src is sent for that response, with a console note so the gap is
// observable.
const cspManifestCache = new WeakMap();

// The site's analytics report through its own Content-Security-Policy. A
// feature that reaches another host (sign-in, payments, a model download)
// adds that host to the header's connect-src or script-src; the measurement
// hosts stay beside it, whatever else the header names. Pitch Changer
// (2026-12-10): the build that turned sign-in on wrote `connect-src 'self'`
// plus Google's sign-in hosts, and every GA4 and Plausible hit was refused
// while the page still carried both tags. withMeasurementHosts runs on the
// final header, so the header can grow anywhere above it. A directive the
// header leaves out allows everything already; with default-src only, the
// directive is spelled out from it. Must stay a superset of what
// shared/measurement-csp.ts reads on the live page.
const MEASUREMENT_SCRIPT_HOSTS = [
  "https://www.googletagmanager.com", "https://*.googletagmanager.com",
  "https://www.google-analytics.com", "https://*.google-analytics.com",
  "https://www.clarity.ms", "https://*.clarity.ms",
  "https://static.cloudflareinsights.com",
  "https://plausible.io",
];
const MEASUREMENT_CONNECT_HOSTS = [
  ...MEASUREMENT_SCRIPT_HOSTS,
  "https://*.analytics.google.com", "https://www.google.com",
  "https://cloudflareinsights.com",
];

/** `policy` with the measurement hosts (plus `extraHosts`: the site's own Plausible and ad hosts from csp.json) in its connect-src and script-src. */
export function withMeasurementHosts(policy, extraHosts = []) {
  const parts = String(policy ?? "").split(";").map((part) => part.trim()).filter(Boolean);
  const named = (name) => parts.findIndex((part) => part.split(/\s+/)[0].toLowerCase() === name);
  const fallback = named("default-src");
  for (const [directive, hosts] of [["connect-src", MEASUREMENT_CONNECT_HOSTS], ["script-src", MEASUREMENT_SCRIPT_HOSTS]]) {
    let at = named(directive);
    if (at < 0) {
      if (fallback < 0) continue;
      parts.push(`${directive} ${parts[fallback].split(/\s+/).slice(1).join(" ")}`.trim());
      at = parts.length - 1;
    }
    const [name, ...sources] = parts[at].split(/\s+/);
    const kept = sources.filter((source) => source.toLowerCase() !== "'none'");
    const have = new Set(kept.map((source) => source.toLowerCase()));
    const added = [...hosts, ...extraHosts.filter((host) => /^https:\/\/[a-z0-9*.-]+$/i.test(String(host)))].filter((host) => !have.has(host.toLowerCase()) && have.add(host.toLowerCase()));
    if (!added.length && kept.length === sources.length) continue;
    parts[at] = [name, ...(kept.length || added.length ? [...kept, ...added] : ["'none'"])].join(" ");
  }
  return parts.join("; ");
}

function loadCspManifest(env, requestUrl) {
  let cached = cspManifestCache.get(env.ASSETS);
  if (!cached) {
    cached = env.ASSETS.fetch(new URL("/__shipsite/csp.json", requestUrl))
      .then(async (response) => {
        if (!response.ok) throw new Error(`status_${response.status}`);
        const manifest = await response.json();
        if (!manifest || typeof manifest !== "object" || typeof manifest.routes !== "object" || manifest.routes === null) {
          throw new Error("malformed_manifest");
        }
        return manifest;
      })
      .catch((error) => {
        console.warn(`csp-manifest-unavailable: withholding script-src (fail-open): ${error?.message ?? error}`);
        return null;
      });
    cspManifestCache.set(env.ASSETS, cached);
  }
  return cached;
}

// Request pathname -> manifest route key. Must stay behavior-identical to
// routeKeyForDistPath in scripts/generate-csp-manifest.mjs.
export function cspRouteKey(pathname) {
  let path = pathname;
  if (path.endsWith("/index.html")) path = path.slice(0, -"/index.html".length);
  else if (path.endsWith(".html")) path = path.slice(0, -".html".length);
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path === "" ? "/" : path;
}

// huggingface.co answers a model download whose Referer is a *.workers.dev
// page with a 404 and no CORS header, while the same request with no Referer,
// or with a custom-domain or pages.dev Referer, gets its CDN redirect and
// Access-Control-Allow-Origin (measured 2026-11-17). Under
// strict-origin-when-cross-origin every preview's on-device model failed to
// load and the tool fell back silently (Mashup Creator HTDemucs). A page on
// workers.dev (previews, dev Workers, a site with no domain yet) therefore
// sends no Referer off its own origin; a site on its own domain keeps the
// default policy, so ad networks, partners' referral reports and API keys
// restricted by referrer still see where the visitor came from. Must stay
// behavior-identical to referrerPolicyFor in worker.backend.mjs.
export function referrerPolicyFor(requestUrl) {
  let host = "";
  try { host = new URL(requestUrl).hostname.toLowerCase(); } catch { /* unparsable: strictest */ return "same-origin"; }
  return host === "workers.dev" || host.endsWith(".workers.dev") ? "same-origin" : "strict-origin-when-cross-origin";
}

// Search hygiene the asset layer leaves out (claude-seo audit of Beat Maker,
// 2026-11-18). Must stay behavior-identical to the same functions in
// worker.backend.mjs.
// - A visitor or crawler on plain http is sent to https once, permanently.
//   HSTS only works after a first https visit, and http answered 200, so
//   every page also existed at a second, insecure URL. Local hosts
//   (wrangler dev, the local stack) keep http.
export function httpsRedirectFor(requestUrl) {
  let url;
  try { url = new URL(requestUrl); } catch { return null; }
  if (url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || /^[\d.]+$/.test(host) || host.startsWith("[")) return null;
  url.protocol = "https:";
  return url.toString();
}

// - A page or crawler request is moved with 301. Any other method (a
//   webhook or form POST sent to http) gets 308, because a 301 lets the
//   client resend it as a GET without its body.
export function httpsRedirectStatus(method) {
  return method === "GET" || method === "HEAD" ? 301 : 308;
}

// - The asset layer's trailing-slash redirect (/pricing -> /pricing/) is a
//   307, which says "temporary"; the slash URL is the canonical one for
//   good, so the redirect says so (308 keeps the method like 307 does).
export function permanentRedirectStatus(status) {
  return status === 307 ? 308 : status;
}

// - Next's hashed build output (/_next/static/), and the platform files
//   emit-static-assets.mjs names by their hash (/__shipsite/static/), never
//   change under their name, yet they were served max-age=0, so every page
//   view re-checked every script and stylesheet. Hashed files are cached for
//   a year, on a 304 too, since a revalidation answer replaces the cached
//   headers.
export function cacheControlFor(pathname, status) {
  return (status === 200 || status === 304) && (pathname.startsWith("/_next/static/") || pathname.startsWith("/__shipsite/static/")) ? "public, max-age=31536000, immutable" : null;
}

export function publicHostRedirect(request, env) {
  if (env.SHIPSITE_ENVIRONMENT !== "production" || !["GET", "HEAD"].includes(request.method)) return null;
  const url = new URL(request.url);
  let site;
  try { site = new URL(env.NEXT_PUBLIC_SITE_URL); } catch { return null; }
  if (site.protocol !== "https:" || site.port || site.pathname !== "/" || url.port || url.protocol !== "https:" ||
      !site.hostname.includes(".") || /(?:^|\.)(?:workers\.dev|pages\.dev|localhost)$/.test(site.hostname)) return null;
  const twin = site.hostname.startsWith("www.") ? site.hostname.slice(4) : "www." + site.hostname;
  if (url.hostname !== twin || !/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]*$|^\/(?:robots\.txt|sitemap\.xml)$/i.test(url.pathname) ||
      /\/(?:api|auth|oauth|callback|login|logout|sign-?in|sign-?up|account|billing|checkout|pay|payment|webhook|admin)(?:\/|$)/i.test(url.pathname) ||
      /(?:^|[?&])(?:code|token|state|session_id)=/i.test(url.search)) return null;
  url.hostname = site.hostname;
  return url.href;
}

// Keep only public content-addressed styles at the edge. Never substitute a
// different version for a replay, or cache the HTML of a missing asset.
async function retainedStyle(request, response, env, ctx) {
  const url = new URL(request.url);
  if (env.SHIPSITE_ENVIRONMENT !== "production" || request.method !== "GET" || url.search ||
      request.headers.has("Authorization") || request.headers.has("Range") ||
      !/^\/(?:_next\/static\/(?:chunks|css)|__shipsite\/static)\/(?:recipe\.)?[a-z0-9_-]{8,}\.css$/i.test(url.pathname)) return response;
  try {
    const cache = globalThis.caches?.default;
    if (!cache) return response;
    if (response.status === 404) {
      const old = await cache.match(url.href);
      if (old?.status === 200 && old.headers.get("X-Shipsite-Style") === "1" && /^text\/css\b/i.test(old.headers.get("Content-Type"))) return old;
    }
    if (ctx?.waitUntil && response.status === 200 && /^text\/css\b/i.test(response.headers.get("Content-Type")) &&
        !response.headers.has("Set-Cookie") && !/private|no-store/i.test(response.headers.get("Cache-Control"))) {
      const copy = new Response(response.clone().body, { headers: {
        "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=2592000, immutable", "X-Shipsite-Style": "1",
      } });
      ctx.waitUntil(cache.put(url.href, copy).catch(() => {}));
    }
  } catch { /* Cache availability never blocks asset delivery. */ }
  return response;
}

async function handleDirectPayWebhook(request, env) {
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405, headers: { "Content-Type": "application/json", Allow: "POST" } });
  const secret = (env.STRIPE_WEBHOOK_SECRET || env.PAYMENT_WEBHOOK_SECRET || "").trim();
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 1024 * 1024) return new Response(JSON.stringify({ error: "payload_too_large" }), { status: 413, headers: { "Content-Type": "application/json" } });
  const sig = request.headers.get("stripe-signature") || "";
  let ok = false;
  if (secret && raw) {
    const parts = sig.split(",").map(s => s.trim());
    const ts = parts.filter(s => /^t=\d+$/.test(s)).map(s => Number(s.slice(2)));
    const v1s = parts.filter(s => /^v1=[a-f0-9]{64}$/i.test(s)).map(s => s.slice(3));
    if (ts.length === 1 && Math.abs(Math.floor(Date.now() / 1000) - ts[0]) <= 300 && v1s.length) {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
      const data = new TextEncoder().encode(`${ts[0]}.${raw}`);
      for (const hex of v1s.slice(0, 8)) {
        const bytes = Uint8Array.from(hex.match(/../g), h => parseInt(h, 16));
        if (await crypto.subtle.verify("HMAC", key, bytes, data)) { ok = true; break; }
      }
    }
  }
  if (!ok) return new Response(JSON.stringify({ error: "invalid_signature" }), { status: 401, headers: { "Content-Type": "application/json" } });
  let event;
  try { event = JSON.parse(raw); } catch { return new Response(JSON.stringify({ error: "invalid_json" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
  let done;
  try {
    done = await fulfillStripeEvent(event, env);
  } catch (error) {
    const reason = String(error?.message || error);
    // A notification that is not this project's, or an order this Worker
    // cannot verify, is acknowledged without side effects: Stripe must not
    // retry it forever. A real transient failure still asks for a retry.
    if (/project_mismatch|order_unverifiable|livemode_mismatch|project_id_missing/.test(reason)) {
      return new Response(JSON.stringify({ received: true, ignored: reason }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: "webhook_failed" }), { status: 503, headers: { "Content-Type": "application/json" } });
  }
  const accepted = done === true || (typeof Response !== "undefined" && done instanceof Response && done.status >= 200 && done.status < 300) || (done && typeof done === "object" && done.received !== false && !done.error);
  return new Response(JSON.stringify(accepted ? { received: true } : { received: false }), { status: accepted ? 200 : 503, headers: { "Content-Type": "application/json" } });
}


function readShipsiteSessionCookie(request) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === "shipsite_session") return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return "";
}

async function unifiedSessionUser(env, request) {
  if (!env.DB) return null;
  const token = readShipsiteSessionCookie(request);
  if (!token) return null;
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
    const row = await env.DB.prepare("SELECT user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash=? LIMIT 1").bind(hash).first();
    if (!row || !row.user_sub) return null;
    const exp = Date.parse(String(row.expires_at || ""));
    if (Number.isFinite(exp) && exp <= Date.now()) return null;
    return { userSub: String(row.user_sub), email: typeof row.user_email === "string" ? row.user_email : "" };
  } catch { return null; }
}

function payJson(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

async function handlePayPlan(request, env) {
  const user = await unifiedSessionUser(env, request);
  let tier = null;
  if (user && env.DB) {
    try {
      const row = await env.DB.prepare("SELECT tier, active FROM shipsite_entitlements WHERE user_sub=? AND active=1 ORDER BY granted_at DESC LIMIT 1").bind(user.userSub).first();
      if (row && row.tier) tier = String(row.tier);
    } catch { tier = null; }
  }
  return payJson({
    paid: Boolean(tier),
    plan: tier || "free",
    limits: { portraits_per_month: tier ? 200 : 10, downloads_per_month: tier ? 200 : 10 },
  });
}

async function handlePayPortal(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const accept = (request.headers.get("accept") || "").toLowerCase();
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  const browser = mode === "navigate" || accept.includes("text/html");
  const user = await unifiedSessionUser(env, request);
  if (!user) {
    if (browser) return Response.redirect(origin + "/api/auth/google/start?returnTo=" + encodeURIComponent("/api/pay/portal"), 302);
    return payJson({ error: "sign_in_required" }, 401);
  }
  try {
    const key = String(env.STRIPE_SECRET_KEY || "").trim();
    if (key && user.email) {
      const cRes = await fetch("https://api.stripe.com/v1/customers?email=" + encodeURIComponent(user.email) + "&limit=1", {
        headers: { Authorization: "Bearer " + key }, redirect: "manual", signal: AbortSignal.timeout(8000),
      });
      const cData = cRes.ok ? await cRes.json() : null;
      const customerId = cData && Array.isArray(cData.data) && cData.data[0] && cData.data[0].id;
      if (customerId) {
        const body = new URLSearchParams({ customer: String(customerId), return_url: origin + "/" }).toString();
        const pRes = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
          method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/x-www-form-urlencoded" },
          body, redirect: "manual", signal: AbortSignal.timeout(8000),
        });
        const pData = pRes.ok ? await pRes.json() : null;
        if (pData && pData.url) {
          if (browser) return Response.redirect(String(pData.url), 302);
          return payJson({ url: String(pData.url) });
        }
      }
    }
  } catch { }
  if (browser) return Response.redirect(origin + "/?billing=portal", 302);
  return payJson({ url: null, message: "billing_portal_unavailable" });
}

// GET /api/pay/checkout?plan=<tier>: create a Stripe Checkout Session and send
// the browser to its hosted page. A browser navigation never lands on the 404
// page: whatever fails (no key, no price id, no sign-in, Stripe error) falls
// back to a redirect the visitor can follow; page fetches keep JSON answers.
async function handlePayCheckout(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const accept = (request.headers.get("accept") || "").toLowerCase();
  const browser = (request.headers.get("sec-fetch-mode") || "").toLowerCase() === "navigate" || accept.includes("text/html");
  const user = await unifiedSessionUser(env, request);
  try {
    const out = await startCheckout(env, request, user, origin);
    if (out && out.url) {
      if (browser) return Response.redirect(String(out.url), 303);
      return payJson({ url: String(out.url) });
    }
    if (out && out.fail === "sign_in_required" && browser) {
      return Response.redirect(origin + "/api/auth/google/start?returnTo=" + encodeURIComponent(url.pathname + url.search), 302);
    }
  } catch { /* Stripe or database failure: fall through to the redirect */ }
  if (browser) return Response.redirect(origin + "/pricing/?checkout=unavailable", 302);
  return payJson({ url: null, message: "checkout_unavailable" }, 503);
}

export default {
  async fetch(request, env, ctx) {
    const secureUrl = httpsRedirectFor(request.url);
    if (secureUrl) return new Response(null, { status: httpsRedirectStatus(request.method), headers: { Location: secureUrl, "Cache-Control": "public, max-age=3600" } });
    const canonical = publicHostRedirect(request, env);
    if (canonical) return Response.redirect(canonical, 308);
    const endpoint = new URL(request.url).pathname;
    // Platform-owned unified sign-in (owner-accounts.md §Sign-in). It owns
    // /api/auth/config, /api/auth/google/start and /api/auth/google/callback
    // and returns null everywhere else, so /api/auth/me and /api/auth/logout
    // keep reaching the site's own session handlers below.
    const authResponse = await handleShipsiteAuth(request, env, { projectId: "prj_539ab9ce-b0b" });
    if (authResponse) return authResponse;
    // Platform-owned verified Stripe relay (/api/pay/relay). Its signature is
    // checked inside; the event it forwards is already verified, so the site's
    // fulfillment (same code path as /api/pay/webhook) receives it here.
    const relayResponse = await handleShipsiteRelay(request, env, { projectId: "prj_539ab9ce-b0b", fulfill: (event, e) => fulfillStripeEvent(event, e) });
    if (relayResponse) return relayResponse;
    if (endpoint.startsWith("/api/auth/")) return auth(request, env);
    if (endpoint === "/api/pay/webhook") return handleDirectPayWebhook(request, env);
    if (endpoint === "/api/pay/plan" && request.method === "GET") return handlePayPlan(request, env);
    if ((endpoint === "/api/pay/status" || endpoint === "/api/pay/status/") && request.method === "GET") return payJson(await payStatus(env));
    if (endpoint === "/api/pay/portal" && request.method === "GET") return handlePayPortal(request, env);
    if ((endpoint === "/api/pay/checkout" || endpoint === "/api/pay/checkout/") && request.method === "GET") return handlePayCheckout(request, env);
    if (endpoint === "/api/_site/contact" || endpoint === "/api/_site/events") return sitePost(request, env, endpoint.endsWith("contact"));
    const response = await retainedStyle(request, await env.ASSETS.fetch(request), env, ctx);
    const headers = new Headers(response.headers);
    const cacheControl = cacheControlFor(new URL(request.url).pathname, response.status);
    if (cacheControl) headers.set("Cache-Control", cacheControl);
    // The assets layer answers a miss (404) with no Content-Type header at
    // all. Paired with the nosniff header this worker always sets, firefox
    // reports any such script/style miss as `blocked due to MIME type ("")
    // mismatch` — which reads like a serving bug and buried a propagation
    // 404 behind a MIME mystery (run_2873ca24-9c0-infra, 2026-08-12). A body
    // without a declared type is served as plain text, so the block message
    // names an honest type and the 404 stays diagnosable as a 404.
    if (!headers.has("Content-Type")) headers.set("Content-Type", "text/plain; charset=utf-8");
    const preview = env.SHIPSITE_ENVIRONMENT === "preview";
    headers.set("Content-Security-Policy", `base-uri 'self'; object-src 'none'; frame-src 'self' https://www.youtube-nocookie.com; frame-ancestors ${preview ? "https://shipsite.ai https://www.shipsite.ai" : "'none'"}; form-action 'self' https://accounts.google.com https://connect.stripe.com`);
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
    headers.set("X-Content-Type-Options", "nosniff");
    if (!preview) headers.set("X-Frame-Options", "DENY");
    else headers.delete("X-Frame-Options");
    headers.set("Referrer-Policy", referrerPolicyFor(request.url));
    headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
    if (env.CF_VERSION_METADATA?.id) headers.set("X-Shipsite-Worker-Version", env.CF_VERSION_METADATA.id);
    const enforceScriptSrc = String(env.CSP_SCRIPT_SRC ?? "").toLowerCase() === "enforce";
    if (enforceScriptSrc && (headers.get("Content-Type") ?? "").toLowerCase().includes("text/html")) {
      const manifest = await loadCspManifest(env, request.url);
      // Unknown paths serve the exported 404 page, so its hashes are the
      // right ones for every 404 response regardless of the requested path.
      const routeKey = response.status === 404 ? "/404" : cspRouteKey(new URL(request.url).pathname);
      const hashes = manifest?.routes?.[routeKey];
      if (Array.isArray(hashes)) {
        const hosts = Array.isArray(manifest.hosts) ? manifest.hosts : [];
        const scriptSrc = ["script-src 'self' 'wasm-unsafe-eval' blob:", ...hosts, ...hashes.map((hash) => `'${hash}'`)].join(" ");
        headers.set("Content-Security-Policy", `${headers.get("Content-Security-Policy")}; ${scriptSrc}; worker-src 'self' blob:`);
      } else if (manifest) {
        console.warn(`csp-route-unmapped:${routeKey} — withholding script-src (fail-open)`);
      }
    }
    const policy = headers.get("Content-Security-Policy") ?? "";
    if (/(^|;)\s*(connect-src|script-src|default-src)\s/i.test(policy) && (headers.get("Content-Type") ?? "").toLowerCase().includes("text/html")) {
      const manifest = await loadCspManifest(env, request.url);
      headers.set("Content-Security-Policy", withMeasurementHosts(policy, Array.isArray(manifest?.hosts) ? manifest.hosts : []));
    }
    const status = permanentRedirectStatus(response.status);
    return new Response(response.body, { status, statusText: status === response.status ? response.statusText : "Permanent Redirect", headers });
  },
};

async function sitePost(request, env, contact) {
  const answer = status => Response.json({ok: status === 200}, {status, headers: {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  if (request.method !== 'POST') return answer(405);
  const h = request.headers;
  const visit = h.get('x-shipsite-qa-visit');
  if (h.get('origin') && h.get('origin') !== new URL(request.url).origin) return answer(403);
  if (contact && !/^application\/json\b/i.test(h.get('content-type') || '')) return answer(400);
  if (+h.get('content-length') > 48000) return answer(400);
  const data = await request.json().catch(() => null);
  if (!data || typeof data !== 'object') return answer(400);
  const stamp = new Date().toISOString();
  const id = crypto.randomUUID();
  try {
    const limiter = contact ? env.CONTACT_RATE_LIMIT : env.EVENT_RATE_LIMIT;
    if (!(await limiter.limit({key: visit || h.get('cf-connecting-ip') || 'local'})).success) return answer(429);
    if (contact) {
      const [name,email,message] = [data.name,data.email,data.message].map(x => typeof x === 'string' ? x.trim() : '');
      if (!name || name.length > 120 || email.length > 320 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !message || message.length > 5000) return answer(400);
      await env.DB.prepare('INSERT INTO shipsite_contact_messages (id,path,payload,created_at) VALUES (?,?,?,?)').bind(id,'/contact/',JSON.stringify({name,email,message}),stamp).run();
    } else {
      const {name,path} = data;
      if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(name) || ['purchase','refund','checkout_started'].includes(name) || typeof path !== 'string' || !/^\/[a-z0-9_/-]{0,128}$/i.test(path)) return answer(400);
      const props = {};
      for (const [key,value] of Object.entries(data.props || {})) {
        // The kit's build marker: kept only when it validates, so nothing
        // else (raw URLs, titles, visit ids) can ride in under that name.
        if (key === 'site_version_id') { if (typeof value === 'string' && /^ver_[a-zA-Z0-9_.-]{1,124}$/.test(value)) props[key] = value; continue; }
        if (!/^(retry|probe|utm_source|utm_medium|utm_campaign|utm_content|tool|operation|capability|reason|code|duration_ms|format|plan|tier|product|offer|moment|where|experiment|variant|placement|action|step|error|source|result|count|method|entrance)$/.test(key)) continue;
        if (typeof value === 'boolean' || Number.isFinite(value) || (typeof value === 'string' && /^[a-z0-9 ._:/-]{1,80}$/i.test(value))) props[key] = value;
      }
      if (visit || h.get('x-shipsite-probe') === '1') props.probe = 1;
      // The kit's build marker: keep it only when it validates, so nothing
      // else (raw URLs, titles, visit ids) can ride in under that name.
      if (!/^ver_[a-zA-Z0-9_.-]{1,124}$/.test(String(props.site_version_id ?? ''))) delete props.site_version_id;
      // The deployed release is the environment's own stamp: when the env
      // version exists it overrides the browser's (validated) claim; with no
      // env version, the kit's validated claim stands as reported, and an
      // invalid one was already dropped above.
      const envVersion = typeof env.SHIPSITE_EVENT_VERSION === 'string' && /^ver_[a-zA-Z0-9_.-]{1,124}$/.test(env.SHIPSITE_EVENT_VERSION) ? env.SHIPSITE_EVENT_VERSION : null;
      if (envVersion) props.site_version_id = envVersion;
      await env.DB.prepare('INSERT INTO shipsite_events (id,name,path,props,occurred_at,sid) VALUES (?,?,?,?,?,?)').bind('evt_'+id.replaceAll('-','').slice(0,16),name,path,JSON.stringify(props),stamp,'').run();
    }
    return answer(200);
  } catch {return answer(500);}
}
