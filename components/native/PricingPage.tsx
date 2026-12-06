import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { InlineText, PageSections } from "./PageBlocks";
import { PRICING_COPY } from "../../lib/pricing-copy";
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
                    <ul className="pg-plan-cards grid gap-4 md:grid-cols-3 list-none p-0">
                      {(section.items ?? []).map((plan) => {
                        const isFree = (plan.title ?? "").startsWith("免费版");
                        return (
                          <li key={plan.title ?? "plan"} className="pg-plan-card rounded-panel bg-surface p-group">
                            {plan.title ? <h3 className="text-heading">{plan.title}</h3> : null}
                            {plan.body ? (
                              <p className="pg-plan-body">
                                <InlineText text={plan.body} />
                              </p>
                            ) : null}
                            {isFree ? (
                              <a className="btn btn-primary" href="/">
                                免费开始剪辑
                              </a>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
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
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
