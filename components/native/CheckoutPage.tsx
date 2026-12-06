import type { Metadata } from "next";
import { Container, Section, Points, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import copy from "@/content/checkout.json";

export const metadata: Metadata = { title: copy.title, description: copy.description };

export default function CheckoutPage() {
  const byId = new Map(copy.sections.map((s) => [s.id, s]));
  const what = byId.get("what-you-get");
  const billing = byId.get("billing-terms");
  const cta = copy.ctas[0];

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

        {what ? (
          <Section id={what.id} title={what.title} lead={what.body}>
            <Points items={(what.items ?? []).map((i) => ({ title: i.title, text: i.body, key: i.title }))} />
          </Section>
        ) : null}

        <Section id="buy" title="Starter is coming soon" band>
          <p>Starter will cost $12 a month, or $120 a year ($10 a month, billed yearly), and adds 120 cloud minutes a month with 90-minute inputs and batch export. Checkout is not connected yet — accounts are not live — so there is nothing to buy today.</p>
          <p className="smallprint">When checkout opens, this page takes your payment details and returns you here with your plan active.</p>
        </Section>

        {billing ? (
          <Section id={billing.id} title={billing.title}>
            <p>{billing.body}</p>
          </Section>
        ) : null}

        <Closing
          id="close"
          title="Not sure yet?"
          line="The free plan runs the whole job in your browser with no account and no card — try it before you buy."
          action={<a className="btn-primary" href="/">Try the free clipper</a>}
        />
      </main>
      <SiteFooter />

    </>
  );
}
