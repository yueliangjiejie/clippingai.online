import type { PageProps } from "./page-props";
import { renderCopy } from "../site/render-copy";

const PRIMARY_CTA_CLASS =
  "inline-flex h-12 items-center justify-center rounded-control bg-accent px-6 text-base font-medium text-on-accent hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const SECONDARY_CTA_CLASS =
  "inline-flex h-12 items-center justify-center rounded-control border-2 border-line px-6 text-base text-foreground hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export default function TermsPage(props: PageProps) {
  const { content } = props;
  const sections = content.sections ?? [];
  const faq = content.faq ?? [];
  const ctas = content.ctas ?? [];

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
      >
        Skip to main content
      </a>
      <main id="main" className="bg-background text-foreground p-section">
        <article className="mx-auto w-full max-w-3xl">
          <header className="flex flex-col gap-group">
            <h1 className="text-display">{content.h1}</h1>
            <p className="text-lead">{renderCopy(content.heroText)}</p>
            {ctas.length > 0 ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
                {ctas.map((cta) => (
                  <a
                    key={cta.href}
                    href={cta.href}
                    className={cta.primary ? PRIMARY_CTA_CLASS : SECONDARY_CTA_CLASS}
                  >
                    {cta.label}
                  </a>
                ))}
              </div>
            ) : null}
          </header>

          <div className="mt-section flex flex-col gap-group">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="flex flex-col gap-related">
                <h2 className="text-title">{section.title}</h2>
                {section.body ? (
                  <p className="text-[17px] leading-[1.75]">{renderCopy(section.body)}</p>
                ) : null}
                {section.items?.map((item) => (
                  <div key={item.title} className="flex flex-col gap-2">
                    <h3 className="text-heading">{item.title}</h3>
                    <p className="text-[17px] leading-[1.75]">{renderCopy(item.body)}</p>
                  </div>
                ))}
              </section>
            ))}
          </div>

          {faq.length > 0 ? (
            <section className="mt-section flex flex-col gap-group" aria-labelledby="faq-heading">
              <h2 id="faq-heading" className="text-title">
                FAQ
              </h2>
              {faq.map((entry) => (
                <div key={entry.question} className="flex flex-col gap-2">
                  <h3 className="text-heading">{renderCopy(entry.question)}</h3>
                  <p className="text-[17px] leading-[1.75]">{renderCopy(entry.answer)}</p>
                </div>
              ))}
            </section>
          ) : null}
        </article>
      </main>
    </>
  );
}
