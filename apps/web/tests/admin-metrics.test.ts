import { describe, expect, it } from "vitest";
import type { AdminMetricsDto } from "@festita/shared";
import { ptBR, en } from "@festita/i18n";
import { Route } from "../src/routes/admin.metricas";
import { ROBOTS_DISALLOW_PATHS, SITEMAP_STATIC_PATHS, buildRobotsTxt } from "../src/lib/crawl-rules";
import {
  ADMIN_PAGES,
  buildTrendTicks,
  formatShare,
  hasAnyMetrics,
  parseMetricsDays,
  platformSegments,
} from "../src/lib/admin-metrics";

type Head = { meta: Array<Record<string, string>>; links?: Array<Record<string, string>> };

function emptyMetrics(overrides: Partial<AdminMetricsDto> = {}): AdminMetricsDto {
  const funnel = (id: "guest" | "host" | "growth", steps: string[]) => ({
    id,
    steps: steps.map((s) => ({ id: s as never, count: 0, fromPrevious: null, fromStart: null })),
  });
  return {
    days: 7,
    from: "2026-12-02",
    to: "2026-12-08",
    generatedAt: "2026-12-08T12:00:00.000Z",
    totals: { visitors: 0, pageViews: 0, signUps: 0, eventsCreated: 0, rsvps: 0, ticketsPurchased: 0 },
    daily: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-0${i + 2}`, visitors: 0, pageViews: 0 })),
    eventsByDay: [],
    eventTotals: {},
    funnels: {
      guest: funnel("guest", ["visitors", "event_viewed", "rsvp_submitted"]),
      host: funnel("host", ["event_create_started", "event_created", "event_shared"]),
      growth: funnel("growth", ["host_cta_viewed", "host_cta_clicked", "event_created"]),
    },
    growthBySource: [],
    rsvpsPerEvent: { eventsCreated: 0, rsvps: 0, guestRsvps: 0, perEvent: null },
    platforms: [],
    ...overrides,
  };
}

describe("/admin/metricas head", () => {
  const head = (Route.options.head as () => Head)();

  it("is never indexed or followed", () => {
    expect(head.meta.find((m) => m.name === "robots")?.content).toBe("noindex, nofollow");
  });

  it("has no canonical link", () => {
    expect(head.links?.some((l) => l.rel === "canonical") ?? false).toBe(false);
  });
});

describe("crawl rules", () => {
  it("disallows every admin page and lists none in the sitemap", () => {
    expect(ROBOTS_DISALLOW_PATHS).toContain("/admin");
    expect(buildRobotsTxt("https://festita.com")).toContain("Disallow: /admin\n");
    expect(SITEMAP_STATIC_PATHS.some((p) => p.startsWith("/admin"))).toBe(false);
  });
});

describe("admin navigation", () => {
  it("links the reports queue and the metrics page", () => {
    expect(ADMIN_PAGES.map((p) => p.to)).toEqual(["/admin/denuncias", "/admin/metricas"]);
  });
});

describe("parseMetricsDays", () => {
  it("accepts 7, 30 and 90 and defaults to 7", () => {
    expect(parseMetricsDays("30")).toBe(30);
    expect(parseMetricsDays(90)).toBe(90);
    expect(parseMetricsDays("14")).toBe(7);
    expect(parseMetricsDays(undefined)).toBe(7);
  });
});

describe("hasAnyMetrics", () => {
  it("is false on launch day, when everything is still zero", () => {
    expect(hasAnyMetrics(emptyMetrics())).toBe(false);
  });

  it("is true as soon as anything was recorded", () => {
    const dto = emptyMetrics();
    dto.totals.pageViews = 1;
    expect(hasAnyMetrics(dto)).toBe(true);
    expect(hasAnyMetrics(emptyMetrics({ rsvpsPerEvent: { eventsCreated: 1, rsvps: 0, guestRsvps: 0, perEvent: 0 } }))).toBe(true);
  });
});

describe("formatShare", () => {
  it("formats ratios as whole percentages and shows a dash when there is no base", () => {
    expect(formatShare(0.4567, "pt-BR")).toBe("46%");
    expect(formatShare(0.004, "en")).toBe("<1%");
    expect(formatShare(0, "en")).toBe("0%");
    expect(formatShare(null, "en")).toBe("—");
  });
});

describe("platformSegments", () => {
  it("orders web, iOS, Android, then unknown, with shares of visitors", () => {
    const segments = platformSegments([
      { platform: "android", visitors: 1, pageViews: 3, events: 5 },
      { platform: "unknown", visitors: 0, pageViews: 0, events: 2 },
      { platform: "web", visitors: 3, pageViews: 9, events: 12 },
    ]);
    expect(segments.map((s) => s.platform)).toEqual(["web", "ios", "android", "unknown"]);
    expect(segments.map((s) => s.visitors)).toEqual([3, 0, 1, 0]);
    expect(segments[0]!.share).toBeCloseTo(0.75);
    expect(segments[1]!.share).toBe(0);
  });

  it("has no shares when there are no visitors", () => {
    expect(platformSegments([]).every((s) => s.share === null)).toBe(true);
  });
});

describe("buildTrendTicks", () => {
  it("rounds the axis to clean steps above the max", () => {
    expect(buildTrendTicks(0)).toEqual([0, 1, 2, 3, 4]);
    expect(buildTrendTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(buildTrendTicks(1234)).toEqual([0, 500, 1000, 1500]);
  });
});

describe("metrics strings", () => {
  it("exist in both locales", () => {
    expect(ptBR.metrics.title).toBeTruthy();
    expect(en.metrics.title).toBeTruthy();
    expect(Object.keys(en.metrics).sort()).toEqual(Object.keys(ptBR.metrics).sort());
  });
});

describe("metrics report rendering", () => {
  async function render(data: AdminMetricsDto, locale: "pt-BR" | "en" = "pt-BR") {
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { I18nextProvider, createFestitaI18n } = await import("@festita/i18n");
    const { MetricsReport } = await import("../src/routes/admin.metricas");
    const i18n = createFestitaI18n(locale);
    return renderToStaticMarkup(
      React.createElement(I18nextProvider, { i18n }, React.createElement(MetricsReport, { data })),
    );
  }

  it("shows the launch-day state when everything is zero", async () => {
    const html = await render(emptyMetrics());
    expect(html).toContain(ptBR.metrics.launch.title);
    expect(html).toContain(ptBR.metrics.trend.empty);
    expect(html).toContain(ptBR.metrics.growth.empty);
    expect(html).toContain(ptBR.metrics.rsvps.none);
    expect(html).not.toContain("NaN");
  });

  it("renders numbers, funnels, sources and platforms once data arrives", async () => {
    const dto = emptyMetrics();
    dto.totals = { visitors: 12, pageViews: 40, signUps: 3, eventsCreated: 2, rsvps: 5, ticketsPurchased: 1 };
    dto.daily = dto.daily.map((d, i) => ({ ...d, visitors: i + 1, pageViews: (i + 1) * 3 }));
    dto.funnels.guest.steps = [
      { id: "visitors", count: 12, fromPrevious: null, fromStart: 1 },
      { id: "event_viewed", count: 6, fromPrevious: 0.5, fromStart: 0.5 },
      { id: "rsvp_submitted", count: 3, fromPrevious: 0.5, fromStart: 0.25 },
    ];
    dto.growthBySource = [{ source: "rsvp_confirmation", viewed: 4, clicked: 2, created: 1 }];
    dto.rsvpsPerEvent = { eventsCreated: 2, rsvps: 5, guestRsvps: 2, perEvent: 2.5 };
    dto.platforms = [
      { platform: "web", visitors: 9, pageViews: 30, events: 50 },
      { platform: "ios", visitors: 3, pageViews: 10, events: 12 },
    ];
    const html = await render(dto, "en");
    expect(html).not.toContain(en.metrics.launch.title);
    expect(html).toContain(en.metrics.growth.sources.rsvp_confirmation);
    expect(html).toContain("2.5");
    expect(html).toContain("75%");
    expect(html).toContain("50% of the step before");
    expect(html).not.toContain("NaN");
  });
});
