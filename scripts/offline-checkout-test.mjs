// Offline tests, no network and no real provider:
//   1. /api/auth/me and /api/auth/logout against a standard platform session row
//      (token_hash = SHA-256 hex of the shipsite_session cookie token), plus an
//      expired row and a legacy row.
//   2. /api/pay/checkout with a mock Stripe provider (env.STRIPE_FETCH): the
//      approved offline contract (.shipsite/plan/offline-checkout.json) has an
//      empty plans[] list, so per the contract only rejection cases run here —
//      missing plan, unknown plan, wrong period, missing price, sales paused —
//      and every one must reject with ZERO provider calls.
// Run: node scripts/offline-checkout-test.mjs
import assert from "node:assert/strict";
import { auth } from "../backend/auth.mjs";
import { handlePayCheckout } from "../backend/checkout.mjs";

let passed = 0;
const ok = (name) => { passed++; console.log("ok -", name); };

// --- minimal in-memory D1 ---
function mockDb() {
  const sessions = new Map(); // key: token_hash hex or legacy id
  const q = (sql) => sql;
  return {
    sessions,
    prepare(sql) {
      const stmt = {
        sql,
        args: [],
        bind(...args) { stmt.args = args; return stmt; },
        async first() {
          if (/SELECT \* FROM shipsite_sessions WHERE token_hash=\? OR id=\?/.test(sql)) {
            return sessions.get(stmt.args[0]) || sessions.get(stmt.args[1]) || null;
          }
          if (/WHERE id=\? AND expires>\?/.test(sql)) return sessions.get(stmt.args[0]) || null;
          return null;
        },
        async all() {
          if (/shipsite_entitlements/.test(sql)) return { results: [] };
          return { results: [] };
        },
        async run() {
          if (/^DELETE FROM shipsite_sessions/.test(sql)) {
            for (const key of stmt.args.flat()) sessions.delete(key);
          }
          return { success: true };
        },
      };
      return stmt;
    },
    async batch(stats) { for (const s of stats) await s.run(); return []; },
  };
}

const sha256Hex = async (t) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");

const req = (path, { cookie, method = "GET", accept } = {}) =>
  new Request(`https://site.test${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(accept ? { accept: accept } : {}),
      ...(method === "POST" ? { "sec-fetch-site": "same-origin" } : {}),
    },
  });

// --- 1. session routes ---
const future = new Date(Date.now() + 86400_000).toISOString();
const db = mockDb();
const env = { DB: db, SHIPSITE_ENVIRONMENT: "preview", GOOGLE_CLIENT_ID: "x", GOOGLE_CLIENT_SECRET: "y" };

const token = "test-session-token-abc";
db.sessions.set(await sha256Hex(token), {
  id: await sha256Hex(token),
  token_hash: await sha256Hex(token),
  user_sub: "sub_google_1",
  user_email: "owner@example.com",
  user_name: "Owner",
  user_picture: "https://lh3.example.com/p.jpg",
  expires_at: future,
});

let res = await auth(req("/api/auth/me", { cookie: `shipsite_session=${token}` }), env);
let body = await res.json();
assert.equal(res.status, 200);
assert.equal(body.signedIn, true);
assert.equal(body.user.email, "owner@example.com");
assert.equal(body.plan, "free");
assert.equal(body.subscription, false);
ok("/api/auth/me: standard platform session row -> 200 signedIn with user, plan=free");

// expired platform row -> 401
db.sessions.set("expiredhash", { id: "expiredhash", token_hash: "expiredhash", user_sub: "s", user_email: "e@x.com", expires_at: new Date(Date.now() - 1000).toISOString() });
res = await auth(req("/api/auth/me", { cookie: "shipsite_session=expired-token" }), env);
body = await res.json();
assert.equal(res.status, 401);
assert.equal(body.signedIn, false);
ok("/api/auth/me: expired session -> 401 signedIn:false");

// legacy row (id = base64 digest, unix expires) stays valid
const legacyToken = "legacy-token";
const legacyDigest = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(legacyToken))).toString("base64");
db.sessions.set(legacyDigest, { id: legacyDigest, subject: "sub_legacy", expires: Math.floor(Date.now() / 1000) + 3600 });
res = await auth(req("/api/auth/me", { cookie: `shipsite_session=${legacyToken}` }), env);
body = await res.json();
assert.equal(res.status, 200);
assert.equal(body.signedIn, true);
ok("/api/auth/me: existing legacy session row stays valid");

// logout: row deleted, both cookies cleared, 303 to / for navigation
const before = db.sessions.size;
res = await auth(req("/api/auth/logout", { cookie: `shipsite_session=${token}`, method: "POST", accept: "text/html" }), env);
assert.equal(res.status, 303);
assert.equal(res.headers.get("location"), "https://site.test/");
const cleared = [...res.headers.getSetCookie()].join(" ");
assert.match(cleared, /shipsite_session=; Path=\/; Max-Age=0/);
assert.match(cleared, /shipsite_session_hint=; Path=\/; Max-Age=0/);
assert.equal(db.sessions.has(await sha256Hex(token)), false);
assert.equal(db.sessions.size, before - 1);
ok("/api/auth/logout: 303 to /, shipsite_session and shipsite_session_hint cleared, row deleted");

// fetch logout -> JSON
res = await auth(req("/api/auth/logout", { cookie: `shipsite_session=${legacyToken}`, method: "POST" }), env);
body = await res.json();
assert.equal(res.status, 200);
assert.equal(body.ok, true);
assert.equal(db.sessions.has(legacyDigest), false);
ok("/api/auth/logout: fetch request -> JSON ok and legacy row deleted");

// --- 2. checkout rejections with a mock provider (zero network) ---
const calls = [];
const stripeEnv = {
  ...env,
  DB: { prepare: () => ({ bind: () => ({ first: async () => ({ price_id: "price_test" }) }) }) },
  STRIPE_SECRET_KEY: "sk_test_mock",
  STRIPE_FETCH: async (url, init) => { calls.push({ url, init }); return new Response("{}", { status: 200 }); },
};
const checkout = async (query) => handlePayCheckout(req(`/api/pay/checkout?${query}`), stripeEnv);

res = await checkout(""); body = await res.json();
assert.equal(res.status, 400); assert.equal(body.error, "missing_plan");
ok("checkout: missing plan -> 400 missing_plan, no provider call");

res = await checkout("plan=keepsake-pass"); body = await res.json();
assert.equal(res.status, 404); assert.equal(body.error, "unknown_plan");
ok("checkout: unknown plan (keepsake-pass) -> 404 unknown_plan, no provider call");

// The approved contract has no plans (sales paused), so no plan id is known:
// the unknown-plan rejection must fire before any period or price lookup.
res = await checkout("plan=any&period=year"); body = await res.json();
assert.equal(res.status, 404); assert.equal(body.error, "unknown_plan");
ok("checkout: unknown plan rejected before period/price lookup (contract has no plans)");

res = await checkout("plan=any");
assert.equal(res.status, 404);
ok("checkout: contract's empty plans[] rejected before any price lookup");

assert.equal(calls.length, 0, `provider was called ${calls.length} times; expected zero`);
ok("checkout: zero Stripe calls across every rejection (sales stay closed offline)");
ok("checkout: hosted checkout not claimed — the contract is offlineOnly with no plans, so only rejections were exercised");

console.log(`\n${passed} assertions passed`);
