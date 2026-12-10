import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDatabase, type AppDb, type DatabaseBundle } from "../src/db/client.js";
import {
  AnalyticsService,
  findPiiShapedProp,
  isBotUserAgent,
  normalizeAnalyticsPath,
} from "../src/services/analytics.js";

const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function rows<T>(db: AppDb, query: ReturnType<typeof sql>): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

describe("normalizeAnalyticsPath", () => {
  it.each([
    ["/", "/"],
    ["", "/"],
    ["/discover", "/discover"],
    ["/discover/", "/discover"],
    ["/discover?q=samba&n=2", "/discover"],
    ["/sobre#time", "/sobre"],
    ["/e/aniversario-da-ana-x7k2", "/e/:slug"],
    ["/e/aniversario-da-ana-x7k2/chat", "/e/:slug/chat"],
    ["/e/aniversario-da-ana-x7k2/manage?tab=guests", "/e/:slug/manage"],
    ["/c/new", "/c/new"],
    ["/c/clube-do-livro", "/c/:slug"],
    ["/c/invite/Zx8_kq19aa", "/c/invite/:token"],
    ["/redefinir-senha/abc123TOKEN", "/redefinir-senha/:token"],
    ["/verificar-email/abc123TOKEN", "/verificar-email/:token"],
    ["/eventos/sao-paulo", "/eventos/sao-paulo"],
    ["/eventos/sao-paulo/festas", "/eventos/sao-paulo/festas"],
    ["/eventos/sao-paulo/Ana%20Maria", "/eventos/sao-paulo/:filter"],
    ["/event/aniversario-da-ana-x7k2", "/event/:slug"],
    ["/chat/aniversario-da-ana-x7k2", "/chat/:slug"],
    ["/manage/aniversario-da-ana-x7k2", "/manage/:slug"],
    ["/community/create", "/community/create"],
    ["/community/clube-do-livro", "/community/:slug"],
    ["https://festita.app/e/segredo-k1/chat?x=1", "/e/:slug/chat"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeAnalyticsPath(input)).toBe(expected);
  });

  it("hides id-, token- and email-shaped segments on unknown routes", () => {
    expect(normalizeAnalyticsPath("/tickets/ord_8f3k2l9x0")).toBe("/tickets/:id");
    expect(normalizeAnalyticsPath("/profile/ana@example.com")).toBe("/profile/:id");
    expect(normalizeAnalyticsPath("/x/9b2f8c1e-1d2a-4c3b-9f00-123456789abc")).toBe("/x/:id");
  });

  it("never keeps the private slug, wherever it appears", () => {
    const slug = "festa-secreta-da-bia-q9z";
    for (const p of [`/e/${slug}`, `/e/${slug}/chat`, `/event/${slug}`, `/c/${slug}`, `/c/invite/${slug}`]) {
      expect(normalizeAnalyticsPath(p)).not.toContain(slug);
    }
  });

  it("caps depth", () => {
    expect(normalizeAnalyticsPath("/a/b/c/d/e/f/g/h/i/j")!.split("/").length).toBeLessThanOrEqual(7);
  });

  it("returns null for junk", () => {
    expect(normalizeAnalyticsPath(null)).toBeNull();
    expect(normalizeAnalyticsPath("javascript:alert(1)")).toBeNull();
  });
});

describe("isBotUserAgent", () => {
  it.each([
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "facebookexternalhit/1.1",
    "WhatsApp/2.23.20.0",
    "curl/8.5.0",
    "python-requests/2.31",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36",
    "",
  ])("drops %s", (ua) => {
    expect(isBotUserAgent(ua)).toBe(true);
  });

  it.each([
    CHROME_UA,
    "Festita/1 CFNetwork/1498.700.2 Darwin/23.6.0",
    "okhttp/4.12.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  ])("keeps %s", (ua) => {
    expect(isBotUserAgent(ua)).toBe(false);
  });
});

describe("findPiiShapedProp", () => {
  it("flags emails, phone numbers, urls and long digit runs", () => {
    expect(findPiiShapedProp({ category: "ana@example.com" })).toBe("category");
    expect(findPiiShapedProp({ channel: "+55 11 99999-1234" })).toBe("channel");
    expect(findPiiShapedProp({ method: "https://x.co/a" })).toBe("method");
    expect(findPiiShapedProp({ status: "12345678901" })).toBe("status");
  });

  it("allows ordinary values", () => {
    expect(findPiiShapedProp({ category: "party", ticketing: "free", community: true, source: "landing_hero" })).toBeNull();
    expect(findPiiShapedProp(undefined)).toBeNull();
  });
});

