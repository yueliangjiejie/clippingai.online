import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { PageFaq, PageSections, InlineText } from "./PageBlocks";
import type { PageProps } from "./page-props";
import Link from "next/link";

type Cta = { label?: string; href?: string };

/**
 * The "free, no watermark" guide: the approved copy in
 * content/free-no-watermark.json, rendered with the site's own section and
 * FAQ blocks, the same chrome and type as /pricing/. No tool surface of its
 * own — its buttons lead back to the workbench on the home page.
 */
export default function GuidePage({ route, content, config }: PageProps) {
  const ctas = ((content as unknown as { ctas?: Cta[] }).ctas ?? []).filter((cta) => cta.href);
  const rawSections = (content as unknown as { sections?: never[] }).sections ?? [];
  const order = (content as unknown as { order?: string[] }).order;
  const sections =
    order && order.length
      ? [...rawSections].sort(
          (a, b) =>
            order.indexOf((a as { id?: string }).id ?? "") - order.indexOf((b as { id?: string }).id ?? "")
        )
      : rawSections;

  return (
    <div className="page">
      <SiteHeader config={config} currentPath={route} />
      <main id="main" className="pg-doc">
        <div className="wrap">
          <header className="page-head">
            <h1>{content.h1 ?? content.title}</h1>
            {content.heroText ? (
              <p className="page-lede">
                <InlineText text={content.heroText} />
              </p>
            ) : null}
            {ctas.length ? (
              <div className="page-ctas">
                {ctas.map((cta, i) => (
                  <Link key={cta.href} className={i === 0 ? "btn btn-primary" : "btn"} href={cta.href ?? "/"}>
                    {cta.label ?? "Open the tool"}
                  </Link>
                ))}
              </div>
            ) : null}
          </header>
        </div>

        <div className="pg-band">
          <div className="wrap">
            <PageSections sections={sections} />
          </div>
        </div>

        <div className="wrap">
          <PageFaq faq={(content as unknown as { faq?: { question: string; answer: string }[] }).faq} />
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
