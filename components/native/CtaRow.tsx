import Link from "next/link";
import type { PageCta } from "../../lib/content";

/** The approved call-to-action links of a page, in the order the copy lists
 *  them. One of them is the page's primary action; the rest stay quiet. */
export function CtaRow({ ctas }: { ctas?: PageCta[] }) {
  // The site launches free first: no payment platform and no sign-in are
  // connected yet, so a call to action the copy marks as "checkout" is not
  // drawn at all. The paid tiers stay on the page as what they are (what a
  // cloud plan includes, at what price), with the free path as the one
  // button. A later change turns checkout on and this filter comes off with
  // it, together with the buy links on the pricing page.
  const list = (ctas ?? []).filter((cta) => cta.action !== "checkout");
  if (!list.length) return null;
  return (
    <div className="page-ctas">
      {list.map((cta, i) => (
        <Link
          key={`${cta.href}-${i}`}
          href={cta.href}
          className={cta.primary ? "btn btn-primary" : "btn btn-secondary"}
        >
          {cta.label}
        </Link>
      ))}
    </div>
  );
}
