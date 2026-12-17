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
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
