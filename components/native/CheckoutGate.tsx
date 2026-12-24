"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCheckoutReady } from "@/components/useCheckoutReady";

/**
 * Wraps the plans' checkout links. They stay in the page (with their
 * data-shipsite-checkout and data-product marks) in every state; until the
 * Worker answers that checkout is ready, a click does nothing and the links
 * read as disabled with the pending note beside them.
 */
export default function CheckoutGate({ note, children }: { note?: string; children: ReactNode }) {
  const { ready } = useCheckoutReady();
  const root = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const box = root.current;
    if (!box) return;
    const links = box.querySelectorAll<HTMLAnchorElement>("a[data-shipsite-checkout]");
    links.forEach((link) => {
      if (ready) link.removeAttribute("aria-disabled");
      else link.setAttribute("aria-disabled", "true");
    });
    setPending(!ready && links.length > 0);
  }, [ready]);

  return (
    <div
      ref={root}
      className="pet-checkout-gate"
      onClickCapture={(event) => {
        if (ready) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest?.("a[data-shipsite-checkout]")) event.preventDefault();
      }}
    >
      {children}
      {pending && note ? <p role="status" className="pet-checkout-pending">{note}</p> : null}
    </div>
  );
}
