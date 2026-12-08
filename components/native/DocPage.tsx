import Link from "next/link";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { PageFaq, PageSections } from "./PageBlocks";
import type { PageProps } from "./page-props";

/**
 * A policy page: the visitor came to read one document about this site and to
 * find the way to ask about it. So the title and lede stand at the top, the
 * approved sections follow in their order, and the way to the people is at the
 * end of the reading, where the question arises.
 */
export function DocPage({ content, config, route }: PageProps) {
  const contact = config.nav?.find((item) => item.href === "/contact/");
  return (
    <div className="page">
      <SiteHeader config={config} currentPath={route} />
      <main className="pg-doc" id="main">
        <div className="wrap">
          <div className="page-head">
            <h1 className="page-title">{content.h1 ?? content.title}</h1>
            {content.description ? <p className="page-lede">{content.description}</p> : null}
          </div>
        </div>
        <div className="pg-band">
          <div className="wrap">
            <PageSections sections={content.sections} />
            <PageFaq faq={content.faq} />
            {contact?.label ? (
              <p className="pg-doc-foot">
                <Link href="/contact/">{contact.label}</Link>
              </p>
            ) : null}
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
