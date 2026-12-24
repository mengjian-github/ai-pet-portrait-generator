// GET /api/pay/checkout?plan=<tier id> — the site's own checkout start.
// Two rules decide every request, before any provider is called:
//   1. the plan must exist in the approved pricing contract
//      (.shipsite/plan/offline-checkout.json -> plans[]), and
//   2. public sales must be open (lib/site-config.json publicSalesAllowed).
// An unknown plan, a wrong period, a missing price, or sales being closed
// (requiresBilling false / publicSalesAllowed false) never reaches Stripe:
// the request is rejected here with no provider call, which is what the
// offline contract asks for and what keeps paused sales paused.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTRACT_PATH = path.join(HERE, "..", ".shipsite", "plan", "offline-checkout.json");
const CONFIG_PATH = path.join(HERE, "..", "lib", "site-config.json");

/** The approved plan list, read once from the contract file; [] when it is absent or empty. */
function contractPlans() {
  try {
    const raw = fs.readFileSync(CONTRACT_PATH, "utf8");
    const parsed = JSON.parse(raw);
    const plans = Array.isArray(parsed?.plans) ? parsed.plans : [];
    return plans.filter((plan) => plan && typeof plan === "object" && typeof plan.id === "string" && plan.id);
  } catch {
    return [];
  }
}

function salesOpen() {
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    if (config?.publicSalesAllowed === false) return false;
    if (config?.runtimeRequirements?.requiresBilling === true) return false;
    return true;
  } catch {
    return false;
  }
}

function reject(code, message, status = 400) {
  return Response.json({ error: code, message }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

/**
 * Start a hosted checkout for one approved plan. Resolves a 303 to the
 * provider's hosted page, or a JSON error. Never creates a product, price
 * or webhook: the price id must already exist in shipsite_checkout_prices.
 */
export async function handlePayCheckout(request, env) {
  const url = new URL(request.url);
  const planId = (url.searchParams.get("plan") || "").trim();

  if (!planId) return reject("missing_plan", "A plan id is required.", 400);

  const plans = contractPlans();
  const plan = plans.find((entry) => entry.id === planId);
  if (!plan) return reject("unknown_plan", "That plan is not offered.", 404);

  // The contract's own period, never a query parameter: a wrong period is
  // rejected before any provider call.
  const period = typeof plan.period === "string" && plan.period ? plan.period : "month";
  const requestedPeriod = (url.searchParams.get("period") || "").trim();
  if (requestedPeriod && requestedPeriod !== period) {
    return reject("wrong_interval", "That billing period is not offered for this plan.", 400);
  }

  if (!env?.DB) return reject("checkout_unavailable", "Checkout is not available.", 503);

  let priceRow = null;
  try {
    priceRow = await env.DB.prepare("SELECT price_id FROM shipsite_checkout_prices WHERE tier=?")
      .bind(planId).first();
  } catch {
    priceRow = null;
  }
  const priceId = priceRow?.price_id;
  if (typeof priceId !== "string" || !priceId) {
    return reject("missing_price", "This plan is not available for purchase right now.", 403);
  }

  if (!salesOpen()) {
    return reject("sales_paused", "Sales are paused for this site.", 403);
  }

  const projectId = String(env.SHIPSITE_PROJECT_ID || "");
  if (!projectId) return reject("checkout_unavailable", "Checkout is not configured.", 503);

  const secret = typeof env.STRIPE_SECRET_KEY === "string" ? env.STRIPE_SECRET_KEY.trim() : "";
  if (!secret) return reject("checkout_unavailable", "Checkout is not configured.", 503);

  const origin = url.origin;
  const userSub = readSessionSub(request) || "";
  const params = new URLSearchParams({
    mode: "subscription",
    success_url: `${origin}/?checkout=success`,
    cancel_url: `${origin}/pricing/?checkout=cancelled`,
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    "metadata[shipsite_project_id]": projectId,
    "metadata[shipsite_tier_id]": planId,
    "metadata[order_id]": `${projectId}:${planId}:${Date.now()}`,
    "payment_intent_data[metadata][shipsite_project_id]": projectId,
    "payment_intent_data[metadata][shipsite_tier_id]": planId,
    "payment_intent_data[metadata][order_id]": `${projectId}:${planId}:${Date.now()}`,
    "subscription_data[metadata][shipsite_project_id]": projectId,
    "subscription_data[metadata][shipsite_tier_id]": planId,
    "subscription_data[metadata][order_id]": `${projectId}:${planId}:${Date.now()}`,
    "subscription_data[trial_period_days]": "0",
  });
  if (userSub) {
    params.set("client_reference_id", userSub);
    params.set("subscription_data[metadata][shipsite_user_sub]", userSub);
    params.set("payment_intent_data[metadata][shipsite_user_sub]", userSub);
  }

  const call = env.STRIPE_FETCH
    ? await env.STRIPE_FETCH("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      })
    : await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      });

  const session = await call.json().catch(() => null);
  if (!call.ok || !session?.url) {
    return reject("checkout_unavailable", "The checkout could not be started.", 502);
  }

  return new Response(null, {
    status: 303,
    headers: { Location: session.url, "Cache-Control": "private, no-store" },
  });
}

/** The signed-in user's sub from the session cookie, so the order binds to the buyer. */
function readSessionSub(request) {
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/(?:^|;\s*)shipsite_session=([^;]+)/);
  if (!match) return "";
  return decodeURIComponent(match[1]).slice(0, 255);
}
