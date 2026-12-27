"use client";

import { AccountArea } from "@/components/AccountArea";
import { usePathname } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { SiteEvents } from "@/components/SiteEvents";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";

type ChromeProps = { config: SiteConfig; currentPath?: string };

/**
 * The header's "Open editor" link: on the home page the workspace is already
 * mounted, so the link scrolls to it, moves focus to it and flashes a ring
 * so the click is always answered; on other routes it navigates home.
 */
function openEditorLinkProps(currentPath: string | null, flashTimer: React.MutableRefObject<number | undefined>) {
  return {
    href: currentPath === "/" ? "#portrait-workspace" : "/#editor",
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
      const target = currentPath === "/" ? document.getElementById("portrait-workspace") : null;
      if (!target) return; // non-home routes navigate to /#editor as before
      event.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      target.focus({ preventScroll: true });
      target.classList.add("pet-editor-flash");
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => {
        target.classList.remove("pet-editor-flash");
        flashTimer.current = undefined;
      }, 1400);
      const details = (event.currentTarget.closest("details")) as HTMLDetailsElement | null;
      if (details) details.open = false;
    },
  };
}

export function SiteHeader({ config }: ChromeProps) {
  const currentPath = usePathname();
  const strings = uiStringsFor(config.language);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const editorLink = openEditorLinkProps(currentPath, flashTimer);

  useEffect(() => () => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
  }, []);

  useEffect(() => {
    const details = menuRef.current;
    if (!details) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && details.open) {
        details.open = false;
        details.querySelector("summary")?.focus();
      }
    };
    const onCollapse = () => {
      if (window.innerWidth > 900 && details.open) details.open = false;
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onCollapse);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onCollapse);
    };
  }, []);

  return (
    <div className="pet-header-band ss-lines">
    <header className="pet-header ss-feature" aria-label="Site header">
      <SiteEvents />
      <a className="pet-skip" href="#main-content">{strings.skipLink}</a>
      <div className="pet-header-inner">
        <Link className="pet-brand" href="/" aria-label={config.brandName}>
          <Image src={config.brandLogo ?? "/brand/logo.svg"} alt="" width={34} height={34} priority />
          <span className="pet-brand-name">{config.brandName}</span>
        </Link>
        <nav className="pet-nav" aria-label={strings.navigation}>
          {config.nav.map((item) => (
            <Link key={item.href} href={item.href} aria-current={currentPath === item.href ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
          <a href="/api/pay/portal" data-shipsite-billing-portal>Billing</a>
        </nav>
        <a className="pet-header-action" {...editorLink}>{strings.openEditor}</a>
        <AccountArea pricingHref="/pricing/" />
        <details className="pet-menu" ref={menuRef}>
          <summary aria-label={strings.menu}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
              <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </summary>
          <nav className="pet-menu-list" aria-label={strings.navigation}>
            {config.nav.map((item) => (
              <Link key={item.href} href={item.href} aria-current={currentPath === item.href ? "page" : undefined}>
                {item.label}
              </Link>
            ))}
            <a {...editorLink}>{strings.openEditor}</a>
            <a href="/api/pay/portal" data-shipsite-billing-portal>Billing portal</a>
          </nav>
        </details>
      </div>
    </header>
    </div>
  );
}

export function SiteFooter({ config }: ChromeProps) {
  const strings = uiStringsFor(config.language);
  return (
    <footer className="pet-footer" aria-label="Site footer">
      <div className="pet-footer-inner ss-lines">
        <div className="pet-footer-groups">
          {(config.footerGroups ?? []).map((group) => (
            <nav key={group.title} className="pet-footer-group" aria-label={group.title}>
              <h2>{group.title}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={link.href}><Link href={link.href}>{link.label}</Link></li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <p className="pet-footer-note">{config.footerNote}</p>
        <div className="pet-footer-small">
          <span>© {new Date().getFullYear()} {config.brandName}</span>
          <a href="https://shipsite.ai" rel="noopener">{strings.madeWith}</a>
        </div>
      </div>
    </footer>
  );
}
