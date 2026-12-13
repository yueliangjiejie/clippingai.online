import type { ReactNode } from "react";

import { uiStringsFor } from "../../lib/ui-strings";
import { ContactForm } from "./ContactForm";
import { TableBlock } from "./PageBlocks";
import type { PageProps } from "./page-props";

/**
 * The contact page's job: get the visitor's question into the owner's inbox.
 * So the form is the first thing on the page, beside what to send and how soon
 * an answer comes; the approved copy follows it.
 *
 * This route draws its own chrome and copy blocks instead of the shared
 * SiteChrome/PageBlocks, which on a paid build would carry a buy control the
 * free-first launch must not show on /contact/.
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

function ContactHeader({ config, currentPath }: { config: PageProps["config"]; currentPath: PageProps["route"] }) {
  return (
    <header className="site-header bg-background text-foreground">
      <div className="wrap">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 sm:h-16 sm:flex-nowrap sm:gap-6 sm:py-0">
          <a href="/" className="site-brand whitespace-nowrap text-lg font-semibold tracking-wide">
            {config.brandName}
          </a>
          <nav aria-label="Main navigation" className="site-nav flex items-center gap-4">
            {config.nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="site-nav-link text-sm hover:opacity-90"
                aria-current={item.href === currentPath.path ? "page" : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <a
            href="/"
            className="site-start inline-flex h-12 items-center justify-center whitespace-nowrap rounded-control border-2 border-foreground px-3 text-sm font-medium text-foreground hover:opacity-90 sm:px-5"
          >
            Start clipping
          </a>
        </div>
      </div>
    </header>
  );
}

function ContactFooter({ config }: { config: PageProps["config"] }) {
  return (
    <footer className="site-footer border-t border-line bg-background text-foreground">
      <div className="wrap">
        <div className="flex flex-col gap-4 py-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="site-footer-brand text-sm">{config.brandName}</p>
          <nav aria-label="Footer navigation" className="site-footer-nav flex flex-wrap gap-4">
            {config.nav.map((item) => (
              <a key={item.href} href={item.href} className="site-footer-link text-sm hover:opacity-90">
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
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
      <ContactHeader config={config} currentPath={route} />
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
      <ContactFooter config={config} />
    </div>
  );
}
