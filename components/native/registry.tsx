import type { ComponentType } from "react";

import type { Route, SiteConfig } from "../../lib/site-config";

import type { PageContent } from "../../lib/content";

import HomePage from "./HomePage";
import GuidePage from "./GuidePage";
import ContactPage from "./ContactPage";
import { DocPage } from "./DocPage";
import FreeNoWatermarkPage from "./FreeNoWatermarkPage";
import PodcastToShortsPage from "./PodcastToShortsPage";
import PricingPage from "./PricingPage";

// AUTO-COMPOSED by the per-route native authoring pass — entries are
// merged per route from each accepted patch; hand edits are overwritten.
// An unregistered route renders the deterministic composition.

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/architecture/": GuidePage,
  "/contact/": ContactPage,
  "/cookies/": DocPage,
  "/free-no-watermark/": FreeNoWatermarkPage,
  "/opus-clip-alternatives/": GuidePage,
  "/podcast-to-shorts/": PodcastToShortsPage,
  "/pricing/": PricingPage,
  "/privacy/": DocPage,
  "/refund/": DocPage,
  "/terms/": DocPage,
};

