import { describe, expect, it, vi } from "vitest";
import type { AnalyticsEventInput } from "@festita/shared";
import { AnalyticsQueue, FestitaClient } from "../src/index.js";

function setup(options: { enabled?: boolean; flushIntervalMs?: number } = {}) {
  const sent: Array<{ events: AnalyticsEventInput[]; final: boolean }> = [];
  let timer: (() => void) | null = null;
  const queue = new AnalyticsQueue({
    send: (events, { final }) => {
      sent.push({ events, final });
    },
    isEnabled: () => options.enabled ?? true,
    flushIntervalMs: options.flushIntervalMs ?? 5000,
    setTimer: (fn) => {
      timer = fn;
      return 1;
    },
    clearTimer: () => {
      timer = null;
    },
  });
  return { queue, sent, fireTimer: () => timer?.(), hasTimer: () => timer !== null };
}

describe("AnalyticsQueue", () => {
  it("batches events and flushes them when the timer fires", () => {
    const { queue, sent, fireTimer, hasTimer } = setup();
    queue.track("page_view", undefined, "/discover");
    queue.track("event_shared", { channel: "whatsapp" }, "/e/abc");
    expect(sent).toHaveLength(0);
    expect(hasTimer()).toBe(true);

    fireTimer();

    expect(sent).toEqual([
      {
        events: [
          { name: "page_view", path: "/discover" },
          { name: "event_shared", path: "/e/abc", props: { channel: "whatsapp" } },
        ],
        final: false,
      },
    ]);
    expect(queue.pending).toBe(0);
  });

  it("splits flushes into batches of at most 20", () => {
    const { queue, sent } = setup();
    for (let i = 0; i < 45; i++) queue.track("page_view", undefined, "/");
    queue.flush({ final: true });
    expect(sent.map((s) => s.events.length)).toEqual([20, 20, 5]);
    expect(sent.every((s) => s.final)).toBe(true);
  });

  it("sends nothing when disabled (Do Not Track / Global Privacy Control)", () => {
    const { queue, sent, hasTimer } = setup({ enabled: false });
    queue.track("page_view", undefined, "/");
    queue.flush({ final: true });
    expect(sent).toHaveLength(0);
    expect(hasTimer()).toBe(false);
  });

  it("drops server-owned events so nothing is counted twice", () => {
    const { queue } = setup();
    queue.track("event_created", { category: "music" }, "/create");
    queue.track("rsvp_submitted", { status: "going" }, "/e/x");
    expect(queue.pending).toBe(0);
  });

  it("drops events the API would reject, so one bad event can't sink a batch", () => {
    const { queue } = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    queue.track("event_shared", { channel: "ana@example.com" }, "/e/x");
    queue.track("event_shared", { nope: true } as never, "/e/x");
    queue.track("page_view", undefined, "x".repeat(300));
    expect(queue.pending).toBe(0);
    warn.mockRestore();
  });

  it("strips query strings and hashes before queueing", () => {
    const { queue, sent } = setup();
    queue.track("page_view", undefined, "/discover?q=samba#map");
    queue.flush({ final: false });
    expect(sent[0]!.events[0]!.path).toBe("/discover");
  });

  it("caps the queue so an offline client can't grow without bound", () => {
    const { queue } = setup();
    for (let i = 0; i < 500; i++) queue.track("page_view", undefined, "/");
    expect(queue.pending).toBeLessThanOrEqual(100);
  });

  it("never throws when sending fails", () => {
    const queue = new AnalyticsQueue({
      send: () => {
        throw new Error("offline");
      },
      setTimer: () => 1,
      clearTimer: () => {},
    });
    queue.track("page_view", undefined, "/");
    expect(() => queue.flush({ final: true })).not.toThrow();
  });
});

describe("FestitaClient analytics", () => {
  it("posts batches without the anon id and with the platform header", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ recorded: 1 }), { status: 202, headers: { "content-type": "application/json" } }),
    );
    const client = new FestitaClient({
      baseUrl: "http://api.test",
      fetchImpl: fetchMock,
      platform: "ios",
      getAnonId: () => "anon_should_not_be_sent",
      tokenStore: { getAccessToken: () => "tok", setTokens: () => {}, clearTokens: () => {} },
    });

    await client.sendAnalyticsEvents([{ name: "page_view", path: "/" }]);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://api.test/api/v1/analytics/events");
    const headers = new Headers(init!.headers);
    expect(headers.get("x-festita-platform")).toBe("ios");
    expect(headers.get("x-festita-anon-id")).toBeNull();
    expect(headers.get("authorization")).toBe("Bearer tok");
    expect(JSON.parse(init!.body as string)).toEqual({ events: [{ name: "page_view", path: "/" }] });
  });

  it("sends the platform header on every request when configured", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    const client = new FestitaClient({ baseUrl: "http://api.test", fetchImpl: fetchMock, platform: "android" });
    await client.getAdminMetrics(30);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://api.test/api/v1/admin/metrics?days=30");
    expect(new Headers(init!.headers).get("x-festita-platform")).toBe("android");
  });
});
