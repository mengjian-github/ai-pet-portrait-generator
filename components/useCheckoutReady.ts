"use client";

import { useEffect, useState } from "react";
import siteConfig from "@/lib/site-config.json";

/** What GET /api/pay/status answers (backend/pay.mjs readiness().). */
type PayStatus = {
  keysBound?: boolean;
  mode?: string;
  checkoutReady?: boolean;
};

export type CheckoutReady = {
  /** True only once the Worker confirmed checkout is ready: paid actions stay
   * disabled before hydration, on a failed status call, and whenever the
   * Worker answers ready=false or mode="setup". */
  ready: boolean;
  checkoutReady: boolean;
  mode: string;
  keysBound: boolean;
};

const UNREADY: CheckoutReady = { ready: false, checkoutReady: false, mode: "setup", keysBound: false };

const config = siteConfig as { publicSalesAllowed?: boolean; runtimeRequirements?: { requiresBilling?: boolean } };
const salesAllowed = config.publicSalesAllowed !== false;
const billingRequired = config.runtimeRequirements?.requiresBilling === true;

/**
 * Checkout readiness for the site's own Worker, read once per page. Fails
 * closed: no answer yet, a fetch error or a non-2xx status all read as
 * not-ready, and the release authority in lib/site-config.json gates paid
 * actions independently of the keys.
 */
export function useCheckoutReady(): CheckoutReady {
  const [state, setState] = useState<CheckoutReady>(UNREADY);

  useEffect(() => {
    let live = true;
    const control = new AbortController();
    fetch("/api/pay/status", { cache: "no-store", credentials: "same-origin", signal: control.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: PayStatus | null) => {
        if (!live || !data || typeof data !== "object") return;
        const checkoutReady = data.checkoutReady === true && data.mode !== "setup";
        const mode = typeof data.mode === "string" ? data.mode : "setup";
        const keysBound = data.keysBound === true;
        setState({ ready: checkoutReady && salesAllowed && billingRequired, checkoutReady, mode, keysBound });
      })
      .catch(() => {
        /* fail closed: UNREADY stands */
      });
    return () => {
      live = false;
      control.abort();
    };
  }, []);

  return state;
}
