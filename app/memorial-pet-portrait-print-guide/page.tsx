import type { Metadata } from "next";

import { absoluteSiteUrl, isPreviewDeployment, ogLocaleFor, siteConfig } from "@/lib/site-config";
import { staticAssetHref } from "@/lib/static-assets";
import { shareCard } from "@/lib/share-card";
import type { PageContent } from "@/lib/content";
import { uiStringsFor } from "@/lib/ui-strings";
import { recipeStyles } from "@/components/native/recipe-styles";
import PortraitEditor from "@/components/native/PortraitEditor";
import memorialJson from "../../content/memorial-pet-portrait-print-guide.json";

// The memorial guide renders from its own app segment:
// content/memorial-pet-portrait-print-guide.json is the single source for
// every head tag (title, description, canonical, robots) and for the body
// below, and the embedded editor mounts with this page's memorial preset
// (Classic painted, Classic frame, 4:5) instead of the editor's shared
// defaults.
type MemorialContent = PageContent & {
  title: string;
  description: string;
  canonical: string;
  robots: string;
};

const content = memorialJson as MemorialContent;

// Structured data ships the same way every page ships it — as a linked static
// file, never an inline script: the FAQ the copy carries, the two-level
// breadcrumb back to the home page, and the page node itself.
// staticAssetHref returns null when the build holds no file for these bytes;
// the head then simply omits the link.
const homeUrl = absoluteSiteUrl("/");
const pageGraph = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: content.title,
      headline: content.h1,
      description: content.description,
      url: content.canonical,
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: siteConfig.brandName, item: homeUrl },
        { "@type": "ListItem", position: 2, name: content.h1, item: content.canonical },
      ],
    },
    ...(content.faq?.length
      ? [{
          "@type": "FAQPage",
          mainEntity: content.faq.map((entry) => ({
            "@type": "Question",
            name: entry.question,
            acceptedAnswer: {
              "@type": "Answer",
              // Schema text is plain prose: the copy's markdown link keeps its label.
              text: entry.answer.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1"),
            },
          })),
        }]
      : []),
  ],
};
const pageGraphHref = staticAssetHref(JSON.stringify(pageGraph));

// The copy's [label](href) links, rendered as anchors.
function richText(text: string) {
  return text.split(/(\[[^\]]+\]\([^)]+\))/g).map((part, index) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    return link ? (
      <a key={index} href={link[2]}>{link[1]}</a>
    ) : (
      <span key={index}>{part}</span>
    );
  });
}

export async function generateMetadata(): Promise<Metadata> {
  const preview = isPreviewDeployment();
  const ogCard = shareCard(siteConfig.ogImage) ?? shareCard(siteConfig.brandLogo);
  const ogImage = ogCard?.src ?? siteConfig.brandLogo ?? null;
  const title = content.title;
  const description = content.description.slice(0, 300);
  const locale = ogLocaleFor(siteConfig.language || "en");
  return {
    title,
    description,
    alternates: { canonical: content.canonical },
    robots: preview
      ? { index: false, follow: false }
      : { index: /index/i.test(content.robots), follow: /follow/i.test(content.robots) },
    openGraph: {
      type: "website",
      url: content.canonical,
      siteName: siteConfig.brandName,
      title,
      description,
      locale,
      ...(ogImage
        ? {
            images: [{
              url: absoluteSiteUrl(ogImage),
              ...(ogCard?.width ? { width: ogCard.width } : {}),
              ...(ogCard?.height ? { height: ogCard.height } : {}),
            }],
          }
        : {}),
    },
    twitter: {
      card: ogImage ? "summary_large_image" : "summary",
      title,
      description,
      ...(ogImage ? { images: [absoluteSiteUrl(ogImage)] } : {}),
    },
  };
}

export default function MemorialPortraitGuidePage() {
  const strings = uiStringsFor(siteConfig.language || "en");
  const fontLinks = siteConfig.fontLinks ?? [];
  const deployedVersionId = process.env.NEXT_PUBLIC_SHIPSITE_VERSION_ID ?? "unversioned";
  return (
    <html lang={siteConfig.language || "en"}>
      <head>
        <meta name="shipsite-version" content={deployedVersionId} />
        <meta name="theme-color" content={siteConfig.visual?.colors?.background ?? "#0f141a"} />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/site.webmanifest" />
        {fontLinks.length ? <link rel="preconnect" href="https://fonts.googleapis.com" /> : null}
        {fontLinks.length ? <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" /> : null}
        {fontLinks.map((href) => <link key={`preload-${href}`} rel="preload" as="style" href={href} />)}
        {fontLinks.map((href) => <link key={href} rel="stylesheet" href={href} />)}
        {pageGraphHref ? <link rel="alternate" type="application/ld+json" href={pageGraphHref} /> : null}
        {recipeStyles ? <style data-shipsite-sheet="recipe" dangerouslySetInnerHTML={{ __html: recipeStyles }} /> : null}
      </head>
      <body>
        <main style={{ maxWidth: "56rem", margin: "0 auto", padding: "3rem 1.25rem 4rem" }}>
          {content.eyebrow ? (
            <p style={{ color: "var(--muted)", fontSize: "0.8rem", letterSpacing: "0.08em", textTransform: "uppercase" }}>{content.eyebrow}</p>
          ) : null}
          <h1>{content.h1}</h1>
          <p>{richText(content.heroText)}</p>
          <p>
            {content.ctas.map((cta) => (
              <a
                key={cta.href}
                className={cta.primary ? "ss-primary" : "ss-secondary"}
                href={cta.href}
                style={{ display: "inline-block", marginRight: "0.75rem", padding: "0.7rem 1.4rem", textDecoration: "none" }}
              >
                {cta.label}
              </a>
            ))}
          </p>
          <section aria-label="Memorial portrait editor">
            <PortraitEditor strings={strings} initialStyle="painted" initialFrame="classic" initialFormat="portrait" />
          </section>
          {content.sections.map((section) => (
            <section key={section.id} id={section.id}>
              <h2>{section.title}</h2>
              <p>{richText(section.body)}</p>
            </section>
          ))}
          {content.faq?.length ? (
            <section id="faq">
              <h2>{strings.faqTitle}</h2>
              {content.faq.map((entry) => (
                <div key={entry.question}>
                  <h3>{entry.question}</h3>
                  <p>{richText(entry.answer)}</p>
                </div>
              ))}
            </section>
          ) : null}
        </main>
      </body>
    </html>
  );
}
