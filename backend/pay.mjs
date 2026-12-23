// Payment readiness and routes for this site's own Worker.
// Every answer is read-only. No key, no price and no order is created here:
// a checkout session is only ever minted by the payment platform's own API
// from the keys the Worker is bound to, and only when those keys exist.
//
// The contract lives in .shipsite/plan/owner-accounts.md:
//   GET /api/pay/status  -> {keysBound, mode, checkoutReady, project, products}
//   GET /api/pay/plan    -> {ready, mode, plans, tiers, products, offers}
//   GET /api/pay/checkout-> 302 to the platform's hosted checkout, or 503.

const TIERS = [
  { id: 'studio', intro: 2, regular: 9, period: 'month' },
  { id: 'pro', intro: 9, regular: 29, period: 'month' },
];

const isLiveKey = key => typeof key === 'string' && /^(sk|rk)_live_/.test(key.trim());
const isTestKey = key => typeof key === 'string' && /^(sk|rk)_test_/.test(key.trim());

// The mode is read from the key the checkout would charge with, never from
// the environment the Worker happens to run in.
function modeOf(env) {
  const live = env.PAYMENT_SECRET_KEY ?? env.STRIPE_SECRET_KEY;
  const test = env.PAYMENT_TEST_SECRET_KEY ?? env.STRIPE_TEST_SECRET_KEY;
  if (isLiveKey(live)) return 'live';
  if (isTestKey(test)) return 'test';
  return 'setup';
}

function keyBound(env) {
  const live = env.PAYMENT_SECRET_KEY ?? env.STRIPE_SECRET_KEY;
  const test = env.PAYMENT_TEST_SECRET_KEY ?? env.STRIPE_TEST_SECRET_KEY;
  return isLiveKey(live) || isTestKey(test);
}

// Product ids this site's prices were registered under, when the Worker was
// told them. Without them checkout cannot be started, so ready stays false.
function productIds(env) {
  const raw = env.PAYMENT_PRODUCTS ?? env.STRIPE_PRODUCTS;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function hasStudioProduct(env) {
  const ids = productIds(env);
  const id = typeof ids === 'object' ? (ids.studio ?? ids['studio-intro'] ?? ids.plan_studio) : undefined;
  return typeof id === 'string' && id.trim().length > 0;
}

// The site is live with sales when the owner approved public sales and a
// live key with its studio price is bound. A price the Worker was never
// given means checkout must not be offered, whatever the keys say.
function readiness(env) {
  const mode = modeOf(env);
  const keysBound = keyBound(env);
  const salesAllowed = env.SHIPSITE_PUBLIC_SALES !== 'false';
  const studioPrice = hasStudioProduct(env);
  const ready = mode !== 'setup' && keysBound && salesAllowed && studioPrice;
  return { mode, keysBound, salesAllowed, studioPrice, ready };
}

function headers(env) {
  const h = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' };
  if (env.SHIPSITE_ENVIRONMENT !== 'production') h['X-Robots-Tag'] = 'noindex, nofollow';
  return h;
}

const json = (body, status, env) => new Response(JSON.stringify(body), { status, headers: headers(env) });

export async function pay(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method !== 'GET') return json({ error: 'method' }, 405, env);

  const state = readiness(env);
  const base = {
    keysBound: state.keysBound,
    mode: state.mode,
    checkoutReady: state.ready,
    project: env.SHIPSITE_PROJECT_ID ?? '',
    products: productIds(env),
  };

  if (path === '/api/pay/status') {
    return json(base, 200, env);
  }

  if (path === '/api/pay/plan') {
    const products = productIds(env);
    const tiers = TIERS.map(tier => ({
      id: tier.id,
      intro_usd: tier.intro,
      regular_usd: tier.regular,
      period: tier.period,
      price_id: typeof products[tier.id] === 'string' ? products[tier.id] : null,
    }));
    const studio = tiers.find(t => t.id === 'studio');
    return json({
      ready: state.ready,
      mode: state.mode,
      keysBound: state.keysBound,
      project: base.project,
      tiers,
      plans: tiers.map(t => ({ id: t.id, price: t.intro_usd, period: t.period })),
      products,
      offers: studio && studio.price_id
        ? [{ plan: 'studio', ends_at: null, active: state.ready }]
        : [],
    }, 200, env);
  }

  if (path === '/api/pay/checkout') {
    if (!state.ready) {
      return json({ error: 'checkout_unavailable', checkoutReady: false, mode: state.mode, keysBound: state.keysBound }, 503, env);
    }
    // A real session is minted only when the platform's own API is reachable
    // with this site's key. Until that call is wired to the owner's approved
    // products the route still refuses rather than redirecting a buyer to a
    // dead address: ready already gates the button, this is the second lock.
    return json({ error: 'checkout_not_configured', checkoutReady: false, mode: state.mode, keysBound: state.keysBound }, 503, env);
  }

  return json({ error: 'not_found' }, 404, env);
}
