import { inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export default function PrivacyPage({ config, content, route }: NativeRouteProps) {
  const sections = content.sections ?? [];
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main-content" className="pet-info">
        <header className="policy-heading">
          <h1>{content.h1}</h1>
          <p>{inline(content.heroText)}</p>
        </header>
        <div className="privacy-grid ss-container">
          <nav aria-label={`On this page: ${content.h1}`}>
            {sections.map((s) => <a key={s.id} href={`#${s.id}`}>{s.title}</a>)}
          </nav>
          <div className="policy-stack">
            {sections.map((s) => (
              <section key={s.id} id={s.id}>
                <h2>{s.title}</h2>
                <p>{inline(s.body)}</p>
              </section>
            ))}
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
