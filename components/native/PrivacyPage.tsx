import type { PageProps } from "./page-props";
import { renderCopy } from "../site/render-copy";

export default function PrivacyPage({ content }: PageProps) {
  const { h1, heroText, ctas = [], sections = [], faq = [] } = content;

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
      >
        Skip to main content
      </a>
      <main id="main" className="bg-background text-foreground">
        <div className="mx-auto max-w-[36em] px-6 py-12 sm:px-8 md:py-16">
          <article className="leading-[1.8]">
            <h1 className="text-display leading-tight">{renderCopy(h1)}</h1>
            <p className="mt-6 text-lead">{renderCopy(heroText)}</p>

            {ctas.length > 0 && (
              <div className="mt-8 flex flex-wrap gap-4">
                {ctas.map((cta, index) => (
                  <a
                    key={index}
                    href={cta.href}
                    className={
                      cta.primary
                        ? "inline-flex h-12 items-center justify-center rounded-control bg-accent px-6 text-on-accent hover:opacity-90"
                        : "inline-flex h-12 items-center justify-center rounded-control border border-line px-6 text-foreground hover:opacity-90"
                    }
                  >
                    {cta.label}
                  </a>
                ))}
              </div>
            )}

            <div className="mt-12 space-y-12">
              {sections.map((section) => (
                <section key={section.id} id={section.id}>
                  <h2 className="text-title">{renderCopy(section.title)}</h2>
                  <p className="mt-4">{renderCopy(section.body)}</p>
                  {section.items && section.items.length > 0 && (
                    <ul className="mt-6 space-y-6">
                      {section.items.map((item, index) => (
                        <li key={index}>
                          <h3 className="text-heading">{renderCopy(item.title)}</h3>
                          <p className="mt-2">{renderCopy(item.body)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>

            {faq.length > 0 && (
              <section className="mt-16" aria-labelledby="faq-heading">
                <h2 id="faq-heading" className="text-title">FAQ</h2>
                <div className="mt-6 space-y-8">
                  {faq.map((item, index) => (
                    <div key={index}>
                      <h3 className="text-heading">{renderCopy(item.question)}</h3>
                      <p className="mt-2">{renderCopy(item.answer)}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </article>
        </div>
      </main>
    </>
  );
}
