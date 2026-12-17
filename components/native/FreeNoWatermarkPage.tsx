import Link from "next/link";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import { InlineText, PageFaq, PageSections } from "./PageBlocks";
import StudioBench from "./StudioBench";
import type { PageProps } from "./page-props";

type Cta = { label?: string; href?: string; primary?: boolean };

/**
 * The "free, no watermark" page. The comp puts the working tool on the page
 * itself — h1, then the workbench card, then the quiet status strip — so a
 * visitor who searched for a free clipper never has to leave to run one. The
 * approved prose follows on the band (why free, honest limits, FAQ) and the
 * page closes with an action back to this page's own tool.
 */
export default function FreeNoWatermarkPage({ route, content, config }: PageProps) {
  const strings = uiStringsFor(config.language);
  const ctas = ((content as unknown as { ctas?: Cta[] }).ctas ?? []).filter((cta) => cta.href);
  const sections = (content as unknown as { sections?: never[] }).sections ?? [];

  return (
    <div className="page page-free">
      <SiteHeader config={config} currentPath={route} />
      <main id="main">
        <div className="wrap home-stage">
          <div className="home-title">
            <h1 className="hero-title" id="free-title">
              {content.h1 ?? content.title}
            </h1>
          </div>

          {(content as unknown as { toolIntro?: string }).toolIntro ? (
            <p className="hero-lede free-tool-intro">
              <InlineText text={(content as unknown as { toolIntro?: string }).toolIntro} />
            </p>
          ) : null}

          <div className="home-tool" id="free-bench">
            <StudioBench strings={strings} />
          </div>

          <p className="free-strip">{strings.freeStatusStrip}</p>

          <div className="home-lede">
            {content.heroText ? (
              <p className="hero-lede">
                <InlineText text={content.heroText} />
              </p>
            ) : null}
            {ctas.length ? (
              <p className="hero-links">
                {ctas.map((cta, i) => {
                  // The tool is on this page: the primary goes to it here,
                  // not to the home page copy of it.
                  const href = cta.primary ? "#free-bench" : (cta.href ?? "/");
                  return (
                    <Link
                      key={`${cta.href}-${i}`}
                      className={cta.primary ? "btn btn-primary hero-cta" : undefined}
                      href={href}
                    >
                      {cta.label ?? "Open the tool"}
                    </Link>
                  );
                })}
              </p>
            ) : null}
          </div>
        </div>

        <div className="pg-band">
          <div className="wrap">
            <PageSections sections={sections} />
            <PageFaq faq={(content as unknown as { faq?: { question: string; answer: string }[] }).faq} />
            <p className="pg-closing">
              <a href="#free-bench">Clip a video free</a>
            </p>
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
