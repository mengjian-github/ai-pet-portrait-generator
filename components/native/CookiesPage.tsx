import { inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export default function CookiesPage({ config, content, route }: NativeRouteProps) {
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main className="pet-info" id="main-content">
        <header className="policy-heading ss-lines">
          <h1>{content.h1}</h1>
          <p>{inline(content.heroText)}</p>
        </header>
        <article className="cookie-note policy-stack">{content.sections?.map(s => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              {s.body.split(/\n\n| (?=Optional Google sign-in|The live site counts)/).map(part => (
                <p key={part}>{inline(part)}</p>
              ))}
            </section>
          ))}<a href="/">{config.brandName}</a></article>
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
