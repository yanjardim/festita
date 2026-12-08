import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EVENT_CATEGORIES, type EventCardDto, type EventDetailDto } from "@festita/shared";
import {
  buildBreadcrumbJsonLd,
  buildCommunityOgImageUrl,
  buildEventJsonLd,
  buildEventOgImageUrl,
  buildFaqJsonLd,
  buildItemListJsonLd,
  buildSeoHead,
  getPublicExternalApiUrl,
  ogImageVersion,
  resolvePublicMediaUrl,
  toAbsoluteUrl,
  truncateMeta,
} from "@/lib/seo";
import { buildEventPageHead } from "@/lib/event-seo";
import {
  SEO_CATEGORIES,
  SEO_CITIES,
  SEO_TIME_SLUGS,
  findSeoCategory,
  findSeoCategoryById,
  findSeoCity,
  findSeoTimeSlug,
  getCoreProgrammaticPaths,
} from "@/lib/seo-catalog";

const ENV_KEYS = [
  "PUBLIC_WEB_URL",
  "VITE_PUBLIC_WEB_URL",
  "PUBLIC_API_URL",
  "VITE_PUBLIC_API_URL",
  "API_INTERNAL_URL",
] as const;

const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.env.PUBLIC_WEB_URL = "https://festita.com";
  process.env.PUBLIC_API_URL = "https://api.festita.com";
  process.env.API_INTERNAL_URL = "http://api:4000";
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

const SECRET_ADDRESS = "Rua Fradique Coutinho, 1234, apto 52";
const SECRET_LAT = -23.56789;
const SECRET_LNG = -46.69123;

function makeEvent(overrides: Partial<EventDetailDto> = {}): EventDetailDto {
  return {
    id: "evt_1",
    slug: "jantar-de-aniversario",
    title: "Jantar de aniversário",
    description: "Comida, vinho e boa companhia.",
    category: "house_party",
    coverUrl: null,
    coverPreset: "sunset-poster",
    startsAt: "2026-12-12T22:00:00.000Z",
    endsAt: "2026-12-13T02:00:00.000Z",
    timezone: "America/Sao_Paulo",
    venueName: "Casa da Marina",
    neighborhood: "Pinheiros",
    latitude: SECRET_LAT,
    longitude: SECRET_LNG,
    isApproximateLocation: false,
    visibility: "public",
    status: "published",
    capacity: 20,
    goingCount: 6,
    maybeCount: 1,
    waitlistCount: 0,
    host: {
      id: "usr_1",
      handle: "marina",
      displayName: "Marina Costa",
      avatarUrl: null,
      bio: null,
      homeCity: "São Paulo",
    },
    friendsGoing: [],
    goingPreview: [],
    myRsvpStatus: null,
    distanceKm: null,
    address: SECRET_ADDRESS,
    addressHidden: false,
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  } as unknown as EventDetailDto;
}

