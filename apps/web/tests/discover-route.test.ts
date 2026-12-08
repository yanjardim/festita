import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { EventCardDto } from "@festita/shared";
import { WebI18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { AuthProvider } from "@/lib/auth";
import { EventCard } from "@/components/EventCard";

const SAMPLE_EVENT: EventCardDto = {
  id: "evt_test_1",
  slug: "rooftop-vinyl-test",
  title: "Rooftop vinyl & natural wine",
  description: "Sunset records on the terrace.",
  category: "music",
  coverUrl: null,
  coverPreset: "sunset-poster",
  startsAt: "2026-12-12T20:00:00.000Z",
  endsAt: "2026-12-13T00:30:00.000Z",
  timezone: "America/Sao_Paulo",
  venueName: "Pinheiros",
  neighborhood: "Pinheiros",
  latitude: -23.565,
  longitude: -46.69,
  isApproximateLocation: true,
  visibility: "public",
  status: "published",
  capacity: 28,
  goingCount: 4,
  maybeCount: 1,
  waitlistCount: 0,
  host: {
    id: "usr_marina",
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
};

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      className,
    }: {
      children?: React.ReactNode;
      to?: string;
      className?: string;
    }) => React.createElement("a", { href: to ?? "#", className }, children),
  };
});

import { Route, validateDiscoverSearch } from "../src/routes/discover";

describe("@festita/web /discover route", () => {
  it("defines a real loader and renders the full Discovery page with list and desktop map", () => {
    expect(typeof Route.options.loader).toBe("function");

    const Component = Route.options.component;
    expect(Component).toBeDefined();
    expect(Component?.name).not.toBe("RouteComponent");

    vi.spyOn(Route, "useLoaderData").mockReturnValue({
      initialEvents: [SAMPLE_EVENT],
    } as never);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const html = renderToStaticMarkup(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(
          WebI18nProvider,
          null,
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(AuthProvider, null, React.createElement(Component!)),
          ),
        ),
      ),
    );

    expect(html).not.toContain('Hello "/discover"!');
    expect(html).toContain("Rooftop vinyl &amp; natural wine");
    expect(html).toContain("Pinheiros");
    // Split What + Where search inputs
    expect(html).toContain('id="discover-what-input"');
    expect(html).toContain('id="discover-where-input"');
    // Desktop map controls & auto-search pill from DiscoveryMap
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('aria-label="Zoom in"');
  });

  it("validates and normalizes /discover URL search params cleanly", () => {
    const parsed = validateDiscoverSearch({
      q: "  jazz  ",
      place: "Lisbon",
      n: "38.7968123",
      s: "38.6913123",
      e: "-9.0906123",
      w: "-9.2298123",
      time: "weekend",
      category: "music",
      sort: "soonest",
    });

    expect(parsed).toEqual({
      q: "jazz",
      place: "Lisbon",
      n: 38.7968,
      s: 38.6913,
      e: -9.0906,
      w: -9.2298,
      time: "weekend",
      category: "music",
      sort: "soonest",
    });

    const invalid = validateDiscoverSearch({
      time: "invalid",
      category: "nonexistent",
      anywhere: "true",
      n: "bad",
    });
    expect(invalid).toEqual({ anywhere: true });
  });

  it("renders event distance in km or miles on standard and featured EventCard when device coords exist", () => {
    // ~4.2 km from SAMPLE_EVENT (-23.565, -46.69)
    const userCoords = { latitude: -23.5874, longitude: -46.6576 };

    const kmHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, {
          event: SAMPLE_EVENT,
          userCoords,
          distanceUnit: "km",
        }),
      ),
    );
    expect(kmHtml).toMatch(/4[.,]1 km|4[.,]2 km/);

    const miHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, {
          event: SAMPLE_EVENT,
          featured: true,
          userCoords,
          distanceUnit: "mi",
        }),
      ),
    );
    expect(miHtml).toMatch(/2[.,]5 mi|2[.,]6 mi/);

    const noLocationHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, {
          event: SAMPLE_EVENT,
          userCoords: null,
          distanceUnit: "km",
        }),
      ),
    );
    expect(noLocationHtml).not.toMatch(/\dkm|\d mi/);
  });

  it("renders a distinct velvet ticket stub with price and ticket action on paid EventCard states", () => {
    const freeHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, { event: SAMPLE_EVENT, userCoords: null }),
      ),
    );
    expect(freeHtml).toContain("Participar");
    expect(freeHtml).not.toContain("Comprar ingresso");

    const paidEvent: EventCardDto = {
      ...SAMPLE_EVENT,
      ticketing: { mode: "paid", priceCents: 4000, currency: "BRL", soldOut: false },
    };
    const paidHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, { event: paidEvent, userCoords: null }),
      ),
    );
    expect(paidHtml).toContain("Ingresso");
    expect(paidHtml).toMatch(/R\$\s*40/);
    expect(paidHtml).toContain("Comprar ingresso");
    expect(paidHtml).toContain("bg-[var(--stage)]");

    const soldOutHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, {
          event: {
            ...paidEvent,
            ticketing: { mode: "paid", priceCents: 4000, currency: "BRL", soldOut: true },
          },
          userCoords: null,
        }),
      ),
    );
    expect(soldOutHtml).toContain("Esgotado");
    expect(soldOutHtml).toMatch(/R\$\s*40/);
    expect(soldOutHtml).toContain("Lista de espera");

    const goingPaidHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, {
          event: { ...paidEvent, myRsvpStatus: "going" },
          userCoords: null,
        }),
      ),
    );
    expect(goingPaidHtml).toContain("Confirmado");
    expect(goingPaidHtml).toContain("Ver ingresso");

    const featuredPaidHtml = renderToStaticMarkup(
      React.createElement(
        WebI18nProvider,
        null,
        React.createElement(EventCard, { event: paidEvent, featured: true, userCoords: null }),
      ),
    );
    expect(featuredPaidHtml).toMatch(/R\$\s*40/);
    expect(featuredPaidHtml).toContain("Comprar ingresso");
  });
});
