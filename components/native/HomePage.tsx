import type { Metadata } from "next";
import { Container, Section, Points, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import ClipperTool from "@/components/native/ClipperTool";
import copy from "@/content/home.json";

/** Render the approved copy's [label](/href/) links inline. */
function Copy({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (m) return <a key={i} href={m[2]}>{m[1]}</a>;
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

export const metadata: Metadata = {
  title: copy.title,
  description: copy.description,
};

export default function HomePage() {
  const byId = new Map(copy.sections.map((s) => [s.id, s]));
  const tool = byId.get("tool");
  const whyFree = byId.get("why-free");
  const how = byId.get("how-it-works");
  const compare = byId.get("free-vs-cloud");
  const table = compare?.table;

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

        <Section id="tool" title={tool?.title} lead={<Copy text={tool?.body ?? ""} />} className="tool-section">
          <ClipperTool />
          <Points
            items={(tool?.items ?? []).map((item) => ({ title: item.title, text: item.body, key: item.title }))}
          />
        </Section>

        {whyFree ? (
          <Section id="why-free" title={whyFree.title} band>
            <p className="lead"><Copy text={whyFree.body} /></p>
          </Section>
        ) : null}

        {how ? (
          <Section id="how-it-works" title={how.title} lead={how.body}>
            <Points ordered items={(how.steps ?? []).map((s) => ({ title: s.title, text: s.body, key: s.title }))} />
          </Section>
        ) : null}

        {compare && table ? (
          <Section id="free-vs-cloud" title={compare.title} lead={compare.body}>
            <table className="compare-table">
              <caption>{table.caption}</caption>
              <thead>
                <tr>
                  <th scope="col"></th>
                  {table.columns.map((c) => <th scope="col" key={c}>{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.cells[0]}>
                    <th scope="row">{row.cells[0]}</th>
                    <td>{row.cells[1]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="smallprint">
              Checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>
            </p>
            <Points items={(compare.items ?? []).map((i) => ({ title: i.title, text: <Copy text={i.body} />, key: i.title }))} />
          </Section>
        ) : null}

        <Section id="faq" title="Questions about the free clipper" band>
          <div className="faq">
            {copy.faq.map((item) => (
              <details key={item.question} className="faq-item">
                <summary>{item.question}</summary>
                <p><Copy text={item.answer} /></p>
              </details>
            ))}
          </div>
        </Section>

        <Closing
          id="close"
          title="Cut your first clip"
          line="Drop in a long video and see the ranked highlights in this tab — nothing uploads, nothing is watermarked."
          action={<a className="btn-primary" href="#tool">Clip my video now</a>}
        />
      </main>
      <SiteFooter />
    </>
  );
}
