import { describe, expect, it } from "vitest";
import {
  boundingBoxFromCenter,
  boundsForGeoPlace,
  boundsFromEventPoints,
  buildCalendarFeedIcs,
  buildEventIcs,
  buildGoogleCalendarUrl,
  buildOutlookCalendarUrl,
  buildPostgresPrefixTsQuery,
  clusterMapEvents,
  createEventSchema,
  createEventSlug,
  detectPreferredDistanceUnit,
  haveGeoBoundsChanged,
  haversineKm,
  isPointInBounds,
  kmToMiles,
  matchCategoriesForQuery,
  normalizeGeoBounds,
  normalizeSearchText,
  regionToGeoBounds,
  resolveEventDistanceKm,
  roundApproximateCoords,
  scoreEventSearchMatch,
  tokenizeSearchQuery,
} from "../src/index.js";

describe("@festita/shared geo utilities", () => {
  it("computes accurate Haversine distance between two city points", () => {
    // Pinheiros to Ibirapuera Park in Sao Paulo (~4.2km)
    const km = haversineKm(-23.5665, -46.6918, -23.5874, -46.6576);
    expect(km).toBeGreaterThan(3.8);
    expect(km).toBeLessThan(4.6);
  });

  it("handles standard and anti-meridian bounding boxes", () => {
    const box = boundingBoxFromCenter(-23.5665, -46.6918, 5);
    expect(isPointInBounds(-23.5665, -46.6918, box)).toBe(true);
    expect(isPointInBounds(-23.9, -46.6918, box)).toBe(false);

    // Anti-meridian wrap (e.g., Fiji)
    const pacific = { north: 10, south: -20, west: 170, east: -170 };
    expect(isPointInBounds(-10, 178, pacific)).toBe(true);
    expect(isPointInBounds(-10, -175, pacific)).toBe(true);
    expect(isPointInBounds(-10, 0, pacific)).toBe(false);
  });

  it("rounds coordinates to ~550m precision for reveal-on-RSVP privacy", () => {
    const approx = roundApproximateCoords(-23.56684, -46.69173);
    expect(approx.latitude).toBe(-23.565);
    expect(approx.longitude).toBe(-46.69);
  });

  it("normalizes viewport bounds, converts RN regions, and clusters nearby pins when zoomed out", () => {
    const bounds = regionToGeoBounds({
      latitude: -23.56,
      longitude: -46.67,
      latitudeDelta: 0.4,
      longitudeDelta: 0.4,
    });
    expect(bounds).toEqual({
      north: -23.36,
      south: -23.76,
      east: -46.47,
      west: -46.87,
    });
    expect(normalizeGeoBounds({ north: 10, south: 10, east: 20, west: 20 })).toBeNull();
    expect(haveGeoBoundsChanged(bounds, bounds!)).toBe(false);

    const points = [
      { id: "sp1", latitude: -23.565, longitude: -46.69, friendsGoing: ["a"] },
      { id: "sp2", latitude: -23.566, longitude: -46.691, friendsGoing: [] },
      { id: "cwb", latitude: -25.497, longitude: -49.248, friendsGoing: [] },
    ];

    // Zoomed out across SP + Curitiba: the two close SP pins merge into a cluster
    const wideBounds = { north: -22.5, south: -26.5, east: -45.5, west: -50.5 };
    const clustered = clusterMapEvents(points, wideBounds);
    expect(clustered).toHaveLength(2);
    const spCluster = clustered.find((c) => c.type === "cluster");
    expect(spCluster?.type).toBe("cluster");
    if (spCluster?.type === "cluster") {
      expect(spCluster.count).toBe(2);
      expect(spCluster.hasFriends).toBe(true);
    }

    // Zoomed into street level: every event stays an individual pin
    const streetBounds = { north: -23.56, south: -23.57, east: -46.685, west: -46.695 };
    const unclustered = clusterMapEvents(points.slice(0, 2), streetBounds);
    expect(unclustered.every((c) => c.type === "event")).toBe(true);
  });

  it("detects km vs miles from device locale and timezone and resolves user distance", () => {
    expect(detectPreferredDistanceUnit({ locales: ["en-US"] })).toBe("mi");
    expect(detectPreferredDistanceUnit({ locales: ["en-GB"] })).toBe("mi");
    expect(detectPreferredDistanceUnit({ locales: ["pt-BR"] })).toBe("km");
    expect(detectPreferredDistanceUnit({ locales: ["en-CA"] })).toBe("km");
    expect(detectPreferredDistanceUnit({ locales: ["en-AU"] })).toBe("km");
    expect(detectPreferredDistanceUnit({ locales: ["en"], timeZone: "America/New_York" })).toBe("mi");
    expect(detectPreferredDistanceUnit({ locales: ["en"], timeZone: "Europe/London" })).toBe("mi");
    expect(detectPreferredDistanceUnit({ locales: ["en"], timeZone: "America/Sao_Paulo" })).toBe("km");

    expect(kmToMiles(1.609344)).toBeCloseTo(1, 3);

    const event = { latitude: -23.5874, longitude: -46.6576 };
    const user = { latitude: -23.5665, longitude: -46.6918 };
    const km = resolveEventDistanceKm(event, user);
    expect(km).not.toBeNull();
    expect(km!).toBeGreaterThan(3.8);
    expect(km!).toBeLessThan(4.6);
    expect(resolveEventDistanceKm(event, null)).toBeNull();
  });
});

