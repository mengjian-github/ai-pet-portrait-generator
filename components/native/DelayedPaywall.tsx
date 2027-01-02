"use client";

import { useEffect, useState, type ReactNode } from "react";
import { PHOTO_LOADED_EVENT } from "@/lib/editor-events";

type DelayedPaywallProps = {
  moment: string;
  offer: string;
  children: ReactNode;
};

/**
 * Wraps the home page's plans block. The plans stay in the server-rendered
 * page; the offer is only marked as a paywall on the client once the visitor
 * has actually started a portrait (the editor announced a loaded photo — an
 * upload or the sample). Nothing fires on landing: scrolling or merely
 * bringing the plans section into view no longer marks the paywall
 * (2026-12-30 inspection: the prompt showed one second after landing on
 * desktop). The marks keep their original shape, so the owner's funnel and
 * checkout flow are unchanged.
 */
export default function DelayedPaywall({ moment, offer, children }: DelayedPaywallProps) {
  const [eligible, setEligible] = useState(false);

  useEffect(() => {
    const onPhoto = () => setEligible(true);
    window.addEventListener(PHOTO_LOADED_EVENT, onPhoto);
    return () => window.removeEventListener(PHOTO_LOADED_EVENT, onPhoto);
  }, []);

  return (
    <div
      {...(eligible
        ? { "data-shipsite-paywall": "", "data-shipsite-moment": moment, "data-shipsite-offer": offer }
        : {})}
    >
      {children}
    </div>
  );
}
