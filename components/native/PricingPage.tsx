import { Plans, PlanCard, Section, inline } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";
import CheckoutLink from "./PricingCheckoutLink";
import BillingFaq from "./BillingFaq";

// The pricing contract (.shipsite/plan/pricing.md) fixes the tiers, prices,
// intro offer and entitlements; this page only lays them out. Paid tiers
// check out through the Worker's /api/pay/checkout with their contract tier
// id; the free tier has no checkout ("checkout": "disabled") and its action
// returns to the editor.

const studioFeatures = [
  "Turn your pet photo into true Cloud AI gallery-quality oil, painted, watercolor, ink, and soft-pastel portraits rendered fast without waiting on your device",
  "Download crisp print-ready keepsakes for gifting or selling, process multiple pets in one batch, and save favorite portraits across devices",
  "Includes 20 Cloud AI portrait generations per month, 200 local exports per month, 4K PNG up to 3600x4500, up to 10 photos per batch, commercial gift and print license, and 30-day saved portrait gallery",
];

const packFeatures: Record<string, string[]> = {
  "pack-10": [
    "Honor a beloved pet or make a meaningful gift with true Cloud AI gallery-quality art right away, no monthly subscription needed",
    "Save crisp print-ready portraits and freely print or sell your finished artwork",
    "Includes 10 Cloud AI portrait credits that never expire, valid for 4K PNG export up to 3600x4500 and commercial use",
  ],
  "pack-25": [
    "Bring every family pet and heartfelt gift idea to life in true Cloud AI gallery quality whenever you need them",
    "Keep and print crisp keepsakes for friends, family, or customers without ever losing your unused credits",
    "Includes 25 Cloud AI portrait credits that never expire, valid for 4K PNG export up to 3600x4500 and commercial use",
  ],
  "pack-60": [
    "Create a whole collection of treasured gallery-quality pet portraits across many pets and gift designs without monthly billing",
    "Save crisp print-ready artwork with full freedom to print and sell every portrait you create",
    "Includes 60 Cloud AI portrait credits that never expire, valid for 4K PNG export up to 3600x4500 and commercial use",
  ],
};

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main-content">
        {/* The plans section's title is this page's single h1 (Section renders
            its title at level 2 by default). */}
        <Section id="plans" title={content.h1 || "Pricing"} lead={content.heroText} level={1}>
          {/* Funnel marks: paywall_shown for the plans grid (moment/position
              so no paid offer is unlabelled); each paid card's own CTA carries
              its tier id via CheckoutLink. */}
          <div data-shipsite-paywall="" data-shipsite-moment="plans" data-shipsite-offer="plans-grid">
          <Plans periods={{ month: "Monthly", year: "Yearly" }} defaultPeriod="month">
            <PlanCard
              name="Free"
              price="$0"
              features={[
                "Full on-device pet portrait editor with no sign-in and no photo upload",
                "Crop, focus and background controls, plus on-device foreground segmentation with manual fallback",
                "3 original local styles (Classic Painted, Ink, Soft Pastel), pet name and tasteful frame",
                "Before and after comparison and 10 watermark-free 2400x2400 or 2400x3000 PNG exports per month for personal use (local effects, not Cloud AI generation)",
              ]}
              action={<a href="/#editor">Start free</a>}
            />
            <PlanCard
              name="Studio"
              price="$6.99"
              period="/ month"
              terms="$2 for your first month for new customers, then $6.99/mo"
              features={studioFeatures}
              action={<CheckoutLink plan="studio">Get Studio</CheckoutLink>}
              featured
              billing="month"
            />
            <PlanCard
              name="Studio"
              price="$69"
              period="/ year"
              terms="Everything in Studio, billed once a year — two months free"
              features={studioFeatures}
              action={<CheckoutLink plan="studio-annual">Get Studio yearly</CheckoutLink>}
              billing="year"
            />
            <PlanCard
              name="10 Cloud AI Credits"
              price="$6.49"
              period="one-time"
              features={packFeatures["pack-10"]}
              action={<CheckoutLink plan="pack-10">Buy 10 credits</CheckoutLink>}
            />
            <PlanCard
              name="25 Cloud AI Credits"
              price="$14.99"
              period="one-time"
              features={packFeatures["pack-25"]}
              action={<CheckoutLink plan="pack-25">Buy 25 credits</CheckoutLink>}
            />
            <PlanCard
              name="60 Cloud AI Credits"
              price="$33.99"
              period="one-time"
              features={packFeatures["pack-60"]}
              action={<CheckoutLink plan="pack-60">Buy 60 credits</CheckoutLink>}
            />
          </Plans>
          </div>
        </Section>
        <Section id="billing-help" title="Managing your plan" level={2}>
          <p>
            Judge the paid plans on a result you made yourself first:{" "}
            <a href="/#plan-value">reproduce the worked example</a> on the home page — load the dog sample, choose Classic painted, and export at 2400 × 2400 px — and compare the exported PNG with your original before paying.
          </p>
          <p>
            {inline(
              "Signed in? Manage or cancel your subscription any time from the Billing link in the header, or at /api/pay/portal. Credit packs never expire, and unused credits stay on your account."
            )}
          </p>
          <BillingFaq />
        </Section>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
