import {
  ADMIN_METRICS_DAYS,
  type AdminMetricsDays,
  type AdminMetricsDto,
  type AnalyticsStoredPlatform,
  type MetricsPlatformDto,
} from "@festita/shared";

/** The admin pages, linked to each other in their header. */
export const ADMIN_PAGES = [
  { to: "/admin/denuncias", labelKey: "metrics.adminNav.reports" },
  { to: "/admin/metricas", labelKey: "metrics.adminNav.metrics" },
] as const;
export type AdminPagePath = (typeof ADMIN_PAGES)[number]["to"];

export function parseMetricsDays(raw: unknown): AdminMetricsDays {
  const value = Number(raw);
  return (ADMIN_METRICS_DAYS as readonly number[]).includes(value) ? (value as AdminMetricsDays) : 7;
}

/** False until the first visit, event or RSVP lands: the page shows its launch-day state. */
export function hasAnyMetrics(dto: AdminMetricsDto): boolean {
  const totals = Object.values(dto.totals).some((n) => n > 0);
  const events = Object.values(dto.eventTotals).some((n) => (n ?? 0) > 0);
  return totals || events || dto.rsvpsPerEvent.eventsCreated > 0 || dto.platforms.some((p) => p.events > 0);
}

/** A 0..1 ratio as a whole percentage; "—" when there is nothing to divide by. */
export function formatShare(ratio: number | null, locale: string): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  if (ratio > 0 && ratio < 0.005) return "<1%";
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(ratio);
}

/** Display order of platforms; also their fixed color slot, so a filter never repaints them. */
export const PLATFORM_ORDER = ["web", "ios", "android", "unknown"] as const satisfies readonly AnalyticsStoredPlatform[];

export interface PlatformSegment {
  platform: AnalyticsStoredPlatform;
  visitors: number;
  pageViews: number;
  events: number;
  /** Share of all visitors, 0..1; null when nobody visited. */
  share: number | null;
}

export function platformSegments(platforms: MetricsPlatformDto[]): PlatformSegment[] {
  const byPlatform = new Map(platforms.map((p) => [p.platform, p]));
  const total = platforms.reduce((sum, p) => sum + p.visitors, 0);
  return PLATFORM_ORDER.map((platform) => {
    const row = byPlatform.get(platform);
    const visitors = row?.visitors ?? 0;
    return {
      platform,
      visitors,
      pageViews: row?.pageViews ?? 0,
      events: row?.events ?? 0,
      share: total > 0 ? visitors / total : null,
    };
  });
}

/** Y-axis ticks from 0 to a clean ceiling at or above `max`, about four steps. */
export function buildTrendTicks(max: number): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4];
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough && Number.isInteger(s)) ?? magnitude * 10;
  const count = Math.ceil(max / step);
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}
