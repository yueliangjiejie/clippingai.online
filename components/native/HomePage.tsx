import { PageHero, PageSections, PageShell, CtaRow, renderCopy, type NativePageProps } from "./SitePage";
import { ClippingWorkbench } from "./Workbench";

/** The home page: the tool on the first screen (prussian-blue ground, one
 * workbench card, one primary action), the approved copy's sections below. */
export default function HomePage({ content, config }: NativePageProps) {
  return (
    <PageShell config={config}>
      <section className="home-hero" aria-labelledby="home-hero-title">
        <p className="eyebrow">{content.eyebrow}</p>
        <h1 id="home-hero-title">{content.h1}</h1>
        <p className="lead">{renderCopy(content.heroText)}</p>
        <CtaRow content={content} />
      </section>
      <section id="workbench" aria-label="Clipper workbench">
        <ClippingWorkbench />
      </section>
      <PageSections content={content} />
    </PageShell>
  );
}