describe("@festita/shared calendar integration", () => {
  it("builds valid RFC 5545 ICS with escaping against CRLF injection and default 2h end", () => {
    const ics = buildEventIcs(
      {
        id: "evt_123",
        slug: "rooftop-vinyl-a1b2",
        title: "Rooftop Vinyl, Wine; & Friends",
        description: "Line 1\r\nSUMMARY:INJECTED\nBring snacks",
        startsAt: "2026-12-12T22:00:00.000Z",
        endsAt: null,
        location: "Rua dos Pinheiros, 420",
        url: "https://festita.com/e/rooftop-vinyl-a1b2",
      },
      new Date("2026-12-05T20:00:00.000Z"),
    );

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("DTSTART:20261212T220000Z\r\n");
    expect(ics).toContain("DTEND:20261213T000000Z\r\n");
    expect(ics).toContain("SUMMARY:Rooftop Vinyl\\, Wine\\; & Friends\r\n");
    // Injected header must remain escaped inside DESCRIPTION, never a new property line
    expect(ics).not.toContain("\r\nSUMMARY:INJECTED");
    expect(ics).toContain("DESCRIPTION:Line 1\\nSUMMARY:INJECTED\\nBring snacks");
    expect(ics).toContain("END:VCALENDAR\r\n");
  });

  it("builds multi-event webcal feeds and Google/Outlook links", () => {
    const feed = buildCalendarFeedIcs(
      [
        {
          id: "evt_1",
          slug: "plan-1",
          title: "Sunday Run",
          startsAt: "2026-12-13T11:00:00.000Z",
        },
        {
          id: "evt_2",
          slug: "plan-2",
          title: "Dumpling Night",
          startsAt: "2026-12-14T22:00:00.000Z",
        },
      ],
      "Marina's Festita",
    );
    expect(feed.match(/BEGIN:VEVENT/g)?.length).toBe(2);

    const gUrl = buildGoogleCalendarUrl({
      id: "evt_1",
      slug: "plan-1",
      title: "Sunday Run",
      startsAt: "2026-12-13T11:00:00.000Z",
      location: "Ibirapuera Gate 3",
    });
    expect(gUrl).toContain("calendar.google.com/calendar/render");
    expect(gUrl).toContain("Sunday+Run");

    const oUrl = buildOutlookCalendarUrl({
      id: "evt_1",
      slug: "plan-1",
      title: "Sunday Run",
      startsAt: "2026-12-13T11:00:00.000Z",
    });
    expect(oUrl).toContain("outlook.live.com/calendar/0/deeplink/compose");
  });
});

