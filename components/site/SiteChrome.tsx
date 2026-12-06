"use client";

// The site's shared header and footer, styled in this site's own system
// (app/globals.css). Config comes from lib/site-config.json via site-config.ts.
import { useState } from "react";
import { usePathname } from "next/navigation";
import { siteConfig, type SiteConfig } from "@/lib/site-config";
import { primary as t } from "@/lib/ui-strings";

export function SiteHeader({ config = siteConfig, currentPath }: { config?: SiteConfig; currentPath?: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const here = currentPath ?? pathname ?? "/";
  const nav = config.nav ?? [];
  return (
    <header className="site-header">
      <div className="header-inner">
        <a href="/" className="brand" aria-label="ClippingAI home">
          {config.brandLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={config.brandLogo} alt="" width={28} height={28} className="brand-logo" />
          ) : null}
          <span className="brand-name">ClippingAI</span>
        </a>
        <nav className="header-nav" aria-label="Main">
          {nav.map((item) => (
            <a key={item.href} href={item.href} aria-current={item.href === here ? "page" : undefined}>
              {item.label}
            </a>
          ))}
        </nav>
        <div className="header-end">
          <a className="header-cta" href="/pricing/">Pricing</a>
          <button
            type="button"
            className="menu-btn"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen(!open)}
          >
            {open ? t.menuClose : t.menuOpen}
          </button>
        </div>
      </div>
      {open ? (
        <nav id="mobile-menu" className="mobile-menu" aria-label="Main menu">
          {[...nav, { label: "Pricing", href: "/pricing/" }, { label: "Contact", href: "/contact/" }].map((item) => (
            <a key={item.href} href={item.href} aria-current={item.href === here ? "page" : undefined} onClick={() => setOpen(false)}>
              {item.label}
            </a>
          ))}
        </nav>
      ) : null}
    </header>
  );
}

export function SiteFooter({ config = siteConfig }: { config?: SiteConfig }) {
  const groups = config.footerGroups ?? [];
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <span className="brand-name">ClippingAI</span>
          {siteConfig.footerNote ? <p className="footer-note">{siteConfig.footerNote}</p> : null}
        </div>
        {groups.map((group) => (
          <div key={group.title} className="footer-group">
            <h2>{group.title}</h2>
            <ul>
              {group.links.map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </footer>
  );
}
