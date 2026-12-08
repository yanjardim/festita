import { AnalyticsQueue } from "@festita/api-client";
import type { AnalyticsEventInput, AnalyticsEventName, AnalyticsProps } from "@festita/shared";
import { browserTokenStore, getPublicApiUrl } from "./api";

/**
 * First-party, cookieless product analytics for the web app.
 *
 * Events are batched and sent every few seconds, and with navigator.sendBeacon when the page
 * is hidden or unloaded. Nothing is sent during SSR, or when the browser asks not to be
 * tracked (Do Not Track or Global Privacy Control). No cookies or ids are set for this: the
 * API derives an anonymous visitor hash that rotates daily. Only client-owned events
 * (ANALYTICS_EVENT_OWNER) are sent; the API records sign-ups, RSVPs etc. itself.
 */

interface NavigatorLike {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
  sendBeacon?: (url: string, data: Blob) => boolean;
}

interface WindowLike {
  location: { pathname: string };
  doNotTrack?: string | null;
  addEventListener: (type: string, listener: () => void) => void;
}

interface DocumentLike {
  visibilityState: string;
  addEventListener?: (type: string, listener: () => void) => void;
}

export function isTrackingAllowed(nav: Pick<NavigatorLike, "doNotTrack" | "globalPrivacyControl">, win?: { doNotTrack?: string | null }): boolean {
  if (nav.globalPrivacyControl === true) return false;
  const dnt = nav.doNotTrack ?? win?.doNotTrack ?? null;
  return dnt !== "1" && dnt !== "yes";
}

export interface WebAnalyticsDeps {
  win: WindowLike;
  nav: NavigatorLike;
  doc: DocumentLike;
  endpoint: string;
  getToken: () => string | null;
  fetchImpl: typeof fetch;
  makeBeaconBody?: (body: string) => Blob;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export function createWebAnalytics(deps: WebAnalyticsDeps) {
  const { win, nav, doc, endpoint } = deps;
  const makeBeaconBody = deps.makeBeaconBody ?? ((body: string) => new Blob([body], { type: "text/plain;charset=UTF-8" }));

  function send(events: AnalyticsEventInput[], { final }: { final: boolean }) {
    const body = JSON.stringify({ events });
    // A beacon survives the page going away but can't carry the session header, so these
    // few events may count as signed out.
    if (final && typeof nav.sendBeacon === "function") {
      try {
        if (nav.sendBeacon(endpoint, makeBeaconBody(body))) return;
      } catch {
        // Fall through to fetch.
      }
    }
    let token: string | null = null;
    try {
      token = deps.getToken();
    } catch {
      token = null;
    }
    // Anonymous batches go as text/plain: a "simple" request needs no CORS preflight.
    const headers: Record<string, string> = token
      ? { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
      : { "Content-Type": "text/plain;charset=UTF-8" };
    return deps
      .fetchImpl(endpoint, { method: "POST", body, headers, credentials: "include", keepalive: true })
      .then(() => undefined);
  }

  const queue = new AnalyticsQueue({
    send,
    isEnabled: () => isTrackingAllowed(nav, win),
    flushIntervalMs: 5000,
    setTimer: deps.setTimer,
    clearTimer: deps.clearTimer,
  });

  const flushFinal = () => queue.flush({ final: true });
  win.addEventListener("pagehide", flushFinal);
  const onVisibility = () => {
    if (doc.visibilityState === "hidden") flushFinal();
  };
  // Mobile browsers often skip pagehide; a hidden tab may never come back.
  if (doc.addEventListener) doc.addEventListener("visibilitychange", onVisibility);
  else win.addEventListener("visibilitychange", onVisibility);

  return {
    track(name: AnalyticsEventName, props?: AnalyticsProps) {
      queue.track(name, props, win.location.pathname);
    },
    pageView(pathname: string) {
      queue.track("page_view", undefined, pathname);
    },
    flush: flushFinal,
  };
}

type WebAnalytics = ReturnType<typeof createWebAnalytics>;
let instance: WebAnalytics | null | undefined;

function browserAnalytics(): WebAnalytics | null {
  if (typeof window === "undefined") return null;
  if (instance !== undefined) return instance;
  try {
    instance = createWebAnalytics({
      win: window,
      nav: navigator as NavigatorLike,
      doc: document,
      endpoint: `${getPublicApiUrl().replace(/\/+$/, "")}/api/v1/analytics/events`,
      getToken: () => browserTokenStore.getAccessToken() as string | null,
      fetchImpl: window.fetch.bind(window),
    });
  } catch {
    instance = null;
  }
  return instance;
}

/**
 * Records a product analytics event (see ANALYTICS_EVENTS in @festita/shared).
 * Fire-and-forget: never throws and never blocks the UI. Send no personal data.
 */
export function track(name: AnalyticsEventName, props?: AnalyticsProps): void {
  try {
    browserAnalytics()?.track(name, props);
  } catch {
    // Analytics never breaks the app.
  }
}

/** Records a page view for a route path; the API normalizes private slugs away. */
export function trackPageView(pathname: string): void {
  try {
    browserAnalytics()?.pageView(pathname);
  } catch {
    // Analytics never breaks the app.
  }
}
