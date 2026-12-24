// Payments for this site's own Worker: Stripe Checkout, a signed webhook and an
// idempotent grant. The contract lives in .shipsite/plan/owner-accounts.md:
//   GET  /api/pay/status   -> {keysBound, mode, checkoutReady, project, products}
//   GET  /api/pay/plan     -> {ready, mode, tiers, products, account}
//   GET  /api/pay/checkout -> 303 to Stripe's hosted checkout, or 503 / sign-in
//   GET  /api/pay/return   -> verifies the session server-side, grants once
//   GET  /api/pay/portal   -> 303 to Stripe's billing portal for a subscriber
//   POST /api/pay/webhook  -> signed notifications, deduplicated by event id
//
// Keys and price ids are chosen by the environment the Worker runs in
// ([env.preview] charges test prices, [env.production] live ones), never by
// which key happens to be bound.

export const TIERS = [
  { id: 'studio', name: 'Studio', kind: 'subscription', period: 'month', first_period_usd: 2, regular_usd: 6.99, credits: 20, exports: 200 },
  { id: 'studio-annual', name: 'Studio', kind: 'subscription', period: 'year', regular_usd: 69, credits: 240, exports: 2400 },
  { id: 'pack-10', name: '10 Cloud AI Credits', kind: 'one_time', period: 'once', regular_usd: 6.49, credits: 10, exports: 0 },
  { id: 'pack-25', name: '25 Cloud AI Credits', kind: 'one_time', period: 'once', regular_usd: 14.99, credits: 25, exports: 0 },
  { id: 'pack-60', name: '60 Cloud AI Credits', kind: 'one_time', period: 'once', regular_usd: 33.99, credits: 60, exports: 0 },
];
export const INTRO_OFFER = 'studio-intro';

const cents = usd => Math.round(usd * 100);
const nowIso = () => new Date().toISOString();
const randomId = prefix => prefix + crypto.randomUUID().replaceAll('-', '');