describe("AnalyticsService", () => {
  let bundle: DatabaseBundle;
  let now = new Date("2026-12-08T10:00:00Z");
  let service: AnalyticsService;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    service = new AnalyticsService(bundle.db, { now: () => now });
  });

  afterAll(async () => {
    await bundle.close();
  });

  describe("visitor hash", () => {
    it("is stable within a UTC day and changes the next day", async () => {
      now = new Date("2026-12-08T00:00:01Z");
      const morning = await service.visitorHash("203.0.113.9", CHROME_UA);
      now = new Date("2026-12-08T23:59:59Z");
      const night = await service.visitorHash("203.0.113.9", CHROME_UA);
      now = new Date("2026-12-09T00:00:01Z");
      const tomorrow = await service.visitorHash("203.0.113.9", CHROME_UA);

      expect(morning).toBe(night);
      expect(tomorrow).not.toBe(morning);
      expect(morning).toMatch(/^[0-9a-f]{16}$/);
    });

    it("differs per IP and per user agent", async () => {
      now = new Date("2026-12-08T12:00:00Z");
      const a = await service.visitorHash("203.0.113.9", CHROME_UA);
      expect(await service.visitorHash("203.0.113.10", CHROME_UA)).not.toBe(a);
      expect(await service.visitorHash("203.0.113.9", `${CHROME_UA} Edg/131`)).not.toBe(a);
    });

    it("survives a restart on the same day (salt is persisted) and old salts are deleted", async () => {
      now = new Date("2026-12-10T08:00:00Z");
      const before = await service.visitorHash("198.51.100.1", CHROME_UA);
      const restarted = new AnalyticsService(bundle.db, { now: () => now });
      expect(await restarted.visitorHash("198.51.100.1", CHROME_UA)).toBe(before);

      const salts = await rows<{ day: string }>(bundle.db, sql`SELECT day::text AS day FROM analytics_salts ORDER BY day`);
      expect(salts.map((s) => s.day)).toEqual(["2026-12-10"]);
    });
  });

  describe("purge", () => {
    it("deletes raw events older than 400 days", async () => {
      now = new Date("2026-12-08T12:00:00Z");
      await bundle.db.execute(sql`DELETE FROM analytics_events`);
      await bundle.db.execute(sql`INSERT INTO analytics_events (name, path, platform, occurred_at)
        VALUES ('page_view', '/', 'web', '2025-11-01T00:00:00Z'), ('page_view', '/', 'web', '2025-11-10T00:00:00Z')`);

      const purged = await service.purgeExpired();

      expect(purged.events).toBe(1);
      const left = await rows<{ n: number }>(bundle.db, sql`SELECT COUNT(*)::int AS n FROM analytics_events`);
      expect(Number(left[0]!.n)).toBe(1);
    });
  });

  describe("metrics", () => {
    async function seed(day: string, visitor: string, name: string, extra: { source?: string; platform?: string } = {}) {
      const props = extra.source ? JSON.stringify({ source: extra.source }) : "{}";
      await bundle.db.execute(sql`INSERT INTO analytics_events (name, path, props, platform, signed_in, visitor_hash, occurred_at)
        VALUES (${name}, ${name === "page_view" ? "/" : null}, ${props}::jsonb, ${extra.platform ?? "web"}, false, ${visitor}, ${`${day}T12:00:00Z`})`);
    }

    beforeAll(async () => {
      now = new Date("2026-12-08T18:00:00Z");
      await bundle.db.execute(sql`DELETE FROM analytics_events`);
      // Day 1: four visitors.
      //   v1: views an event and RSVPs (full guest funnel)
      //   v2: views an event only
      //   v3: RSVPs without an event_viewed (must not count past step 1 of the guest funnel)
      //   v4: host: CTA viewed → clicked → create started → created → shared
      for (const v of ["v1", "v2", "v3", "v4"]) await seed("2026-12-07", v, "page_view");
      await seed("2026-12-07", "v4", "page_view");
      await seed("2026-12-07", "v1", "event_viewed");
      await seed("2026-12-07", "v1", "rsvp_submitted");
      await seed("2026-12-07", "v2", "event_viewed");
      await seed("2026-12-07", "v3", "rsvp_submitted");
      await seed("2026-12-07", "v4", "host_cta_viewed", { source: "rsvp_confirmation" });
      await seed("2026-12-07", "v4", "host_cta_clicked", { source: "rsvp_confirmation" });
      await seed("2026-12-07", "v4", "event_create_started");
      await seed("2026-12-07", "v4", "event_created");
      await seed("2026-12-07", "v4", "event_shared");
      // Day 2: v1 again (a new visitor-day, as hashes rotate daily) on iOS, sees the CTA but doesn't click.
      await seed("2026-12-08", "v1", "page_view", { platform: "ios" });
      await seed("2026-12-08", "v1", "host_cta_viewed", { source: "event_footer", platform: "ios" });
      // Outside the 7-day window.
      await seed("2026-11-20", "v9", "page_view");
    });

    it("counts daily visitors and page views with zero-filled days", async () => {
      const m = await service.metrics(7);

      expect(m.from).toBe("2026-12-02");
      expect(m.to).toBe("2026-12-08");
      expect(m.daily).toHaveLength(7);
      expect(m.daily.find((d) => d.date === "2026-12-07")).toEqual({ date: "2026-12-07", visitors: 4, pageViews: 5 });
      expect(m.daily.find((d) => d.date === "2026-12-08")).toEqual({ date: "2026-12-08", visitors: 1, pageViews: 1 });
      expect(m.daily.find((d) => d.date === "2026-12-03")).toEqual({ date: "2026-12-03", visitors: 0, pageViews: 0 });
      expect(m.totals.visitors).toBe(5);
      expect(m.totals.pageViews).toBe(6);
    });

    it("counts events per day", async () => {
      const m = await service.metrics(7);
      const day = m.eventsByDay.find((d) => d.date === "2026-12-07")!;
      expect(day.counts.rsvp_submitted).toBe(2);
      expect(day.counts.event_created).toBe(1);
      expect(m.eventTotals.host_cta_viewed).toBe(2);
      expect(m.totals.rsvps).toBe(2);
      expect(m.totals.eventsCreated).toBe(1);
    });

    it("computes strict same-visitor funnels", async () => {
      const m = await service.metrics(7);

      expect(m.funnels.guest.steps.map((s) => [s.id, s.count])).toEqual([
        ["visitors", 5],
        ["event_viewed", 2],
        ["rsvp_submitted", 1],
      ]);
      expect(m.funnels.guest.steps[1]!.fromPrevious).toBeCloseTo(0.4);
      expect(m.funnels.guest.steps[2]!.fromPrevious).toBeCloseTo(0.5);
      expect(m.funnels.guest.steps[2]!.fromStart).toBeCloseTo(0.2);
      expect(m.funnels.guest.steps[0]!.fromPrevious).toBeNull();

      expect(m.funnels.host.steps.map((s) => s.count)).toEqual([1, 1, 1]);
      expect(m.funnels.growth.steps.map((s) => [s.id, s.count])).toEqual([
        ["host_cta_viewed", 2],
        ["host_cta_clicked", 1],
        ["event_created", 1],
      ]);
    });

    it("breaks the growth loop down by source", async () => {
      const m = await service.metrics(7);
      expect(m.growthBySource).toEqual(
        expect.arrayContaining([
          { source: "rsvp_confirmation", viewed: 1, clicked: 1, created: 1 },
          { source: "event_footer", viewed: 1, clicked: 0, created: 0 },
        ]),
      );
    });

    it("splits by platform", async () => {
      const m = await service.metrics(7);
      expect(m.platforms).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ platform: "web", visitors: 4, pageViews: 5 }),
          expect.objectContaining({ platform: "ios", visitors: 1, pageViews: 1, events: 2 }),
        ]),
      );
    });

    it("widens the window for 30 days", async () => {
      const m = await service.metrics(30);
      expect(m.daily).toHaveLength(30);
      expect(m.totals.pageViews).toBe(7);
    });

    it("returns zeros and null rates on an empty database day", async () => {
      now = new Date("2027-06-01T12:00:00Z");
      const m = await service.metrics(7);
      expect(m.totals.visitors).toBe(0);
      expect(m.funnels.guest.steps.every((s) => s.count === 0 && s.fromPrevious === null)).toBe(true);
      expect(m.rsvpsPerEvent).toEqual({ eventsCreated: 0, rsvps: 0, guestRsvps: 0, perEvent: null });
      now = new Date("2026-12-08T18:00:00Z");
    });
  });
});
