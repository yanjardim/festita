import { describe, expect, it } from "vitest";
import {
  boundingBoxFromCenter,
  buildCalendarFeedIcs,
  buildEventIcs,
  buildGoogleCalendarUrl,
  buildOutlookCalendarUrl,
  createEventSchema,
  createEventSlug,
  haversineKm,
  isPointInBounds,
  roundApproximateCoords,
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
