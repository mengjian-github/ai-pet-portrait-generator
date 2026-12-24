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
  const key = typeof env.STRIPE_SECRET_KEY === "string" ? env.STRIPE_SECRET_KEY.trim() : "";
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
      kind: "refund", status: "refunded",
      buyer: { sub: order.user_sub, email: order.user_email },
      amount, currency: order.currency, livemode,
    });
  }

  // A notification this site does not act on is acknowledged without side effects.
  return { received: true };
}

const timingSafeEqualHex = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/**
 * POST /api/pay/webhook: verifies the Stripe signature with this endpoint's
 * signing secret (STRIPE_WEBHOOK_SECRET) and hands the ALREADY VERIFIED event
 * to the shared fulfillStripeEvent — the same single grant path
 * handleShipsiteRelay's forwarded events take, deduped inside it by Stripe
 * event id and order/business effect (owner-accounts.md §Payments).
 */
export async function payWebhook(request, env) {
  const secret = typeof env.STRIPE_WEBHOOK_SECRET === "string" ? env.STRIPE_WEBHOOK_SECRET.trim() : "";
  if (!secret) return Response.json({ error: "webhook_secret_missing" }, { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("Stripe-Signature") || "";
  const parts = {};
  for (const piece of signature.split(",")) {
    const [k, v] = piece.split("=");
    if (k && v) parts[k.trim()] = v.trim();
  }
  const timestamp = parts.t;
  const delivered = parts.v1;
  if (!timestamp || !/^\d+$/.test(timestamp) || !delivered) {
    return Response.json({ error: "invalid_signature" }, { status: 400 });
  }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${raw}`));
  const expected = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("");
  if (!timingSafeEqualHex(expected, delivered.toLowerCase())) {
    return Response.json({ error: "invalid_signature" }, { status: 400 });
  }
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    return Response.json({ error: "stale_signature" }, { status: 400 });
  }
  let event;
  try { event = JSON.parse(raw); } catch { return Response.json({ error: "event_invalid" }, { status: 400 }); }
  try {
    const result = await fulfillStripeEvent(event, env);
    // {received:true} only after the database writes inside fulfillStripeEvent
    // commit; a failure above throws and answers 500 so Stripe retries it.
    return Response.json(result ?? { received: true });
  } catch (error) {
    console.error("pay/webhook fulfillment failed:", String(error?.message || error));
    return Response.json({ error: "fulfillment_failed" }, { status: 500 });
  }
}

/**
 * GET /api/pay/checkout?plan=<tier>[&period=…]: the controlled checkout entry.
 * This site's sales are closed (pricing contract: no tiers, publicSalesAllowed
 * false), so the entry validates the request and answers JSON — it NEVER
 * starts a provider checkout session and makes no network call while sales are
 * closed. When the owner later opens sales, the mapping from an approved tier
 * and period to this project's own price id is looked up here before anything
 * is charged.
 */
export async function payCheckout(request, env) {
  const url = new URL(request.url);
  const plan = (url.searchParams.get("plan") || url.searchParams.get("product") || "").trim();
  const period = (url.searchParams.get("period") || url.searchParams.get("interval") || "").trim();
  if (!/^[a-z0-9_-]{1,40}$/i.test(plan)) return Response.json({ error: "unknown_plan" }, { status: 404 });
  if (!env?.DB) return Response.json({ error: "sales_unavailable" }, { status: 503 });
  const stripe = await stripeKey(env);
  let rows = [];
  try {
    rows = (await env.DB.prepare("SELECT * FROM shipsite_checkout_prices").all())?.results || [];
  } catch { /* table not created yet: nothing is priced */ }
  if (!rows.length || !stripe?.key) return Response.json({ error: "sales_paused" }, { status: 403 });
  const row = rows.find(r => (r.tier || r.plan) === plan);
  if (!row) return Response.json({ error: "unknown_plan" }, { status: 404 });
  if (!row.price_id) return Response.json({ error: "missing_price" }, { status: 409 });
  if (period && row.period && period !== row.period) return Response.json({ error: "wrong_interval" }, { status: 409 });
  // A priced plan and live keys still cannot be bought while this site's sales
  // stay closed; the answer is a rejection, not a hosted checkout session.
  return Response.json({ error: "sales_paused" }, { status: 403 });
}

/** GET /api/pay/status: what this Worker would need to start a checkout. */
export async function payStatus(env) {
  const stripe = await stripeKey(env);
  const key = stripe?.key ?? "";
  const mode = stripe?.mode ?? null;
  if (!env?.DB) return { provider: "stripe", mode: mode || "unset", keysBound: false, project: String(env?.SHIPSITE_PROJECT_ID || ""), products: {} };
  let products = {};
  try {
    const rows = await env.DB.prepare("SELECT tier,price_id FROM shipsite_checkout_prices").all();
    products = Object.fromEntries((rows?.results || []).map(row => [row.tier, row.price_id]));
  } catch { products = {}; }
  if (!key) return { provider: "stripe", mode: "setup", keysBound: false, project: String(env.SHIPSITE_PROJECT_ID || ""), products };
  return { provider: "stripe", mode, keysBound: true, project: String(env.SHIPSITE_PROJECT_ID || ""), products };
}
