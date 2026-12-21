import Link from "next/link";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import { InlineText, PageFaq, PageSections } from "./PageBlocks";
import StudioBench from "./StudioBench";
import type { PageProps } from "./page-props";

type Cta = { label?: string; href?: string; primary?: boolean };

/**
 * The "podcast to shorts" page. Like the free-no-watermark page, the working
 * tool sits directly under the h1: audio podcasts (MP3/M4A) load through the
 * same local workbench, and a transcript paste box sits beside it for authors
 * who already have timed text. Nothing uploads and no account is required.
 * Prose, FAQ and the three internal links follow below the tool.
 */
export default function PodcastToShortsPage({ route, content, config }: PageProps) {
  const strings = uiStringsFor(config.language);
  const ctas = ((content as unknown as { ctas?: Cta[] }).ctas ?? []).filter((cta) => cta.href);
  const sections = (content as unknown as { sections?: never[] }).sections ?? [];

  return (
    <div className="page page-free">
      <SiteHeader config={config} currentPath={route} />
      <main id="main">
        <div className="wrap home-stage">
          <div className="home-title">
            <h1 className="hero-title" id="podcast-title">
              {content.h1 ?? content.title}
            </h1>
          </div>

          {(content as unknown as { toolIntro?: string }).toolIntro ? (
            <p className="hero-lede free-tool-intro">
              <InlineText text={(content as unknown as { toolIntro?: string }).toolIntro} />
            </p>
          ) : null}

          <div className="home-tool" id="podcast-bench">
            <StudioBench strings={strings} />
            <div className="field" style={{ marginTop: 16 }}>
              <label htmlFor="podcast-transcript">Or paste a transcript instead</label>
              <textarea
                id="podcast-transcript"
                name="podcast-transcript"
                placeholder="Paste a sentence-per-line transcript with timecodes like 0:12.0 — highlights are scored from text alone."
                aria-describedby="podcast-transcript-hint"
              />
              <p className="field-hint" id="podcast-transcript-hint">
                MP3 or M4A works too: the tool above transcribes it locally. Either way, nothing
                uploads and exports stay watermark-free.
              </p>
            </div>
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
                  // The tool is on this page: the primary CTA points at it
                  // here rather than sending visitors elsewhere.
                  const href = cta.primary ? "#podcast-bench" : (cta.href ?? "/");
                  return (
                    <Link
                      key={`${cta.href}-${i}`}
                      className={cta.primary ? "btn btn-primary hero-cta" : undefined}
                      href={href}
                    >
                      {cta.label ?? "Clip your episode"}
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
              <a href="#podcast-bench">Clip your episode now</a>
            </p>
          </div>
        </div>
      </main>
      <SiteFooter config={config} currentPath={route} />
    </div>
  );
}
