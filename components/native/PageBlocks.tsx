import Link from "next/link";
import type { ReactNode } from "react";
import type { PageSection } from "../../lib/content";

/**
 * The shared renderer for the approved copy: a page maps over
 * `content.sections` in the order the owner keeps in content/<page>.json and
 * gets the same markup for every kind of block. Nothing here invents copy —
 * it only decides how a title, a body, a list of items, a numbered sequence,
 * a table, a picture or a video are set.
 */

type TableShape = NonNullable<PageSection["table"]>;
type SectionText = string | undefined;

const INLINE = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/** Approved copy links pages with `[label](/route/)`; render those as links,
 *  everything else as text (never dangerouslySetInnerHTML). */
export function InlineText({ text }: { text: SectionText }) {
  const value = String(text ?? "");
  if (!value) return null;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  INLINE.lastIndex = 0;
  let match = INLINE.exec(value);
  while (match) {
    const label = match[1] ?? "";
    const href = match[2] ?? "";
    if (match.index > cursor) nodes.push(value.slice(cursor, match.index));
    nodes.push(
      href.startsWith("/") ? (
        <Link key={`l${match.index}`} href={href}>
          {label}
        </Link>
      ) : (
        <a key={`l${match.index}`} href={href} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ),
    );
    cursor = match.index + match[0].length;
    match = INLINE.exec(value);
  }
  if (cursor < value.length) nodes.push(value.slice(cursor));
  return <>{nodes}</>;
}

function CheckedDate({ value }: { value: string }) {
  const day = value.slice(0, 10);
  return (
    <figcaption className="pg-checked">
      Last checked <time dateTime={value}>{day}</time>
    </figcaption>
  );
}

export function TableBlock({ table }: { table: TableShape }) {
  const columns = table.columns ?? [];
  const rows = table.rows ?? [];
  return (
    <figure className="pg-tableblock">
      <div className="pg-tablescroll">
        <table className="pg-table">
          {table.caption ? <caption>{table.caption}</caption> : null}
          <thead>
            <tr>
              {columns.map((col, i) => (
                <th key={`c${i}`} scope="col">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={`r${ri}`}>
                {(row.cells ?? []).map((cell, ci) =>
                  ci === 0 ? (
                    <th key={`d${ci}`} scope="row">
                      <InlineText text={cell} />
                    </th>
                  ) : (
                    <td key={`d${ci}`}>
                      <InlineText text={cell} />
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.lastCheckedAt ? <CheckedDate value={table.lastCheckedAt} /> : null}
    </figure>
  );
}

export function PageSectionBlock({
  section,
  headingLevel = 2,
}: {
  section: PageSection;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const items = section.items ?? [];
  const steps = section.steps ?? [];
  const hasTable = Boolean(section.table);
  return (
    <section className="pg-section" id={section.id} aria-labelledby={`${section.id}-h`}>
      <div className="pg-section-head">
        <Heading id={`${section.id}-h`}>{section.title}</Heading>
        {section.body ? (
          <p className="pg-section-body">
            <InlineText text={section.body} />
          </p>
        ) : null}
      </div>
      {items.length ? (
        <ul className="pg-items">
          {items.map((item, i) => (
            <li key={`i${i}`}>
              <p className="pg-item-title">{item.title}</p>
              <p className="pg-item-body">
                <InlineText text={item.body} />
              </p>
              {item.points?.length ? (
                <ul className="pg-points">
                  {item.points.map((p, pi) => (
                    <li key={`p${pi}`}>
                      <InlineText text={p} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {steps.length ? (
        <ol className="pg-steps">
          {steps.map((step, i) => (
            <li key={`s${i}`}>
              <p className="pg-step-title">{step.title}</p>
              {step.body ? (
                <p className="pg-step-body">
                  <InlineText text={step.body} />
                </p>
              ) : null}
              {step.points?.length ? (
                <ul className="pg-points">
                  {step.points.map((p, pi) => (
                    <li key={`p${pi}`}>
                      <InlineText text={p} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {section.image ? (
        <figure className="pg-figure">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={section.image.src} alt={section.image.alt ?? ""} loading="lazy" decoding="async" />
          {section.image.caption ? <figcaption>{section.image.caption}</figcaption> : null}
        </figure>
      ) : null}
      {hasTable && section.table ? <TableBlock table={section.table} /> : null}
    </section>
  );
}

export function PageSections({
  sections,
  className = "",
}: {
  sections?: PageSection[];
  className?: string;
}) {
  const list = sections ?? [];
  if (!list.length) return null;
  return (
    <div className={`pg-sections ${className}`.trim()}>
      {list.map((section) => (
        <PageSectionBlock key={section.id} section={section} />
      ))}
    </div>
  );
}

export function PageFaq({
  faq,
  title = "FAQ",
}: {
  faq?: { question: string; answer: string }[];
  title?: string;
}) {
  const list = faq ?? [];
  if (!list.length) return null;
  return (
    <section className="pg-faq" aria-labelledby="faq-h">
      <h2 id="faq-h">{title}</h2>
      <div className="pg-faq-list">
        {list.map((item, i) => (
          <details className="pg-faq-item" key={`f${i}`}>
            <summary>{item.question}</summary>
            <p>
              <InlineText text={item.answer} />
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
