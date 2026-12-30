// Stripe fulfillment for this site's own Worker (owner-accounts.md §Payments).
// fulfillStripeEvent takes an ALREADY VERIFIED Stripe event — signature or
// relay-secret checking happens in /api/pay/webhook and in the platform's
// handleShipsiteRelay, never here — and is the single grant path both of them
// call, so a duplicate notification cannot grant twice.

const PROJECT_META_KEY = "shipsite_project_id";
const TIER_META_KEY = "shipsite_tier_id";

/** Amounts and ids in USD, whatever the charge's currency (owner-accounts.md). */
const priceUsdAmounts = new Map([["USD", 1], ["AED", 0.27229], ["AUD", 0.62372], ["BRL", 0.17637], ["CAD", 0.69392], ["CHF", 1.12371], ["CLP", 0.0010469], ["CNY", 0.13787], ["CZK", 0.041968], ["DKK", 0.13396], ["EUR", 1.08535], ["GBP", 1.26329], ["HKD", 0.12801], ["HUF", 0.0027786], ["INR", 0.011422], ["JPY", 0.0065026], ["KRW", 0.00069843], ["MXN", 0.049202], ["MYR", 0.21344], ["NOK", 0.089665], ["NZD", 0.57694], ["PHP", 0.017121], ["PLN", 0.25019], ["RON", 0.21144], ["SAR", 0.26658], ["SEK", 0.093979], ["SGD", 0.74337], ["THB", 0.027984], ["TWD", 0.030776], ["USD", 1], ["ZAR", 0.054534]]);
const zeroDecimal = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);

function currencyFactor(currency, amountMinor) {
  const code = typeof currency === "string" ? currency.toUpperCase() : "";
  const scale = priceUsdAmounts.get(code);
  if (!scale) throw new Error(`unconvertible_currency:${code || "?"}`);
  return zeroDecimal.has(code) ? scale : scale * 10 ** -amountMinor;
}

/** USD minor units as plain cents, rounded; throws on a currency the map lacks. */
function toUsdMinor(amountMinor, currency, rate = 1) {
  const usd = amountMinor * currencyFactor(currency, amountMinor) * rate;
  if (!Number.isFinite(usd) || usd < 0) throw new Error("amount_not_a_price");
  return Math.round(usd);
}

const cents = value => Number(value || 0);
const paidCents = invoice => (invoice?.lines?.data || []).reduce((sum, line) => sum + toUsdMinor(cents(line.amount), line.currency || invoice.currency), 0);
const invoicePaidCents = invoice => Number(invoice?.amount_paid ?? invoice?.amount_due ?? 0);
const invoiceRefundedCents = invoice => Number(invoice?.amount_refunded ?? 0);
const eventRefundCents = event => event.data?.object?.amount_refunded || event.data?.object?.refunded ? cents(event.data?.object?.amount) : 0;
const refundCents = event => toUsdMinor(cents(event.data?.object?.amount), event.data?.object?.currency || "usd");
const amountCents = paymentIntent => Number(paymentIntent?.amount_received || paymentIntent?.amount || 0);

async function stripeKey(env) {
  // The Worker picks its key by environment, not by what it finds: the live
  // key exists only on production, the test key only on the preview.
  const raw = env.PAYMENT_SECRET_KEY ?? env.PAYMENT_TEST_SECRET_KEY ?? env.STRIPE_SECRET_KEY;
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!key) return null;
  const live = key.startsWith("sk_live_") || key.startsWith("rk_live_");
  return { key, mode: live ? "live" : "test" };
}

/** Stripe's own conversion for a price id at this account; the amount this Worker records, never an API-less guess. */
async function stripeUsdAmount(env, key, priceId, fallback) {
  try {
    const price = await stripeFetch(env, `v1/prices/${encodeURIComponent(priceId)}?expand[]=currency_options`, key);
    const chosen = price.currency_options?.usd || price.currency_options?.[String(price.currency || "").toLowerCase()];
    if (chosen?.unit_amount_decimal) return Number(chosen.unit_amount_decimal);
    const converted = price.currency_options?.usd?.unit_amount;
    if (Number.isFinite(converted)) return Number(converted);
  } catch { /* fall back to the recorded amount */ }
  return fallback;
}

