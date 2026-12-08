import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { events, rsvps, users } from "../src/db/schema.js";
import { createApp } from "../src/app.js";
import { notifyIndexNow } from "../src/lib/indexnow.js";
import { clampResponsiveWidth, createLocalStorage } from "../src/lib/storage.js";
import { buildEventCards } from "../src/services/events.js";

describe("Performance, media pipeline, caching & technical SEO", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;
  let uploadsDir: string;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    uploadsDir = mkdtempSync(path.join(os.tmpdir(), "festita-perf-uploads-"));
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-api-tests-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir,
    });
  });

  afterAll(async () => {
    await bundle.close();
    rmSync(uploadsDir, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function registerUser(email: string, displayName: string) {
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "password123", name: displayName, displayName }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; user: { id: string } };
    return { token: res.headers.get("set-auth-token") ?? body.token, userId: body.user.id };
  }

  async function createEvent(token: string, title: string, visibility: "public" | "invite_only" = "public") {
    const res = await app.request("/api/v1/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        title,
        startsAt: "2027-03-20T22:00:00.000Z",
        venueName: "Casa Perf",
        address: "Rua Perf, 1",
        neighborhood: "Vila Madalena",
        latitude: -23.55,
        longitude: -46.69,
        visibility,
      }),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { event: { slug: string } }).event.slug;
  }

  it("serves a public sitemap feed with only published public events and long cache headers", async () => {
    const host = await registerUser("sitemap-host@festita.com", "Sitemap Host");
    const publicSlug = await createEvent(host.token, "Sitemap Public Party");
    const privateSlug = await createEvent(host.token, "Sitemap Secret Party", "invite_only");
    const cancelledSlug = await createEvent(host.token, "Sitemap Cancelled Party");
    const cancelRes = await app.request(`/api/v1/events/${cancelledSlug}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${host.token}` },
      body: JSON.stringify({ status: "cancelled" }),
    });
    expect(cancelRes.status).toBe(200);

    const res = await app.request("/api/v1/sitemap/events");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, stale-while-revalidate=600");
    const body = (await res.json()) as {
      events: { slug: string; updatedAt: string; startsAt: string; category: string; neighborhood: string }[];
    };
    const slugs = body.events.map((e) => e.slug);
    expect(slugs).toContain(publicSlug);
    expect(slugs).not.toContain(privateSlug);
    expect(slugs).not.toContain(cancelledSlug);
    const entry = body.events.find((e) => e.slug === publicSlug)!;
    expect(Object.keys(entry).sort()).toEqual(["category", "neighborhood", "slug", "startsAt", "updatedAt"]);
    expect(entry.neighborhood).toBe("Vila Madalena");
    expect(new Date(entry.startsAt).toISOString()).toBe("2027-03-20T22:00:00.000Z");
    // Ordered newest-updated first
    const times = body.events.map((e) => Date.parse(e.updatedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("sets public cache headers for anonymous reads and private headers for signed-in reads", async () => {
    const host = await registerUser("cache-host@festita.com", "Cache Host");
    const slug = await createEvent(host.token, "Cache Header Party");

    const anonList = await app.request("/api/v1/events");
    expect(anonList.status).toBe(200);
    expect(anonList.headers.get("cache-control")).toBe("public, max-age=15, stale-while-revalidate=60");
    expect(anonList.headers.get("vary")).toMatch(/Cookie/);
    expect(anonList.headers.get("vary")).toMatch(/Authorization/);
    expect(anonList.headers.get("vary")).toMatch(/Accept-Encoding/);

    const anonDetail = await app.request(`/api/v1/events/${slug}`);
    expect(anonDetail.headers.get("cache-control")).toBe("public, max-age=15, stale-while-revalidate=60");

    const authedDetail = await app.request(`/api/v1/events/${slug}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(authedDetail.headers.get("cache-control")).not.toMatch(/public/);

    const anonIdList = await app.request("/api/v1/events", {
      headers: { "x-festita-anon-id": "anon-cache-test-123" },
    });
    expect(anonIdList.headers.get("cache-control")).not.toMatch(/public/);

    const tiers = await app.request("/api/v1/campaigns/tiers");
    expect(tiers.headers.get("cache-control")).toBe("public, max-age=300, stale-while-revalidate=600");
  });

  it("adds security headers, compresses JSON when accepted, and leaves SSE uncompressed", async () => {
    const res = await app.request("/api/v1/campaigns/tiers", { headers: { "Accept-Encoding": "gzip" } });
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-encoding")).toBe("gzip");

    const host = await registerUser("sse-host@festita.com", "SSE Host");
    const slug = await createEvent(host.token, "SSE Party");
    const controller = new AbortController();
    const sse = await app.request(`/api/v1/events/${slug}/stream`, {
      headers: { "Accept-Encoding": "gzip", Accept: "text/event-stream" },
      signal: controller.signal,
    });
    expect(sse.headers.get("content-type")).toMatch(/text\/event-stream/);
    expect(sse.headers.get("content-encoding")).toBeNull();
    controller.abort();
    await sse.body?.cancel().catch(() => undefined);
  });

  it("reflects only allowed CORS origins", async () => {
    const allowed = await app.request("/health", { headers: { Origin: "http://localhost:3000" } });
    expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");

    const lan = await app.request("/health", { headers: { Origin: "http://192.168.0.12:8081" } });
    expect(lan.headers.get("access-control-allow-origin")).toBe("http://192.168.0.12:8081");

    const tailscaleIp = await app.request("/health", { headers: { Origin: "http://100.74.179.33:3000" } });
    expect(tailscaleIp.headers.get("access-control-allow-origin")).toBe("http://100.74.179.33:3000");

    const tailscaleDns = await app.request("/health", {
      headers: { Origin: "http://t3-code.grolar-darter.ts.net:3000" },
    });
    expect(tailscaleDns.headers.get("access-control-allow-origin")).toBe("http://t3-code.grolar-darter.ts.net:3000");

    const tailscaleV6 = await app.request("/health", {
      headers: { Origin: "http://[fd7a:115c:a1e0::a53a:b323]:3000" },
    });
    expect(tailscaleV6.headers.get("access-control-allow-origin")).toBe("http://[fd7a:115c:a1e0::a53a:b323]:3000");

    const nonCgnat = await app.request("/health", { headers: { Origin: "http://100.128.0.1:3000" } });
    expect(nonCgnat.headers.get("access-control-allow-origin")).toBeNull();

    const spoofedCgnat = await app.request("/health", { headers: { Origin: "http://100.74.179.33.evil.example" } });
    expect(spoofedCgnat.headers.get("access-control-allow-origin")).toBeNull();

    const evil = await app.request("/health", { headers: { Origin: "https://evil.example" } });
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("allows Better Auth CORS preflight and email sign-in from Tailscale and local dev origins", async () => {
    await registerUser("tailscale-login@festita.com", "Tailscale Tester");

    const devOrigins = [
      "http://100.74.179.33:3000",
      "http://t3-code.grolar-darter.ts.net:3000",
      "http://t3-code.garden.local:3000",
      "http://[::1]:3000",
    ];

    for (const origin of devOrigins) {
      const preflight = await app.request("/api/auth/sign-in/email", {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(origin);
      expect(preflight.headers.get("access-control-allow-credentials")).toBe("true");

      const signIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: JSON.stringify({ email: "tailscale-login@festita.com", password: "password123" }),
      });
      expect(signIn.status).toBe(200);
      expect(signIn.headers.get("access-control-allow-origin")).toBe(origin);
      const body = (await signIn.json()) as { token?: string };
      const token = signIn.headers.get("set-auth-token") ?? body.token;
      expect(token).toBeTruthy();

      const me = await app.request("/api/v1/auth/me", {
        headers: {
          Origin: origin,
          Authorization: `Bearer ${token}`,
        },
      });
      expect(me.status).toBe(200);
      expect(me.headers.get("access-control-allow-origin")).toBe(origin);
    }
  });

  it("rejects unknown origins in production but honours CORS_ALLOWED_ORIGINS", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CORS_ALLOWED_ORIGINS", "https://admin.festita.com, https://partners.festita.com");
    const prodApp = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-api-tests-32b",
      publicWebUrl: "https://festita.com",
      publicApiUrl: "https://api.festita.com",
      uploadsDir,
    });
    const web = await prodApp.request("/health", { headers: { Origin: "https://festita.com" } });
    expect(web.headers.get("access-control-allow-origin")).toBe("https://festita.com");
    const extra = await prodApp.request("/health", { headers: { Origin: "https://partners.festita.com" } });
    expect(extra.headers.get("access-control-allow-origin")).toBe("https://partners.festita.com");
    const local = await prodApp.request("/health", { headers: { Origin: "http://localhost:5173" } });
    expect(local.headers.get("access-control-allow-origin")).toBeNull();
    const tailscale = await prodApp.request("/health", { headers: { Origin: "http://100.74.179.33:3000" } });
    expect(tailscale.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("optimizes uploaded covers and avatars to WebP and serves responsive widths", async () => {
    const user = await registerUser("media-user@festita.com", "Media User");
    const jpeg = await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: { r: 200, g: 80, b: 40 } },
    })
      .jpeg({ quality: 90 })
      .withMetadata({ exif: { IFD0: { Copyright: "Festita test" } } })
      .toBuffer();

    const coverRes = await app.request("/api/v1/uploads/cover", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${user.token}` },
      body: JSON.stringify({ base64: jpeg.toString("base64"), mimeType: "image/jpeg" }),
    });
    expect(coverRes.status).toBe(201);
    const { url: coverUrl } = (await coverRes.json()) as { url: string };
    expect(coverUrl).toMatch(/^\/uploads\/.+\.webp$/);

    const cover = await app.request(coverUrl);
    expect(cover.headers.get("content-type")).toBe("image/webp");
    const coverMeta = await sharp(Buffer.from(await cover.arrayBuffer())).metadata();
    expect(coverMeta.format).toBe("webp");
    expect(coverMeta.width).toBe(1600);
    expect(coverMeta.height).toBeLessThanOrEqual(1200);
    expect(coverMeta.exif).toBeUndefined();

    const resized = await app.request(`${coverUrl}?w=800`);
    expect(resized.status).toBe(200);
    expect(resized.headers.get("content-type")).toBe("image/webp");
    expect(resized.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    const resizedMeta = await sharp(Buffer.from(await resized.arrayBuffer())).metadata();
    expect(resizedMeta.width).toBe(800);

    // Second request is served from the on-disk variant cache.
    const resizedAgain = await app.request(`${coverUrl}?w=800`);
    expect(resizedAgain.headers.get("content-type")).toBe("image/webp");

    const avatarRes = await app.request("/api/v1/uploads/avatar", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${user.token}` },
      body: JSON.stringify({ base64: jpeg.toString("base64"), mimeType: "image/jpeg" }),
    });
    expect(avatarRes.status).toBe(201);
    const { url: avatarUrl } = (await avatarRes.json()) as { url: string };
    expect(avatarUrl).toMatch(/\.webp$/);
    const avatarMeta = await sharp(Buffer.from(await (await app.request(avatarUrl)).arrayBuffer())).metadata();
    expect(avatarMeta.width).toBe(512);
    expect(avatarMeta.height).toBe(512);
  });

  it("falls back to the original bytes for undecodable stub images and keeps validation", async () => {
    const storage = createLocalStorage(uploadsDir);
    const stub = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const { filename } = await storage.saveBuffer(stub, "image/jpeg", { kind: "cover" });
    expect(filename).toMatch(/\.jpg$/);
    const variant = await storage.readCoverVariant(filename, 480);
    expect(variant?.contentType).toBe("image/jpeg");
    expect(Buffer.compare(variant!.buffer, stub)).toBe(0);

    await expect(storage.saveBuffer(Buffer.alloc(0), "image/png")).rejects.toThrow(/empty/);
    await expect(storage.saveBuffer(Buffer.from("GIF89a....."), "image/gif")).rejects.toThrow(/JPEG, PNG/);

    expect(clampResponsiveWidth("400")).toBe(480);
    expect(clampResponsiveWidth("320")).toBe(320);
    expect(clampResponsiveWidth("99999")).toBe(1200);
    expect(clampResponsiveWidth("abc")).toBeNull();
  });

  it("builds event cards from SQL aggregates with friends-first top-4 previews", async () => {
    const db = bundle.db;
    const mkUser = (n: number) => ({
      id: `usr_cards_${n}`,
      name: `Cards ${n}`,
      email: `cards-${n}@festita.com`,
      handle: `cards${n}`,
      displayName: `Cards ${n}`,
      calendarToken: `cal-cards-${n}`,
    });
    await db.insert(users).values([1, 2, 3, 4, 5, 6, 7].map(mkUser));
    const [hostId, viewerId, a, b, c, d, friend] = [1, 2, 3, 4, 5, 6, 7].map((n) => `usr_cards_${n}`) as [
      string, string, string, string, string, string, string,
    ];

    await db.insert(events).values([
      {
        id: "evt_cards_1",
        slug: "cards-one",
        hostId,
        title: "Cards One",
        startsAt: new Date("2027-04-01T20:00:00Z"),
        venueName: "Venue",
        neighborhood: "Centro",
        latitude: -23.5,
        longitude: -46.6,
      },
      {
        id: "evt_cards_2",
        slug: "cards-two",
        hostId,
        title: "Cards Two",
        startsAt: new Date("2027-04-02T20:00:00Z"),
        venueName: "Venue",
        neighborhood: "Centro",
        latitude: -23.5,
        longitude: -46.6,
      },
    ]);

    const base = Date.parse("2027-01-01T00:00:00Z");
    let seq = 0;
    const rsvp = (eventId: string, userId: string | null, status: string, plusOnes = 0) => ({
      id: `rsvp_cards_${++seq}`,
      eventId,
      userId,
      guestName: userId ? null : `Guest ${seq}`,
      guestEmail: userId ? null : `guest-${seq}@festita.com`,
      status,
      plusOnes,
      checkInToken: `tok-${seq}`,
      createdAt: new Date(base + seq * 60_000),
    });
    await db.insert(rsvps).values([
      rsvp("evt_cards_1", hostId, "going"),
      rsvp("evt_cards_1", a, "going", 2),
      rsvp("evt_cards_1", b, "going"),
      rsvp("evt_cards_1", c, "going"),
      rsvp("evt_cards_1", d, "going"),
      rsvp("evt_cards_1", friend, "going"), // 6th going: outside top-4 but a friend
      rsvp("evt_cards_1", null, "going", 1), // guest with +1
      rsvp("evt_cards_1", viewerId, "maybe"),
      rsvp("evt_cards_1", null, "waitlisted"),
      rsvp("evt_cards_1", null, "waitlisted"),
      rsvp("evt_cards_1", null, "cant_go"),
    ]);

    const eventRows = await db
      .select()
      .from(events)
      .where(inArray(events.id, ["evt_cards_1", "evt_cards_2"]));
    eventRows.sort((x, y) => x.id.localeCompare(y.id));
    const cards = await buildEventCards(db, eventRows, viewerId, new Set([friend]));
    const [one, two] = cards;

    // going = host(1) + a(1+2) + b + c + d + friend + guest(1+1) = 10
    expect(one!.goingCount).toBe(10);
    expect(one!.maybeCount).toBe(1);
    expect(one!.waitlistCount).toBe(2);
    expect(one!.myRsvpStatus).toBe("maybe");
    expect(one!.host.id).toBe(hostId);
    expect(one!.friendsGoing.map((u) => u.id)).toEqual([friend]);
    expect(one!.goingPreview.map((u) => u.id)).toEqual([friend, hostId, a, b]);

    // Event without RSVPs falls back to zero counts and the host preview
    expect(two!.goingCount).toBe(0);
    expect(two!.maybeCount).toBe(0);
    expect(two!.waitlistCount).toBe(0);
    expect(two!.myRsvpStatus).toBeNull();
    expect(two!.friendsGoing).toEqual([]);
    expect(two!.goingPreview.map((u) => u.id)).toEqual([hostId]);

    // Anonymous viewer without friends
    const anonCards = await buildEventCards(db, eventRows, null, new Set());
    expect(anonCards[0]!.myRsvpStatus).toBeNull();
    expect(anonCards[0]!.goingPreview.map((u) => u.id)).toEqual([hostId, a, b, c]);
  });

  it("pings IndexNow only with a key and a public https origin, and never throws", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await notifyIndexNow(["https://festita.com/e/x"], "https://festita.com");
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv("INDEXNOW_KEY", "abc123key");
    await notifyIndexNow(["http://localhost:3000/e/x"], "http://localhost:3000");
    expect(fetchMock).not.toHaveBeenCalled();

    await notifyIndexNow(["https://festita.com/e/x", "https://other.com/e/y"], "https://festita.com");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe("https://api.indexnow.org/indexnow");
    expect(JSON.parse(init.body as string)).toEqual({
      host: "festita.com",
      key: "abc123key",
      urlList: ["https://festita.com/e/x"],
    });

    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));
    await expect(notifyIndexNow(["https://festita.com/e/x"], "https://festita.com")).resolves.toBeUndefined();
  });
});
