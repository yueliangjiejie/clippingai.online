import type { ReactNode } from "react";
import type { Route } from "../../lib/site-config";
import { entityIconPath, resolveHref } from "../../lib/content";
import type { PageCta, PageTable } from "../../lib/content";
import type { PageProps } from "./page-props";
import styles from "./CookiesPage.module.css";

const MARKDOWN_LINK = /\[([^\]]{1,120})\]\(([^)\s]+)\)/g;

function renderCopy(text: string | undefined, routes: Route[]): ReactNode {
  if (!text) return null;
  const parts: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  let match: RegExpExecArray | null;
  MARKDOWN_LINK.lastIndex = 0;
  while ((match = MARKDOWN_LINK.exec(text)) !== null) {
    if (match.index > cursor) parts.push(text.slice(cursor, match.index));
    const label = match[1];
    const raw = match[2];
    const href = raw.startsWith("http") ? raw : resolveHref(raw, routes);
    parts.push(
      <a
        key={key++}
        href={href}
        target={raw.startsWith("http") ? "_blank" : undefined}
        rel={raw.startsWith("http") ? "nofollow noopener" : undefined}
        className={styles.copyLink}
      >
        {label}
      </a>
    );
    cursor = match.index + match[0].length;
  }
  if (parts.length === 0) return text;
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

function renderTable(table: PageTable): ReactNode {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className={styles.caption}>{table.caption}</caption>
        <thead className={styles.thead}>
          <tr className={styles.theadRow}>
            {table.columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => {
            const icon = entityIconPath(row.recordKey);
            return (
              <tr key={rowIndex} className={styles.row}>
                {row.cells.map((cell, cellIndex) => {
                  const label = table.columns[cellIndex];
                  if (cellIndex === 0) {
                    return (
                      <th key={cellIndex} scope="row" data-label={label} className={styles.nameCell}>
                        {icon ? <img src={icon} alt="" aria-hidden="true" className={styles.entityIcon} /> : null}
                        {cell}
                      </th>
                    );
                  }
                  return (
                    <td key={cellIndex} data-label={label}>
                      {cell}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function CookiesPage({ content, config }: PageProps) {
  return (
    <>
      <a href="#main" className={styles.skipLink}>
        Skip to main content
      </a>
      <main id="main" className={`${styles.page} bg-background text-foreground`}>
        <div className={styles.inner}>
          <article>
            <h1 className={`text-display ${styles.h1}`}>{content.h1}</h1>
            <p className={`text-lead ${styles.lead}`}>{renderCopy(content.heroText, config.routes)}</p>
            {content.ctas?.length ? (
              <div className={styles.ctaRow}>
                {content.ctas.map((cta: PageCta) =>
                  cta.primary ? (
                    <a key={cta.href} href={cta.href} className={`${styles.primaryCta} bg-accent text-on-accent rounded-control`}>
                      {cta.label}
                    </a>
                  ) : (
                    <a key={cta.href} href={cta.href} className={`${styles.secondaryCta} text-foreground rounded-control`}>
                      {cta.label}
                    </a>
                  )
                )}
              </div>
            ) : null}
            {content.sections?.map((section) => (
              <section key={section.id} id={section.id} className={styles.section} aria-labelledby={`${section.id}-heading`}>
                <h2 id={`${section.id}-heading`} className={`text-title ${styles.sectionTitle}`}>
                  {section.title}
                </h2>
                {section.body ? <p className={styles.sectionBody}>{renderCopy(section.body, config.routes)}</p> : null}
                {section.table ? renderTable(section.table) : null}
                {section.steps?.length ? (
                  <ol className={styles.steps}>
                    {section.steps.map((step) => (
                      <li key={step.title} className={styles.step}>
                        <h3 className={styles.stepTitle}>{step.title}</h3>
                        <p className={styles.stepBody}>{renderCopy(step.body, config.routes)}</p>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </section>
            ))}
            {content.faq?.length ? (
              <section id="faq" className={styles.section} aria-labelledby="faq-heading">
                <h2 id="faq-heading" className={`text-title ${styles.sectionTitle}`}>
                  FAQ
                </h2>
                <div className={styles.faqList}>
                  {content.faq.map((entry) => (
                    <div key={entry.question} className={styles.faqItem}>
                      <h3 className={styles.faqQuestion}>{entry.question}</h3>
                      <p className={styles.sectionBody}>{renderCopy(entry.answer, config.routes)}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        </div>
      </main>
    </>
  );
}
