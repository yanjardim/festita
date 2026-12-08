import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EventDetailDto } from "@festita/shared";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { events } from "../src/db/schema.js";
import { createApp } from "../src/app.js";
import {
  OG_CACHE_CONTROL,
  buildCommunityOgCard,
  buildEventOgCard,
  type CommunityOgSource,
  type EventOgSource,
} from "../src/og/card-model.js";
import { OgImageCache } from "../src/og/cache.js";

const FUTURE_START = "2027-03-20T21:00:00.000Z"; // Sat 20 Mar 2027, 18:00 in São Paulo

const SECRET_VENUE = "Apê da Camila";
const SECRET_ADDRESS = "Rua Fradique Coutinho, 1234, apto 52";
const SECRET_ACCESS = "Interfone 52, senha 0420";

function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  expect(Array.from(bytes.slice(0, 8))).toEqual(signature);
  expect(new TextDecoder().decode(bytes.slice(12, 16))).toBe("IHDR");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function eventRow(overrides: Partial<EventOgSource> = {}): EventOgSource {
  return {
    slug: "jantar-na-casa-da-camila",
    title: "Jantar de aniversário da Camila",
    coverPreset: "lagoon-ticket",
    startsAt: new Date(FUTURE_START),
    timezone: "UTC",
    venueName: SECRET_VENUE,
    address: SECRET_ADDRESS,
    accessInstructions: SECRET_ACCESS,
    neighborhood: "Pinheiros",
    revealAddressOnRsvp: false,
    visibility: "public",
    status: "published",
    removedAt: null,
    ...overrides,
  };
}

describe("buildEventOgCard (what may appear on a link preview)", () => {
  it("shows title, neighborhood and the date in São Paulo time when the event has no real timezone", () => {
    const card = buildEventOgCard(eventRow());
    expect(card).toMatchObject({
      kind: "event",
      title: "Jantar de aniversário da Camila",
      place: "Pinheiros",
      seal: { weekday: "sáb", day: "20", month: "mar" },
      when: "Sábado, 20 de março, 18h",
      cancelled: false,
    });
  });

  it("uses the event's own timezone when it is a valid IANA zone", () => {
    const card = buildEventOgCard(eventRow({ timezone: "America/Manaus" }));
    expect(card?.kind === "event" && card.when).toBe("Sábado, 20 de março, 17h");
  });

  it("falls back to São Paulo for an unknown timezone and shows minutes when they are not zero", () => {
    const card = buildEventOgCard(
      eventRow({ timezone: "Mars/Olympus_Mons", startsAt: new Date("2027-03-20T21:30:00.000Z") }),
    );
    expect(card?.kind === "event" && card.when).toBe("Sábado, 20 de março, 18h30");
  });

  it("never carries the venue, address or access notes, even when the address is public", () => {
    for (const revealAddressOnRsvp of [true, false]) {
      const card = buildEventOgCard(eventRow({ revealAddressOnRsvp }));
      const serialized = JSON.stringify(card);
      expect(serialized).not.toContain(SECRET_VENUE);
      expect(serialized).not.toContain("Fradique");
      expect(serialized).not.toContain("Interfone");
      expect(card?.kind === "event" && card.place).toBe("Pinheiros");
    }
  });

  it("renders a generic Festita card for members-only community events", () => {
    const card = buildEventOgCard(eventRow({ visibility: "members_only" }));
    expect(card?.kind).toBe("generic");
    const serialized = JSON.stringify(card);
    expect(serialized).not.toContain("Camila");
    expect(serialized).not.toContain("Pinheiros");
    expect(serialized).not.toContain("mar");
  });

  it.each(["invite_only", "friends"])("shows the link-holder view (title, date, neighborhood) for %s events", (visibility) => {
    const card = buildEventOgCard(eventRow({ visibility }));
    expect(card).toMatchObject({ kind: "event", title: "Jantar de aniversário da Camila", place: "Pinheiros" });
  });

  it("marks cancelled events", () => {
    const card = buildEventOgCard(eventRow({ status: "cancelled" }));
    expect(card).toMatchObject({ kind: "event", cancelled: true });
  });

  it("returns nothing for events taken down by a platform admin", () => {
    expect(buildEventOgCard(eventRow({ removedAt: new Date() }))).toBeNull();
  });

  it("clamps very long titles on a word boundary", () => {
    const title = "Sarau de poesia, música ao vivo e comidinhas veganas no quintal da vila ".repeat(3).trim();
    const card = buildEventOgCard(eventRow({ title }));
    expect(card?.kind).toBe("event");
    if (card?.kind !== "event") return;
    expect(card.title.length).toBeLessThanOrEqual(90);
    expect(card.title.endsWith("…")).toBe(true);
    expect(title.startsWith(card.title.slice(0, -1))).toBe(true);
  });

  it("uses the event's poster preset, with the default for unknown ids", () => {
    const lagoon = buildEventOgCard(eventRow());
    const unknown = buildEventOgCard(eventRow({ coverPreset: "nope" }));
    expect(lagoon?.kind === "event" && lagoon.preset.id).toBe("lagoon-ticket");
    expect(unknown?.kind === "event" && unknown.preset.id).toBe("sunset-poster");
  });
});

