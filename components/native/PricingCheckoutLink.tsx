"use client";

import type { ReactNode } from "react";
import { useCheckoutReady } from "@/components/useCheckoutReady";

/**
 * A paid plan's call to action. Renders a real checkout anchor only once
 * GET /api/pay/status confirms checkout is ready; until then it stays a
 * disabled "Coming soon" control with the same data hooks, never a link to a
 * route that cannot complete.
 */
export default function PricingCheckoutLink({
  plan,
  children,
  className,
}: {
  plan: string;
  children: ReactNode;
  className?: string;
}) {
  const ready = useCheckoutReady();
  if (!ready.ready) {
    return (
      <button
        type="button"
        disabled
        aria-disabled="true"
        data-shipsite-checkout
        data-product={plan}
        className={className}
      >
        Coming soon
      </button>
    );
  }
  return (
    <a
      href={`/api/pay/checkout?plan=${plan}`}
      rel="nofollow"
      data-shipsite-checkout
      data-shipsite-cta
      data-shipsite-moment="plans"
      data-shipsite-offer={plan}
      data-product={plan}
      className={className}
    >
      {children}
    </a>
  );
}
