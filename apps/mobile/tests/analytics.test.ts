import { beforeEach, describe, expect, it, vi } from "vitest";

const { appStateListeners, globalFetch } = vi.hoisted(() => {
  // The app's API client binds the global fetch when its module loads.
  const globalFetch = vi.fn(
    async () =>
      new Response(JSON.stringify({ recorded: 1 }), { status: 202, headers: { "content-type": "application/json" } }),
  );
  globalThis.fetch = globalFetch as unknown as typeof fetch;
  return { appStateListeners: [] as Array<(state: string) => void>, globalFetch };
});

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
  AppState: {
    currentState: "active",
    addEventListener: (_type: string, fn: (state: string) => void) => {
      appStateListeners.push(fn);
      return { remove: () => {} };
    },
  },
}));
vi.mock("expo-constants", () => ({ default: { expoConfig: { hostUri: undefined } } }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));
vi.mock("../lib/auth-client", () => ({
  MOBILE_SESSION_TOKEN_KEY: "festita_mobile_ba_token",
  mobileAuthClient: { getCookie: () => null },
}));

import { FestitaClient } from "@festita/api-client";
import { analyticsPlatformFromOs, createMobileAnalytics, flushAnalytics, track, trackScreenView } from "../lib/analytics";

function jsonResponse() {
  return new Response(JSON.stringify({ recorded: 1 }), {
    status: 202,
    headers: { "content-type": "application/json" },
  });
}

function fakeAppState() {
  const listeners: Array<(state: string) => void> = [];
  return {
    appState: {
      addEventListener: (_type: "change", fn: (state: string) => void) => {
        listeners.push(fn);
        return { remove: () => {} };
      },
    },
    emit: (state: string) => listeners.forEach((fn) => fn(state)),
  };
}

function setup() {
  const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse());
  const client = new FestitaClient({ baseUrl: "http://api.test", fetchImpl: fetchMock, platform: "ios" });
  let timer: (() => void) | null = null;
  const { appState, emit } = fakeAppState();
  const analytics = createMobileAnalytics({
    client,
    appState,
    setTimer: (fn) => {
      timer = fn;
      return 1;
    },
    clearTimer: () => {
      timer = null;
    },
  });
  const bodies = () =>
    fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init!.body)) as { events: unknown[] });
  return { analytics, fetchMock, bodies, tick: () => timer?.(), emit };
}

describe("analyticsPlatformFromOs", () => {
  it("maps the native platforms and leaves anything else to the API default", () => {
    expect(analyticsPlatformFromOs("ios")).toBe("ios");
    expect(analyticsPlatformFromOs("android")).toBe("android");
    expect(analyticsPlatformFromOs("web")).toBeUndefined();
    expect(analyticsPlatformFromOs("windows")).toBeUndefined();
  });
});

describe("mobile analytics queue", () => {
  it("batches screen views and events, tagging events with the current screen", async () => {
    const { analytics, fetchMock, bodies, tick } = setup();
    analytics.screenView("/event/festa-k9");
    analytics.track("event_shared", { channel: "native" });
    expect(fetchMock).not.toHaveBeenCalled();

    tick();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    expect(fetchMock.mock.calls[0]![0]).toBe("http://api.test/api/v1/analytics/events");
    expect(bodies()[0]).toEqual({
      events: [
        { name: "page_view", path: "/event/festa-k9" },
        { name: "event_shared", path: "/event/festa-k9", props: { channel: "native" } },
      ],
    });
  });

  it("flushes right away when the app goes to the background", async () => {
    const { analytics, fetchMock, emit } = setup();
    analytics.screenView("/");
    emit("active");
    expect(fetchMock).not.toHaveBeenCalled();
    emit("background");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it("does not send server-owned events (the API records those)", () => {
    const { analytics, fetchMock, tick } = setup();
    analytics.track("event_created", { category: "music" });
    analytics.track("rsvp_submitted", { status: "going" });
    tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never throws or rejects when the network is down", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Network request failed");
    });
    const client = new FestitaClient({ baseUrl: "http://api.test", fetchImpl: fetchMock });
    const { appState, emit } = fakeAppState();
    const analytics = createMobileAnalytics({ client, appState });
    analytics.screenView("/");
    expect(() => emit("background")).not.toThrow();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});

describe("app-wide track()", () => {
  const fetchMock = globalFetch as unknown as ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    fetchMock.mockClear();
  });

  it("sends the X-Festita-Platform header from Platform.OS and no long-lived anon id", async () => {
    trackScreenView("/event/festa-k9");
    track("calendar_added", { channel: "native" });
    flushAnalytics();

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/analytics\/events$/);
    const headers = new Headers(init!.headers);
    expect(headers.get("x-festita-platform")).toBe("android");
    expect(headers.get("x-festita-anon-id")).toBeNull();
    expect(JSON.parse(String(init!.body)).events).toEqual([
      { name: "page_view", path: "/event/festa-k9" },
      { name: "calendar_added", path: "/event/festa-k9", props: { channel: "native" } },
    ]);
  });

  it("flushes when the app is backgrounded", async () => {
    track("event_viewed", { isHost: false, isGuest: true });
    appStateListeners.forEach((fn) => fn("background"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
