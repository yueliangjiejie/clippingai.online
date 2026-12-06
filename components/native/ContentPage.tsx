import { PageHero, PageSections, PageShell, CtaRow, type NativePageProps } from "./SitePage";

/** A composed content page: hero, then the approved copy's sections in order. */
export default function ContentPage({ content, config }: NativePageProps) {
  return (
    <PageShell config={config}>
      <PageHero content={content}>
        <CtaRow content={content} />
      </PageHero>
      <PageSections content={content} />
    </PageShell>
  );
}
