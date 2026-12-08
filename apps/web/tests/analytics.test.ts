import { describe, expect, it, vi } from "vitest";
import { createWebAnalytics, isTrackingAllowed, track, trackPageView } from "../src/lib/analytics";

function fakeEnv(overrides: { dnt?: string | null; gpc?: boolean; beacon?: boolean; token?: string | null } = {}) {
  const listeners = new Map<string, Array<() => void>>();
  const beacons: Array<{ url: string; body: string }> = [];
  const fetches: Array<{ url: string; init: RequestInit }> = [];
  const nav = {
    doNotTrack: overrides.dnt ?? null,
    globalPrivacyControl: overrides.gpc ?? false,
    sendBeacon:
      overrides.beacon === false
        ? undefined
        : (url: string, data: Blob) => {
            beacons.push({ url, body: data as unknown as string });
            return true;
          },
  };
  const win = {
    location: { pathname: "/e/festa-k9" },
    addEventListener: (type: string, fn: () => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
  };
  const doc = { visibilityState: "visible" as string };
  let timer: (() => void) | null = null;
  const analytics = createWebAnalytics({
    win,
    nav,
    doc,
    endpoint: "http://api.test/api/v1/analytics/events",
    getToken: () => overrides.token ?? null,
    fetchImpl: (async (url: string, init: RequestInit) => {
      fetches.push({ url, init });
      return new Response(null, { status: 202 });
    }) as typeof fetch,
    makeBeaconBody: (body) => body as unknown as Blob,
    setTimer: (fn) => {
      timer = fn;
      return 1;
    },
    clearTimer: () => {
      timer = null;
    },
  });
  return {
    analytics,
    beacons,
    fetches,
    fire: (type: string) => listeners.get(type)?.forEach((fn) => fn()),
    tick: () => timer?.(),
    doc,
  };
}

describe("web analytics", () => {
  it("is a no-op on the server: nothing is queued, scheduled or sent", () => {
    expect(typeof window).toBe("undefined");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null));
    const timerSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      expect(() => track("event_shared", { channel: "copy" })).not.toThrow();
      expect(() => trackPageView("/e/festa-k9")).not.toThrow();
      expect(timerSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      timerSpy.mockRestore();
    }
  });

  it.each<[{ dnt?: string; gpc?: boolean }, boolean]>([
    [{ dnt: "1" }, false],
    [{ dnt: "yes" }, false],
    [{ gpc: true }, false],
    [{}, true],
    [{ dnt: "0" }, true],
  ])("respects Do Not Track / Global Privacy Control %j", (env, allowed) => {
    expect(isTrackingAllowed({ doNotTrack: env.dnt ?? null, globalPrivacyControl: env.gpc ?? false })).toBe(allowed);
  });

  it.each([{ gpc: true }, { dnt: "1" }])("sends nothing when the browser opts out %j", (optOut) => {
    const env = fakeEnv(optOut);
    env.analytics.track("event_shared", { channel: "copy" });
    env.analytics.pageView("/");
    env.tick();
    env.fire("pagehide");
    expect(env.fetches).toHaveLength(0);
    expect(env.beacons).toHaveLength(0);
  });

  it("flushes batches with fetch, tagging the current path and the session", async () => {
    const env = fakeEnv({ token: "tok" });
    env.analytics.pageView("/e/festa-k9");
    env.analytics.track("event_viewed", { isHost: false, isGuest: false });
    env.tick();

    expect(env.fetches).toHaveLength(1);
    const { url, init } = env.fetches[0]!;
    expect(url).toBe("http://api.test/api/v1/analytics/events");
    expect(JSON.parse(init.body as string)).toEqual({
      events: [
        { name: "page_view", path: "/e/festa-k9" },
        { name: "event_viewed", path: "/e/festa-k9", props: { isHost: false, isGuest: false } },
      ],
    });
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer tok");
    expect(init.keepalive).toBe(true);
  });

  it("sends anonymous batches as text/plain so they need no preflight", () => {
    const env = fakeEnv();
    env.analytics.pageView("/");
    env.tick();
    const headers = new Headers(env.fetches[0]!.init.headers);
    expect(headers.get("content-type")).toMatch(/^text\/plain/);
    expect(headers.get("authorization")).toBeNull();
  });

  it("uses sendBeacon on pagehide and when the tab is hidden", () => {
    const env = fakeEnv();
    env.analytics.pageView("/");
    env.fire("pagehide");
    expect(env.beacons).toHaveLength(1);
    expect(JSON.parse(env.beacons[0]!.body)).toEqual({ events: [{ name: "page_view", path: "/" }] });

    env.analytics.track("calendar_added", { channel: "google" });
    env.doc.visibilityState = "hidden";
    env.fire("visibilitychange");
    expect(env.beacons).toHaveLength(2);
    expect(env.fetches).toHaveLength(0);
  });

  it("falls back to fetch when sendBeacon is unavailable", () => {
    const env = fakeEnv({ beacon: false });
    env.analytics.pageView("/");
    env.fire("pagehide");
    expect(env.fetches).toHaveLength(1);
  });

  it("ignores server-owned events", () => {
    const env = fakeEnv();
    env.analytics.track("rsvp_submitted", { status: "going" });
    env.tick();
    env.fire("pagehide");
    expect(env.fetches).toHaveLength(0);
    expect(env.beacons).toHaveLength(0);
  });
});
