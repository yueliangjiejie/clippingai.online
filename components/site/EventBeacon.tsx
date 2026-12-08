"use client";

// Sends one page_view beacon per pathname per page load to the site's own
// event route. Fire-and-forget: rendering never depends on it, it is never
// awaited, and it never throws or logs.

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const ENVIRONMENT =
  process.env.NEXT_PUBLIC_BUILD_ENV === "production" ? "production" : "preview";

export function EventBeacon() {
  const pathname = usePathname();
  const sent = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!pathname || sent.current.has(pathname)) return;
    sent.current.add(pathname);
    try {
      void fetch("/api/_site/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          name: "page_view",
          path: pathname,
          props: { environment: ENVIRONMENT, entrance: true },
        }),
      }).catch(() => undefined);
    } catch {
      // Never throw: analytics must not affect rendering.
    }
  }, [pathname]);

  return null;
}

export default EventBeacon;
