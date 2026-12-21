import { inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

type Tier = {
  id: string;
  name: string;
  monthly: string;
  annual: string;
  annualTotal: string;
  note: string;
  cta: { label: string; href: string };
  highlights: readonly string[];
  checkout?: string;
  offer?: string;
  recommended?: boolean;
};

const TIERS: Tier[] = [
  {
    id: "free",
    name: "Free",
    monthly: "$0",
    annual: "$0",
    annualTotal: "$0",
    note: "No card needed",
    cta: { label: "Try the editor", href: "/#pet-portrait-editor" },
    highlights: [
      "Local portrait rendering on the photo you choose",
      "Before/after comparison on screen",
      "PNG export at 1024px and 1400px, PDF export",
      "One saved portrait on a free account",
    ],
  },
  {
    id: "keepsake",
    name: "Keepsake Pass",
    monthly: "$9",
    annual: "$9",
    annualTotal: "$9 once",
    note: "One payment, never renews",
    cta: { label: "Buy the Keepsake Pass", href: "/api/pay/checkout?plan=keepsake-pass" },
    checkout: "keepsake-pass",
    offer: "keepsake-pass-first",
    highlights: [
      "30 days of gallery exports without the watermark line",
      "2400px and 3000px exports, plus 300 DPI PDF",
      "One saved portrait for the life of the pass",
      "No recurring charge to cancel",
    ],
  },
  {
    id: "studio",
    name: "Portrait Pro",
    monthly: "$19",
    annual: "$190",
    annualTotal: "$190 billed yearly",
    note: "Save $38 a year",
    cta: { label: "Start Portrait Pro", href: "/api/pay/checkout?plan=portrait-pro" },
    checkout: "portrait-pro",
    offer: "portrait-pro-monthly",
    recommended: true,
    highlights: [
      "30 gallery portraits a month",
      "2400px and 3000px exports, 300 DPI PDF",
      "Five saved portraits across devices",
      "Priority review within one business day",
    ],
  },
  {
    id: "gallery",
    name: "Portrait Studio",
    monthly: "$39",
    annual: "$390",
    annualTotal: "$390 billed yearly",
    note: "Save $78 a year",
    cta: { label: "Start Portrait Studio", href: "/api/pay/checkout?plan=portrait-studio" },
    checkout: "portrait-studio",
    offer: "portrait-studio-monthly",
    highlights: [
      "100 gallery portraits a month",
      "2400px and 3000px exports, 300 DPI PDF",
      "Twenty saved portraits across devices",
      "Priority review within one business day",
    ],
  },
];

const ROWS: Array<{ label: string; cells: [string, string, string, string] }> = [
  { label: "Gallery exports this month", cells: ["No watermark", "30", "100", "No watermark"] },
  { label: "Export sizes", cells: ["1024px, 1400px", "2400px, 3000px", "2400px, 3000px", "2400px, 3000px"] },
  { label: "300 DPI print PDF", cells: ["No", "Yes", "Yes", "Yes"] },
  { label: "Saved portraits", cells: ["1", "5", "20", "20"] },
  { label: "Priority review", cells: ["—", "1 business day", "1 business day", "1 business day"] },
  { label: "Price", cells: ["$0", "$9 once", "$19/month", "$39/month"] },
];

export default function PricingPage({ config, content, route }: NativeRouteProps) {
  const lead = content.sections?.find(s => s.id === "studio-comparison") ?? content.sections?.[0];
  const tiers = content.sections?.find(s => s.id === "tiers-grid") ?? content.sections?.[1];
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main className="pet-pricing" id="main-content">
        <header className="pricing-head ss-container">
          <h1>{content.h1}</h1>
          <p className="ss-lead">{inline(content.heroText)}</p>
          <p className="pricing-price-note">
            The Keepsake Pass is $9 once for 30 days. Portrait Pro is $19 a month or $190 a year. Portrait Studio is $39 a month or $390 a year.
            <a href="#studio-comparison">Compare the plans</a>
          </p>
        </header>

        <section className="pricing-plans ss-container" id="tiers-grid" aria-labelledby="plans-heading">
          <h2 id="plans-heading">{tiers?.title}</h2>
          <p className="ss-lead">{tiers ? inline(tiers.body) : null}</p>
          <div className="pet-plans">
            {TIERS.map(tier => (
              <article key={tier.id} className={`pet-plan${tier.recommended ? " pet-plan-recommended" : ""}`}>
                <h3>{tier.name}</h3>
                <p className="pet-plan-price">
                  <span className="pet-plan-amount">{tier.id === "keepsake" ? "$9" : tier.monthly}</span>
                  <span className="pet-plan-period">{tier.id === "keepsake" ? " once" : "/month"}</span>
                </p>
                <p className="pet-plan-sub">{tier.annualTotal}</p>
                <p className="pet-plan-note">{tier.note}</p>
                {tier.checkout ? (
                  <a
                    className="pet-plan-cta"
                    href={tier.cta.href}
                    data-shipsite-checkout
                    data-product={tier.checkout}
                    data-shipsite-cta="pricing_card"
                    data-shipsite-moment="page"
                    data-shipsite-offer={tier.offer}
                  >
                    {tier.cta.label}
                  </a>
                ) : (
                  <a className="pet-plan-cta pet-plan-cta-free" href={tier.cta.href}>{tier.cta.label}</a>
                )}
                <ul className="pet-plan-list">
                  {tier.highlights.map(item => <li key={item}>{item}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="pricing-comparison ss-container" id="studio-comparison" aria-labelledby="compare-heading">
          <h2 id="compare-heading">{lead?.title}</h2>
          <p className="ss-lead">{lead ? inline(lead.body) : null}</p>
          <p className="pricing-checked">
            Export limits verified <time dateTime="2026-12-07">December 7, 2026</time>. Payment is handled by Stripe; the checkout page shows the exact amount before you pay.
          </p>
          <div className="ss-scroll">
            <table className="pet-table">
              <caption className="sr-only">Plan entitlements compared</caption>
              <thead>
                <tr>
                  <th scope="col">What you get</th>
                  <th scope="col">Free</th>
                  <th scope="col">Keepsake Pass</th>
                  <th scope="col">Portrait Pro</th>
                  <th scope="col">Portrait Studio</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map(row => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {row.cells.map((cell, i) => <td key={i}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pricing-note">
            Payment is handled by Stripe. Checkout shows the exact amount before you pay. AI Pet Portrait Generator is an independent site run by its owner and is not affiliated with Stripe.
          </p>
          <p className="pricing-restore">
            Already paid? <a href="/#pet-portrait-editor" data-shipsite-restore-purchase>Restore your purchase</a> by signing in with the email on your receipt — or <a href="/contact/">write to us</a> with the receipt's order id.
          </p>
        </section>

        {content.faq?.length ? (
          <section className="pricing-faq ss-container" aria-labelledby="faq-heading">
            <h2 id="faq-heading">Questions before you pay</h2>
            <dl>
              {content.faq.map(item => (
                <div key={item.question}>
                  <dt>{item.question}</dt>
                  <dd>{inline(item.answer)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <section className="pet-legal-cta ss-container">
          <a className="pet-secondary" href="/#pet-portrait-editor">Make a portrait now</a>
        </section>
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
