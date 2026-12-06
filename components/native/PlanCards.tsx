"use client";

import { useState } from "react";
import { InlineText } from "./PageBlocks";
import { PRICING_COPY } from "../../lib/pricing-copy";

/**
 * The three plans, side by side, with the billing toggle. Every figure a buyer
 * reads here is the pricing contract's own: $0 / $9 / $19 a month, the $4 first
 * month for the professional plan, $90 and $190 a year (shown as the monthly
 * equivalent with what is actually charged beside it). Both the monthly and the
 * annual price are in the HTML; the toggle only decides which one shows. The
 * paid tiers are not for sale yet (no sign-in, no payment platform): each shows
 * as coming soon and the free tier is the one button. A later change turns
 * sign-in and payments on and the buy link comes back in its place.
 */

type PlanItem = { title?: string; body?: string };

type Set = {
  amount: string;
  per: string;
  note: string;
  was?: string;
  product: string;
  cta: string;
  key: "month" | "year";
};

type Plan = {
  id: string;
  name: string;
  badge?: string;
  free?: boolean;
  description: string;
  sets: Set[];
};

const PLANS: Plan[] = [
  {
    id: "free",
    name: "免费版",
    free: true,
    description: "",
    sets: [
      {
        amount: "$0",
        per: "永久免费",
        note: "本机跑完整条流程，不扣云端分钟",
        product: "",
        cta: "免费开始剪辑",
        key: "month",
      },
    ],
  },
  {
    id: "pro",
    name: "专业版",
    badge: "最多人选",
    description: "",
    sets: [
      {
        amount: "$4",
        per: "首月",
        was: "$9",
        note: "之后 $9/月，每位客户仅一次",
        product: "pro-monthly",
        cta: "开通专业版",
        key: "month",
      },
      {
        amount: "$7.50",
        per: "/月",
        note: "省 17%，按年 $90 计费",
        product: "pro-yearly",
        cta: "开通专业版（按年）",
        key: "year",
      },
    ],
  },
  {
    id: "studio",
    name: "工作室版",
    description: "",
    sets: [
      {
        amount: "$19",
        per: "/月",
        note: "按月续费，随时取消",
        product: "studio-monthly",
        cta: "开通工作室版",
        key: "month",
      },
      {
        amount: "$15.83",
        per: "/月",
        note: "省 17%，按年 $190 计费",
        product: "studio-yearly",
        cta: "开通工作室版（按年）",
        key: "year",
      },
    ],
  },
];

function nameOf(item: PlanItem | undefined, fallback: string): { name: string; badge?: string } {
  const title = (item?.title ?? "").trim();
  if (!title) return { name: fallback };
  const parts = title.split("·").map((p) => p.trim()).filter(Boolean);
  const name = parts[0] ?? fallback;
  const badge = parts.slice(1).find((p) => !p.startsWith("$"));
  return { name, badge };
}

export function PlanCards({ items }: { items?: PlanItem[] }) {
  const [billing, setBilling] = useState<"month" | "year">("month");
  const list = PLANS.map((plan, i) => {
    const item = items?.[i];
    const { name, badge } = nameOf(item, plan.name);
    return { ...plan, name, badge: plan.badge ?? badge, description: item?.body ?? plan.description };
  });

  return (
    <div className="plan-buy" data-billing={billing}>
      <div className="plan-toggle" role="group" aria-label={PRICING_COPY.toggleLabel}>
        <button
          type="button"
          className="plan-switch"
          aria-pressed={billing === "month"}
          onClick={() => setBilling("month")}
        >
          {PRICING_COPY.monthly}
        </button>
        <button
          type="button"
          className="plan-switch"
          aria-pressed={billing === "year"}
          onClick={() => setBilling("year")}
        >
          {PRICING_COPY.yearly}
          <span className="plan-switch-note">{PRICING_COPY.yearlySaving}</span>
        </button>
      </div>

      <div className="plan-grid">
        {list.map((plan) => (
          <article
            key={plan.id}
            className={plan.badge ? "plan-card plan-card-lead" : "plan-card"}
            data-plan={plan.id}
          >
            <div className="plan-top">
              <h3 className="plan-name">{plan.name}</h3>
              {plan.badge ? <span className="plan-badge">{plan.badge}</span> : null}
            </div>

            <div className="plan-prices">
              {plan.sets.map((set) => (
                <div
                  className="plan-price"
                  key={set.key}
                  data-period={plan.free ? "both" : set.key}
                >
                  <p className="plan-figure">
                    <span className="plan-amount">{set.amount}</span>
                    <span className="plan-per">{set.per}</span>
                  </p>
                  <p className="plan-note">
                    {set.was ? (
                      <>
                        <s className="plan-was">{set.was}</s>
                        <span> </span>
                      </>
                    ) : null}
                    {set.note}
                  </p>
                </div>
              ))}
            </div>

            <p className="plan-desc">
              <InlineText text={plan.description} />
            </p>

            {plan.free ? (
              <a className="btn band-btn" href="/#workbench">
                {PRICING_COPY.freeCta}
              </a>
            ) : (
              <button
                type="button"
                className="btn plan-cta plan-cta-soon"
                disabled
              >
                {PRICING_COPY.comingSoon}
              </button>
            )}
          </article>
        ))}
      </div>
      <p className="plan-terms">{PRICING_COPY.terms}</p>
    </div>
  );
}
