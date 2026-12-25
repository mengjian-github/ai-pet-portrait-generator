import { Faq, HeroTool, Points, Section, inline } from "@/components/Layout";
import PortraitEditor from "@/components/native/PortraitEditor";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import type { PageContent } from "@/lib/content";
import { uiStringsFor } from "@/lib/ui-strings";

type HomeSection = {
  id: string;
  title: string;
  body: string;
  gallery?: string;
  cropTitle?: string;
  crops?: { format: string; title: string; alt: string; body: string }[];
  intro?: string;
  credit?: string;
  detail?: string;
  check?: string;
  action?: string;
  items?: { image?: string; title: string; body: string }[];
  steps?: { title: string; body: string }[];
};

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
        <HeroTool id="editor" title={content.h1} intro={content.heroText} className="pet-hero">
          <PortraitEditor strings={strings} />
        </HeroTool>

        <div className="pet-home-content ss-lines">
          {body.map((section) => (
            <Section className="ss-full" key={section.id} id={section.id} title={section.title} lead={inline(section.body)}
              aside={section.id === "sample-and-photo-choice" ? (
                <img loading="lazy" src="/images/sample-dog.jpg" width="200" height="300" alt="A dog looking toward the camera with both eyes clearly visible" />
              ) : section.id === "likeness" ? (
                <img loading="lazy" src="/images/likeness.webp" width="302" height="300" alt="Same dog and crop: original photo on the left, painted portrait on the right" />
              ) : section.id === "print-and-export" ? (
                <img loading="lazy" src="/images/frame-study.png" width="312" height="184" alt="Square and 4:5 portrait openings in matching frames" />
              ) : undefined}>
              {section.gallery ? (
                <>
                  <h3>{section.gallery}</h3>
                  <p>{section.intro}</p>
                  <div className="ss-set"><div className="ss-cards" data-columns="4">
                    {section.items?.map(({ image, title, body }) => (
                      <figure key={image}>
                        <img loading="lazy" src={`/images/dog-${image}.webp`} alt={`Black and white dog, same square crop: ${title}`} width="600" height="600" />
                        <figcaption><strong>{title}</strong><p>{body}</p></figcaption>
                      </figure>
                    ))}
                  </div></div>
                  <p>{inline(section.credit)}</p>
                  <Faq items={[{ question: section.detail, answer: section.check }]} />
                  <p>{inline(section.action)}</p>
                </>
              ) : section.items?.length ? <Points items={section.items.map(({ title, body }) => ({ title, text: body }))} /> : null}
              {section.crops && (
                <>
                  <h3>{section.cropTitle}</h3>
                  <p>{section.intro}</p>
                  <div className="ss-repel" data-nowrap="true">
                    {section.crops.map(({ format, title, alt, body }) => (
                      <figure key={format} className="ss-flow">
                        <img loading="lazy" src={`/images/cat-${format}.webp`} alt={alt} width="600" />
                        <figcaption><strong>{title}</strong><p>{body}</p></figcaption>
                      </figure>
                    ))}
                  </div>
                  <p><a href="#portrait-workspace">{section.action}</a></p>
                  <p>{inline(section.credit)}</p>
                </>
              )}
              {section.steps?.length ? <Points ordered items={section.steps.map(({ title, body }) => ({ title, text: body }))} /> : null}
            </Section>
          ))}

          {content.faq?.length ? (
            <Section id="faq" title={strings.faqTitle}>
              <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
              <p>Manage or cancel your subscription in the billing portal at <a href="/api/pay/portal" data-shipsite-billing-portal>/api/pay/portal</a>.</p>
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
