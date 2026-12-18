import { inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export default function PrivacyPage({ config, content, route }: NativeRouteProps) {
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main className="pet-info" id="main-content">
        <header className="policy-heading ss-lines">
          <h1>{content.h1}</h1>
          <p>{inline(content.heroText)}</p>
        </header>
        <div className="privacy-grid ss-container">
          <nav aria-label={content.h1}>{content.sections?.map(s => <a key={s.id} href={`#${s.id}`}>{s.title}</a>)}</nav>
          <div className="policy-stack">{content.sections?.map(s => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              {s.id === "your-files" ? (
                <div className="ss-scroll">
                  <table className="policy-facts" aria-label={s.title}>
                    <tbody>{s.body.split(/\s+(?=The live site counts|Photos and edits)/).map(part => {
                      const end = part.indexOf(".") + 1;
                      return <tr key={part}>
                        <th scope="row">{inline(part.slice(0, end))}</th>
                        <td className="ss-flow">{part.slice(end).trim().split(/ (?=Photos and edits|Sign out to end)/).map(detail => (
                          <p key={detail}>{inline(detail)}</p>
                        ))}</td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div>
              ) : <p>{inline(s.body)}</p>}
            </section>
          ))}<a href="/">{config.brandName}</a></div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