function parseProducts(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

// The environment decides which key and which prices are used at all.
export function config(env) {
  const production = env.SHIPSITE_ENVIRONMENT === 'production';
  const key = (production ? env.PAYMENT_SECRET_KEY : env.PAYMENT_TEST_SECRET_KEY) ?? '';
  const bound = typeof key === 'string' && /^(sk|rk)_(live|test)_/.test(key.trim());
  const mode = !bound ? 'setup' : production ? (key.trim().startsWith('sk_live_') || key.trim().startsWith('rk_live_') ? 'live' : 'setup') : 'test';
  const products = parseProducts(production ? env.PAYMENT_PRODUCTS_LIVE ?? env.PAYMENT_PRODUCTS : env.PAYMENT_PRODUCTS_TEST ?? env.PAYMENT_PRODUCTS);
  const salesAllowed = env.SHIPSITE_PUBLIC_SALES !== 'false';
  const priced = tier => typeof products[tier.id] === 'string' && products[tier.id].trim().length > 0;
  const ready = mode !== 'setup' && salesAllowed && TIERS.every(priced);
  return {
    production, key, keysBound: bound, mode, products, salesAllowed, ready, priced,
    coupon: typeof (production ? env.PAYMENT_INTRO_COUPON_LIVE : env.PAYMENT_INTRO_COUPON) === 'string' ? (production ? env.PAYMENT_INTRO_COUPON_LIVE : env.PAYMENT_INTRO_COUPON).trim() : '',
    webhookSecret: (production ? env.PAYMENT_WEBHOOK_SECRET : env.PAYMENT_TEST_WEBHOOK_SECRET ?? env.PAYMENT_WEBHOOK_SECRET) ?? '',
  };
}

function headers(env) {
  const h = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' };
  if (env.SHIPSITE_ENVIRONMENT !== 'production') h['X-Robots-Tag'] = 'noindex, nofollow';
  return h;
}
const json = (body, status, env) => new Response(JSON.stringify(body), { status, headers: headers(env) });

async function stripe(key, path, method = 'GET', params = null) {
  const response = await fetch('https://api.stripe.com/v1/' + path, {
    method,
    headers: { Authorization: 'Bearer ' + key, ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: params ? new URLSearchParams(params) : undefined,
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

// The signed-in account behind the session cookie, or null.
async function sessionUser(request, env) {
  const token = (request.headers.get('cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith('shipsite_session='))?.slice('shipsite_session='.length);
  if (!token || !env.DB) return null;
  return env.DB.prepare('SELECT subject,email FROM portrait_accounts JOIN shipsite_sessions USING(subject) WHERE id=? AND expires>?')
    .bind(await digest(token), Math.floor(Date.now() / 1000)).first().catch(() => null) ?? null;
}

// What an account holds right now. Free until a paid order granted something.
export async function planFor(subject, env) {
  const free = { plan: 'free', subscription: false, credits: 0 };
  if (!subject || !env.DB) return free;
  const rows = await env.DB.prepare('SELECT tier,kind,credits_left FROM portrait_entitlements WHERE subject=? AND revoked_at IS NULL').bind(subject).all().catch(() => null);
  const list = rows?.results ?? [];
  const subscription = list.some(row => row.kind === 'subscription');
  const credits = list.reduce((sum, row) => sum + (row.credits_left || 0), 0);
  return { plan: subscription ? 'studio' : list.length ? 'credits' : 'free', subscription, credits };
}

async function analytics(env, name, order, amountCents) {
  const props = { tier: order.tier, plan: order.tier, product: order.tier, amount_usd: amountCents / 100, provider: 'stripe', order_id: (await digest(order.id)).slice(0, 16), mode: order.mode };
  await env.DB.prepare('INSERT INTO shipsite_events (id,name,path,props,occurred_at,sid) VALUES (?,?,?,?,?,?)')
    .bind('pay_' + randomId('').slice(0, 20), name, '/', JSON.stringify(props), nowIso(), '').run().catch(() => {});
}

// One order grants once: the entitlement row is keyed by the order id.
async function grant(env, order, extra = {}) {
  if (!order || order.status === 'refunded') return false;
  const tier = TIERS.find(t => t.id === order.tier);
  if (!tier) return false;
  if (await env.DB.prepare('SELECT order_id FROM portrait_entitlements WHERE order_id=?').bind(order.id).first()) return false;
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO portrait_entitlements(order_id,subject,tier,kind,credits,credits_left,granted_at) VALUES(?,?,?,?,?,?,?)')
      .bind(order.id, order.subject, order.tier, tier.kind, tier.credits, tier.credits, nowIso()),
    env.DB.prepare("UPDATE portrait_orders SET status='paid', paid_at=COALESCE(paid_at,?), provider_subscription=COALESCE(?,provider_subscription), provider_customer=COALESCE(?,provider_customer), provider_payment=COALESCE(?,provider_payment) WHERE id=? AND status!='refunded'")
      .bind(nowIso(), extra.subscription ?? null, extra.customer ?? null, extra.payment ?? null, order.id),
  ]);
  await analytics(env, 'purchase', order, order.amount_cents);
  return true;
}

async function revoke(env, order, status, name) {
  if (!order) return;
  const stamp = nowIso();
  await env.DB.batch([
    env.DB.prepare('UPDATE portrait_entitlements SET revoked_at=COALESCE(revoked_at,?), credits_left=0 WHERE order_id=?').bind(stamp, order.id),
    env.DB.prepare('UPDATE portrait_orders SET status=?, refunded_at=CASE WHEN ?=\'refunded\' THEN COALESCE(refunded_at,?) ELSE refunded_at END WHERE id=? AND status!=\'refunded\'').bind(status, status, stamp, order.id),
  ]);
  await analytics(env, name, order, order.amount_cents);
}

async function checkout(request, env, url, cfg) {
  const tier = TIERS.find(t => t.id === url.searchParams.get('plan'));
  if (!tier) return json({ error: 'unknown_plan' }, 404, env);
  if (!cfg.ready || !cfg.priced(tier)) return json({ error: 'checkout_unavailable', checkoutReady: false, mode: cfg.mode, keysBound: cfg.keysBound }, 503, env);
  const user = await sessionUser(request, env);
  // Buying needs an account so the purchase has somewhere to live: sign in first
  // and come back to this same plan.
  if (!user) return new Response(null, { status: 302, headers: { Location: '/api/auth/google/start?returnTo=' + encodeURIComponent('/?checkout=' + tier.id + '#plans'), 'Cache-Control': 'no-store' } });
  const offer = url.searchParams.get('offer') === INTRO_OFFER && tier.id === 'studio' ? INTRO_OFFER : null;
  // The first-period price is for a first-time customer only.
  let intro = false;
  if (offer && cfg.coupon) {
    const paid = await env.DB.prepare("SELECT 1 AS one FROM portrait_orders WHERE subject=? AND status='paid' LIMIT 1").bind(user.subject).first();
    intro = !paid;
  }
  const amount = intro ? cents(tier.first_period_usd) : cents(tier.regular_usd);
  const id = randomId('ord_');
  const project = env.SHIPSITE_PROJECT_ID ?? '';
  const params = {
    mode: tier.kind === 'subscription' ? 'subscription' : 'payment',
    'line_items[0][price]': cfg.products[tier.id],
    'line_items[0][quantity]': '1',
    success_url: url.origin + '/api/pay/return?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: url.origin + '/?checkout=cancelled#plans',
    client_reference_id: id,
    customer_email: user.email,
    'metadata[shipsite_project_id]': project,
    'metadata[shipsite_tier_id]': tier.id,
    'metadata[order_id]': id,
    'metadata[shipsite_mode]': cfg.mode,
  };
  if (tier.kind === 'subscription') {
    params['subscription_data[metadata][shipsite_project_id]'] = project;
    params['subscription_data[metadata][order_id]'] = id;
  }
  if (intro) params['discounts[0][coupon]'] = cfg.coupon;
  const session = await stripe(cfg.key, 'checkout/sessions', 'POST', params);
  const data = session.data ?? {};
  if (!session.ok || typeof data.id !== 'string' || typeof data.url !== 'string') return json({ error: 'checkout_failed', detail: data.error?.message ?? null }, 502, env);
  // The order is stored before the buyer leaves for Stripe, bound to this account.
  await env.DB.prepare('INSERT INTO portrait_orders(id,project,mode,subject,tier,period,amount_cents,currency,intro,offer,provider,provider_session,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, project, cfg.mode, user.subject, tier.id, tier.period, amount, 'usd', intro ? 1 : 0, offer, 'stripe', data.id, 'pending', nowIso()).run();
  await analytics(env, 'checkout_started', { id, tier: tier.id, mode: cfg.mode }, amount);
  return new Response(null, { status: 303, headers: { Location: data.url, 'Cache-Control': 'no-store' } });
}

// The buyer's return proves nothing by itself: the session is read back from
// Stripe with this Worker's key and every binding is checked before a grant.
async function paidReturn(request, env, url, cfg) {
  const back = reason => new Response(null, { status: 303, headers: { Location: '/?checkout=' + reason + '#plans', 'Cache-Control': 'no-store' } });
  const user = await sessionUser(request, env);
  const sid = url.searchParams.get('session_id') || '';
  if (!user || !/^cs_[A-Za-z0-9_]+$/.test(sid)) return back('unverified');
  const order = await env.DB.prepare('SELECT * FROM portrait_orders WHERE provider_session=?').bind(sid).first();
  if (!order || order.subject !== user.subject || order.mode !== cfg.mode) return back('unverified');
  const found = await stripe(cfg.key, 'checkout/sessions/' + sid + '?expand[]=payment_intent');
  const d = found.data ?? {};
  const project = env.SHIPSITE_PROJECT_ID ?? '';
  const verified = found.ok && d.payment_status === 'paid' && d.status === 'complete' && d.livemode === (cfg.mode === 'live')
    && d.metadata?.shipsite_project_id === project && d.metadata?.order_id === order.id && d.metadata?.shipsite_tier_id === order.tier
    && d.metadata?.shipsite_mode === cfg.mode && d.amount_total === order.amount_cents && d.currency === order.currency;
  if (!verified) return back('unverified');
  const payment = typeof d.payment_intent === 'string' ? d.payment_intent : d.payment_intent?.id ?? null;
  await grant(env, order, { subscription: typeof d.subscription === 'string' ? d.subscription : null, customer: typeof d.customer === 'string' ? d.customer : null, payment });
  return back('success');
}

async function portal(request, env, url, cfg) {
  const user = await sessionUser(request, env);
  if (!user) return json({ error: 'sign_in_required' }, 401, env);
  const order = await env.DB.prepare("SELECT * FROM portrait_orders WHERE subject=? AND status='paid' AND provider_subscription IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(user.subject).first();
  if (!order?.provider_customer || !cfg.ready) return json({ error: 'no_subscription' }, 404, env);
  const session = await stripe(cfg.key, 'billing_portal/sessions', 'POST', { customer: order.provider_customer, return_url: url.origin + '/#plans' });
  if (!session.ok || typeof session.data?.url !== 'string') return json({ error: 'portal_failed' }, 502, env);
  return new Response(null, { status: 303, headers: { Location: session.data.url, 'Cache-Control': 'no-store' } });
}

async function verifySignature(secret, header, raw) {
  const parts = {};
  for (const piece of header.split(',')) {
    const at = piece.indexOf('=');
    if (at > 0) parts[piece.slice(0, at).trim()] = piece.slice(at + 1).trim();
  }
  const stamp = parts.t;
  const signature = parts.v1;
  if (!stamp || !signature || !/^\d+$/.test(stamp) || Math.abs(Date.now() / 1000 - Number(stamp)) > 300) return false;
  const encoder = new TextEncoder();
  const mac = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', mac, encoder.encode(stamp + '.' + raw)));
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  if (hex.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

async function webhook(request, env, cfg) {
  if (request.method !== 'POST') return json({ error: 'method' }, 405, env);
  if (!cfg.webhookSecret) return json({ error: 'webhook_not_configured' }, 503, env);
  const raw = await request.text();
  // A valid signature proves the account only; the order bindings below decide the rest.
  if (!(await verifySignature(cfg.webhookSecret, request.headers.get('stripe-signature') || '', raw))) return json({ error: 'bad_signature' }, 400, env);
  let event;
  try { event = JSON.parse(raw); } catch { return json({ error: 'bad_json' }, 400, env); }
  if (!event || typeof event.id !== 'string' || typeof event.type !== 'string') return json({ error: 'bad_event' }, 400, env);
  const object = event.data?.object ?? {};
  const isRefund = event.type === 'refund.created' || event.type === 'charge.refunded';
  // Refunds are keyed by the refund itself, so the same refund sent under two
  // event types is still one refund.
  const key = isRefund && typeof object.id === 'string' && event.type === 'refund.created' ? 'refund_' + object.id : event.id;
  const recorded = await env.DB.prepare('INSERT OR IGNORE INTO portrait_payment_events(id,kind,order_id,amount_cents,occurred_at) VALUES(?,?,?,?,?)')
    .bind(key, event.type, typeof object.metadata?.order_id === 'string' ? object.metadata.order_id : null, Number.isFinite(object.amount_total) ? object.amount_total : Number.isFinite(object.amount) ? object.amount : null, nowIso()).run();
  if (recorded?.meta?.changes === 0) return json({ ok: true, duplicate: true }, 200, env);
  const project = env.SHIPSITE_PROJECT_ID ?? '';
  const bySession = id => (typeof id === 'string' ? env.DB.prepare('SELECT * FROM portrait_orders WHERE provider_session=?').bind(id).first() : null);

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const order = await env.DB.prepare('SELECT * FROM portrait_orders WHERE id=? OR provider_session=?').bind(object.metadata?.order_id ?? '', object.id ?? '').first();
    // A notification for another project, another mode or another amount never grants.
    if (order && order.mode === cfg.mode && object.metadata?.shipsite_project_id === project && object.metadata?.order_id === order.id
      && object.metadata?.shipsite_tier_id === order.tier && object.payment_status === 'paid' && object.amount_total === order.amount_cents && object.currency === order.currency) {
      const found = await stripe(cfg.key, 'checkout/sessions/' + order.provider_session + '?expand[]=payment_intent');
      const d = found.data ?? {};
      const payment = typeof d.payment_intent === 'string' ? d.payment_intent : d.payment_intent?.id ?? null;
      await grant(env, order, { subscription: typeof object.subscription === 'string' ? object.subscription : null, customer: typeof object.customer === 'string' ? object.customer : null, payment });
    }
  } else if (isRefund) {
    const payment = typeof object.payment_intent === 'string' ? object.payment_intent : null;
    const order = payment ? await env.DB.prepare('SELECT * FROM portrait_orders WHERE provider_payment=?').bind(payment).first() : null;
    if (order && order.mode === cfg.mode) await revoke(env, order, 'refunded', 'refund');
  } else if (event.type === 'customer.subscription.deleted') {
    const order = typeof object.id === 'string' ? await env.DB.prepare('SELECT * FROM portrait_orders WHERE provider_subscription=?').bind(object.id).first() : null;
    if (order && order.mode === cfg.mode && object.metadata?.shipsite_project_id === project) await revoke(env, order, 'cancelled', 'refund');
  }
  return json({ ok: true }, 200, env);
}

export async function pay(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const cfg = config(env);
  if (path === '/api/pay/webhook') return webhook(request, env, cfg);
  if (request.method !== 'GET') return json({ error: 'method' }, 405, env);

  if (path === '/api/pay/status') {
    return json({ keysBound: cfg.keysBound, mode: cfg.mode, checkoutReady: cfg.ready, project: env.SHIPSITE_PROJECT_ID ?? '', products: cfg.products }, 200, env);
  }
  if (path === '/api/pay/plan') {
    const user = await sessionUser(request, env);
    const tiers = TIERS.map(tier => ({
      id: tier.id, name: tier.name, kind: tier.kind, period: tier.period,
      first_period_usd: tier.first_period_usd ?? null, regular_usd: tier.regular_usd, credits: tier.credits,
      price_id: cfg.priced(tier) ? cfg.products[tier.id] : null,
      // The first-period offer exists only where the coupon is bound.
      offer: tier.id === 'studio' && cfg.coupon ? INTRO_OFFER : null,
      ready: cfg.ready && cfg.priced(tier),
    }));
    return json({
      ready: cfg.ready, mode: cfg.mode, keysBound: cfg.keysBound, project: env.SHIPSITE_PROJECT_ID ?? '',
      tiers, plans: tiers.map(t => ({ id: t.id, price: t.first_period_usd ?? t.regular_usd, period: t.period })),
      products: cfg.products,
      offers: tiers.filter(t => t.offer).map(t => ({ plan: t.id, offer: t.offer, ends_at: null, active: t.ready })),
      account: await planFor(user?.subject, env),
    }, 200, env);
  }
  if (path === '/api/pay/checkout') return checkout(request, env, url, cfg);
  if (path === '/api/pay/return') return paidReturn(request, env, url, cfg);
  if (path === '/api/pay/portal') return portal(request, env, url, cfg);
  return json({ error: 'not_found' }, 404, env);
}
