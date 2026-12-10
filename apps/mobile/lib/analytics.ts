import { AppState } from "react-native";
import { AnalyticsQueue, type FestitaClient } from "@festita/api-client";
import type { AnalyticsEventName, AnalyticsProps } from "@festita/shared";
import { mobileApi } from "./auth";

export { analyticsPlatformFromOs } from "./analytics-platform";

/**
 * First-party, cookieless product analytics for the mobile app (see ANALYTICS_EVENTS in
 * @festita/shared). Events are batched and sent through the API client, which adds the
 * `X-Festita-Platform` header from Platform.OS; the batch is flushed early when the app leaves
 * the foreground. No device or install id is sent: the API derives an anonymous visitor hash
 * that rotates daily. Only client-owned events are sent; the API records sign-ups, RSVPs etc.
 * Plain JS on top of fetch and AppState, so it runs in Expo Go.
 */

interface AppStateLike {
  addEventListener: (type: "change", listener: (state: string) => void) => unknown;
}

export interface MobileAnalyticsDeps {
  client: Pick<FestitaClient, "sendAnalyticsEvents">;
  appState: AppStateLike;
  flushIntervalMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export function createMobileAnalytics(deps: MobileAnalyticsDeps) {
  let currentPath: string | null = null;
  const queue = new AnalyticsQueue({
    send: (events) => deps.client.sendAnalyticsEvents(events).then(() => undefined),
    flushIntervalMs: deps.flushIntervalMs ?? 10_000,
    setTimer: deps.setTimer,
    clearTimer: deps.clearTimer,
  });
  const flush = () => queue.flush({ final: true });

  // A backgrounded app may be killed without warning, so don't wait for the timer.
  deps.appState.addEventListener("change", (state) => {
    if (state !== "active") flush();
  });

  return {
    track(name: AnalyticsEventName, props?: AnalyticsProps) {
      queue.track(name, props, currentPath);
    },
    screenView(pathname: string) {
      currentPath = pathname;
      queue.track("page_view", undefined, pathname);
    },
    flush,
  };
}

type MobileAnalytics = ReturnType<typeof createMobileAnalytics>;
let instance: MobileAnalytics | null | undefined;

function appAnalytics(): MobileAnalytics | null {
  if (instance !== undefined) return instance;
  try {
    instance = createMobileAnalytics({ client: mobileApi, appState: AppState });
  } catch {
    instance = null;
  }
  return instance;
}

/**
 * Records a product analytics event. Fire-and-forget: never throws and never blocks the UI.
 * Send no personal data.
 */
export function track(name: AnalyticsEventName, props?: AnalyticsProps): void {
  try {
    appAnalytics()?.track(name, props);
  } catch {
    // Analytics never breaks the app.
  }
}

/** Records a screen view (sent as page_view); the API normalizes slugs and tokens away. */
export function trackScreenView(pathname: string): void {
  try {
    appAnalytics()?.screenView(pathname);
  } catch {
    // Analytics never breaks the app.
  }
}

/** Sends whatever is queued now. */
export function flushAnalytics(): void {
  try {
    appAnalytics()?.flush();
  } catch {
    // Analytics never breaks the app.
  }
}
