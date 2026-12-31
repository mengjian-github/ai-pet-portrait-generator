import { Cards, Faq, Section, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";

export default function BeforeAfterPage({ config, content, route }: NativeRouteProps) {
  const finalSection = content.sections?.[content.sections.length - 1];
  const guideSections = finalSection?.id === "start-yours" ? content.sections.slice(0, -1) : (content.sections ?? []);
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
        {content.faq?.length ? (
          <Section id="before-after-faq" title="Questions about before-and-after portraits">
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer, key: entry.question }))} />
          </Section>
        ) : null}
        <p className="ss-prose">
          {inline("Before you shoot, read [how to take a pet photo that turns into a good painted portrait](/pet-photo-tips-for-portraits/) — the photo you start from decides how much these comparisons have to judge. For the Soft pastel preset with a reproducible sample, see [Soft pastel pet portrait](/new-page/).")}
        </p>
        {finalSection ? (
          <Section
            id={finalSection.id}
            title={finalSection.title}
            lead={finalSection.body}
            className="ss-closing"
          >
            <div className="ss-closing-action">
              <a className="ss-button ss-button-primary" href={content.ctas?.[0]?.href ?? "/"}>
                {content.ctas?.[0]?.label ?? "Open the editor"}
              </a>
            </div>
          </Section>
        ) : null}
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
