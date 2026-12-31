import { Section, inline } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";
import PricingPlanColumns, { type PricingOption } from "./PricingPlanColumns";
import BillingFaq from "./BillingFaq";

const studioFeatures = [
  "Turn your pet photo into true Cloud AI gallery-quality oil, painted, watercolor, ink, and soft-pastel portraits rendered fast without waiting on your device",
  "Download crisp print-ready keepsakes for gifting or selling, process multiple pets in one batch, and save favorite portraits across devices",
  "Includes 20 Cloud AI portrait generations per month, 200 local exports per month, 4K PNG up to 3600x4500, up to 10 photos per batch, commercial gift and print license, and 30-day saved portrait gallery",
];

const freeOption: PricingOption = {
  id: "free",
  name: "Free",
  tagline: "Private, on-device editing with no account",
  generations: "10 local exports / month",
  price: "$0",
  rowPrice: "$0",
  priceSuffix: "",
  unitPrice: "$0.00 / export",
  action: "Choose a pet photo",
  features: [
    "Full on-device pet portrait editor with no sign-in and no photo upload",
    "Crop, focus and background controls, plus on-device foreground segmentation with manual fallback",
    "3 original local styles (Classic Painted, Ink, Soft Pastel), pet name and tasteful frame",
    "Before and after comparison and 10 watermark-free 2400x2400 or 2400x3000 PNG exports per month for personal use (local effects, not Cloud AI generation)",
  ],
};

const studioOptions: PricingOption[] = [
  {
    id: "studio",
    name: "Studio monthly",
    tagline: "Cloud AI portraits with monthly billing",
    generations: "20 Cloud AI generations / month",
    price: "$2",
    rowPrice: "$2 first month, then $6.99 / month",
    regularPrice: "$6.99",
    priceSuffix: " / month",
    unitPrice: "$0.10 first month; then $0.35 / generation",
    terms: "$2 intro for new customers; then $6.99 monthly",
    action: "Get Studio",
    features: studioFeatures,
  },
  {
    id: "studio-annual",
    name: "Studio annual",
    tagline: "Cloud AI portraits with annual billing",
    generations: "20 Cloud AI generations / month",
    price: "$69",
    rowPrice: "$69 / year",
    priceSuffix: " / year",
    unitPrice: "$0.29 / generation",
    terms: "Everything in Studio, billed once a year — two months free",
    action: "Get Studio yearly",
    features: studioFeatures,
  },
];

const packOptions: PricingOption[] = [
  {
    id: "pack-10",
    name: "10 Cloud AI Credits",
    tagline: "A one-time pack for a portrait or gift",
    generations: "10 Cloud AI Credits",
    price: "$6.49",
    rowPrice: "$6.49 one-time",
    priceSuffix: " one-time",
    unitPrice: "$0.65 / generation",
    action: "Buy 10 credits",
    features: ["Honor a beloved pet or make a meaningful gift with true Cloud AI gallery-quality art right away, no monthly subscription needed"],
  },
  {
    id: "pack-25",
    name: "25 Cloud AI Credits",
    tagline: "A one-time pack for several pets and gifts",
    generations: "25 Cloud AI Credits",
    price: "$14.99",
    rowPrice: "$14.99 one-time",
    priceSuffix: " one-time",
    unitPrice: "$0.60 / generation",
    action: "Buy 25 credits",
    features: ["Bring every family pet and heartfelt gift idea to life in true Cloud AI gallery quality whenever you need them"],
  },
  {
    id: "pack-60",
    name: "60 Cloud AI Credits",
    tagline: "The largest one-time pack for a collection",
    generations: "60 Cloud AI Credits",
    price: "$33.99",
    rowPrice: "$33.99 one-time",
    priceSuffix: " one-time",
    unitPrice: "$0.57 / generation",
    action: "Buy 60 credits",
    features: ["Create a whole collection of treasured gallery-quality pet portraits across many pets and gift designs without monthly billing"],
  },
];

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main-content">
        <Section id="plans" title={content.h1 || "Pricing"} lead={content.heroText} level={1}>
          <div data-shipsite-paywall="" data-shipsite-moment="plans" data-shipsite-offer="plans-grid">
            <PricingPlanColumns free={freeOption} studio={studioOptions} packs={packOptions} />
          </div>
        </Section>
        <Section id="billing-help" title="Managing your plan" level={2}>
          <p>
            Judge the paid plans on a result you made yourself first:{" "}
            <a href="/#plan-value">reproduce the worked example</a> on the home page — load the dog sample, choose Classic painted, and export at 2400 × 2400 px — and compare the exported PNG with your original before paying.
          </p>
          <p>
            {inline("Buying takes three steps: press a plan's button above, sign in with Google if you are not signed in yet (a paid plan is tied to your account), and pay on Stripe's checkout page; the plan or credits are added to your account once Stripe confirms the payment. Credit packs never expire, and unused credits stay on your account.")}
          </p>
          <BillingFaq />
        </Section>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
