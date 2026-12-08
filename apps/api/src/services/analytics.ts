import { createHash, randomBytes } from "node:crypto";
import { eq, lt, sql } from "drizzle-orm";
import {
  ANALYTICS_EVENTS,
  ANALYTICS_EVENT_OWNER,
  ANALYTICS_PLATFORMS,
  type AdminMetricsDays,
  type AdminMetricsDto,
  type AnalyticsBatchInput,
  type AnalyticsEventName,
  type AnalyticsPlatform,
  type AnalyticsProps,
  type AnalyticsStoredPlatform,
  type ServerAnalyticsEventName,
  type MetricsFunnelDto,
  type MetricsFunnelId,
  type MetricsFunnelStepId,
  type MetricsPlatformDto,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { analyticsEvents, analyticsSalts } from "../db/schema.js";

/**
 * First-party, cookieless product analytics.
 *
 * Privacy rules (enforced here, not by clients):
 * - No user ids, emails, IPs, user agents or query strings are stored.
 * - Paths are normalized, so private event/community slugs and tokens never land in a row.
 * - Visitors are counted with sha256(daily salt + IP + user agent), truncated (the Plausible
 *   approach). The salt is random, rotates every UTC day and old salts are deleted, so a hash
 *   cannot be linked to a person or across days.
 * - Raw events are deleted after {@link RAW_EVENT_RETENTION_DAYS}.
 */

export const RAW_EVENT_RETENTION_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PATH_SEGMENTS = 6;

export type ServerAnalyticsEvent = ServerAnalyticsEventName;

/** What the API knows about the request behind an event. Never stored as such. */
export interface AnalyticsRequestContext {
  ip: string | null;
  userAgent: string | null;
  platform: AnalyticsPlatform;
  signedIn: boolean;
}

// --- Paths ----------------------------------------------------------------------

/** Route words kept literally; anything else that isn't plain words becomes ":id". */
const PLAIN_SEGMENT = /^[a-z][a-z-]{0,39}$/;
/** Public SEO pages (/eventos/<city>/<filter>) keep their slug when it looks like one. */
const SEO_SEGMENT = /^[a-z][a-z0-9-]{0,39}$/;
/** Screens whose second segment is an event or community slug (web and mobile). */
const SLUG_ROUTES = new Set(["e", "event", "chat", "manage", "community"]);
const SLUG_ROUTE_LITERALS: Record<string, ReadonlySet<string>> = {
  community: new Set(["create"]),
  c: new Set(["new"]),
};
/** Screens whose second segment is a secret token (password reset, email verification). */
const TOKEN_ROUTES = new Set(["redefinir-senha", "verificar-email", "reset-password", "verify-email"]);

function literalOrId(segment: string): string {
  return PLAIN_SEGMENT.test(segment) ? segment : ":id";
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).toLowerCase();
  } catch {
    return segment.toLowerCase();
  }
}

/**
 * Turns a client-reported location into a route pattern: query string and hash dropped,
 * private slugs and tokens replaced (`/e/<slug>/chat` → `/e/:slug/chat`). Returns null when
 * the input isn't a path.
 */
export function normalizeAnalyticsPath(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let value = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    if (!/^https?:\/\//i.test(value)) return null;
    try {
      value = new URL(value).pathname;
    } catch {
      return null;
    }
  }
  value = value.split(/[?#]/, 1)[0] ?? "";
  if (value === "") return "/";
  if (!value.startsWith("/")) return null;

  const segments = value.split("/").filter(Boolean).map(decodeSegment);
  const [first, second] = segments;
  let out: string[];

  if (!first) {
    out = [];
  } else if (first === "c" && second === "invite") {
    out = segments.length > 2 ? ["c", "invite", ":token"] : ["c", "invite"];
  } else if ((SLUG_ROUTES.has(first) || first === "c") && second !== undefined) {
    out = SLUG_ROUTE_LITERALS[first]?.has(second)
      ? [first, second, ...segments.slice(2).map(literalOrId)]
      : [first, ":slug", ...segments.slice(2).map(literalOrId)];
  } else if (TOKEN_ROUTES.has(first) && second !== undefined) {
    out = [first, ":token"];
  } else if (first === "eventos") {
    out = [
      "eventos",
      ...segments.slice(1, 3).map((s, i) => (SEO_SEGMENT.test(s) ? s : i === 0 ? ":city" : ":filter")),
    ];
  } else {
    out = segments.map(literalOrId);
  }

  return `/${out.slice(0, MAX_PATH_SEGMENTS).join("/")}`;
}

// --- Request screening ------------------------------------------------------------

const BOT_UA =
  /bot\/|bot;|bot\)|\bbot\b|crawl|spider|slurp|scrap|headless|lighthouse|pagespeed|gtmetrix|preview|facebookexternalhit|^whatsapp\/|curl\/|wget|python-|httpx|aiohttp|axios\/|node-fetch|undici|go-http-client|java\/|libwww|phantomjs|puppeteer|playwright|selenium|uptime|pingdom|monitor/i;

/** Crawlers, link previews, scripts and requests without a user agent. */
export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  const ua = userAgent?.trim() ?? "";
  if (ua.length < 6) return true;
  return BOT_UA.test(ua);
}

