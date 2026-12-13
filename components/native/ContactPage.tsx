import type { ReactNode } from "react";

import { uiStringsFor } from "../../lib/ui-strings";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { ContactForm } from "./ContactForm";
import { TableBlock } from "./PageBlocks";
import type { PageProps } from "./page-props";

/**
 * The contact page's job: get the visitor's question into the owner's inbox.
 * So the form is the first thing on the page, beside what to send and how soon
 * an answer comes; the approved copy follows it. The shared chrome serves
 * every route, so the header and footer come from SiteChrome.
 */

function renderCopy(text: string): ReactNode[] {
  const parts = text.split(/(\[[^\]]+\]\([^)\s]+\))/g);
  return parts.map((part, index) => {
    const link = /^\[([^\]]+)\]\(([^)\s]+\))$/.exec(part);
    if (!link) return part;
    const label = link[1];
    const href = link[2];
    if (/^https:\/\//i.test(href)) {
      return (
        <a key={index} href={href} rel="nofollow noopener" target="_blank">
          {label}
        </a>
      );
    }
    return (
      <a key={index} href={href}>
        {label}
      </a>
    );
  });
}

export default function ContactPage({ content, config, route }: PageProps) {
  const strings = uiStringsFor();
  return (
    <div className="page bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
      >
        Skip to main content
      </a>
      <SiteHeader config={config} currentPath={route} />
      <main className="pg-doc" id="main">
        <div className="wrap">
          <div className="page-head">
            <h1 className="page-title">{content.h1 ?? content.title}</h1>
            {content.description ? <p className="page-lede">{content.description}</p> : null}
          </div>
          <div className="pg-contact">
            <ContactForm strings={strings} />
            <div className="pg-contact-copy">
              {content.sections.map((section) => (
                <section key={section.id} id={section.id} className="pg-section py-5">
                  <h2 className="pg-section-title text-title font-medium">{section.title}</h2>
                  <p className="pg-section-body mt-2 leading-7">{renderCopy(section.body)}</p>
                  {section.table ? <TableBlock table={section.table} /> : null}
                  {section.items && section.items.length > 0 ? (
                    <ul className="pg-section-items mt-4 space-y-3">
                      {section.items.map((item, index) => (
                        <li key={index} className="pg-section-item">
                          <h3 className="pg-item-title text-heading font-medium">{item.title}</h3>
                          <p className="pg-item-body mt-1 leading-7">{renderCopy(item.body)}</p>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ))}
            </div>
          </div>
        </div>
        <div className="pg-band">
          <div className="wrap">
            {content.faq && content.faq.length > 0 ? (
              <div className="pg-faq space-y-6 py-5">
                {content.faq.map((item, index) => (
                  <div key={index} className="pg-faq-item">
                    <h2 className="pg-faq-question text-title font-medium">{item.question}</h2>
                    <p className="pg-faq-answer mt-2 leading-7">{renderCopy(item.answer)}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
