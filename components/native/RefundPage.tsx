import type { ReactNode } from "react";
import { resolveHref } from "../../lib/content";
import type { PageProps } from "./page-props";
import styles from "./RefundPage.module.css";

function renderCopy(text: string): ReactNode[] {
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const href = match[2];
    const external = /^https?:\/\//i.test(href);
    nodes.push(
      <a key={key++} href={href} {...(external ? { rel: "nofollow noopener" } : {})}>
        {match[1]}
      </a>
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

const CTA_PRIMARY_CLASS =
  "inline-flex h-12 items-center justify-center rounded-control bg-accent px-6 font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2";
const CTA_SECONDARY_CLASS =
  "inline-flex h-12 items-center justify-center rounded-control border-2 border-line bg-transparent px-6 text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2";

export default function RefundPage({ content, config }: PageProps) {
  const { sections, faq } = content;
  return (
    <main id="main" className="bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
      >
        Skip to main content
      </a>
      <article className={styles.page}>
        <header>
          <h1 className="text-display">{content.h1}</h1>
          <p className="mt-4 max-w-[48ch] text-lead text-foreground tabular-nums">
            {renderCopy(content.heroText)}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {content.ctas.map((cta) => (
              <a
                key={cta.label}
                href={resolveHref(cta.href, config.routes)}
                className={cta.primary === true ? CTA_PRIMARY_CLASS : CTA_SECONDARY_CLASS}
              >
                {renderCopy(cta.label)}
              </a>
            ))}
          </div>
        </header>

        {sections.map((section) => {
          const table = section.table;
          return (
            <section key={section.id} id={section.id} className="mt-section">
              <h2 className="text-title">{renderCopy(section.title)}</h2>
              <p className="mt-3 max-w-[48ch] text-foreground tabular-nums">
                {renderCopy(section.body)}
              </p>

              {section.items && section.items.length > 0 && (
                <div className="mt-group space-y-6">
                  {section.items.map((item) => (
                    <div key={item.title}>
                      <h3 className="text-heading">{renderCopy(item.title)}</h3>
                      <p className="mt-2 max-w-[48ch] text-foreground tabular-nums">
                        {renderCopy(item.body)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {section.steps && section.steps.length > 0 && (
                <ol className="mt-group list-decimal space-y-6 pl-6">
                  {section.steps.map((step) => (
                    <li key={step.title} className="max-w-[48ch]">
                      <h3 className="text-heading">{renderCopy(step.title)}</h3>
                      <p className="mt-2 text-foreground tabular-nums">{renderCopy(step.body)}</p>
                    </li>
                  ))}
                </ol>
              )}

              {table && (
                <div className="mt-group rounded-panel bg-surface p-6">
                  <h3 className="text-heading">{renderCopy(table.caption ?? "")}</h3>
                  <table className={`${styles.table} mt-4`}>
                    <thead>
                      <tr>
                        {table.columns.map((column) => (
                          <th key={column} scope="col">
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row, rowIndex) => (
                        <tr key={rowIndex} className="odd:bg-surface-alt">
                          {row.cells.map((cell, cellIndex) => (
                            <td
                              key={cellIndex}
                              data-label={table.columns[cellIndex]}
                              className={cellIndex === 0 ? "font-semibold tabular-nums" : "tabular-nums"}
                            >
                              {renderCopy(cell)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {table.lastCheckedAt ? (
                    <p className="mt-4 text-sm text-muted tabular-nums">Last updated: {table.lastCheckedAt}</p>
                  ) : null}
                </div>
              )}
            </section>
          );
        })}

        {faq && faq.length > 0 && (
          <section id="faq" className="mt-section">
            <h2 className="text-title">FAQ</h2>
            <dl className="mt-group max-w-[48ch] space-y-6">
              {faq.map((entry) => (
                <div key={entry.question} className="space-y-2">
                  <dt className="font-semibold text-foreground tabular-nums">{renderCopy(entry.question)}</dt>
                  <dd className="text-foreground tabular-nums">{renderCopy(entry.answer)}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </article>
    </main>
  );
}