describe("buildCommunityOgCard", () => {
  function communityRow(overrides: Partial<CommunityOgSource> = {}): CommunityOgSource {
    return {
      slug: "corre-pinheiros",
      name: "Corre Pinheiros",
      tagline: "Corrida leve todo domingo",
      homeCity: "São Paulo",
      coverPreset: "terrace-wave",
      accent: "jade",
      visibility: "public",
      removedAt: null,
      archivedAt: null,
      ...overrides,
    };
  }

  it.each(["public", "approval"])("shows name, tagline and city for %s (indexable) communities", (visibility) => {
    expect(buildCommunityOgCard(communityRow({ visibility }))).toMatchObject({
      kind: "community",
      name: "Corre Pinheiros",
      tagline: "Corrida leve todo domingo",
      place: "São Paulo",
      preset: { id: "terrace-wave" },
    });
  });

  it("renders the generic card for invite-only communities", () => {
    const card = buildCommunityOgCard(communityRow({ visibility: "invite_only" }));
    expect(card?.kind).toBe("generic");
    expect(JSON.stringify(card)).not.toContain("Pinheiros");
    expect(JSON.stringify(card)).not.toContain("domingo");
  });

  it("returns nothing for removed or archived communities", () => {
    expect(buildCommunityOgCard(communityRow({ removedAt: new Date() }))).toBeNull();
    expect(buildCommunityOgCard(communityRow({ archivedAt: new Date() }))).toBeNull();
  });
});

