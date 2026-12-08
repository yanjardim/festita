import * as React from "react";
import { useRouterState } from "@tanstack/react-router";
import { trackPageView } from "@/lib/analytics";

/** Records a page view on the first client render and on every route change (not on search-param changes). */
export function AnalyticsPageViews() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  React.useEffect(() => {
    trackPageView(pathname);
  }, [pathname]);
  return null;
}
