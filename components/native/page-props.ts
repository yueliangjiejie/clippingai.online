import type { PageContent, Route, SiteConfig } from "../../lib/content";

/** What every native page receives from the renderer. */
export type PageProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};