describe("resolvePublicMediaUrl", () => {
  it("falls back to an absolute https og-default image", () => {
    const url = resolvePublicMediaUrl(null);
    expect(url).toBe("https://festita.com/og-default.png");
    expect(url).toMatch(/^https:\/\//);
  });

  it("treats blank strings like a missing image", () => {
    expect(resolvePublicMediaUrl("   ")).toBe("https://festita.com/og-default.png");
  });

  it("keeps absolute https urls untouched", () => {
    expect(resolvePublicMediaUrl("https://cdn.example.com/a.jpg")).toBe(
      "https://cdn.example.com/a.jpg",
    );
  });

  it("serves relative uploads from the public API origin, never the Docker hostname", () => {
    const upload = resolvePublicMediaUrl("/uploads/covers/abc.jpg");
    const avatar = resolvePublicMediaUrl("/avatars/marina.png");
    expect(upload).toBe("https://api.festita.com/uploads/covers/abc.jpg");
    expect(avatar).toBe("https://api.festita.com/avatars/marina.png");
    expect(upload).not.toContain("api:4000");
    expect(upload.startsWith("http://")).toBe(false);
  });

  it("resolves other relative paths against the public web origin", () => {
    expect(resolvePublicMediaUrl("/images/cover.png")).toBe("https://festita.com/images/cover.png");
  });

  it("strips trailing slashes from configured origins", () => {
    process.env.PUBLIC_API_URL = "https://api.festita.com///";
    expect(resolvePublicMediaUrl("/uploads/x.jpg")).toBe("https://api.festita.com/uploads/x.jpg");
  });
});

describe("toAbsoluteUrl / truncateMeta", () => {
  it("makes paths absolute with or without a leading slash", () => {
    expect(toAbsoluteUrl("/eventos")).toBe("https://festita.com/eventos");
    expect(toAbsoluteUrl("eventos")).toBe("https://festita.com/eventos");
  });

  it("truncates long descriptions at a word boundary with an ellipsis", () => {
    const text = "palavra ".repeat(60);
    const out = truncateMeta(text, 100);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });

  it("leaves short descriptions untouched", () => {
    expect(truncateMeta("  Curto   e bom ")).toBe("Curto e bom");
  });
});

describe("buildSeoHead", () => {
  const head = buildSeoHead({
    title: "Eventos em São Paulo — Festita",
    description: "Descubra eventos.",
    path: "/eventos/sao-paulo",
    jsonLd: { "@context": "https://schema.org", "@type": "Thing", name: "</script><b>x</b>" },
  });

  const metaContent = (key: "name" | "property", value: string) =>
    head.meta.find((m) => m[key] === value)?.content;

  it("emits an absolute canonical link and og:url", () => {
    expect(head.links).toEqual([
      { rel: "canonical", href: "https://festita.com/eventos/sao-paulo" },
    ]);
    expect(metaContent("property", "og:url")).toBe("https://festita.com/eventos/sao-paulo");
  });

  it("always uses an absolute https og:image and twitter:image", () => {
    expect(metaContent("property", "og:image")).toBe("https://festita.com/og-default.png");
    expect(metaContent("name", "twitter:image")).toBe("https://festita.com/og-default.png");
  });

  it("uses a large twitter card", () => {
    expect(metaContent("name", "twitter:card")).toBe("summary_large_image");
  });

  it("does not emit robots when the page is indexable", () => {
    expect(metaContent("name", "robots")).toBeUndefined();
  });

  it("emits robots noindex, follow for thin pages", () => {
    const thin = buildSeoHead({ title: "t", description: "d", path: "/x", noindex: true });
    expect(thin.meta.find((m) => m.name === "robots")?.content).toBe("noindex, follow");
  });

  it("emits robots noindex, nofollow and no canonical for 404 pages", () => {
    const nf = buildSeoHead({
      title: "t",
      description: "d",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    });
    expect(nf.meta.find((m) => m.name === "robots")?.content).toBe("noindex, nofollow");
    expect(nf.links).toHaveLength(0);
  });

  it("escapes angle brackets in JSON-LD so it cannot close the script tag", () => {
    expect(head.scripts).toHaveLength(1);
    const script = head.scripts[0]!;
    expect(script.type).toBe("application/ld+json");
    expect(script.children).not.toContain("<");
    expect(script.children).toContain("\\u003c/script>");
    expect(JSON.parse(script.children).name).toBe("</script><b>x</b>");
  });

  it("accepts an array of JSON-LD documents", () => {
    const multi = buildSeoHead({
      title: "t",
      description: "d",
      path: "/x",
      jsonLd: [buildBreadcrumbJsonLd([{ name: "Início", path: "/" }]), buildFaqJsonLd([])],
    });
    expect(multi.scripts).toHaveLength(2);
  });

  it("keeps the meta description within 160 characters", () => {
    const long = buildSeoHead({ title: "t", description: "x ".repeat(200), path: "/x" });
    const desc = long.meta.find((m) => m.name === "description")?.content ?? "";
    expect(desc.length).toBeLessThanOrEqual(160);
  });
});

describe("JSON-LD builders", () => {
  it("builds absolute breadcrumb and item list urls", () => {
    const crumbs = buildBreadcrumbJsonLd([
      { name: "Início", path: "/" },
      { name: "Eventos", path: "/eventos" },
    ]);
    expect(crumbs.itemListElement.map((i) => i.item)).toEqual([
      "https://festita.com/",
      "https://festita.com/eventos",
    ]);
    expect(crumbs.itemListElement.map((i) => i.position)).toEqual([1, 2]);

    const list = buildItemListJsonLd("Eventos", [makeEvent() as unknown as EventCardDto]);
    expect(list.itemListElement[0]?.url).toBe("https://festita.com/e/jantar-de-aniversario");
  });
});

describe("buildEventJsonLd privacy", () => {
  it("never leaks the street address or exact coordinates when addressHidden", () => {
    const hidden = makeEvent({ addressHidden: true, isApproximateLocation: true });
    const json = JSON.stringify(buildEventJsonLd(hidden));
    expect(json).not.toContain(SECRET_ADDRESS);
    expect(json).not.toContain("streetAddress");
    expect(json).not.toContain("GeoCoordinates");
    expect(json).not.toContain(String(SECRET_LAT));
    expect(json).not.toContain(String(SECRET_LNG));
    // The private venue name must not leak either, only the neighborhood.
    expect(json).not.toContain("Casa da Marina");
    expect(json).toContain("Pinheiros");
  });

  it("treats approximate card locations as hidden", () => {
    const card = makeEvent({ isApproximateLocation: true });
    // Card DTOs have no `addressHidden` field.
    delete (card as unknown as Record<string, unknown>).addressHidden;
    delete (card as unknown as Record<string, unknown>).address;
    const json = JSON.stringify(buildEventJsonLd(card));
    expect(json).not.toContain("GeoCoordinates");
    expect(json).not.toContain(String(SECRET_LAT));
  });

  it("includes the address and geo for public venues", () => {
    const json = buildEventJsonLd(makeEvent()) as unknown as {
      location: { address: { streetAddress?: string }; geo?: { latitude: number } };
      image: string[];
    };
    expect(json.location.address.streetAddress).toBe(SECRET_ADDRESS);
    expect(json.location.geo?.latitude).toBe(SECRET_LAT);
    expect(json.image[0]).toMatch(/^https:\/\//);
  });
});

describe("seo-catalog", () => {
  it("maps every EVENT_CATEGORY exactly once", () => {
    expect(EVENT_CATEGORIES).toHaveLength(8);
    expect(SEO_CATEGORIES).toHaveLength(EVENT_CATEGORIES.length);
    expect(new Set(SEO_CATEGORIES.map((c) => c.category))).toEqual(new Set(EVENT_CATEGORIES));
    for (const category of EVENT_CATEGORIES) {
      expect(findSeoCategoryById(category)?.category).toBe(category);
    }
  });

  it("uses unique, url-safe slugs across cities, categories and time filters", () => {
    const all = [
      ...SEO_CATEGORIES.map((c) => c.slug),
      ...SEO_CITIES.map((c) => c.slug),
      ...SEO_TIME_SLUGS.map((t) => t.slug),
    ];
    expect(new Set(all).size).toBe(all.length);
    for (const slug of all) expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it("has valid, ordered bounds that contain each city center", () => {
    for (const city of SEO_CITIES) {
      const { north, south, east, west } = city.bounds;
      expect(north).toBeGreaterThan(south);
      expect(east).toBeGreaterThan(west);
      expect(north).toBeLessThanOrEqual(90);
      expect(south).toBeGreaterThanOrEqual(-90);
      expect(city.latitude).toBeGreaterThan(south);
      expect(city.latitude).toBeLessThan(north);
      expect(city.longitude).toBeGreaterThan(west);
      expect(city.longitude).toBeLessThan(east);
    }
  });

  it("looks up entries case-insensitively and returns undefined for unknown slugs", () => {
    expect(findSeoCity("SAO-PAULO")?.name).toBe("São Paulo");
    expect(findSeoCategory("musica")?.category).toBe("music");
    expect(findSeoTimeSlug("fim-de-semana")?.time).toBe("weekend");
    expect(findSeoCity("atlantida")).toBeUndefined();
    expect(findSeoCategory("hoje")).toBeUndefined();
  });

  it("lists every programmatic path once, with no duplicates", () => {
    const paths = getCoreProgrammaticPaths();
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain("/eventos");
    expect(paths).toContain("/eventos/sao-paulo/musica");
    expect(paths).toContain("/eventos/rio-de-janeiro/fim-de-semana");
    const expected =
      1 +
      SEO_CATEGORIES.length +
      SEO_TIME_SLUGS.length +
      SEO_CITIES.length * (1 + 2 + SEO_CATEGORIES.length);
    expect(paths).toHaveLength(expected);
  });
});

describe("generated link-preview images", () => {
  type MetaTag = Record<string, string>;
  const metaContent = (meta: MetaTag[], key: string) =>
    meta.find((m) => m.property === key || m.name === key)?.content;

  it("versions the image URL with a short hash of updatedAt", () => {
    const a = ogImageVersion("2026-12-01T10:00:00.000Z");
    expect(a).toMatch(/^[0-9a-z]{4,10}$/);
    expect(ogImageVersion("2026-12-01T10:00:00.000Z")).toBe(a);
    expect(ogImageVersion("2026-12-01T10:00:00.001Z")).not.toBe(a);
  });

  it("builds absolute URLs on the public API origin, never the Docker hostname", () => {
    const url = buildEventOgImageUrl("jantar-de-aniversario", "2026-12-01T10:00:00.000Z");
    expect(url).toBe(
      `https://api.festita.com/api/v1/og/events/jantar-de-aniversario.png?v=${ogImageVersion("2026-12-01T10:00:00.000Z")}`,
    );
    expect(buildCommunityOgImageUrl("corre-pinheiros", "2026-12-01T10:00:00.000Z")).toMatch(
      /^https:\/\/api\.festita\.com\/api\/v1\/og\/communities\/corre-pinheiros\.png\?v=[0-9a-z]+$/,
    );
  });

  it("does not fall back to API_INTERNAL_URL when no public API URL is configured", () => {
    delete process.env.PUBLIC_API_URL;
    delete process.env.VITE_PUBLIC_API_URL;
    expect(getPublicExternalApiUrl()).not.toContain("api:4000");
    expect(buildEventOgImageUrl("x", "2026-12-01T10:00:00.000Z")).not.toContain("api:4000");
  });

  it("uses the generated image in the event head when there is no cover", () => {
    const evt = makeEvent({ coverUrl: null });
    const head = buildEventPageHead(evt);
    const expected = buildEventOgImageUrl(evt.slug, evt.updatedAt);
    expect(metaContent(head.meta, "og:image")).toBe(expected);
    expect(metaContent(head.meta, "twitter:image")).toBe(expected);
    expect(metaContent(head.meta, "og:image:width")).toBe("1200");
    expect(metaContent(head.meta, "og:image:height")).toBe("630");
    expect(metaContent(head.meta, "og:image:type")).toBe("image/png");
    expect(metaContent(head.meta, "og:image:alt")).toBe(evt.title);
  });

  it("changes the event head image URL when the event is edited", () => {
    const before = buildEventPageHead(makeEvent());
    const after = buildEventPageHead(makeEvent({ updatedAt: "2026-12-02T09:30:00.000Z" }));
    expect(metaContent(after.meta, "og:image")).not.toBe(metaContent(before.meta, "og:image"));
  });

  it("keeps the real cover in the event head when the event has one", () => {
    const head = buildEventPageHead(makeEvent({ coverUrl: "/uploads/covers/abc.jpg" }));
    expect(metaContent(head.meta, "og:image")).toBe("https://api.festita.com/uploads/covers/abc.jpg");
    expect(metaContent(head.meta, "twitter:image")).toBe("https://api.festita.com/uploads/covers/abc.jpg");
    // Upload dimensions and format vary, so they are not claimed.
    expect(metaContent(head.meta, "og:image:width")).toBeUndefined();
    expect(metaContent(head.meta, "og:image:type")).toBeUndefined();
  });

  it("keeps /og-default.png, with its size, for pages without an image", () => {
    const head = buildSeoHead({ title: "Explorar — Festita", description: "Planos perto de você." });
    expect(metaContent(head.meta, "og:image")).toBe("https://festita.com/og-default.png");
    expect(metaContent(head.meta, "og:image:width")).toBe("1200");
    expect(metaContent(head.meta, "og:image:height")).toBe("630");
    expect(metaContent(head.meta, "og:image:type")).toBe("image/png");
  });
});
