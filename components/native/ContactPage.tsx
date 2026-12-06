import { PageHero, PageSections, PageShell, type NativePageProps } from "./SitePage";
import { ContactForm } from "./ContactForm";

/** Contact: the form first (that is the job of the page), then guidance. */
export default function ContactPage({ content, config }: NativePageProps) {
  return (
    <PageShell config={config}>
      <PageHero content={content} />
      <div className="page-body contact-layout">
        <section className="page-section" id="write" aria-labelledby="write-title">
          <h2 id="write-title">Write to us</h2>
          <ContactForm />
        </section>
        <PageSections content={content} />
      </div>
    </PageShell>
  );
}
