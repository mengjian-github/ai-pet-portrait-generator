import { Cards, Closing, Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export default function PetPhotoTipsPage({ config, content, route }: NativeRouteProps) {
  const sections = content.sections ?? [];
  const finalSection = sections[sections.length - 1];
  const guideSections = finalSection?.id === "check-it-yourself" ? sections.slice(0, -1) : sections;
  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main-content" className="ss-container">
        <header className="policy-heading ss-lines">
          <h1>{content.h1}</h1>
          <p>{inline(content.heroText)}</p>
          {content.ctas?.length ? (
            <p className="ss-closing-action">
              {content.ctas.map((cta) => (
                <a key={cta.href} className={cta.primary ? "ss-button ss-button-primary" : "ss-button"} href={cta.href}>
                  {cta.label}
                </a>
              ))}
            </p>
          ) : null}
        </header>
        {guideSections.map((section) => (
          <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
            {section.items?.length ? (
              <Cards>
                {section.items.map((item) => (
                  <article key={item.title} className="ss-card">
                    <h3>{item.title}</h3>
                    {item.body ? <p>{inline(item.body)}</p> : null}
                  </article>
                ))}
              </Cards>
            ) : null}
          </Section>
        ))}
        <p className="ss-prose">
          {inline("Using the Soft pastel style? [Soft pastel pet portrait](/new-page/) shows the preset, a reproducible 2400 × 2400 sample and the checks to run before printing.")}
        </p>
        {finalSection ? (
          <Closing
            id={finalSection.id}
            title={finalSection.title}
            line={finalSection.body}
            action={
              <a className="ss-button ss-button-primary" href={content.ctas?.[0]?.href ?? "/"}>
                {content.ctas?.[0]?.label ?? "Open the editor"}
              </a>
            }
          />
        ) : null}
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
