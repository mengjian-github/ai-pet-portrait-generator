import { Cards, Closing, Faq, HeroTool, Section, inline } from "@/components/Layout";
import PortraitEditor from "@/components/native/PortraitEditor";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import { uiStringsFor } from "@/lib/ui-strings";

type NewSection = {
  id: string;
  title: string;
  body: string;
  intro?: string;
  note?: string;
  steps?: { title: string; body: string }[];
  items?: { title: string; body: string }[];
  table?: { caption: string; head: string[]; rows: string[][] };
  figure?: { original: string; result: string; originalAlt: string; resultAlt: string; caption: string };
};

export default function NewPagePage({ content, config, route }: NativeRouteProps) {
  const strings = uiStringsFor(config.language);
  const sections = content.sections as NewSection[];
  const closing = sections.find((section) => section.id === "closing");
  const faqSection = sections.find((section) => section.id === "faq");
  const body = sections.filter((section) => section.id !== "closing" && section.id !== "faq");

  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main-content">
        <HeroTool id="editor" title={content.h1} intro={content.heroText} className="pet-hero">
          <PortraitEditor strings={strings} initialStyle="pastel" />
        </HeroTool>

        <div className="pet-home-content ss-lines">
          {body.map((section) => (
            <Section className="ss-full" key={section.id} id={section.id} title={section.title} lead={inline(section.body)}>
              {section.steps?.length ? (
                <Cards>
                  {section.steps.map((step, index) => (
                    <article key={step.title} className="ss-card">
                      <h3>{`${index + 1}. ${step.title}`}</h3>
                      <p>{inline(step.body)}</p>
                    </article>
                  ))}
                </Cards>
              ) : null}
              {section.intro ? <p>{inline(section.intro)}</p> : null}
              {section.table ? (
                <div className="ss-scroll">
                  <table>
                    <caption>{section.table.caption}</caption>
                    <thead>
                      <tr>
                        {section.table.head.map((cell) => (
                          <th key={cell} scope="col">{cell}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row) => (
                        <tr key={row[0]}>
                          {row.map((cell, index) => (
                            index === 0 ? <th key={cell} scope="row">{cell}</th> : <td key={cell}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {section.figure ? (
                <figure className="pet-pastel-example">
                  <div className="ss-set">
                    <div className="ss-cards" data-columns="2">
                      <figure>
                        <img loading="lazy" src={section.figure.original} width="600" height="600" alt={section.figure.originalAlt} />
                      </figure>
                      <figure>
                        <img loading="lazy" src={section.figure.result} width="600" height="600" alt={section.figure.resultAlt} />
                      </figure>
                    </div>
                  </div>
                  <figcaption>{section.figure.caption}</figcaption>
                </figure>
              ) : null}
              {section.items?.length ? (
                <Cards>
                  {section.items.map((item) => (
                    <article key={item.title} className="ss-card">
                      <h3>{item.title}</h3>
                      <p>{inline(item.body)}</p>
                    </article>
                  ))}
                </Cards>
              ) : null}
              {section.note ? <p>{inline(section.note)}</p> : null}
            </Section>
          ))}
          {faqSection ? (
            <Section id="faq" title={faqSection.title} lead={inline(faqSection.body)}>
              <Faq items={(content.faq ?? []).map((entry) => ({ question: entry.question, answer: entry.answer, key: entry.question }))} />
            </Section>
          ) : null}
          {closing ? (
            <Closing
              id={closing.id}
              title={closing.title}
              line={closing.body}
              action={
                <a className="ss-button ss-button-primary" href="#editor">
                  Start with your photo
                </a>
              }
            />
          ) : null}
        </div>
      </main>
      <SiteFooter config={config} currentPath={route.path} />
    </>
  );
}
