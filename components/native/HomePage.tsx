import { Faq, HeroTool, Points, Section, inline } from "@/components/Layout";
import PortraitEditor from "@/components/native/PortraitEditor";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import type { PageContent } from "@/lib/content";
import { uiStringsFor } from "@/lib/ui-strings";

type HomeImage = {
  src: string;
  alt: string;
  credit?: string;
  sourceUrl?: string;
};

type HomeSection = {
  id: string;
  title: string;
  body: string;
  image?: HomeImage;
  items?: { title: string; body: string }[];
  steps?: { title: string; body: string }[];
};

function Plate({ image }: { image: HomeImage }) {
  return (
    <figure className="pet-plate">
      <img className="pet-plate-img" loading="lazy" src={image.src} alt={image.alt} />
      {image.credit ? (
        <figcaption className="pet-plate-credit">
          {image.sourceUrl ? (
            <a href={image.sourceUrl} rel="noopener">{image.credit}</a>
          ) : (
            image.credit
          )}
        </figcaption>
      ) : null}
    </figure>
  );
}

export default function HomePage({ content, config, route }: NativeRouteProps) {
  const strings = uiStringsFor(config.language);
  const sections = content.sections as HomeSection[];
  const closing = sections.find((section) => section.id === "closing");
  const body = sections.filter((section) => section.id !== "closing");
  const primaryCta = content.ctas[0];
  const secondaryCta = content.ctas[1];

  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main-content">
        <HeroTool id="editor" title={content.h1} className="pet-hero">
          <PortraitEditor strings={strings} />
        </HeroTool>

        <div className="pet-home-content ss-lines">
          {content.heroText ? (
            <section className="pet-short-answer" aria-label={content.h1}>
              <p>{inline(content.heroText)}</p>
            </section>
          ) : null}

          {body.map((section) => (
            <Section
              className="ss-full"
              key={section.id}
              id={section.id}
              title={section.title}
              lead={inline(section.body)}
              aside={section.image ? <Plate image={section.image} /> : undefined}
            >
              {section.items?.length ? (
                <Points items={section.items.map(({ title, body }) => ({ title, text: body }))} />
              ) : null}
              {section.steps?.length ? (
                <Points ordered items={section.steps.map(({ title, body }) => ({ title, text: body }))} />
              ) : null}
            </Section>
          ))}

          {content.faq?.length ? (
            <Section id="faq" title={strings.faqTitle}>
              <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
            </Section>
          ) : null}

          {closing ? (
            <section id={closing.id} className="pet-closing ss-section" aria-labelledby="closing-title">
              <h2 className="ss-head" id="closing-title">{closing.title}</h2>
              <p>{inline(closing.body)}</p>
              <div className="pet-closing-actions">
                {primaryCta ? <a className="pet-closing-primary" href={primaryCta.href}>{primaryCta.label}</a> : null}
                {secondaryCta ? <a className="pet-closing-quiet" href={secondaryCta.href}>{secondaryCta.label}</a> : null}
              </div>
            </section>
          ) : null}
        </div>
      </main>
      <SiteFooter config={config} />
    </>
  );
}

export type { PageContent };
