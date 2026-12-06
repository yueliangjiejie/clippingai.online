"use client";

import { useState } from "react";
import { PRICING_COPY, type PlanCard, type PlanPeriod } from "../../lib/pricing-copy";

/**
 * The three plan cards with the monthly/annual billing toggle. Both periods'
 * prices and checkout links are always in the HTML (shown or hidden by
 * data-billing / data-period rules in app/pages.css), so the page carries the
 * full price set without JavaScript too.
 */

function Figure({ period, periodKey }: { period: PlanPeriod; periodKey: "month" | "year" }) {
  return (
    <div className="plan-figure" data-period={periodKey}>
      <span className="plan-amount">{period.amount}</span>
      {period.was ? <s className="plan-was">{period.was}</s> : null}
      {period.per ? <span className="plan-per">{period.per}</span> : null}
      {period.note ? <span className="plan-note">{period.note}</span> : null}
    </div>
  );
}

function Cta({ href, label, period, productId }: { href: string; label: string; period: "month" | "year"; productId: string }) {
  const checkout = href.startsWith("/api/");
  return (
    <a
      className="btn btn-primary plan-cta"
      data-period={period}
      href={href}
      {...(checkout ? { "data-shipsite-checkout": "", "data-product": productId } : {})}
    >
      {label}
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
      <Figure period={plan.figure.month} periodKey="month" />
      <Figure period={plan.figure.year} periodKey="year" />
      {body ? <p className="plan-desc">{body}</p> : null}
      {plan.id === "free" ? (
        <div className="plan-buys">
          <a className="btn btn-primary plan-cta" href={plan.ctas.month.href}>
            {plan.ctas.month.label}
          </a>
        </div>
      ) : (
        <div className="plan-buys">
          <Cta href={plan.ctas.month.href} label={plan.ctas.month.label} period="month" productId={plan.id} />
          <Cta href={plan.ctas.year.href} label={plan.ctas.year.label} period="year" productId={`${plan.id}-annual`} />
        </div>
      )}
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
    </div>
  );
}
