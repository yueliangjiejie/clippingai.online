import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { InlineText, PageSections } from "./PageBlocks";
import { PRICING_COPY, PRICING_PLANS } from "../../lib/pricing-copy";
import Link from "next/link";
import PlanCards from "./PlanCards";
import type { PageProps } from "./page-props";

/**
 * The pricing page is the one buyers know: the three plans side by side at the
 * price the buyer pays today, the billing toggle, one comparison table, the
 * billing questions, and a way back to the tool that costs nothing.
 */

type Section = {
  id?: string;
  title?: string;
  body?: string;
  items?: { title?: string; body?: string }[];
};

export default function PricingPage({ route, content, config }: PageProps) {
  const sections = ((content as unknown as { sections?: Section[] }).sections ?? []).slice();
  const faq = (content as unknown as { faq?: { question: string; answer: string }[] }).faq ?? [];

  return (
    <div className="page">
      <SiteHeader config={config} currentPath={route} />
      <main id="main" className="pg-doc pg-pricing">
        <div className="wrap">
          <header className="page-head">
            <h1>{content.h1 ?? content.title}</h1>
            {content.heroText ? (
              <p className="page-lede">
                <InlineText text={content.heroText} />
              </p>
            ) : null}
          </header>
        </div>

        <div className="pg-band">
          <div className="wrap pg-sections">
            {sections.map((section) =>
              section.id === "plans" ? (
                <section key={section.id} id="plans" className="pg-section pg-plans">
                  <div className="pg-section-head">
                    {section.title ? <h2>{section.title}</h2> : null}
                    {section.body ? (
                      <p className="pg-section-body">
                        <InlineText text={section.body} />
                      </p>
                    ) : null}
                  </div>
                  <PlanCards
                    plans={PRICING_PLANS}
                    bodies={Object.fromEntries(
                      (section.items ?? []).map((plan) => {
                        const name = (plan.title ?? "").split(" · ")[0]?.trim() ?? "";
                        const id = /pack|credit|minute/i.test(name)
                          ? "credits-300"
                          : /studio/i.test(name)
                            ? "studio"
                            : /pro/i.test(name)
                              ? "pro"
                              : "free";
                        return [id, plan.body];
                      })
                    )}
                  />
                  <p className="pg-section-body">
                    Already subscribed?{" "}
                    <a href="/api/pay/portal" data-shipsite-billing-portal="true">
                      Manage or cancel your subscription
                    </a>{" "}
                    in the billing portal — you keep access for the rest of the paid period.
                  </p>
                </section>
              ) : section.id === "faq" ? (
                <section key={section.id} id="faq" className="pg-section">
                  <div className="pg-section-head">
                    {section.title ? <h2>{section.title}</h2> : null}
                    {section.body ? (
                      <p className="pg-section-body">
                        <InlineText text={section.body} />
                      </p>
                    ) : null}
                  </div>
                  <ul className="pg-questions">
                    {faq.map((entry) => (
                      <li key={entry.question}>
                        <details>
                          <summary>{entry.question}</summary>
                          <p className="pg-item-body">
                            <InlineText text={entry.answer} />
                          </p>
                        </details>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <PageSections key={section.id} sections={[section] as never} />
              )
            )}
          </div>
        </div>

        <div className="wrap pg-end">
          <div>
            <h2 className="pg-end-title">{PRICING_COPY.endTitle}</h2>
            <p className="pg-end-body">{PRICING_COPY.endBody}</p>
          </div>
          <a className="btn btn-primary" href="/#workbench">
            {PRICING_COPY.endCta}
          </a>
        </div>

        <div className="wrap pg-end">
          <div>
            <h2 className="pg-end-title">Free, no watermark</h2>
            <p className="pg-end-body">
              Not ready to pay anything? The free tier already exports{" "}
              <Link href="/free-no-watermark/">watermark-free clips</Link> — see what it does before you
              decide on a plan.
            </p>
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
