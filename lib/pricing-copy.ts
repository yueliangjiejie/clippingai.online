/**
 * The words the pricing page writes itself (labels, the toggle, the small
 * print), kept behind keys the way lib/ui-strings.ts and lib/bench-copy.ts
 * keep the tool's, so no literal sits in a component.
 */

export const PRICING_COPY = {
  toggleLabel: "Billing period",
  monthly: "Monthly",
  yearly: "Yearly",
  yearlySaving: "Yearly billing saves about 17% vs monthly",
  freeCta: "Start clipping free",
  comingSoon: "Coming soon",
  terms:
    "Cloud minutes reset each calendar month: unused minutes do not roll over, and the allowance restores on the first of the next month. On-device processing never uses your allowance. You can cancel a subscription at any time and keep using the rest of the current period; refunds are settled per the refund policy (/refund/).",
  trustLabel: "The last 7 days, measured on this site",
  trustVisits: "visits",
  trustRuns: "clipping runs finished",
  trustNote:
    "Real counts from this site's own event log — no estimates, no bought reviews.",
  endTitle: "Clip one video free, then decide about cloud minutes",
  endBody:
    "The free tier runs the whole flow on your device: transcribe, score, 9:16 reframing and watermark-free 720p export.",
  endCta: "Clip your first long video",
};

/** The price rows, from the pricing contract: what the buyer pays today, what
    it becomes afterwards, and each tier's own checkout link. */
export type PlanPeriod = {
  amount: string;
  was?: string;
  per?: string;
  note?: string;
};
export type PlanCard = {
  id: string;
  name: string;
  badge?: string;
  /** A one-time pack is not a subscription: one price, one checkout link. */
  pack?: boolean;
  figure: { month: PlanPeriod; year?: PlanPeriod };
  ctas: { month: { label: string; href: string }; year?: { label: string; href: string } };
};

export const PRICING_PLANS: PlanCard[] = [
  {
    id: "free",
    name: "Free",
    figure: {
      month: { amount: "$0" },
      year: { amount: "$0" },
    },
    ctas: {
      month: { label: "Start clipping free", href: "/" },
      year: { label: "Start clipping free", href: "/" },
    },
  },
  {
    id: "pro",
    name: "Pro",
    badge: "Most popular",
    figure: {
      month: { amount: "$6", was: "$12", per: "first month", note: "Then $12/month." },
      year: { amount: "$10", per: "/mo", note: "Billed $120/year" },
    },
    ctas: {
      month: { label: "Subscribe to Pro", href: "/api/pay/checkout?plan=pro" },
      year: { label: "Subscribe to Pro yearly", href: "/api/pay/checkout?plan=pro-annual" },
    },
  },
  {
    id: "studio",
    name: "Studio",
    figure: {
      month: { amount: "$29", per: "/mo" },
      year: { amount: "$24.17", per: "/mo", note: "Billed $290/year" },
    },
    ctas: {
      month: { label: "Subscribe to Studio", href: "/api/pay/checkout?plan=studio" },
      year: { label: "Subscribe to Studio yearly", href: "/api/pay/checkout?plan=studio-annual" },
    },
  },
  {
    id: "credits-300",
    name: "300-Minute Pack",
    pack: true,
    figure: {
      month: { amount: "$15", per: "once", note: "Never expires." },
    },
    ctas: {
      month: { label: "Buy 300 cloud minutes", href: "/api/pay/checkout?plan=credits-300" },
    },
  },
];
