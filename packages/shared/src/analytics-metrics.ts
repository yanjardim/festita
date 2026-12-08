import { z } from "zod";
import type { AnalyticsEventName, AnalyticsPlatform } from "./analytics";

// --- Admin product metrics (GET /api/v1/admin/metrics) -----------------------
//
// "Visitors" are visitor-days: the API's visitor hash rotates every UTC day, so the same
// person on two days counts twice, and funnels only follow someone within one UTC day.

export const ADMIN_METRICS_DAYS = [7, 30, 90] as const;
export type AdminMetricsDays = (typeof ADMIN_METRICS_DAYS)[number];

export const adminMetricsQuerySchema = z.object({
  days: z
    .enum(["7", "30", "90"])
    .optional()
    .transform((v) => Number(v ?? "7") as AdminMetricsDays),
});

/** Platform of a stored event; "unknown" for events with no client request (payment webhooks). */
export type AnalyticsStoredPlatform = AnalyticsPlatform | "unknown";

export interface MetricsDailyPointDto {
  /** UTC day, YYYY-MM-DD. */
  date: string;
  visitors: number;
  pageViews: number;
}

export interface MetricsEventDayDto {
  date: string;
  counts: Partial<Record<AnalyticsEventName, number>>;
}

export type MetricsFunnelId = "guest" | "host" | "growth";
export type MetricsFunnelStepId = "visitors" | AnalyticsEventName;

export interface MetricsFunnelStepDto {
  id: MetricsFunnelStepId;
  /** Visitor-days that reached this step and every step before it. */
  count: number;
  /** Share of the previous step, 0..1; null for the first step or when the previous step is 0. */
  fromPrevious: number | null;
  /** Share of the first step, 0..1; null when the first step is 0. */
  fromStart: number | null;
}

export interface MetricsFunnelDto {
  id: MetricsFunnelId;
  steps: MetricsFunnelStepDto[];
}

export interface MetricsGrowthSourceDto {
  /** The `source` prop of the host CTA ("other" when missing). */
  source: string;
  viewed: number;
  clicked: number;
  created: number;
}

export interface MetricsPlatformDto {
  platform: AnalyticsStoredPlatform;
  visitors: number;
  pageViews: number;
  events: number;
}

export interface MetricsRsvpsPerEventDto {
  /** Events published in the window (not removed). */
  eventsCreated: number;
  /** Going/maybe RSVPs on those events, excluding the host's own. */
  rsvps: number;
  /** Of those, RSVPs from people without an account. */
  guestRsvps: number;
  /** rsvps / eventsCreated; null when no events were created. */
  perEvent: number | null;
}

export interface AdminMetricsDto {
  days: AdminMetricsDays;
  /** First and last UTC day covered, YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
  generatedAt: string;
  totals: {
    visitors: number;
    pageViews: number;
    signUps: number;
    eventsCreated: number;
    rsvps: number;
    ticketsPurchased: number;
  };
  daily: MetricsDailyPointDto[];
  eventsByDay: MetricsEventDayDto[];
  eventTotals: Partial<Record<AnalyticsEventName, number>>;
  funnels: Record<MetricsFunnelId, MetricsFunnelDto>;
  growthBySource: MetricsGrowthSourceDto[];
  rsvpsPerEvent: MetricsRsvpsPerEventDto;
  platforms: MetricsPlatformDto[];
}
