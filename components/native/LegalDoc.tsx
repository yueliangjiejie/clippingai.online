import type { Metadata } from "next";
import { Container, Section, Points } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import type { ReactNode } from "react";

/** Render the approved copy's [label](/href/) links inline. */
function Copy({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (m) return <a key={i} href={m[2]}>{m[1]}</a>;
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

type LegalSection = {
  id: string;
  title: string;
  body?: string;
  items?: Array<{ title: string; body: string }>;
  steps?: Array<{ title: string; body: string }>;
  table?: {
    caption: string;
    columns: string[];
    rows: Array<{ cells: string[] }>;
    lastCheckedAt?: string;
  };
};

type LegalCopy = {
  title: string;
  description: string;
  h1: string;
  heroText?: string;
  sections: LegalSection[];
  faq?: Array<{ question: string; answer: string }>;
  schema?: unknown;
};

function TableBlock({ table }: { table: NonNullable<LegalSection["table"]> }) {
  const rows: ReactNode[] = [];
  for (const row of table.rows) {
    const cells: ReactNode[] = [];
    table.columns.forEach((_, ci) => cells.push(<td key={ci}>{row.cells[ci + 1] ?? "—"}</td>));
    rows.push(
      <tr key={row.cells[0]}>
        <th scope="row">{row.cells[0]}</th>
        {cells}
      </tr>
    );
  }
  return (
    <>
      <table className="compare-table">
        <caption>{table.caption}</caption>
        <thead>
          <tr>
            <th scope="col"></th>
            {table.columns.map((c) => (
              <th scope="col" key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
      {table.lastCheckedAt ? (
        <p className="smallprint">
          Checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>
        </p>
      ) : null}
    </>
  );
}

function LegalSectionBlock({ s }: { s: LegalSection }) {
  const band = s.id.startsWith("no-") ? false : undefined;
  const items = s.items
    ? s.items.map((i) => ({ title: i.title, text: <Copy text={i.body} />, key: i.title }))
    : undefined;
  const steps = s.steps
    ? s.steps.map((i) => ({ title: i.title, text: <Copy text={i.body} />, key: i.title }))
    : undefined;
  const lead = s.body ? <Copy text={s.body} /> : undefined;
  return (
    <Section id={s.id} title={s.title} lead={lead} band={band}>
      {items ? <Points items={items} /> : null}
      {steps ? <Points ordered items={steps} /> : null}
      {s.table ? <TableBlock table={s.table} /> : null}
    </Section>
  );
}

const faqItems = (faq: NonNullable<LegalCopy["faq"]>) => {
  const out: ReactNode[] = [];
  for (const item of faq) {
    out.push(
      <details key={item.question} className="faq-item">
        <summary>{item.question}</summary>
        <p><Copy text={item.answer} /></p>
      </details>
    );
  }
  return out;
};

/** A legal page: its approved copy, its sections in order, prose kept to a reading column. */
export function LegalDoc({ copy, before }: { copy: LegalCopy; before?: ReactNode }) {
  const sections: ReactNode[] = [];
  for (const s of copy.sections) sections.push(<LegalSectionBlock key={s.id} s={s} />);
  return (
    <>
      <SiteHeader />
      <main id="main">
        <Section id="intro" level={1} className="hero legal-hero">
          <Container>
            <h1 className="hero-title">{copy.h1}</h1>
            {copy.heroText ? <p className="lead hero-text">{copy.heroText}</p> : null}
          </Container>
        </Section>
        {before}
        {sections}
        {copy.faq && copy.faq.length ? (
          <Section id="faq" title="Questions" band>
            <div className="faq">{faqItems(copy.faq)}</div>
          </Section>
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}

export type { LegalCopy };
export const legalMetadata = (copy: { title: string; description: string }): Metadata => ({
  title: copy.title,
  description: copy.description,
});
