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
    "The free tier runs the whole flow on your device: transcribe, score, 9:16 reframing and MP4 export up to 1080p.",
  endCta: "Clip your first long video",
};

/** Preview prices only. No active cloud offers. */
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
  pack?: boolean;
  figure: { month: PlanPeriod; year?: PlanPeriod };
};

export const PRICING_PLANS: PlanCard[] = [
  {
    id: "free",
    name: "Free",
    figure: {
      month: { amount: "$0" },
      year: { amount: "$0" },
    },
  },
  {
    id: "pro",
    name: "Pro",
    badge: "Planned",
    figure: {
      month: { amount: "$6", was: "$12", per: "first month", note: "Then $12/month." },
      year: { amount: "$10", per: "/mo", note: "Billed $120/year" },
    },
  },
  {
    id: "studio",
    name: "Studio",
    figure: {
      month: { amount: "$29", per: "/mo" },
      year: { amount: "$24.17", per: "/mo", note: "Billed $290/year" },
    },
  },
  {
    id: "credits-300",
    name: "300-Minute Pack",
    pack: true,
    figure: {
      month: { amount: "$15", per: "once", note: "Never expires." },
    },
  },
];
