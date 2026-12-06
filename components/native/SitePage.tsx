import type { ReactNode } from "react";
import Link from "next/link";
import type { PageContent, PageSection } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";
import { SITE_CSS } from "./SiteStyles";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";

export type NativePageProps = { route: { path: string }; content: PageContent; config: SiteConfig };

/** Frozen copy is written in light markdown ([label](/route/), **bold**).
 *  Render it as real elements, never as a bare string with brackets showing. */
export function renderCopy(text: string): ReactNode {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map((part, index) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) {
      const [, label, href] = link;
      return href.startsWith("/") ? (
        <Link key={index} href={href}>{label}</Link>
      ) : (
        <a key={index} href={href}>{label}</a>
      );
    }
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    return part;
  });
}

/** The whole page: skip link, header, main, footer, plus the site's own CSS. */
export function PageShell({ config, children }: { config: SiteConfig; children: ReactNode }) {
  return (
    <>
      <style>{SITE_CSS}</style>
      <a className="skip-link" href="#main">Skip to content</a>
      <SiteHeader config={config} />
      <main id="main">{children}</main>
      <SiteFooter config={config} />
    </>
  );
}

export function PageHero({ content, children }: { content: PageContent; children?: ReactNode }) {
  return (
    <header className="page-hero">
      <div className="page-hero-inner">
        {content.eyebrow ? <p className="eyebrow">{content.eyebrow}</p> : null}
        <h1>{content.h1}</h1>
        <p className="lead">{renderCopy(content.heroText)}</p>
        {children}
      </div>
    </header>
  );
}

export function CtaRow({ content }: { content: PageContent }) {
  return (
    <div className="cta-row">
      {content.ctas.map((cta) =>
        cta.action === "checkout" ? (
          // The site launches free first: no checkout control anywhere yet.
          <span key={cta.href} className="cta-soon">{cta.label} — coming soon</span>
        ) : (
          <a key={cta.href} className={cta.primary ? "btn btn-primary" : "btn"} style={cta.primary ? { background: "var(--accent)", color: "#241A05", borderColor: "transparent" } : { background: "var(--surface)", color: "var(--text)", borderColor: "var(--line)" }} href={cta.href}>
            {cta.label}
          </a>
        ),
      )}
    </div>
  );
}

function SectionBody({ section }: { section: PageSection }) {
  return (
    <>
      {section.body ? <p className="section-body">{renderCopy(section.body)}</p> : null}
      {section.items?.length ? (
        <div className="card-grid">
          {section.items.map((item) => (
            <div className="card" key={item.title}>
              <h3>{renderCopy(item.title)}</h3>
              <p>{renderCopy(item.body)}</p>
            </div>
          ))}
        </div>
      ) : null}
      {section.steps?.length ? (
        <ol className="steps">
          {section.steps.map((step) => (
            <li key={step.title}>
              <div>
                <strong>{renderCopy(step.title)}</strong>
                <span>{renderCopy(step.body)}</span>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {section.table ? (
        <div className="table-wrap">
          <table className="page-table">
            {section.table.caption ? <caption>{section.table.caption}</caption> : null}
            <thead>
              <tr>{section.table.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
            </thead>
            <tbody>
              {section.table.rows.map((row, index) => (
                <tr key={row.recordKey ?? index}>
                  {row.cells.map((cell, i) => (
                    <td key={i}>{i === 0 ? <strong>{renderCopy(cell)}</strong> : renderCopy(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}

function Plans({ section }: { section: PageSection }) {
  return (
    <>
      {section.body ? <p className="section-body">{renderCopy(section.body)}</p> : null}
      <div className="card-grid">
        {section.items?.map((plan) => {
          const free = /free|\$0/i.test(plan.title);
          return (
            <div className="card" key={plan.title}>
              <h3>{renderCopy(plan.title)}</h3>
              <span className="plan-chip" data-free={free ? "" : undefined}>
                {free ? "Free · no account needed" : "Coming soon — payments not open yet"}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function PageSections({ content }: { content: PageContent }) {
  return (
    <article className="page-body">
      {content.sections.map((section) => (
        <section className="page-section" id={section.id} key={section.id} aria-labelledby={`${section.id}-title`}>
          <h2 id={`${section.id}-title`}>{section.title}</h2>
          {section.id === "plans" ? <Plans section={section} /> : <SectionBody section={section} />}
        </section>
      ))}
      {content.faq?.length ? (
        <section className="page-section" id="faq" aria-labelledby="faq-title">
          <h2 id="faq-title">Frequently asked questions</h2>
          <dl className="faq">
            {content.faq.map((entry) => (
              <div key={entry.question}>
                <dt>{renderCopy(entry.question)}</dt>
                <dd>{renderCopy(entry.answer)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </article>
  );
}