describe("OgImageCache", () => {
  it("evicts the least recently used entry", async () => {
    const cache = new OgImageCache(2);
    const render = (n: number) => async () => new Uint8Array([n]);
    await cache.getOrRender("a", render(1));
    await cache.getOrRender("b", render(2));
    await cache.getOrRender("a", render(99)); // touch a
    await cache.getOrRender("c", render(3)); // evicts b
    expect(cache.has("a")).toBe(true);
    expect(cache.has("b")).toBe(false);
    expect(cache.has("c")).toBe(true);
    expect(Array.from(await cache.getOrRender("a", render(42)))).toEqual([1]);
  });

  it("renders once for concurrent requests of the same key", async () => {
    const cache = new OgImageCache(4);
    let calls = 0;
    const render = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return new Uint8Array([7]);
    };
    await Promise.all([cache.getOrRender("k", render), cache.getOrRender("k", render)]);
    expect(calls).toBe(1);
  });

  it("does not keep failed renders", async () => {
    const cache = new OgImageCache(4);
    await expect(cache.getOrRender("k", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(cache.has("k")).toBe(false);
  });
});

describe("GET /api/v1/og/events/:slug.png", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;
  let token: string;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-og-tests-32bytes!",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-og-test-uploads"),
      payments: { sandboxConfirmDelayMs: 0 },
    });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "og-host@test.com",
        password: "password123",
        name: "Camila",
        displayName: "Camila",
        handle: "camila_og",
      }),
    });
    expect(res.status).toBe(200);
    token = res.headers.get("set-auth-token") ?? ((await res.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await bundle.close();
  });

  async function api(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...init.headers };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    return app.request(url, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  }

  async function createEvent(overrides: Record<string, unknown> = {}): Promise<EventDetailDto> {
    const res = await api("/api/v1/events", {
      method: "POST",
      body: {
        title: "Roda de samba no quintal",
        startsAt: FUTURE_START,
        venueName: SECRET_VENUE,
        address: SECRET_ADDRESS,
        neighborhood: "Vila Madalena",
        latitude: -23.55,
        longitude: -46.69,
        ...overrides,
      },
    });
    const text = await res.text();
    if (res.status !== 201) throw new Error(`create event failed: ${res.status} ${text}`);
    return (JSON.parse(text) as { event: EventDetailDto }).event;
  }

  /** Anonymous, like a crawler: no auth, no cookies. */
  function fetchOg(slug: string, headers: Record<string, string> = {}) {
    return app.request(`/api/v1/og/events/${slug}.png`, { headers });
  }

  it("returns a 1200×630 PNG with long-lived shared cache headers and an ETag", async () => {
    const evt = await createEvent();
    const res = await fetchOg(evt.slug);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(OG_CACHE_CONTROL);
    expect(OG_CACHE_CONTROL).toBe("public, max-age=300, s-maxage=86400, stale-while-revalidate=604800");
    expect(res.headers.get("etag")).toMatch(/^"og-[0-9a-f]+"$/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(pngSize(bytes)).toEqual({ width: 1200, height: 630 });
  });

  it("answers 304 when the ETag matches, and changes the ETag after an edit", async () => {
    const evt = await createEvent({ title: "Piquenique no Ibirapuera" });
    const first = await fetchOg(evt.slug);
    const etag = first.headers.get("etag")!;
    await first.arrayBuffer();

    const notModified = await fetchOg(evt.slug, { "If-None-Match": etag });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("etag")).toBe(etag);
    expect(notModified.headers.get("cache-control")).toBe(OG_CACHE_CONTROL);
    expect((await notModified.arrayBuffer()).byteLength).toBe(0);

    await new Promise((r) => setTimeout(r, 5));
    const patch = await api(`/api/v1/events/${evt.slug}`, { method: "PATCH", body: { title: "Piquenique no Parque Villa-Lobos" } });
    expect(patch.status).toBe(200);
    const edited = await fetchOg(evt.slug, { "If-None-Match": etag });
    expect(edited.status).toBe(200);
    expect(edited.headers.get("etag")).not.toBe(etag);
  });

  it("returns 404 for unknown events and for paths without .png", async () => {
    expect((await fetchOg("nao-existe")).status).toBe(404);
    const evt = await createEvent();
    expect((await app.request(`/api/v1/og/events/${evt.slug}`)).status).toBe(404);
    expect((await app.request(`/api/v1/og/events/${evt.slug}.jpg`)).status).toBe(404);
  });

  it("returns 404 for events taken down by a platform admin", async () => {
    const evt = await createEvent({ title: "Evento removido" });
    expect((await fetchOg(evt.slug)).status).toBe(200);
    await bundle.db.update(events).set({ removedAt: new Date() }).where(eq(events.slug, evt.slug));
    expect((await fetchOg(evt.slug)).status).toBe(404);
  });

  it("renders the same generic image for every members-only community event", async () => {
    const commRes = await api("/api/v1/communities", {
      method: "POST",
      body: {
        name: "Clube do Vinil",
        slug: "clube-do-vinil-og",
        tagline: "Discos e conversa",
        description: "Audições mensais.",
        category: "music",
        homeCity: "São Paulo",
      },
    });
    const commText = await commRes.text();
    expect(commRes.status, commText).toBe(201);
    const communityId = (JSON.parse(commText) as { community: { id: string } }).community.id;

    const a = await createEvent({ title: "Audição secreta A", visibility: "members_only", communityId });
    const b = await createEvent({ title: "Outra audição B", visibility: "members_only", communityId, coverPreset: "wave" });
    const [imgA, imgB] = await Promise.all([fetchOg(a.slug), fetchOg(b.slug)]);
    expect(imgA.status).toBe(200);
    expect(imgB.status).toBe(200);
    expect(Buffer.from(await imgA.arrayBuffer()).equals(Buffer.from(await imgB.arrayBuffer()))).toBe(true);
  });

  it("renders a card for cancelled events", async () => {
    const evt = await createEvent({ title: "Festa junina" });
    const cancel = await api(`/api/v1/events/${evt.slug}`, { method: "PATCH", body: { status: "cancelled" } });
    expect(cancel.status).toBe(200);
    const res = await fetchOg(evt.slug);
    expect(res.status).toBe(200);
    expect(pngSize(new Uint8Array(await res.arrayBuffer()))).toEqual({ width: 1200, height: 630 });
  });

  it("exposes updatedAt on the event detail so the web can version the image URL", async () => {
    const evt = await createEvent();
    expect(typeof evt.updatedAt).toBe("string");
    expect(Number.isNaN(Date.parse(evt.updatedAt))).toBe(false);
  });
});

describe("GET /api/v1/og/communities/:slug.png", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;
  let token: string;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-og-tests-32bytes!",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-og-test-uploads"),
      payments: { sandboxConfirmDelayMs: 0 },
    });
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "og-community@test.com",
        password: "password123",
        name: "Maya",
        displayName: "Maya",
        handle: "maya_og",
      }),
    });
    token = res.headers.get("set-auth-token") ?? ((await res.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await bundle.close();
  });

  async function createCommunity(slug: string, visibility = "public") {
    const res = await app.request("/api/v1/communities", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Corre Pinheiros",
        slug,
        tagline: "Corrida leve todo domingo",
        description: "5 km sem pressa.",
        category: "sports",
        homeCity: "São Paulo",
        visibility,
      }),
    });
    const text = await res.text();
    expect(res.status, text).toBe(201);
  }

  it("returns a 1200×630 PNG with cache headers, and 404 for unknown communities", async () => {
    await createCommunity("corre-pinheiros-og");
    const res = await app.request("/api/v1/og/communities/corre-pinheiros-og.png");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(OG_CACHE_CONTROL);
    expect(pngSize(new Uint8Array(await res.arrayBuffer()))).toEqual({ width: 1200, height: 630 });
    expect((await app.request("/api/v1/og/communities/nao-existe.png")).status).toBe(404);
  });
});
