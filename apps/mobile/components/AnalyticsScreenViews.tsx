import * as React from "react";
import { usePathname } from "expo-router";
import { trackScreenView } from "@/lib/analytics";

/** Records a screen view (page_view) each time the route path changes. Mount once, in the root layout. */
export function AnalyticsScreenViews() {
  const pathname = usePathname();
  React.useEffect(() => {
    if (pathname) trackScreenView(pathname);
  }, [pathname]);
  return null;
}
