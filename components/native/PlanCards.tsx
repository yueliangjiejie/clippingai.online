"use client";

import { useEffect, useState } from "react";
import { PRICING_COPY, type PlanCard, type PlanPeriod } from "../../lib/pricing-copy";

/**
 * The three plan cards with the monthly/annual billing toggle. Both periods'
 * prices are always in the HTML (shown or hidden by data-billing / data-period
 * rules in app/pages.css), so the page carries the full price set without
 * JavaScript too. Cloud checkout stays closed until service and billing are ready.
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

function Card({ plan, body, tier }: { tier?:string; plan: PlanCard; body?: string }) {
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
        {plan.id==="free"
          ? <a className="btn btn-primary plan-cta" href="/">{PRICING_COPY.freeCta}</a>
          : tier ? <a className="btn btn-primary plan-cta" href={"/api/pay/checkout?tier="+tier}>Subscribe {tier.endsWith("yearly")?"yearly":"monthly"}</a>
          : <span className="plan-note">Cloud sales closed</span>}
      </div>
    </li>
  );
}

export default function PlanCards({ plans, bodies }: { plans: PlanCard[]; bodies: Record<string, string | undefined> }) {
  const [tiers,setTiers]=useState<string[]>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    setFailed(new URLSearchParams(location.search).get("checkout")==="unavailable");
    fetch("/api/pay/plan").then(r=>r.json()).then(d=>setTiers(d.available_tiers || [])).catch(()=>{});
  },[]);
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
      {failed && <p role="alert">Checkout unavailable. No payment was taken. Try again later.</p>}
      <ul className="plan-cards">
        {plans.map((plan) => (
          <Card key={plan.id} plan={plan} tier={tiers.find(t=>t===plan.id+"-"+billing+"ly")} body={bodies[plan.id]} />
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