describe("@festita/shared schemas and slugs", () => {
  it("normalizes unicode titles into clean slugs", () => {
    expect(createEventSlug("Churrasco na Laje — São Paulo!", "k7m2")).toBe(
      "churrasco-na-laje-sao-paulo-k7m2",
    );
  });

  it("validates event creation payloads", () => {
    const parsed = createEventSchema.parse({
      title: "Friday Vinyl & Tacos",
      startsAt: "2026-12-12T22:00:00.000Z",
      venueName: "Casa Pinheiros",
      neighborhood: "Pinheiros",
      latitude: -23.5665,
      longitude: -46.6918,
    });
    expect(parsed.visibility).toBe("public");
    expect(parsed.revealAddressOnRsvp).toBe(false);
  });
});

describe("@festita/shared discovery search & geo helpers", () => {
  it("normalizes diacritics, builds prefix tsquery, and matches EN/PT-BR categories", () => {
    expect(normalizeSearchText("Música ao Vivo — São Paulo!")).toBe("musica ao vivo sao paulo");
    expect(tokenizeSearchQuery("  Jazz   Pinheiros @marina ")).toEqual([
      "jazz",
      "pinheiros",
      "marina",
    ]);
    expect(buildPostgresPrefixTsQuery("São Paulo Jazz")).toBe("sao:* & paulo:* & jazz:*");

    expect(matchCategoriesForQuery("musica")).toContain("music");
    expect(matchCategoriesForQuery("corrida")).toContain("sports");
    expect(matchCategoriesForQuery("jantar")).toContain("food_drink");
  });

  it("ranks exact/title matches above venue, host, and description matches", () => {
    const titleMatch = scoreEventSearchMatch("jazz pinheiros", {
      title: "Sexta de Jazz",
      venueName: "Bar Central",
      neighborhood: "Pinheiros",
      description: "Live quartet",
      category: "music",
      hostDisplayName: "Marina Costa",
      hostHandle: "marina",
    });

    const descOnlyMatch = scoreEventSearchMatch("jazz pinheiros", {
      title: "Friday Social",
      venueName: "Studio X",
      neighborhood: "Pinheiros",
      description: "We will play some jazz records later",
      category: "community",
      hostDisplayName: "Lucas",
      hostHandle: "lucas",
    });

    const nonMatch = scoreEventSearchMatch("jazz lisboa", {
      title: "Sexta de Jazz",
      venueName: "Bar Central",
      neighborhood: "Pinheiros",
      description: "São Paulo",
      category: "music",
    });

    expect(titleMatch).toBeGreaterThan(descOnlyMatch);
    expect(descOnlyMatch).toBeGreaterThan(0);
    expect(nonMatch).toBe(0);
  });

  it("resolves geographic bounds for places with or without provider bbox and fits event points", () => {
    const withBbox = boundsForGeoPlace({
      latitude: 38.7223,
      longitude: -9.1393,
      placeType: "city",
      bounds: { north: 38.7968, south: 38.6913, east: -9.0906, west: -9.2298 },
    });
    expect(withBbox.north).toBe(38.7968);
    expect(withBbox.west).toBe(-9.2298);

    const countryFallback = boundsForGeoPlace({
      latitude: -14.235,
      longitude: -51.9253,
      placeType: "country",
      bounds: null,
    });
    const neighborhoodFallback = boundsForGeoPlace({
      latitude: -23.5665,
      longitude: -46.6918,
      placeType: "neighborhood",
      bounds: null,
    });
    expect(countryFallback.north - countryFallback.south).toBeGreaterThan(
      neighborhoodFallback.north - neighborhoodFallback.south,
    );

    const fitted = boundsFromEventPoints([
      { latitude: 38.71, longitude: -9.14 },
      { latitude: 38.75, longitude: -9.1 },
    ]);
    expect(fitted).not.toBeNull();
    expect(fitted!.north).toBeGreaterThan(38.75);
    expect(fitted!.south).toBeLessThan(38.71);
  });
});
