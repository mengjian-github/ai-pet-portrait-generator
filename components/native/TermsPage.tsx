import { inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export default function TermsPage({ config, content, route }: NativeRouteProps) {
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main className="pet-info" id="main-content">
        <header className="policy-heading ss-lines">
          <h1>{content.h1}</h1>
          <p>{inline(content.heroText)}</p>
        </header>
        <div className="rights ss-container">{content.sections?.map(s => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              <p>{inline(s.body)}</p>
            </section>
          ))}</div>
      <section className="rights ss-container" aria-label="Subscription management">
        <h2>Manage or cancel your subscription</h2>
        <p>Open the billing portal at <a href="/api/pay/portal" data-shipsite-billing-portal>/api/pay/portal</a> to manage or cancel your subscription, update billing details, or review invoices.</p>
      </section>
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
