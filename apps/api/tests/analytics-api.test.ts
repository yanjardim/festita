import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { AdminMetricsDto, EventDetailDto } from "@festita/shared";
import { createDatabase, type AppDb, type DatabaseBundle } from "../src/db/client.js";
import { createApp } from "../src/app.js";

const ADMIN_EMAIL = "metrics-admin@test.com";
const FUTURE_START = "2027-03-20T21:00:00.000Z";
const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

interface StoredEvent {
  name: string;
  path: string | null;
  props: Record<string, unknown>;
  platform: string;
  signed_in: boolean;
  visitor_hash: string | null;
}

async function rows<T>(db: AppDb, query: ReturnType<typeof sql>): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

describe("Product analytics: ingest, server events and admin metrics", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-analytics-tests-32",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-analytics-test-uploads"),
      payments: { sandboxConfirmDelayMs: 0 },
      platformAdminEmails: [ADMIN_EMAIL],
      // Trust one proxy hop so tests can pick the client IP with X-Forwarded-For.
      rateLimit: { trustProxyHops: 1 },
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  beforeEach(async () => {
    await bundle.db.execute(sql`DELETE FROM analytics_events`);
  });

  async function stored(): Promise<StoredEvent[]> {
    return rows<StoredEvent>(
      bundle.db,
      sql`SELECT name, path, props, platform, signed_in, visitor_hash FROM analytics_events ORDER BY id`,
    );
  }

  interface ReqOptions {
    method?: string;
    token?: string;
    body?: unknown;
    rawBody?: string;
    ip?: string;
    ua?: string | null;
    platform?: string;
    contentType?: string;
  }

  async function req(url: string, options: ReqOptions = {}) {
    const headers: Record<string, string> = {};
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.ua !== null) headers["User-Agent"] = options.ua ?? CHROME_UA;
    headers["X-Forwarded-For"] = options.ip ?? "203.0.113.50";
    if (options.platform) headers["X-Festita-Platform"] = options.platform;
    let body: string | undefined = options.rawBody;
    if (options.body !== undefined) body = JSON.stringify(options.body);
    if (body !== undefined) headers["Content-Type"] = options.contentType ?? "application/json";
    return app.request(url, { method: options.method ?? "GET", headers, body });
  }

  const ingest = (body: unknown, options: Omit<ReqOptions, "body" | "method"> = {}) =>
    req("/api/v1/analytics/events", { ...options, method: "POST", body });

  type TestUser = { token: string; id: string };

  async function registerUser(email: string, handle: string, options: Pick<ReqOptions, "ip" | "platform"> = {}): Promise<TestUser> {
    const res = await req("/api/auth/sign-up/email", {
      ...options,
      method: "POST",
      body: { email, password: "password123", name: handle, displayName: handle, handle },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; user: { id: string } };
    return { token: res.headers.get("set-auth-token") ?? body.token, id: body.user.id };
  }

  async function createEvent(token: string, extra: Record<string, unknown> = {}) {
    const res = await req("/api/v1/events", {
      method: "POST",
      token,
      body: {
        title: "Churrasco na laje",
        startsAt: FUTURE_START,
        venueName: "Laje do Zé",
        neighborhood: "Pinheiros",
        latitude: -23.56,
        longitude: -46.69,
        category: "house_party",
        ...extra,
      },
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { event: EventDetailDto }).event;
  }

  describe("ingest", () => {
    it("stores a valid anonymous batch with a normalized path and no identifiers", async () => {
      const res = await ingest(
        {
          events: [
            { name: "page_view", path: "/e/festa-secreta-k9/chat?ref=zap" },
            { name: "event_viewed", path: "/e/festa-secreta-k9", props: { isHost: false, isGuest: true } },
          ],
        },
        { ip: "198.51.100.7" },
      );

      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ recorded: 2 });
      const events = await stored();
      expect(events.map((e) => [e.name, e.path])).toEqual([
        ["page_view", "/e/:slug/chat"],
        ["event_viewed", "/e/:slug"],
      ]);
      expect(events[1]!.props).toEqual({ isHost: false, isGuest: true });
      expect(events.every((e) => e.platform === "web" && e.signed_in === false)).toBe(true);
      expect(events[0]!.visitor_hash).toMatch(/^[0-9a-f]{16}$/);
      expect(events[1]!.visitor_hash).toBe(events[0]!.visitor_hash);

      const dump = JSON.stringify(await rows(bundle.db, sql`SELECT * FROM analytics_events`));
      expect(dump).not.toContain("festa-secreta-k9");
      expect(dump).not.toContain("198.51.100.7");
      expect(dump).not.toContain("Chrome/131");
      expect(dump).not.toContain("ref=zap");
    });

    it("accepts text/plain bodies (navigator.sendBeacon)", async () => {
      const res = await req("/api/v1/analytics/events", {
        method: "POST",
        rawBody: JSON.stringify({ events: [{ name: "page_view", path: "/" }] }),
        contentType: "text/plain;charset=UTF-8",
      });
      expect(res.status).toBe(202);
      expect(await stored()).toHaveLength(1);
    });

    it("takes the platform from X-Festita-Platform and ignores unknown values", async () => {
      await ingest({ events: [{ name: "page_view", path: "/" }] }, { platform: "ios" });
      await ingest({ events: [{ name: "page_view", path: "/" }] }, { platform: "android" });
      await ingest({ events: [{ name: "page_view", path: "/" }] }, { platform: "windows-phone" });
      expect((await stored()).map((e) => e.platform)).toEqual(["ios", "android", "web"]);
    });

    it("marks signed-in visitors without storing who they are", async () => {
      const user = await registerUser("ingest-signed@test.com", "ingestsigned");
      await bundle.db.execute(sql`DELETE FROM analytics_events`);
      await ingest({ events: [{ name: "page_view", path: "/profile" }] }, { token: user.token });
      const [event] = await stored();
      expect(event!.signed_in).toBe(true);
      const dump = JSON.stringify(await rows(bundle.db, sql`SELECT * FROM analytics_events`));
      expect(dump).not.toContain(user.id);
      expect(dump).not.toContain("ingest-signed@test.com");
    });

    it.each([
      ["an empty batch", { events: [] }],
      ["more than 20 events", { events: Array.from({ length: 21 }, () => ({ name: "page_view", path: "/" })) }],
      ["an unknown event name", { events: [{ name: "user_email_seen" }] }],
      ["an unknown prop", { events: [{ name: "event_shared", props: { channel: "copy", email: "a@b.co" } }] }],
      ["a prop of the wrong type", { events: [{ name: "event_viewed", props: { isGuest: "yes" } }] }],
      ["an email-shaped prop value", { events: [{ name: "event_shared", props: { channel: "a@b.co" } }] }],
      ["a phone-shaped prop value", { events: [{ name: "event_created", props: { category: "11 98765-4321" } }] }],
      ["not JSON", "{nope"],
    ])("rejects %s", async (_label, body) => {
      const res =
        typeof body === "string"
          ? await req("/api/v1/analytics/events", { method: "POST", rawBody: body })
          : await ingest(body);
      expect(res.status).toBe(400);
      expect(await stored()).toHaveLength(0);
    });

    it("rejects oversized bodies", async () => {
      const res = await req("/api/v1/analytics/events", {
        method: "POST",
        rawBody: JSON.stringify({ events: [{ name: "page_view", path: "/" }], pad: "x".repeat(40_000) }),
      });
      expect(res.status).toBe(413);
      expect(await stored()).toHaveLength(0);
    });

    it("silently drops bots", async () => {
      const res = await ingest(
        { events: [{ name: "page_view", path: "/" }] },
        { ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
      );
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ recorded: 0 });
      const noUa = await ingest({ events: [{ name: "page_view", path: "/" }] }, { ua: null });
      expect(await noUa.json()).toEqual({ recorded: 0 });
      expect(await stored()).toHaveLength(0);
    });

    it("drops server-owned events sent by clients, and page views without a path", async () => {
      const res = await ingest({
        events: [
          { name: "event_created", props: { category: "party" } },
          { name: "rsvp_submitted", props: { status: "going" } },
          { name: "page_view" },
          { name: "event_shared", props: { channel: "whatsapp" } },
        ],
      });
      expect(await res.json()).toEqual({ recorded: 1 });
      expect((await stored()).map((e) => e.name)).toEqual(["event_shared"]);
    });

    it("gives the same visitor-day the same hash and different visitors different hashes", async () => {
      await ingest({ events: [{ name: "page_view", path: "/" }] }, { ip: "192.0.2.1" });
      await ingest({ events: [{ name: "page_view", path: "/discover" }] }, { ip: "192.0.2.1" });
      await ingest({ events: [{ name: "page_view", path: "/" }] }, { ip: "192.0.2.2" });
      const [a, b, c] = await stored();
      expect(a!.visitor_hash).toBe(b!.visitor_hash);
      expect(c!.visitor_hash).not.toBe(a!.visitor_hash);
    });
  });

  describe("server-emitted events", () => {
    it("records sign_up_completed once, with the platform and no identity", async () => {
      await registerUser("signup-once@test.com", "signuponce", { platform: "android", ip: "192.0.2.80" });
      const events = await stored();
      expect(events.map((e) => e.name)).toEqual(["sign_up_completed"]);
      expect(events[0]).toMatchObject({ platform: "android", signed_in: true, props: { method: "email" } });
      expect(events[0]!.visitor_hash).toMatch(/^[0-9a-f]{16}$/);
      expect(JSON.stringify(events)).not.toContain("signup-once@test.com");
    });

    it("records event_created once with category, ticketing and community props", async () => {
      const host = await registerUser("host-created@test.com", "hostcreated");
      await bundle.db.execute(sql`DELETE FROM analytics_events`);
      await createEvent(host.token);
      const events = await stored();
      expect(events.map((e) => e.name)).toEqual(["event_created"]);
      expect(events[0]!.props).toEqual({ category: "house_party", ticketing: "free", community: false });
      expect(events[0]!.signed_in).toBe(true);
    });

    it("records rsvp_submitted once per status change, for guests and members", async () => {
      const host = await registerUser("host-rsvp@test.com", "hostrsvp");
      const guestUser = await registerUser("member-rsvp@test.com", "memberrsvp");
      const evt = await createEvent(host.token);
      await bundle.db.execute(sql`DELETE FROM analytics_events`);

      const guest = await req(`/api/v1/events/${evt.slug}/rsvp`, {
        method: "POST",
        body: { status: "going", guestName: "Bia", guestEmail: "bia-guest@test.com" },
      });
      expect(guest.status).toBe(200);
      const member = await req(`/api/v1/events/${evt.slug}/rsvp`, {
        method: "POST",
        token: guestUser.token,
        body: { status: "maybe" },
      });
      expect(member.status).toBe(200);
      // Same status again (e.g. editing the note) is not a new RSVP.
      await req(`/api/v1/events/${evt.slug}/rsvp`, { method: "POST", token: guestUser.token, body: { status: "maybe", note: "levo gelo" } });

      const events = await stored();
      expect(events.map((e) => [e.name, e.props])).toEqual([
        ["rsvp_submitted", { status: "going", isGuest: true }],
        ["rsvp_submitted", { status: "maybe", isGuest: false }],
      ]);
      expect(events[0]!.signed_in).toBe(false);
      expect(JSON.stringify(events)).not.toContain("bia-guest@test.com");
    });

    it("records community_created and community_joined once", async () => {
      const owner = await registerUser("owner-comm@test.com", "ownercomm");
      const joiner = await registerUser("joiner-comm@test.com", "joinercomm");
      await bundle.db.execute(sql`DELETE FROM analytics_events`);

      const created = await req("/api/v1/communities", {
        method: "POST",
        token: owner.token,
        body: {
          name: "Clube do Samba",
          slug: "clube-do-samba-analytics",
          tagline: "Roda toda semana",
          description: "Samba de roda.",
          category: "community",
          homeCity: "São Paulo",
          visibility: "public",
          accent: "anil",
        },
      });
      expect(created.status).toBe(201);
      const join = () => req("/api/v1/communities/clube-do-samba-analytics/join", { method: "POST", token: joiner.token });
      expect((await join()).status).toBe(200);
      expect((await join()).status).toBe(200);

      expect((await stored()).map((e) => e.name)).toEqual(["community_created", "community_joined"]);
    });

    it("records ticket_purchased once on the confirmed payment path", async () => {
      const host = await registerUser("host-paid@test.com", "hostpaid");
      const buyer = await registerUser("buyer-paid@test.com", "buyerpaid");
      const onboarding = await req("/api/v1/payouts/account/onboarding", {
        method: "POST",
        token: host.token,
        body: { returnUrl: "http://localhost:3000/payouts" },
      });
      const { account } = (await onboarding.json()) as { account: { onboardingUrl: string } };
      const onboardingUrl = new URL(account.onboardingUrl);
      const submit = await app.request(`${onboardingUrl.pathname}${onboardingUrl.search}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ legalName: "Host Paid", document: "123.456.789-00", pixKey: "host@festita.com" }).toString(),
      });
      expect(submit.status).toBe(303);
      const evt = await createEvent(host.token);
      const priced = await req(`/api/v1/events/${evt.slug}/ticketing`, {
        method: "PUT",
        token: host.token,
        body: { mode: "paid", priceCents: 2500, refundPolicy: "until_48h" },
      });
      expect(priced.status).toBe(200);
      await bundle.db.execute(sql`DELETE FROM analytics_events`);

      const checkout = await req(`/api/v1/events/${evt.slug}/tickets/checkout`, { method: "POST", token: buyer.token, body: {} });
      expect(checkout.status).toBe(201);
      const order = ((await checkout.json()) as { order: { id: string } }).order;
      const card = (await (
        await req("/api/v1/payments/sandbox/tokenize", {
          method: "POST",
          body: { number: "4242424242424242", expMonth: 12, expYear: 2030, cvc: "123", holderName: "Ana Souza" },
        })
      ).json()) as { token: string };
      const pay = await req(`/api/v1/ticket-orders/${order.id}/pay`, {
        method: "POST",
        token: buyer.token,
        body: { method: "card", cardToken: card.token },
      });
      expect(pay.status).toBe(200);
      await app.services.sandbox.settle();
      await app.services.sandbox.settle();

      const events = (await stored()).filter((e) => e.name === "ticket_purchased");
      expect(events).toHaveLength(1);
      expect(events[0]!.props).toEqual({ method: "card" });
      expect(events[0]!.visitor_hash).toBeNull();
    });
  });

  describe("admin metrics", () => {
    let admin: TestUser;
    let member: TestUser;

    beforeAll(async () => {
      admin = await registerUser(ADMIN_EMAIL, "metricsadmin");
      member = await registerUser("not-admin-metrics@test.com", "notadminmetrics");
    });

    it("requires a session", async () => {
      expect((await req("/api/v1/admin/metrics")).status).toBe(401);
    });

    it("forbids non-admins", async () => {
      expect((await req("/api/v1/admin/metrics", { token: member.token })).status).toBe(403);
    });

    it("returns metrics to platform admins, uncached", async () => {
      await ingest({ events: [{ name: "page_view", path: "/" }] }, { ip: "192.0.2.200" });
      const res = await req("/api/v1/admin/metrics?days=30", { token: admin.token });
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("no-store");
      const metrics = (await res.json()) as AdminMetricsDto;
      expect(metrics.days).toBe(30);
      expect(metrics.daily).toHaveLength(30);
      expect(metrics.totals.pageViews).toBe(1);
      expect(metrics.funnels.guest.steps[0]).toMatchObject({ id: "visitors", count: 1 });
    });

    it("defaults to 7 days and rejects other windows", async () => {
      const res = await req("/api/v1/admin/metrics", { token: admin.token });
      expect(((await res.json()) as AdminMetricsDto).days).toBe(7);
      expect((await req("/api/v1/admin/metrics?days=365", { token: admin.token })).status).toBe(400);
    });
  });
});
