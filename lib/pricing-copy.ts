/**
 * The words the pricing page writes itself (labels, the toggle, the small
 * print), kept behind keys the way lib/ui-strings.ts and lib/bench-copy.ts
 * keep the tool's, so no literal sits in a component.
 */

export const PRICING_COPY = {
  toggleLabel: "Billing period",
  monthly: "Monthly",
  yearly: "Yearly",
  yearlySaving: "Save about 17% vs standard monthly rates",
  freeCta: "Start clipping free",
  comingSoon: "Coming soon",
  terms:
    "Cloud minutes reset on the first day of each month at 00:00 UTC. Unused minutes do not roll over. On-device processing never uses your allowance. You can cancel a subscription at any time and keep using the rest of the current period. Refunds are settled per the refund policy (/refund/).",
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

/** The API confirms availability for each displayed billing period. */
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
    figure: {
      month: { amount: "$4", per: "first 30 days", note: "New subscribers pay $4 today, then $9/month until canceled." },
      year: { amount: "$90", per: "/year", note: "Equivalent to $7.50/month. Renews yearly." },
    },
  },
  {
    id: "studio",
    name: "Studio",
    figure: {
      month: { amount: "$19", per: "/mo" },
      year: { amount: "$190", per: "/year", note: "Equivalent to $15.83/month. Renews yearly." },
    },
  },
];
