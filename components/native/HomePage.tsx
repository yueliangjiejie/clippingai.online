import Link from "next/link";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import { InlineText, PageFaq, PageSections } from "./PageBlocks";
import StudioBench from "./StudioBench";
import type { PageProps } from "./page-props";

/**
 * The home page is the product. The first screen is one compact headline line
 * and the workbench card itself (the tool is the display); the lede and its
 * links sit under the tool, and the approved copy follows on the band in the
 * order content.home.json gives it, ending on an action back to the tool.
 */
export default function HomePage({ route, content, config }: PageProps) {
  const strings = uiStringsFor(config.language);
  const ctas = content.ctas ?? [];

  return (
    <div className="page page-home">
      <SiteHeader config={config} currentPath={route} />
      <main id="main">
        <div className="wrap home-stage">
          <div className="home-title">
            <h1 className="hero-title" id="home-title">
              {content.h1 ?? content.title}
            </h1>
          </div>

          <div className="home-tool" id="workbench">
            <StudioBench strings={strings} />
          </div>

          <div className="home-lede">
            {content.heroText ? (
              <p className="hero-lede">
                <InlineText text={content.heroText} />
              </p>
            ) : null}
            {ctas.length ? (
              <p className="hero-links">
                {ctas.map((cta, i) => (
                  <Link key={`${cta.href}-${i}`} href={cta.href}>
                    {cta.label}
                  </Link>
                ))}
              </p>
            ) : null}
          </div>
        </div>

        <div className="pg-band">
          <div className="wrap">
            <PageSections sections={content.sections} />
            <PageFaq faq={content.faq} />
            <p className="pg-closing">
              <a href="#workbench">Clip another video</a>
            </p>
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
