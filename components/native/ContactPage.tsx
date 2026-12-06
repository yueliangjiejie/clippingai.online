import type { Metadata } from "next";
import { Container, Section, Points, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { ContactForm } from "@/components/site/ContactForm";
import copy from "@/content/contact.json";

export const metadata: Metadata = { title: copy.title, description: copy.description };

export default function ContactPage() {
  const byId = new Map(copy.sections.map((s) => [s.id, s]));
  const whatToWrite = byId.get("what-to-write");
  const whatToInclude = byId.get("what-to-include");
  const cannotHelp = byId.get("what-we-cannot-help-with");

  return (
    <>
      <SiteHeader />
      <main id="main">
        <Section id="intro" level={1} className="hero">
          <Container>
            <h1 className="hero-title">{copy.h1}</h1>
            <p className="lead hero-text">{copy.heroText}</p>
          </Container>
        </Section>

        <Section id="write" title="Write to us">
          <ContactForm />
        </Section>

        {whatToWrite ? (
          <Section id={whatToWrite.id} title={whatToWrite.title} lead={whatToWrite.body} band>
            <Points items={whatToWrite.items.map((i) => ({ title: i.title, text: i.body, key: i.title }))} />
          </Section>
        ) : null}

        {whatToInclude ? (
          <Section id={whatToInclude.id} title={whatToInclude.title} lead={whatToInclude.body}>
            <Points items={whatToInclude.items.map((i) => ({ title: i.title, text: i.body, key: i.title }))} />
          </Section>
        ) : null}

        {cannotHelp ? (
          <Section id={cannotHelp.id} title={cannotHelp.title} lead={cannotHelp.body} band>
            <Points items={cannotHelp.items.map((i) => ({ title: i.title, text: i.body, key: i.title }))} />
          </Section>
        ) : null}

        <Closing
          id="close"
          title="Prefer to try again first?"
          line="Most questions about a wrong result are answered fastest by running the clip again — the free tool is right here."
          action={<a className="btn-primary" href="/">Open the free clipper</a>}
        />
      </main>
      <SiteFooter />

    </>
  );
}
