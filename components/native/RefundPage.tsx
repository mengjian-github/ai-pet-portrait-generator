import { inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export default function RefundPage({ config, content, route }: NativeRouteProps) {
  const sections = content.sections ?? [];
  const cta = content.ctas?.[0];
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main-content" className="pet-info">
        <header className="policy-heading">
          <h1>{content.h1}</h1>
          <p>{inline(content.heroText)}</p>
          {cta ? (
            <p className="pet-cta-row">
              <a className={cta.primary ? "pet-primary pet-cta-inline" : "pet-secondary pet-cta-inline"} href={cta.href}>
                {cta.label}
              </a>
            </p>
          ) : null}
        </header>
        <div className="terms-stack ss-container">
          {sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              <p>{inline(s.body)}</p>
            </section>
          ))}
        </div>
        <section className="pet-closing ss-container" id="back-to-tool">
          <a className="pet-primary pet-cta-inline" href="/#pet-portrait-editor">Make a portrait now</a>
        </section>
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
