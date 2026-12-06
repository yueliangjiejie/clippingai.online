import type { Metadata } from "next";
import { Container, Section, Points, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import copy from "@/content/pricing.json";

export const metadata: Metadata = { title: copy.title, description: copy.description };

/** Render the approved copy's [label](/href/) links inline. */
function Copy({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        return m ? (
          <a key={i} href={m[2]}>{m[1]}</a>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </>
  );
}

export default function PricingPage() {
  const plans = copy.sections.find((s) => s.id === "plans");
  const comparison = copy.sections.find((s) => s.id === "comparison");
  const table = comparison?.table;

  return (
    <>
      <SiteHeader />
      <main id="main">
        <Section id="intro" level={1} className="hero">
          <Container>
            <h1 className="hero-title">{copy.h1}</h1>
            <p className="lead hero-text">{copy.heroText}</p>
          </Container>
        </Section>

        <Section id="plans" title={plans?.title} lead={plans?.body}>
          <div className="plan-cards">
            {(plans?.items ?? []).map((item, i) => {
              return (
                <article key={item.title} className="plan-card" data-plan={item.title.toLowerCase().replace(/\s+/g, "-")}>
                  <h3>{item.title}</h3>
                  <p className="plan-price">
                    {i === 0 && <span className="price-big">$0</span>}
                    {i === 1 && <span className="price-big">$12<span className="price-unit">/month</span></span>}
                    {i === 2 && (
                      <>
                        <span className="price-big">$10<span className="price-unit">/month</span></span>
                        <span className="price-note">billed $120 yearly</span>
                      </>
                    )}
                  </p>
                  <p><Copy text={item.body} /></p>
                  {i === 0 ? (
                    <a className="btn-primary plan-buy" href="/">Start free</a>
                  ) : (
                    <p className="plan-coming-soon">Starter checkout opens soon — accounts are not live yet.</p>
                  )}
                </article>
              );
            })}
          </div>
          <p className="smallprint">The free plan needs no account and no card. Starter's prices shown here are what it will charge when checkout opens.</p>
        </Section>

        {comparison && table ? (
          <Section id="comparison" title={comparison.title} lead={comparison.body} band>
            <table className="compare-table">
              <caption>{table.caption}</caption>
              <thead>
                <tr>
                  <th scope="col"></th>
                  {table.columns.map((c) => <th scope="col" key={c}>{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.cells[0]}>
                    <th scope="row">{row.cells[0]}</th>
                    {table.columns.map((_, ci) => (
                      <td key={ci}>{row.cells[ci + 1] ?? "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="smallprint">
              Checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>
            </p>
          </Section>
        ) : null}

        <Section id="faq" title="Pricing questions" band>
          <div className="faq">
            {copy.faq.map((item) => (
              <details key={item.question} className="faq-item">
                <summary>{item.question}</summary>
                <p><Copy text={item.answer} /></p>
              </details>
            ))}
          </div>
        </Section>

        <Closing
          id="close"
          title="Try the free clipper first"
          line="The free plan needs no account: drop in a video and see your ranked clips in this tab before you decide."
          action={<a className="btn-primary" href="/">Start free</a>}
        />
      </main>
      <SiteFooter />

    </>
  );
}
