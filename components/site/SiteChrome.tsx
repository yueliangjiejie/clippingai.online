"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SiteConfig } from "../../lib/site-config";

/** The site's shared header. Props are the site config plus an optional
 * currentPath used only when the router has no pathname (static preview);
 * aria-current always comes from usePathname, never from each page. */
export function SiteHeader({ config, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const pathname = usePathname() ?? currentPath ?? "/";
  const nav = config.nav;
  return (
    <header className="chrome-header">
      <div className="chrome-header-row">
        <Link href="/" className="chrome-brand" aria-label={`${config.brandName} home`}>
          {config.brandLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="brand-logo" src={config.brandLogo} alt="" width={26} height={26} />
          ) : null}
          <span>{config.brandName}</span>
        </Link>
        <nav className="chrome-nav" aria-label="Main">
          {nav.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <span className="chrome-tag">No upload · no watermark</span>
      </div>
    </header>
  );
}

/** The site's shared footer: config's groups and smallprint, every top-level
 * page reachable. */
export function SiteFooter({ config }: { config: SiteConfig }) {
  return (
    <footer className="chrome-footer">
      <div className="chrome-footer-grid">
        {(config.footerGroups ?? []).map((group) => (
          <div key={group.title} className="chrome-footer-group">
            <h2>{group.title}</h2>
            <ul>
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="chrome-smallprint">
        <p>{config.footerNote}</p>
        <p>© {new Date().getFullYear()} {config.brandName}</p>
      </div>
    </footer>
  );
}