async function stripeFetch(env, path, key) {
  const init = { method: "GET", headers: { Authorization: `Bearer ${key}` } };
  const out = env.STRIPE_FETCH ? await env.STRIPE_FETCH(`https://api.stripe.com/${path}`, init) : await fetch(`https://api.stripe.com/${path}`, init);
  const data = await out.json().catch(() => null);
  if (!out.ok || !data) throw new Error(`stripe_${out.status}_${path.split("?")[0]}`);
  return data;
}

async function stripePost(env, path, params, key) {
  const body = new URLSearchParams(params);
  const init = { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" }, body };
  const out = env.STRIPE_FETCH ? await env.STRIPE_FETCH(`https://api.stripe.com/${path}`, init) : await fetch(`https://api.stripe.com/${path}`, init);
  const data = await out.json().catch(() => null);
  if (!out.ok || !data) throw new Error(`stripe_${out.status}_${path.split("?")[0]}`);
  return data;
}

async function ensureTables(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_orders (
    checkout_session_id TEXT PRIMARY KEY,
    order_id TEXT,
    user_sub TEXT,
    user_email TEXT,
    project_id TEXT,
    tier TEXT,
    amount_usd INTEGER,
    currency TEXT,
    livemode INTEGER,
    status TEXT,
    created_at TEXT
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_order_events (
    event_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    effect TEXT NOT NULL,
    order_id TEXT,
    created_at TEXT NOT NULL
  )`).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS order_events_effect ON shipsite_order_events(effect)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_entitlements (
    user_sub TEXT NOT NULL,
    tier TEXT NOT NULL,
    active INTEGER NOT NULL,
    granted_at TEXT,
    source TEXT,
    PRIMARY KEY (user_sub, tier)
  )`).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS entitlements_user ON shipsite_entitlements(user_sub, active)`).run();
}

/**
 * Grant or revoke once. The unique index on (effect, event_id) decides it:
 * a retry of the same notification — however it arrives, webhook or relay —
 * finds the row, grants nothing and answers received. The order row and the
 * entitlement change commit with it, so a granted effect can never re-grant.
 */
async function applyEffect(env, db, effect, eventId, order, details) {
  const stamp = new Date().toISOString();
  const recorded = await db.prepare("INSERT INTO shipsite_order_events (event_id,kind,effect,order_id,created_at) VALUES (?,?,?,?,?)")
    .bind(eventId, details.kind, effect, order?.order_id ?? null, stamp).run().catch(error => {
      if (String(error?.message || error).includes("UNIQUE")) return { meta: { changes: 0 } };
      throw error;
    });
  if (Number(recorded?.meta?.changes ?? 0) !== 1) return { received: true, duplicate: true };
  if (details.status) {
    await db.prepare("UPDATE shipsite_orders SET status=? WHERE checkout_session_id=?")
      .bind(details.status, order.checkout_session_id).run();
  }
  if (details.grant) {
    await db.prepare(`INSERT INTO shipsite_entitlements (user_sub,tier,active,granted_at,source) VALUES (?,?,1,?,?)
      ON CONFLICT(user_sub,tier) DO UPDATE SET active=1,granted_at=excluded.granted_at,source=excluded.source`)
      .bind(order.user_sub, order.tier, stamp, `stripe:${eventId}`).run();
  } else if (details.revoke) {
    await db.prepare("UPDATE shipsite_entitlements SET active=0,source=? WHERE user_sub=? AND tier=?")
      .bind(`stripe:${eventId}`, order.user_sub, order.tier).run();
  }
  return { received: true };
}

/** The order's saved checkout and this project's tags on it; a project that does not match is not ours to grant. */
async function loadOrder(env, db, session) {
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  if (!projectId) throw new Error("project_id_missing");
  const meta = session.metadata || {};
  if (meta[PROJECT_META_KEY] !== projectId) throw new Error("project_mismatch");
  let row = await db.prepare("SELECT * FROM shipsite_orders WHERE checkout_session_id=?").bind(session.id).first();
  if (!row) {
    // A checkout this Worker never saved (another site's project, a deleted
    // row): the session's own tags decide it, never the last pending order.
    const created = session.created ? new Date(session.created * 1000).toISOString() : new Date().toISOString();
    row = {
      checkout_session_id: session.id,
      order_id: null,
      user_sub: session.client_reference_id || null,
      user_email: typeof session.customer_details?.email === "string" ? session.customer_details.email : null,
      project_id: meta[PROJECT_META_KEY] ?? null,
      tier: meta[TIER_META_KEY] ?? null,
      amount_usd: session.amount_total == null ? null : toUsdMinor(cents(session.amount_total), session.currency),
      currency: typeof session.currency === "string" ? session.currency.toUpperCase() : "USD",
      livemode: session.livemode ? 1 : 0,
      status: "created",
      created_at: created,
    };
    if (!row.user_sub || !row.tier) throw new Error("order_unverifiable");
    await db.prepare(`INSERT INTO shipsite_orders (checkout_session_id,order_id,user_sub,user_email,project_id,tier,amount_usd,currency,livemode,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(checkout_session_id) DO NOTHING`)
      .bind(row.checkout_session_id, row.order_id, row.user_sub, row.user_email, row.project_id, row.tier,
        row.amount_usd, row.currency, row.livemode, row.status, row.created_at).run();
  } else if (row.project_id !== projectId || row.tier !== meta[TIER_META_KEY]) {
    throw new Error("project_mismatch");
  }
  const livemode = session.livemode === true;
  if (row.livemode !== (livemode ? 1 : 0)) throw new Error("livemode_mismatch");
  return row;
}

function customerSub(session) {
  return session.client_reference_id
    || session.subscription_details?.metadata?.shipsite_user_sub
    || session.payment_intent_details?.metadata?.shipsite_user_sub
    || null;
}

function sessionCurrency(session) {
  return typeof session.currency === "string" && session.currency ? session.currency.toUpperCase() : "USD";
}

/**
 * Fulfill one already-verified Stripe event for this project.
 * Resolves {received:true} only after the database writes commit; a failure
 * throws, so the caller can answer 500 and Stripe retries it.
 */
export async function fulfillStripeEvent(event, env) {
  if (!event || typeof event !== "object" || typeof event.type !== "string" || typeof event.data?.object !== "object") throw new Error("event_invalid");
  if (!env?.DB) throw new Error("db_missing");
  const db = env.DB;
  await ensureTables(db);
  const stripe = await stripeKey(env);
  const key = stripe?.key ?? "";
  const mode = stripe?.mode ?? null;
  const type = event.type;
  const obj = event.data.object;
  const eventId = String(event.id);
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  if (!projectId) throw new Error("project_id_missing");

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    const session = obj;
    if (session.payment_status !== "paid") throw new Error("payment_not_paid");
    const order = await loadOrder(env, db, session);
    const userSub = customerSub(session) || order.user_sub;
    if (!userSub || !order.tier) throw new Error("order_unverifiable");
    const amount = order.amount_usd ?? 0;
    return applyEffect(env, db, `order:${order.checkout_session_id}:completed`, eventId, order, {
      kind: "purchase", status: "paid", grant: true,
      buyer: { sub: userSub, email: order.user_email || session.customer_details?.email || null },
      amount, currency: order.currency, livemode: Boolean(session.livemode),
    });
  }

  if (type === "checkout.session.async_payment_failed" || type === "checkout.session.expired") {
    const session = obj;
    const order = await loadOrder(env, db, session);
    return applyEffect(env, db, `order:${order.checkout_session_id}:${type.endsWith("failed") ? "failed" : "expired"}`, eventId, order, {
      kind: "checkout_abandoned", status: type.endsWith("failed") ? "failed" : "expired",
    });
  }

  if (type === "invoice.payment_succeeded") {
    const invoice = obj;
    if (!invoice.paid) throw new Error("invoice_not_paid");
    if (!invoice.subscription) return { received: true };
    const sub = await stripeFetch(env, `v1/subscriptions/${encodeURIComponent(invoice.subscription)}?expand[]=items.data.price`, key);
    const price = sub.items?.data?.[0]?.price || {};
    const tier = price.metadata?.[TIER_META_KEY] ?? sub.metadata?.[TIER_META_KEY] ?? null;
    const project = price.metadata?.[PROJECT_META_KEY] ?? sub.metadata?.[PROJECT_META_KEY] ?? null;
    if (project !== projectId) throw new Error("project_mismatch");
    if (!tier || !sub.metadata?.shipsite_user_sub) throw new Error("order_unverifiable");
    const livemode = price.livemode === true || sub.livemode === true;
    if (mode && (mode === "live") !== livemode) throw new Error("livemode_mismatch");
    const amount = await stripeUsdAmount(env, key, price.id, paidCents(invoice));
    const userSub = sub.metadata.shipsite_user_sub;
    const order = {
      checkout_session_id: invoice.id, order_id: invoice.id, user_sub: userSub,
      user_email: typeof invoice.customer_email === "string" ? invoice.customer_email : null,
      project_id: projectId, tier, amount_usd: amount, currency: "USD",
      livemode: livemode ? 1 : 0, status: "paid", created_at: new Date().toISOString(),
    };
    await db.prepare(`INSERT INTO shipsite_orders (checkout_session_id,order_id,user_sub,user_email,project_id,tier,amount_usd,currency,livemode,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(checkout_session_id) DO NOTHING`)
      .bind(order.checkout_session_id, order.order_id, order.user_sub, order.user_email, order.project_id, order.tier,
        order.amount_usd, order.currency, order.livemode, order.status, order.created_at).run();
    const first = Number(sub.start_date || 0) * 1000 > Date.now() - 60_000 || invoice.billing_reason === "subscription_create";
    const effect = `subscription:${invoice.subscription}:renewed`;
    const applied = await applyEffect(env, db, effect, eventId, order, {
      kind: "renewal", status: "paid", grant: true,
      buyer: { sub: userSub, email: order.user_email },
      amount, currency: "USD", livemode, first,
    });
    if (first && !applied.duplicate) {
      // The first-period price of an intro offer is credited so the buyer's
      // second invoice equals the plan's regular price.
      const credit = Math.max(0, Math.round(invoicePaidCents(invoice)) - Math.round(amount));
      if (credit > 0) await stripePost(env, "v1/credit_notes", {
        invoice: invoice.id, amount: credit, currency: "USD",
        reason: "duplicate", metadata: { shipsite_project_id: projectId, order_id: invoice.id, shipsite_tier_id: tier, kind: "intro_offer_credit" },
      }, key);
    }
    return applied;
  }

  if (type === "invoice.payment_failed") {
    const invoice = obj;
    if (!invoice.subscription) return { received: true };
    const sub = await stripeFetch(env, `v1/subscriptions/${encodeURIComponent(invoice.subscription)}?expand[]=items.data.price`, key);
    const price = sub.items?.data?.[0]?.price || {};
    const tier = price.metadata?.[TIER_META_KEY] ?? sub.metadata?.[TIER_META_KEY] ?? null;
    const project = price.metadata?.[PROJECT_META_KEY] ?? sub.metadata?.[PROJECT_META_KEY] ?? null;
    if (project !== projectId) throw new Error("project_mismatch");
    if (!tier || !sub.metadata?.shipsite_user_sub) throw new Error("order_unverifiable");
    const userSub = sub.metadata.shipsite_user_sub;
    const order = {
      checkout_session_id: invoice.id, order_id: invoice.id, user_sub: userSub,
      user_email: typeof invoice.customer_email === "string" ? invoice.customer_email : null,
      project_id: projectId, tier, amount_usd: invoicePaidCents(invoice), currency: "USD",
      livemode: price.livemode === true || sub.livemode === true ? 1 : 0,
      status: "open", created_at: new Date().toISOString(),
    };
    await db.prepare(`INSERT INTO shipsite_orders (checkout_session_id,order_id,user_sub,user_email,project_id,tier,amount_usd,currency,livemode,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(checkout_session_id) DO NOTHING`)
      .bind(order.checkout_session_id, order.order_id, order.user_sub, order.user_email, order.project_id, order.tier,
        order.amount_usd, order.currency, order.livemode, order.status, order.created_at).run();
    return applyEffect(env, db, `subscription:${invoice.subscription}:payment-failed`, eventId, order, {
      kind: "payment_failed", status: "open",
    });
  }

  if (type === "customer.subscription.deleted") {
    const sub = obj;
    const tier = sub.items?.data?.[0]?.price?.metadata?.[TIER_META_KEY] ?? sub.metadata?.[TIER_META_KEY] ?? null;
    const project = sub.items?.data?.[0]?.price?.metadata?.[PROJECT_META_KEY] ?? sub.metadata?.[PROJECT_META_KEY] ?? null;
    if (project !== projectId) throw new Error("project_mismatch");
    if (!tier || !sub.metadata?.shipsite_user_sub) throw new Error("order_unverifiable");
    const userSub = sub.metadata.shipsite_user_sub;
    const order = {
      checkout_session_id: sub.id, order_id: sub.id, user_sub: userSub,
      user_email: typeof sub.customer_email === "string" ? sub.customer_email : null,
      project_id: projectId, tier, amount_usd: 0, currency: "USD",
      livemode: sub.livemode === true ? 1 : 0, status: "canceled", created_at: new Date().toISOString(),
    };
    await db.prepare(`INSERT INTO shipsite_orders (checkout_session_id,order_id,user_sub,user_email,project_id,tier,amount_usd,currency,livemode,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(checkout_session_id) DO NOTHING`)
      .bind(order.checkout_session_id, order.order_id, order.user_sub, order.user_email, order.project_id, order.tier,
        order.amount_usd, order.currency, order.livemode, order.status, order.created_at).run();
    return applyEffect(env, db, `subscription:${sub.id}:canceled`, eventId, order, {
      kind: "canceled", status: "canceled", revoke: true,
    });
  }

  if (type === "charge.refunded" || type === "charge.refund.updated") {
    const charge = obj;
    if (!charge.refunded && type === "charge.refunded") return { received: true };
    const refundId = typeof charge.refunds?.data?.[0]?.id === "string" ? charge.refunds.data[0].id : charge.latest_refund;
    if (!refundId) return { received: true };
    // The refund's own identity, never the event's: Stripe retries a notification.
    const effect = `refund:${refundId}`;
    const session = typeof charge.metadata?.checkout_session_id === "string" ? charge.metadata.checkout_session_id : null;
    let order = session ? await db.prepare("SELECT * FROM shipsite_orders WHERE checkout_session_id=?").bind(session).first() : null;
    const amount = eventRefundCents(event) || refundCents(event);
    if (!order) {
      const userSub = charge.metadata?.shipsite_user_sub || null;
      if (!userSub) return { received: true };
      order = {
        checkout_session_id: session || charge.id, order_id: session || charge.id, user_sub: userSub,
        user_email: null, project_id: projectId, tier: charge.metadata?.[TIER_META_KEY] ?? null,
        amount_usd: amount, currency: String(charge.currency || "usd").toUpperCase(),
        livemode: charge.livemode === true ? 1 : 0, status: "refunded", created_at: new Date().toISOString(),
      };
      await db.prepare(`INSERT INTO shipsite_orders (checkout_session_id,order_id,user_sub,user_email,project_id,tier,amount_usd,currency,livemode,status,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(checkout_session_id) DO NOTHING`)
        .bind(order.checkout_session_id, order.order_id, order.user_sub, order.user_email, order.project_id, order.tier,
          order.amount_usd, order.currency, order.livemode, order.status, order.created_at).run();
    } else if (order.project_id !== projectId) {
      throw new Error("project_mismatch");
    }
    const livemode = charge.livemode === true;
    if (order.livemode !== (livemode ? 1 : 0)) throw new Error("livemode_mismatch");
    return applyEffect(env, db, effect, eventId, order, {
      kind: "refund", status: "refunded", revoke: true,
      buyer: { sub: order.user_sub, email: order.user_email },
      amount, currency: order.currency, livemode,
    });
  }

  // A notification this site does not act on is acknowledged without side effects.
  return { received: true };
}

/** GET /api/pay/status: what this Worker would need to start a checkout. */
export async function payStatus(env) {
  const stripe = await stripeKey(env);
  const key = stripe?.key ?? "";
  const mode = stripe?.mode ?? null;
  if (!env?.DB) return { provider: "stripe", mode: mode || "unset", keysBound: false, checkoutReady: false, project: String(env?.SHIPSITE_PROJECT_ID || ""), products: {} };
  let products = {};
  try {
    const rows = await env.DB.prepare("SELECT tier,price_id FROM shipsite_checkout_prices").all();
    products = Object.fromEntries((rows?.results || []).map(row => [row.tier, row.price_id]));
  } catch { products = {}; }
  if (!key) return { provider: "stripe", mode: "setup", keysBound: false, checkoutReady: false, project: String(env.SHIPSITE_PROJECT_ID || ""), products };
  // Ready only with a real key in test or live mode AND at least one price row:
  // otherwise the checkout cannot start and the page shows coming soon.
  const checkoutReady = Boolean(mode) && mode !== "setup" && Object.keys(products).length > 0;
  return { provider: "stripe", mode, keysBound: true, checkoutReady, project: String(env.SHIPSITE_PROJECT_ID || ""), products };
}

const CHECKOUT_TIERS = new Set(["studio", "studio-annual", "pack-10", "pack-25", "pack-60"]);
const SUBSCRIPTION_TIERS = new Set(["studio", "studio-annual"]);

async function checkoutPriceId(db, tier, livemode) {
  try {
    const row = await db.prepare("SELECT price_id FROM shipsite_checkout_prices WHERE tier=? AND livemode=? LIMIT 1").bind(tier, livemode ? 1 : 0).first();
    return row?.price_id ? String(row.price_id) : null;
  } catch { return null; }
}

/**
 * GET /api/pay/checkout?plan=<tier>: create a Stripe Checkout Session for the
 * tier's contract price and hand back its hosted checkout URL. The caller
 * answers a browser navigation with the redirect and everything else with
 * JSON; on any failure the browser lands on /pricing/?checkout=unavailable,
 * never a 404.
 */
/**
 * The studio intro offer from the approved pricing contract: $2 for the first
 * month instead of $6.99, first-time customers only, never granted again to a
 * buyer who has already paid. Realized the platform's own way as a Stripe
 * coupon ($4.99 off, duration=once → a $2.00 first month) applied to the first invoice, and
 * only when this customer has no paid order yet in shipsite_orders.
 */
async function customerHasPaidBefore(db, userSub) {
  try {
    const row = await db.prepare(`SELECT 1 AS x FROM shipsite_orders WHERE user_sub = ? AND status = 'paid' LIMIT 1`).bind(userSub).first();
    return row?.x === 1;
  } catch { return false; }
}

async function ensureIntroCoupon(env, stripe, projectId) {
  const db = env.DB;
  try { await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_intro_coupons (tier TEXT NOT NULL, livemode INTEGER NOT NULL, coupon_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (tier, livemode))`).run(); } catch { /* cache miss then */ }
  const cached = await db.prepare(`SELECT coupon_id FROM shipsite_intro_coupons WHERE tier = 'studio' AND livemode = ?`).bind(stripe.mode === "live" ? 1 : 0).first().catch(() => null);
  if (cached?.coupon_id) return String(cached.coupon_id);
  // Look before creating: a coupon from an earlier run with this project's
  // tags is the one (payments rules).
  const list = await stripeFetch(env, "v1/coupons?limit=100", stripe.key).catch(() => null);
  const found = (list?.data || []).find(c => c.metadata?.[PROJECT_META_KEY] === projectId && c.metadata?.shipsite_intro_tier === "studio");
  let couponId = found?.id || null;
  if (!couponId) {
    const made = await stripePost(env, "v1/coupons", {
      name: "Studio first month $2 intro",
      amount_off: "499",
      currency: "usd",
      duration: "once",
      "metadata[shipsite_project_id]": projectId,
      "metadata[shipsite_intro_tier]": "studio",
    }, stripe.key).catch(() => null);
    if (!made?.id) return null;
    couponId = String(made.id);
  }
  try {
    await db.prepare(`INSERT INTO shipsite_intro_coupons (tier, livemode, coupon_id, created_at) VALUES ('studio', ?, ?, ?) ON CONFLICT(tier, livemode) DO NOTHING`)
      .bind(stripe.mode === "live" ? 1 : 0, couponId, new Date().toISOString()).run();
  } catch { /* the session still charges correctly without the cache row */ }
  return couponId;
}

export async function startCheckout(env, request, user, origin) {
  const tier = new URL(request.url).searchParams.get("plan") || "";
  if (!CHECKOUT_TIERS.has(tier)) return { fail: "unknown_plan" };
  const stripe = await stripeKey(env);
  const priceId = env?.DB && stripe?.key ? await checkoutPriceId(env.DB, tier, stripe.mode === "live") : null;
  if (!stripe?.key) return { fail: "checkout_unavailable" };
  if (!priceId) return { fail: "checkout_unavailable" };
  if (!user) return { fail: "sign_in_required" };
  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  const subscription = SUBSCRIPTION_TIERS.has(tier);
  // Intro offer: studio's first month at $2, first-time customers only.
  let introCoupon = null;
  if (tier === "studio" && env.DB) {
    const paidBefore = await customerHasPaidBefore(env.DB, user.userSub);
    if (!paidBefore) introCoupon = await ensureIntroCoupon(env, stripe, projectId);
  }
  const params = new URLSearchParams({
    mode: subscription ? "subscription" : "payment",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    client_reference_id: user.userSub,
    success_url: origin + "/pricing/?checkout=success",
    cancel_url: origin + "/pricing/?checkout=cancelled",
    "metadata[shipsite_project_id]": projectId,
    "metadata[shipsite_tier_id]": tier,
    "metadata[shipsite_user_sub]": user.userSub,
  });
  if (subscription) {
    for (const [k, v] of [["shipsite_project_id", projectId], ["shipsite_tier_id", tier], ["shipsite_user_sub", user.userSub]]) {
      params.set(`subscription_data[metadata][${k}]`, v);
    }
  }
  if (introCoupon) params.set("discounts[0][coupon]", introCoupon);
  const init = {
    method: "POST",
    headers: { Authorization: `Bearer ${stripe.key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  };
  const out = env.STRIPE_FETCH ? await env.STRIPE_FETCH("https://api.stripe.com/v1/checkout/sessions", init) : await fetch("https://api.stripe.com/v1/checkout/sessions", init);
  const session = await out.json().catch(() => null);
  if (!out.ok || !session?.url || !session?.id) throw new Error(`stripe_${out.status}_checkout_session`);
  // Persist the opaque order before the redirect, bound to the buyer, project,
  // tier and the session Stripe created (owner-accounts.md §Payments).
  try {
    await env.DB.prepare(`INSERT INTO shipsite_orders (checkout_session_id,order_id,user_sub,user_email,project_id,tier,amount_usd,currency,livemode,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(checkout_session_id) DO NOTHING`)
      .bind(String(session.id), String(session.id), user.userSub, user.email || null, projectId, tier,
        Number.isFinite(session.amount_total) ? Number(session.amount_total) / 100 : null,
        String(session.currency || "usd").toLowerCase(), session.livemode === true ? 1 : 0, "pending", new Date().toISOString())
      .run();
  } catch { /* an order insert failure must not block the redirect to Stripe */ }
  return { url: String(session.url), sessionId: String(session.id) };
}
