"use client";

// The site's header and footer. It is the only copy of the chrome: every page
// renders <SiteHeader /> and <SiteFooter />, and the platform never rewrites
// this file. The header is a client component because the current page has to
// come from the router itself (usePathname), not from a prop a page may forget.
// The chrome imports nothing from lib/site-config: the config arrives as a prop
// from the page, so the same chrome serves every route the registry renders.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { uiStringsFor } from "../../lib/ui-strings";
import AccountArea from "../AccountArea";

type ChromeLink = {
  id?: string;
  label?: string;
  title?: string;
  name?: string;
  href?: string;
  url?: string;
  path?: string;
};

type FooterGroup = {
  id?: string;
  title?: string;
  name?: string;
  heading?: string;
  label?: string;
  links?: ChromeLink[];
};

export type SiteChromeConfig = {
  siteName?: string;
  brandName?: string;
  brandLogo?: string | null;
  tagline?: string;
  nav?: ChromeLink[];
  footerGroups?: FooterGroup[];
  footerNote?: string | null;
};

const POLICY_LINKS: ChromeLink[] = [
  { label: "Contact", href: "/contact/" },
  { label: "Privacy policy", href: "/privacy/" },
  { label: "Terms of service", href: "/terms/" },
  { label: "Cookies", href: "/cookies/" },
  { label: "Refunds & cancellation", href: "/refund/" },
];

function hrefOf(link: ChromeLink): string {
  return link.href ?? link.url ?? link.path ?? "/";
}

function labelOf(link: ChromeLink): string {
  return link.label ?? link.title ?? link.name ?? hrefOf(link);
}

/** "/pricing" and "/pricing/" are the same page to a visitor. */
function normalizePath(value: string | null | undefined): string {
  if (!value) return "/";
  const [path] = value.split("#");
  if (!path || path === "/") return "/";
  return path.endsWith("/") ? path : `${path}/`;
}

function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizePath(a) === normalizePath(b);
}

// `currentPath` is what a page passes (its route); the router's own pathname is
// read inside this component so aria-current can never depend on a page
// remembering to pass it.
export function SiteHeader({
  config,
}: {
  config: SiteChromeConfig;
  currentPath?: unknown;
}) {
  const pathname = usePathname();
  const here = normalizePath(pathname);
  const t = uiStringsFor();
  const word = (key: string, fallback: string) => t[key] ?? fallback;
  const nav = config.nav ?? [];
  const siteName = config.siteName ?? config.brandName ?? "ClippingAI";

  return (
    <header className="site-head">
      <a className="skip" href="#main">
        {word("chromeSkip", "Skip to main content")}
      </a>
      <div className="wrap">
        <div className="bar">
          <Link className="brand" href="/" aria-label={siteName}>
            {config.brandLogo ? (
              <img className="brand-logo" src={config.brandLogo} alt="" width={28} height={28} aria-hidden="true" />
            ) : null}
            <span className="brand-word">{siteName}</span>
          </Link>
          <nav className="nav" aria-label={word("chromeNav", "Main navigation")}>
            {nav.map((link) => {
              const href = hrefOf(link);
              const active = samePath(href, here);
              return (
                <Link
                  key={href}
                  className={active ? "nav-link is-current" : "nav-link"}
                  href={href}
                  aria-current={active ? "page" : undefined}
                >
                  {labelOf(link)}
                </Link>
              );
            })}
            <Link
              className={samePath("/contact/", here) ? "nav-link is-current" : "nav-link"}
              href="/contact/"
              aria-current={samePath("/contact/", here) ? "page" : undefined}
            >
              {word("navContact", "Contact")}
            </Link>
          </nav>
          <div className="head-actions">
            <Link className="head-cta" href="/#workbench">
              {word("headerCta", "Start clipping")}
            </Link>
            <AccountArea />
          </div>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({
  config,
}: {
  config: SiteChromeConfig;
  currentPath?: unknown;
}) {
  const t = uiStringsFor();
  const word = (key: string, fallback: string) => t[key] ?? fallback;
  const groups = (config.footerGroups ?? []).filter((group) => (group.links ?? []).length > 0);
  const siteName = config.siteName ?? config.brandName ?? "ClippingAI";

  return (
    <footer className="site-foot">
      <div className="wrap">
        <div className="foot-grid">
          <div className="foot-brand">
            <Link className="brand" href="/" aria-label={siteName}>
              {config.brandLogo ? (
                <img className="brand-logo" src={config.brandLogo} alt="" width={24} height={24} aria-hidden="true" />
              ) : null}
              <span className="brand-word">{siteName}</span>
            </Link>
            <p className="foot-note">{config.footerNote ?? "Long videos are split into 9:16 clips on your device. Nothing is uploaded."}</p>
          </div>
          <div className="foot-groups">
            {groups.map((group) => (
              <div className="foot-group" key={group.id ?? group.title ?? group.name ?? "group"}>
                <p className="foot-title">{group.title ?? group.name ?? group.heading ?? ""}</p>
                <ul className="foot-links">
                  {(group.links ?? []).map((link) => (
                    <li key={hrefOf(link)}>
                      <Link className="foot-link" href={hrefOf(link)}>
                        {labelOf(link)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="foot-group">
              <p className="foot-title">{word("footPolicies", "Policies & privacy")}</p>
              <ul className="foot-links">
                {POLICY_LINKS.map((link) => (
                  <li key={hrefOf(link)}>
                    <Link className="foot-link" href={hrefOf(link)}>
                      {labelOf(link)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
        <div className="foot-small">
          <small className="foot-copy">
            © {new Date().getFullYear()} {siteName}
          </small>
          <a className="foot-credit" href="https://shipsite.ai" rel="noopener noreferrer">
            {word("footCredit", "Built with Shipsite")}
          </a>
        </div>
      </div>
    </footer>
  );
}
