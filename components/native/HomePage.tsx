import Link from "next/link";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import { InlineText, PageFaq, PageSections } from "./PageBlocks";
import StudioBench from "./StudioBench";
import type { PageProps } from "./page-props";

/**
 * The home page is the product. One grid holds the first screen: the headline
 * branch (7) and the 21:9 launch photo (5) share the top edge, the lede sits
 * under the headline, and the workbench card runs the full width beneath them.
 * On a phone the same grid reflows to headline → workbench → lede → photo, so
 * the tool's first action lands inside the first screen, not under the photo.
 * The approved copy follows on the paper band in the order content.home.json
 * gives it.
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

          <figure className="hero-figure">
            <img
              src="/images/home-workbench-hero.png"
              alt="At night an editor sits at a dark desk: the monitor shows a timeline-based editing interface, a laptop beside it shows indoor footage, and a desk lamp lights the tabletop."
              width={1880}
              height={1106}
            />
            <figcaption className="hero-cap">
              A late-night workbench: timeline, reframing and the finished clip all happen in one sitting.
            </figcaption>
          </figure>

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
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
