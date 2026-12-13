"use client";

import { useEffect, useState } from "react";
import { PRICING_COPY, type PlanCard, type PlanPeriod } from "../../lib/pricing-copy";

/**
 * The three plan cards with the monthly/annual billing toggle. Both periods'
 * prices are always in the HTML (shown or hidden by data-billing / data-period
 * rules in app/pages.css), so the page carries the full price set without
 * JavaScript too. Every paid tier carries its own checkout link, for both
 * periods: the toggle only shows and hides which set is visible.
 */

function Figure({ period, periodKey }: { period: PlanPeriod; periodKey?: "month" | "year" }) {
  return (
    <div className="plan-figure" data-period={periodKey}>
      <span className="plan-amount">{period.amount}</span>
      {period.was ? <s className="plan-was">{period.was}</s> : null}
      {period.per ? <span className="plan-per">{period.per}</span> : null}
      {period.note ? <span className="plan-note">{period.note}</span> : null}
    </div>
  );
}

function CheckoutCta({ plan, period }: { plan: PlanCard; period: "month" | "year" }) {
  const cta = plan.ctas[period];
  if (!cta) return null;
  return (
    <a
      className="btn btn-primary plan-cta"
      data-period={period}
      data-shipsite-checkout
      data-product={cta.href.split("plan=")[1]}
      href={cta.href}
    >
      {cta.label}
    </a>
  );
}

function Card({ plan, body }: { plan: PlanCard; body?: string }) {
  return (
    <li className={`plan-card${plan.id === "pro" ? " plan-card-lead" : ""}`} data-plan={plan.id}>
      <div className="plan-top">
        <h3 className="plan-name">{plan.name}</h3>
        {plan.badge ? <span className="plan-badge">{plan.badge}</span> : null}
      </div>
      <Figure period={plan.figure.month} periodKey={plan.figure.year ? "month" : undefined} />
      {plan.figure.year ? <Figure period={plan.figure.year} periodKey="year" /> : null}
      {body ? <p className="plan-desc">{body}</p> : null}
      <div className="plan-buys">
        {plan.ctas.year ? (
          <>
            <CheckoutCta plan={plan} period="month" />
            <CheckoutCta plan={plan} period="year" />
          </>
        ) : (
          <a
            className="btn btn-primary plan-cta"
            data-shipsite-checkout
            data-product={plan.id}
            href={plan.ctas.month.href}
          >
            {plan.ctas.month.label}
          </a>
        )}
      </div>
    </li>
  );
}

export default function PlanCards({ plans, bodies }: { plans: PlanCard[]; bodies: Record<string, string | undefined> }) {
  const [billing, setBilling] = useState<"month" | "year">("month");
  return (
    <div className="plan-buy" data-billing={billing}>
      <div className="plan-toggle" role="group" aria-label={PRICING_COPY.toggleLabel}>
        <button type="button" aria-pressed={billing === "month"} onClick={() => setBilling("month")}>
          {PRICING_COPY.monthly}
        </button>
        <button type="button" aria-pressed={billing === "year"} onClick={() => setBilling("year")}>
          {PRICING_COPY.yearly}
        </button>
        <span className="plan-toggle-note">{PRICING_COPY.yearlySaving}</span>
      </div>
      <ul className="plan-cards">
        {plans.map((plan) => (
          <Card key={plan.id} plan={plan} body={bodies[plan.id]} />
        ))}
      </ul>
      <p className="plan-terms">{PRICING_COPY.terms}</p>
      <TrustStats />
    </div>
  );
}

/** The real last-7-day counts from the site's own event log, read live. */
function TrustStats() {
  const [stats, setStats] = useState<{ pageViews: number; runsCompleted: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/_site/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.ok) setStats({ pageViews: d.pageViews ?? 0, runsCompleted: d.runsCompleted ?? 0 });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return (
    <p className="plan-terms" data-trust-stats>
      {stats
        ? `${PRICING_COPY.trustLabel}: ${stats.pageViews} ${PRICING_COPY.trustVisits}, ${stats.runsCompleted} ${PRICING_COPY.trustRuns}. ${PRICING_COPY.trustNote}`
        : PRICING_COPY.trustNote}
    </p>
  );
}
