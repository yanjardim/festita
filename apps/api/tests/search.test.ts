import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { createApp } from "../src/app.js";

describe("Discovery GIN-indexed search & /api/v1/events/suggest", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-search-tests-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-search-test-uploads"),
    });
  }, 30_000);

  afterAll(async () => {
    await bundle.close();
  });

  async function req(
    url: string,
    options: { method?: string; token?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = {};
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    return app.request(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  async function registerUser(email: string, displayName: string) {
    const res = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password: "password123", name: displayName, displayName },
    });
    expect(res.status).toBe(200);
    const token = res.headers.get("set-auth-token") ?? "";
    expect(token.length).toBeGreaterThan(10);
    const body = (await res.json()) as { user: { id: string } };
    return { token, userId: body.user.id };
  }

  function futureIso(daysFromNow: number): string {
    const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
    return d.toISOString();
  }

  it("creates the Postgres GIN full-text index and supports accent-insensitive, multi-word, host, and mid-word search", async () => {
    // Verify GIN index exists in Postgres catalog
    const idxCheck = await bundle.db.execute(
      sql`SELECT indexname FROM pg_indexes WHERE tablename = 'events' AND indexname = 'idx_events_search_tsv'`,
    );
    const rows = (idxCheck as unknown as { rows?: Array<{ indexname: string }> }).rows ?? idxCheck;
    expect(Array.isArray(rows) && rows.length > 0).toBe(true);

    const host = await registerUser("sofia.search@festita.test", "Sofia Álvares");

    // Event 1: São Paulo, accented title & neighborhood
    const spRes = await req("/api/v1/events", {
      method: "POST",
      token: host.token,
      body: {
        title: "Noite de Música & Vinil no Terraço",
        description: "Afrofest warm-up session with classic Brazilian grooves.",
        category: "music",
        startsAt: futureIso(2),
        venueName: "Casa Pinheiros",
        neighborhood: "Pinheiros",
        latitude: -23.5665,
        longitude: -46.6918,
        visibility: "public",
      },
    });
    expect(spRes.status).toBe(201);

    // Event 2: Lisbon (far outside São Paulo viewport)
    const lisbonRes = await req("/api/v1/events", {
      method: "POST",
      token: host.token,
      body: {
        title: "Lisbon Sunset Jazz & Natural Wine",
        description: "Acoustic quartet overlooking the river.",
        category: "music",
        startsAt: futureIso(3),
        venueName: "Miradouro Terrace",
        neighborhood: "Bairro Alto",
        latitude: 38.7139,
        longitude: -9.1465,
        visibility: "public",
      },
    });
    expect(lisbonRes.status).toBe(201);

    // Event 3: Secret venue (revealAddressOnRsvp = true)
    const secretRes = await req("/api/v1/events", {
      method: "POST",
      token: host.token,
      body: {
        title: "Backyard Tacos",
        description: "Casual Friday dinner.",
        category: "food_drink",
        startsAt: futureIso(4),
        venueName: "SecretVaultDoor99",
        neighborhood: "Vila Madalena",
        revealAddressOnRsvp: true,
        latitude: -23.555,
        longitude: -46.69,
        visibility: "public",
      },
    });
    expect(secretRes.status).toBe(201);

    // Event 4: Invite-only event that must never leak to anonymous suggest/discovery
    const privateRes = await req("/api/v1/events", {
      method: "POST",
      token: host.token,
      body: {
        title: "Private Lisbon Afterparty",
        description: "Friends only.",
        category: "house_party",
        startsAt: futureIso(5),
        venueName: "Private Loft",
        neighborhood: "Chiado",
        latitude: 38.7106,
        longitude: -9.1422,
        visibility: "invite_only",
      },
    });
    expect(privateRes.status).toBe(201);

    // 1. Accent-insensitive + multi-word out-of-order search ("musica pinheiros")
    const r1 = await req("/api/v1/events?q=musica%20pinheiros");
    expect(r1.status).toBe(200);
    const b1 = (await r1.json()) as { events: Array<{ title: string }> };
    expect(b1.events.map((e) => e.title)).toContain("Noite de Música & Vinil no Terraço");

    // 2. Host display name search (accent-insensitive: "alvares")
    const r2 = await req("/api/v1/events?q=alvares");
    expect(r2.status).toBe(200);
    const b2 = (await r2.json()) as { events: Array<{ title: string }> };
    expect(b2.events.length).toBeGreaterThanOrEqual(3);
    expect(b2.events.map((e) => e.title)).not.toContain("Private Lisbon Afterparty");

    // 3. Mid-word substring fallback ("fest" inside "Afrofest")
    const r3 = await req("/api/v1/events?q=fest");
    expect(r3.status).toBe(200);
    const b3 = (await r3.json()) as { events: Array<{ title: string }> };
    expect(b3.events.map((e) => e.title)).toContain("Noite de Música & Vinil no Terraço");

    // 4. Privacy invariant: searching hidden reveal-on-RSVP venue must NOT return the event to anonymous callers
    const rSecret = await req("/api/v1/events?q=SecretVaultDoor99");
    expect(rSecret.status).toBe(200);
    const bSecret = (await rSecret.json()) as { events: Array<{ title: string }> };
    expect(bSecret.events).toHaveLength(0);

    // 5. /api/v1/events/suggest partitions matches into inArea (São Paulo bounds) vs otherPlaces (Lisbon)
    const spBoundsQs = "north=-23.45&south=-23.70&east=-46.50&west=-46.80";
    const suggestRes = await req(`/api/v1/events/suggest?q=wine&${spBoundsQs}`);
    expect(suggestRes.status).toBe(200);
    const suggestBody = (await suggestRes.json()) as {
      inArea: Array<{ title: string; inBounds: boolean }>;
      otherPlaces: Array<{ title: string; inBounds: boolean }>;
      categories: string[];
      venues: Array<{ label: string }>;
    };
    expect(suggestBody.inArea).toHaveLength(0);
    expect(suggestBody.otherPlaces.map((e) => e.title)).toContain(
      "Lisbon Sunset Jazz & Natural Wine",
    );
    expect(suggestBody.otherPlaces[0]?.inBounds).toBe(false);
    expect(suggestBody.categories).toContain("food_drink");

    // 6. /api/v1/events/suggest never leaks invite_only events or hidden reveal-on-RSVP venues
    const suggestPrivate = await req(`/api/v1/events/suggest?q=Lisbon`);
    expect(suggestPrivate.status).toBe(200);
    const suggestPrivateBody = (await suggestPrivate.json()) as {
      inArea: Array<{ title: string }>;
      otherPlaces: Array<{ title: string }>;
    };
    const allSuggestedTitles = [
      ...suggestPrivateBody.inArea,
      ...suggestPrivateBody.otherPlaces,
    ].map((e) => e.title);
    expect(allSuggestedTitles).toContain("Lisbon Sunset Jazz & Natural Wine");
    expect(allSuggestedTitles).not.toContain("Private Lisbon Afterparty");

    const suggestSecretVenue = await req(`/api/v1/events/suggest?q=SecretVaultDoor99`);
    const suggestSecretBody = (await suggestSecretVenue.json()) as {
      inArea: Array<{ title: string }>;
      venues: Array<{ label: string }>;
    };
    expect(suggestSecretBody.inArea).toHaveLength(0);
    expect(suggestSecretBody.venues).toHaveLength(0);
  });
  it("filters discovery and suggestions by a custom dateFrom/dateTo range", async () => {
    const host = await registerUser("dana.daterange@festita.test", "Dana Range");
    const mk = async (title: string, days: number) => {
      const res = await req("/api/v1/events", {
        method: "POST",
        token: host.token,
        body: {
          title,
          description: "Kite flying in the park.",
          category: "outdoors",
          startsAt: futureIso(days),
          venueName: "Parque Kite",
          neighborhood: "Ibirapuera",
          latitude: -23.5874,
          longitude: -46.6576,
          visibility: "public",
        },
      });
      expect(res.status).toBe(201);
    };
    await mk("Kiteday Early", 10);
    await mk("Kiteday Late", 20);

    const from = encodeURIComponent(futureIso(8));
    const to = encodeURIComponent(futureIso(12));
    const ranged = await req(`/api/v1/events?q=kiteday&dateFrom=${from}&dateTo=${to}`);
    expect(ranged.status).toBe(200);
    const rangedTitles = ((await ranged.json()) as { events: Array<{ title: string }> }).events.map(
      (e) => e.title,
    );
    expect(rangedTitles).toContain("Kiteday Early");
    expect(rangedTitles).not.toContain("Kiteday Late");

    const all = await req("/api/v1/events?q=kiteday");
    const allTitles = ((await all.json()) as { events: Array<{ title: string }> }).events.map((e) => e.title);
    expect(allTitles).toEqual(expect.arrayContaining(["Kiteday Early", "Kiteday Late"]));

    // A reversed range is normalized rather than returning nothing.
    const reversed = await req(`/api/v1/events?q=kiteday&dateFrom=${to}&dateTo=${from}`);
    const reversedTitles = ((await reversed.json()) as { events: Array<{ title: string }> }).events.map(
      (e) => e.title,
    );
    expect(reversedTitles).toEqual(["Kiteday Early"]);

    const suggest = await req(`/api/v1/events/suggest?q=kiteday&dateFrom=${from}&dateTo=${to}`);
    expect(suggest.status).toBe(200);
    const sb = (await suggest.json()) as {
      inArea: Array<{ title: string }>;
      otherPlaces: Array<{ title: string }>;
    };
    const suggestTitles = [...sb.inArea, ...sb.otherPlaces].map((e) => e.title);
    expect(suggestTitles).toContain("Kiteday Early");
    expect(suggestTitles).not.toContain("Kiteday Late");
  });
});
