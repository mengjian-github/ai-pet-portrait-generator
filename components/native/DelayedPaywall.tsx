"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { PHOTO_LOADED_EVENT } from "@/lib/editor-events";

type DelayedPaywallProps = {
  moment: string;
  offer: string;
  children: ReactNode;
};

/**
 * Wraps the home page's plans block. The plans stay in the server-rendered
 * page; the offer is only marked as a paywall on the client once the visitor
 * has started a portrait (the editor announced a loaded photo) or has
 * scrolled the plans section into view. Nothing fires on landing.
 */
export default function DelayedPaywall({ moment, offer, children }: DelayedPaywallProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [eligible, setEligible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let scrolled = false;
    let inView = typeof IntersectionObserver !== "function";
    const mark = () => {
      if (scrolled && inView) setEligible(true);
    };
    const onScroll = () => {
      scrolled = true;
      mark();
    };
    const onPhoto = () => setEligible(true);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener(PHOTO_LOADED_EVENT, onPhoto);

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              inView = true;
              mark();
            }
          }
        },
        { threshold: 0.1 },
      );
      observer.observe(el.closest("section") ?? el);
    }

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener(PHOTO_LOADED_EVENT, onPhoto);
      observer?.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      {...(eligible
        ? { "data-shipsite-paywall": "", "data-shipsite-moment": moment, "data-shipsite-offer": offer }
        : {})}
    >
      {children}
    </div>
  );
}
