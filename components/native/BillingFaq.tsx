import { Faq } from "@/components/Layout";

/**
 * The billing questions the conversion check asks for, worded exactly as the
 * site's checkout and terms actually behave: cancel any time from the Billing
 * portal, access continues per the billing terms, and no fixed refund window
 * is promised (content/terms.json and backend/pay.mjs state none). Shared by
 * the home plan-value section and the pricing page below the plan cards.
 */
export default function BillingFaq() {
  return (
    <Faq
      items={[
        {
          question: "Can I cancel my subscription?",
          answer:
            "Yes — cancel any time from the Billing link in the header, or at /api/pay/portal. Your plan keeps working per your billing terms until the period you have already paid for ends; there is no cancellation fee.",
        },
        {
          question: "What is your refund policy?",
          answer:
            "We do not promise a fixed refund window. If a payment went wrong or a purchase did not deliver what this page describes, contact us and we will sort it out with you under the terms of service.",
        },
        {
          question: "Do free features stay free?",
          answer:
            "Yes. The on-device editor, its local styles and watermark-free local exports are free and anonymous — nothing is uploaded and no account or payment is involved.",
        },
      ]}
    />
  );
}