const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const URL_LIKE = /https?:\/\/|www\./i;

/**
 * Props are already bounded by the shared schema; this catches values that still look like
 * personal data (emails, phone numbers, CPFs, URLs). Returns the offending key.
 */
export function findPiiShapedProp(props: AnalyticsProps | undefined): string | null {
  if (!props) return null;
  for (const [key, value] of Object.entries(props)) {
    if (typeof value !== "string") continue;
    if (EMAIL_LIKE.test(value) || URL_LIKE.test(value) || value.replace(/\D/g, "").length >= 8) return key;
  }
  return null;
}

export function parsePlatformHeader(value: string | null | undefined): AnalyticsPlatform {
  const platform = value?.trim().toLowerCase();
  return (ANALYTICS_PLATFORMS as readonly string[]).includes(platform ?? "") ? (platform as AnalyticsPlatform) : "web";
}

// --- Service ------------------------------------------------------------------------

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

function ratio(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

function funnel(id: MetricsFunnelId, steps: Array<[MetricsFunnelStepId, number]>): MetricsFunnelDto {
  const first = steps[0]?.[1] ?? 0;
  return {
    id,
    steps: steps.map(([stepId, count], i) => ({
      id: stepId,
      count,
      fromPrevious: i === 0 ? null : ratio(count, steps[i - 1]![1]),
      fromStart: ratio(count, first),
    })),
  };
}

export interface AnalyticsServiceOptions {
  /** Clock override for tests. */
  now?: () => Date;
}

export class AnalyticsService {
  private salt: { day: string; value: string } | null = null;

  constructor(
    private readonly db: AppDb,
    private readonly options: AnalyticsServiceOptions = {},
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  /** Today's salt: created once per UTC day, shared across restarts, older ones deleted. */
  private async dailySalt(day: string): Promise<string> {
    if (this.salt?.day === day) return this.salt.value;
    await this.db
      .insert(analyticsSalts)
      .values({ day, salt: randomBytes(32).toString("hex") })
      .onConflictDoNothing();
    const [row] = await this.db.select().from(analyticsSalts).where(eq(analyticsSalts.day, day)).limit(1);
    await this.db.delete(analyticsSalts).where(lt(analyticsSalts.day, day));
    this.salt = { day, value: row!.salt };
    return row!.salt;
  }

  /** Anonymous visitor id for today: 64 bits of sha256(salt, IP, user agent). */
  async visitorHash(ip: string | null, userAgent: string | null): Promise<string> {
    const salt = await this.dailySalt(utcDay(this.now()));
    return createHash("sha256")
      .update(`${salt}\n${ip ?? ""}\n${userAgent ?? ""}`)
      .digest("hex")
      .slice(0, 16);
  }

  /**
   * Stores a validated client batch. Server-owned events are dropped (the API records those
   * itself), as are page views without a usable path. Returns how many were stored.
   */
  async ingest(batch: AnalyticsBatchInput, ctx: AnalyticsRequestContext): Promise<number> {
    const occurredAt = this.now();
    const accepted = batch.events
      .filter((e) => ANALYTICS_EVENT_OWNER[e.name] === "client")
      .map((e) => ({ ...e, path: normalizeAnalyticsPath(e.path) }))
      .filter((e) => e.name !== "page_view" || e.path !== null);
    if (accepted.length === 0) return 0;

    const visitorHash = await this.visitorHash(ctx.ip, ctx.userAgent);
    await this.db.insert(analyticsEvents).values(
      accepted.map((e) => ({
        name: e.name,
        path: e.path,
        props: e.props ?? {},
        platform: ctx.platform,
        signedIn: ctx.signedIn,
        visitorHash,
        origin: "client",
        occurredAt,
      })),
    );
    return accepted.length;
  }

  /**
   * Records a state change the API itself observed. `ctx` is the request that caused it;
   * without one (payment webhooks) there is no visitor hash and the platform is "unknown".
   * Never throws: analytics must not break the action being recorded.
   */
  async recordServer(
    name: ServerAnalyticsEvent,
    options: { props?: AnalyticsProps; ctx: AnalyticsRequestContext | null; signedIn?: boolean },
  ): Promise<void> {
    try {
      const { ctx } = options;
      const platform: AnalyticsStoredPlatform = ctx?.platform ?? "unknown";
      await this.db.insert(analyticsEvents).values({
        name,
        path: null,
        props: options.props ?? {},
        platform,
        signedIn: options.signedIn ?? ctx?.signedIn ?? false,
        visitorHash: ctx ? await this.visitorHash(ctx.ip, ctx.userAgent) : null,
        origin: "server",
        occurredAt: this.now(),
      });
    } catch (err) {
      console.error(`[analytics] could not record ${name}`, err);
    }
  }

  /** Deletes raw events past retention and salts from previous days. */
  async purgeExpired(): Promise<{ events: number }> {
    const now = this.now();
    const cutoff = new Date(now.getTime() - RAW_EVENT_RETENTION_DAYS * DAY_MS);
    const deleted = rowsOf<{ n: number }>(
      await this.db.execute(sql`
        WITH gone AS (DELETE FROM analytics_events WHERE occurred_at < ${cutoff.toISOString()}::timestamptz RETURNING 1)
        SELECT COUNT(*)::int AS n FROM gone`),
    );
    await this.db.delete(analyticsSalts).where(lt(analyticsSalts.day, utcDay(now)));
    return { events: Number(deleted[0]?.n ?? 0) };
  }

  async metrics(days: AdminMetricsDays): Promise<AdminMetricsDto> {
    const now = this.now();
    const end = new Date(startOfUtcDay(now).getTime() + DAY_MS);
    const start = new Date(end.getTime() - days * DAY_MS);
    const startIso = start.toISOString();
    const endIso = end.toISOString();
    const dayExpr = sql`to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
    const inWindow = sql`occurred_at >= ${startIso}::timestamptz AND occurred_at < ${endIso}::timestamptz`;

    const [perDayRows, visitorRows, funnelRows, sourceRows, platformRows, rsvpRows] = await Promise.all([
      this.db.execute(sql`
        SELECT ${dayExpr} AS day, name, COUNT(*)::int AS n
        FROM analytics_events WHERE ${inWindow}
        GROUP BY 1, 2`),
      this.db.execute(sql`
        SELECT ${dayExpr} AS day, COUNT(DISTINCT visitor_hash)::int AS visitors
        FROM analytics_events WHERE ${inWindow} AND visitor_hash IS NOT NULL
        GROUP BY 1`),
      this.db.execute(sql`
        WITH v AS (
          SELECT ${dayExpr} AS day, visitor_hash,
            bool_or(name = 'event_viewed') AS viewed,
            bool_or(name = 'rsvp_submitted') AS rsvp,
            bool_or(name = 'event_create_started') AS started,
            bool_or(name = 'event_created') AS created,
            bool_or(name = 'event_shared') AS shared,
            bool_or(name = 'host_cta_viewed') AS cta_viewed,
            bool_or(name = 'host_cta_clicked') AS cta_clicked
          FROM analytics_events
          WHERE ${inWindow} AND visitor_hash IS NOT NULL
          GROUP BY 1, 2
        )
        SELECT
          COUNT(*)::int AS visitors,
          COUNT(*) FILTER (WHERE viewed)::int AS g1,
          COUNT(*) FILTER (WHERE viewed AND rsvp)::int AS g2,
          COUNT(*) FILTER (WHERE started)::int AS h0,
          COUNT(*) FILTER (WHERE started AND created)::int AS h1,
          COUNT(*) FILTER (WHERE started AND created AND shared)::int AS h2,
          COUNT(*) FILTER (WHERE cta_viewed)::int AS r0,
          COUNT(*) FILTER (WHERE cta_viewed AND cta_clicked)::int AS r1,
          COUNT(*) FILTER (WHERE cta_viewed AND cta_clicked AND created)::int AS r2
        FROM v`),
      this.db.execute(sql`
        WITH e AS (
          SELECT ${dayExpr} AS day, visitor_hash, name,
            COALESCE(NULLIF(props->>'source', ''), 'other') AS source
          FROM analytics_events
          WHERE ${inWindow} AND visitor_hash IS NOT NULL
            AND name IN ('host_cta_viewed', 'host_cta_clicked', 'event_created')
        ),
        created AS (SELECT DISTINCT day, visitor_hash FROM e WHERE name = 'event_created'),
        cta AS (
          SELECT day, visitor_hash, source,
            bool_or(name = 'host_cta_viewed') AS viewed,
            bool_or(name = 'host_cta_clicked') AS clicked
          FROM e WHERE name <> 'event_created'
          GROUP BY 1, 2, 3
        )
        SELECT cta.source,
          COUNT(*) FILTER (WHERE viewed)::int AS viewed,
          COUNT(*) FILTER (WHERE viewed AND clicked)::int AS clicked,
          COUNT(*) FILTER (WHERE viewed AND clicked AND created.day IS NOT NULL)::int AS created
        FROM cta
        LEFT JOIN created ON created.day = cta.day AND created.visitor_hash = cta.visitor_hash
        GROUP BY cta.source
        ORDER BY 2 DESC, 1`),
      this.db.execute(sql`
        SELECT platform,
          COUNT(DISTINCT CASE WHEN visitor_hash IS NOT NULL THEN ${dayExpr} || ':' || visitor_hash END)::int AS visitors,
          COUNT(*) FILTER (WHERE name = 'page_view')::int AS page_views,
          COUNT(*)::int AS events
        FROM analytics_events WHERE ${inWindow}
        GROUP BY platform
        ORDER BY 2 DESC, 1`),
      this.db.execute(sql`
        SELECT
          COUNT(DISTINCT e.id)::int AS events,
          COUNT(r.id) FILTER (
            WHERE r.status IN ('going', 'maybe') AND (r.user_id IS NULL OR r.user_id <> e.host_id)
          )::int AS rsvps,
          COUNT(r.id) FILTER (WHERE r.status IN ('going', 'maybe') AND r.user_id IS NULL)::int AS guest_rsvps
        FROM events e
        LEFT JOIN rsvps r ON r.event_id = e.id
        WHERE e.created_at >= ${startIso}::timestamptz AND e.created_at < ${endIso}::timestamptz
          AND e.removed_at IS NULL`),
    ]);

    const dates = Array.from({ length: days }, (_, i) => utcDay(new Date(start.getTime() + i * DAY_MS)));
    const known = new Set<string>(ANALYTICS_EVENTS);

    const countsByDay = new Map<string, Partial<Record<AnalyticsEventName, number>>>();
    const eventTotals: Partial<Record<AnalyticsEventName, number>> = {};
    for (const row of rowsOf<{ day: string; name: string; n: number }>(perDayRows)) {
      if (!known.has(row.name)) continue;
      const name = row.name as AnalyticsEventName;
      const n = Number(row.n);
      const counts = countsByDay.get(row.day) ?? {};
      counts[name] = n;
      countsByDay.set(row.day, counts);
      eventTotals[name] = (eventTotals[name] ?? 0) + n;
    }
    const visitorsByDay = new Map(
      rowsOf<{ day: string; visitors: number }>(visitorRows).map((r) => [r.day, Number(r.visitors)]),
    );

    const daily = dates.map((date) => ({
      date,
      visitors: visitorsByDay.get(date) ?? 0,
      pageViews: countsByDay.get(date)?.page_view ?? 0,
    }));

    const f = rowsOf<Record<string, number>>(funnelRows)[0] ?? {};
    const n = (key: string) => Number(f[key] ?? 0);
    const r = rowsOf<{ events: number; rsvps: number; guest_rsvps: number }>(rsvpRows)[0];
    const eventsCreated = Number(r?.events ?? 0);
    const rsvps = Number(r?.rsvps ?? 0);

    return {
      days,
      from: dates[0]!,
      to: dates[dates.length - 1]!,
      generatedAt: now.toISOString(),
      totals: {
        visitors: daily.reduce((sum, d) => sum + d.visitors, 0),
        pageViews: daily.reduce((sum, d) => sum + d.pageViews, 0),
        signUps: eventTotals.sign_up_completed ?? 0,
        eventsCreated: eventTotals.event_created ?? 0,
        rsvps: eventTotals.rsvp_submitted ?? 0,
        ticketsPurchased: eventTotals.ticket_purchased ?? 0,
      },
      daily,
      eventsByDay: dates.map((date) => ({ date, counts: countsByDay.get(date) ?? {} })),
      eventTotals,
      funnels: {
        guest: funnel("guest", [
          ["visitors", n("visitors")],
          ["event_viewed", n("g1")],
          ["rsvp_submitted", n("g2")],
        ]),
        host: funnel("host", [
          ["event_create_started", n("h0")],
          ["event_created", n("h1")],
          ["event_shared", n("h2")],
        ]),
        growth: funnel("growth", [
          ["host_cta_viewed", n("r0")],
          ["host_cta_clicked", n("r1")],
          ["event_created", n("r2")],
        ]),
      },
      growthBySource: rowsOf<{ source: string; viewed: number; clicked: number; created: number }>(sourceRows).map(
        (row) => ({
          source: row.source,
          viewed: Number(row.viewed),
          clicked: Number(row.clicked),
          created: Number(row.created),
        }),
      ),
      rsvpsPerEvent: {
        eventsCreated,
        rsvps,
        guestRsvps: Number(r?.guest_rsvps ?? 0),
        perEvent: ratio(rsvps, eventsCreated),
      },
      platforms: rowsOf<{ platform: string; visitors: number; page_views: number; events: number }>(platformRows).map(
        (row): MetricsPlatformDto => ({
          platform: row.platform as AnalyticsStoredPlatform,
          visitors: Number(row.visitors),
          pageViews: Number(row.page_views),
          events: Number(row.events),
        }),
      ),
    };
  }
}
