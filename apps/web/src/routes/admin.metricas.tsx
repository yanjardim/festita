import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import {
  ADMIN_METRICS_DAYS,
  type AdminMetricsDays,
  type AdminMetricsDto,
  type MetricsDailyPointDto,
  type MetricsFunnelDto,
} from "@festita/shared";
import { useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { buildSeoHead } from "@/lib/seo";
import { cn } from "@/lib/utils";
import {
  buildTrendTicks,
  formatShare,
  hasAnyMetrics,
  parseMetricsDays,
  platformSegments,
  type PlatformSegment,
} from "@/lib/admin-metrics";
import { AdminNav } from "@/components/AdminNav";
import { RequireAuth } from "@/components/RequireAuth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/admin/metricas")({
  validateSearch: (raw: Record<string, unknown>): { dias?: AdminMetricsDays } => {
    const days = parseMetricsDays(raw.dias);
    return days === 7 ? {} : { dias: days };
  },
  head: () =>
    buildSeoHead({
      title: "Métricas — Festita",
      description: "Métricas de produto da equipe do Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: () => (
    <RequireAuth>
      <AdminMetricsPage />
    </RequireAuth>
  ),
});

// --- Formatting ---------------------------------------------------------------------

function useFormatters() {
  const { locale } = useFestitaLocale();
  return React.useMemo(() => {
    const whole = new Intl.NumberFormat(locale);
    const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
    const oneDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
    const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
    const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
    return {
      locale,
      count: (n: number) => (Math.abs(n) >= 10_000 ? compact.format(n) : whole.format(n)),
      whole: (n: number) => whole.format(n),
      oneDecimal: (n: number) => oneDecimal.format(n),
      share: (ratio: number | null) => formatShare(ratio, locale),
      // UTC days ("2026-12-08"): read at noon so no timezone moves them.
      day: (date: string) => day.format(new Date(`${date}T12:00:00Z`)).replace(/\.$/, ""),
      time: (iso: string) => time.format(new Date(iso)),
    };
  }, [locale]);
}
type Formatters = ReturnType<typeof useFormatters>;

// --- Page -----------------------------------------------------------------------------

function AdminMetricsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate({ from: "/admin/metricas" });
  const days = parseMetricsDays(Route.useSearch().dias);
  const fmt = useFormatters();

  const adminQuery = useQuery({
    queryKey: ["admin", "me", user?.id],
    queryFn: () => getApiClient().getAdminStatus(),
    staleTime: 5 * 60_000,
  });
  const isAdmin = adminQuery.data?.isAdmin === true;

  const metricsQuery = useQuery({
    queryKey: ["admin", "metrics", days],
    queryFn: ({ signal }) => getApiClient().getAdminMetrics(days, { signal }),
    enabled: isAdmin,
    // Switching the period keeps the previous numbers on screen (dimmed) until the new ones land.
    placeholderData: keepPreviousData,
    refetchInterval: 5 * 60_000,
  });

  if (adminQuery.isLoading) {
    return <div className="min-h-[60vh] bg-[var(--background)]" aria-hidden="true" />;
  }

  if (!isAdmin) {
    return (
      <div className="bg-[var(--background)]">
        <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
          <ShieldAlert className="h-8 w-8 text-[var(--muted-foreground)]" aria-hidden="true" />
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em]">{t("metrics.forbiddenTitle")}</h1>
          <p className="text-sm text-[var(--muted-foreground)]">{t("metrics.forbiddenBody")}</p>
        </div>
      </div>
    );
  }

  const data = metricsQuery.data;
  const refreshing = metricsQuery.isFetching && metricsQuery.isPlaceholderData;

  return (
    <div className="festita-metrics min-h-screen bg-[var(--background)]">
      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:py-10">
        <header className="flex flex-col-reverse gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="font-display text-[32px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--foreground)]">
              {t("metrics.title")}
            </h1>
            <p className="mt-1 max-w-[62ch] text-sm text-[var(--muted-foreground)]">{t("metrics.subtitle")}</p>
          </div>
          <AdminNav current="/admin/metricas" />
        </header>

        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div role="radiogroup" aria-label={t("metrics.range.label")} className="flex gap-1.5">
            {ADMIN_METRICS_DAYS.map((value) => {
              const selected = value === days;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() =>
                    void navigate({ search: value === 7 ? {} : { dias: value }, replace: true, resetScroll: false })
                  }
                  className={cn(
                    "inline-flex h-9 cursor-pointer items-center rounded-full border px-3.5 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
                    selected
                      ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)]"
                      : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                  )}
                >
                  {t(`metrics.range.days_${value}`)}
                </button>
              );
            })}
          </div>
          {data && (
            <p className="text-xs text-[var(--muted-foreground)]">
              {t("metrics.range.span", { from: fmt.day(data.from), to: fmt.day(data.to) })}
              <span aria-hidden="true"> / </span>
              {t("metrics.updatedAt", { time: fmt.time(data.generatedAt) })}
            </p>
          )}
        </div>

        {metricsQuery.isLoading ? (
          <p className="py-16 text-center text-sm text-[var(--muted-foreground)]">{t("common.loading")}</p>
        ) : metricsQuery.isError || !data ? (
          <Card className="mt-6 flex flex-col items-center gap-3 p-8 text-center">
            <p className="text-sm font-bold">{t("metrics.loadError")}</p>
            <Button size="sm" variant="outline" onClick={() => void metricsQuery.refetch()}>
              {t("metrics.retry")}
            </Button>
          </Card>
        ) : (
          <MetricsReport data={data} refreshing={refreshing} />
        )}
      </div>
    </div>
  );
}

/** Everything below the period filter: one render of a metrics response. */
export function MetricsReport({ data, refreshing = false }: { data: AdminMetricsDto; refreshing?: boolean }) {
  const fmt = useFormatters();
  return (
    <div
      className={cn("mt-6 space-y-5 transition-opacity", refreshing && "opacity-60")}
      aria-busy={refreshing || undefined}
    >
      {!hasAnyMetrics(data) && <LaunchDayPanel />}
      <KpiStrip data={data} fmt={fmt} />
      <TrendCard daily={data.daily} fmt={fmt} />
      <FunnelsSection data={data} fmt={fmt} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <GrowthBySourceCard data={data} fmt={fmt} />
        <RsvpsPerEventCard data={data} fmt={fmt} />
      </div>
      <PlatformsCard data={data} fmt={fmt} />
    </div>
  );
}

// --- Launch day -------------------------------------------------------------------------

function LaunchDayPanel() {
  const { t } = useTranslation();
  const items = ["visits", "guest", "host", "privacy"] as const;
  return (
    <section
      aria-labelledby="metrics-launch-title"
      className="festita-stage overflow-hidden rounded-[var(--radius-ticket)] shadow-[var(--shadow-ticket)]"
    >
      <div className="grid gap-6 p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center">
        <div>
          <p
            aria-hidden="true"
            className="font-display text-[88px] font-extrabold leading-[0.85] tracking-[-0.06em] text-[var(--accent)]"
          >
            0
          </p>
          <h2
            id="metrics-launch-title"
            className="mt-4 font-display text-2xl font-extrabold tracking-[-0.03em] text-[var(--stage-foreground)]"
          >
            {t("metrics.launch.title")}
          </h2>
          <p className="mt-2 max-w-[46ch] text-sm leading-relaxed text-[var(--stage-muted)]">{t("metrics.launch.body")}</p>
        </div>
        <div className="rounded-[var(--radius-poster)] border border-[var(--stage-border)] bg-white/[0.04] p-5">
          <h3 className="text-sm font-bold text-[var(--stage-foreground)]">{t("metrics.launch.whatCounts")}</h3>
          <ul className="mt-3 space-y-2.5">
            {items.map((item) => (
              <li key={item} className="flex gap-2.5 text-sm leading-snug text-[var(--stage-muted)]">
                <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                {t(`metrics.launch.items.${item}`)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

// --- KPIs --------------------------------------------------------------------------------

function KpiStrip({ data, fmt }: { data: AdminMetricsDto; fmt: Formatters }) {
  const { t } = useTranslation();
  const tiles = [
    { key: "visitors", value: data.totals.visitors },
    { key: "pageViews", value: data.totals.pageViews },
    { key: "signUps", value: data.totals.signUps },
    { key: "eventsCreated", value: data.totals.eventsCreated },
    { key: "rsvps", value: data.totals.rsvps },
    { key: "ticketsPurchased", value: data.totals.ticketsPurchased },
  ] as const;
  return (
    <section>
      <Card className="overflow-hidden">
        {/* The 1px gaps over a border-colored ground draw the hairlines between tiles at any column count. */}
        <dl className="grid grid-cols-2 gap-px bg-[var(--border)] sm:grid-cols-3 lg:grid-cols-6">
          {tiles.map((tile) => (
            <div key={tile.key} className="flex flex-col-reverse gap-1 bg-[var(--card)] px-5 py-4">
              <dt className="text-xs font-semibold text-[var(--muted-foreground)]">
                {t(`metrics.kpis.${tile.key}`)}
                {tile.key === "visitors" && <span aria-hidden="true">*</span>}
              </dt>
              <dd className="font-display text-[28px] font-extrabold leading-none tracking-[-0.03em] text-[var(--foreground)]">
                {fmt.count(tile.value)}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
      <p className="mt-2 px-1 text-xs text-[var(--muted-foreground)]">* {t("metrics.kpis.visitorsHint")}</p>
    </section>
  );
}

// --- Trend chart --------------------------------------------------------------------

const TREND_SERIES = [
  { key: "visitors", color: "var(--series-1)" },
  { key: "pageViews", color: "var(--series-2)" },
] as const;

function useElementWidth<T extends HTMLElement>(fallback: number) {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(fallback);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth || fallback);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width) || fallback);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fallback]);
  return [ref, width] as const;
}

function TrendCard({ daily, fmt }: { daily: MetricsDailyPointDto[]; fmt: Formatters }) {
  const { t } = useTranslation();
  const [boxRef, width] = useElementWidth<HTMLDivElement>(640);
  const [active, setActive] = React.useState<number | null>(null);

  const height = 220;
  const pad = { top: 12, right: 12, bottom: 28, left: 40 };
  const innerW = Math.max(1, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(0, ...daily.map((d) => Math.max(d.visitors, d.pageViews)));
  const ticks = buildTrendTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const n = daily.length;
  const x = (i: number) => pad.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => pad.top + innerH - (v / top) * innerH;
  const empty = max === 0;

  const pathFor = (key: "visitors" | "pageViews") =>
    daily.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(" ");
  const areaFor = (key: "visitors" | "pageViews") =>
    `${pathFor(key)} L${x(n - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;

  // First, middle and last day on the axis; the tooltip and the table carry the rest.
  const labelIdx = n <= 1 ? [0] : Array.from(new Set([0, Math.floor((n - 1) / 2), n - 1]));

  const indexFromPointer = (clientX: number, rect: DOMRect) => {
    if (n <= 1) return 0;
    const rel = (clientX - rect.left - pad.left) / innerW;
    return Math.min(n - 1, Math.max(0, Math.round(rel * (n - 1))));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const delta = e.key === "ArrowRight" ? 1 : -1;
      setActive((cur) => Math.min(n - 1, Math.max(0, (cur ?? (delta > 0 ? -1 : n)) + delta)));
    } else if (e.key === "Home") {
      setActive(0);
    } else if (e.key === "End") {
      setActive(n - 1);
    } else if (e.key === "Escape") {
      setActive(null);
    }
  };

  const point = active !== null ? daily[active] : undefined;
  const tooltipLeft = active !== null ? Math.min(Math.max(x(active), 80), width - 80) : 0;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-lg font-extrabold tracking-[-0.02em]">{t("metrics.trend.title")}</h2>
        <ul className="flex gap-4 text-xs font-semibold text-[var(--muted-foreground)]">
          {TREND_SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ background: s.color }} />
              {t(`metrics.trend.${s.key}`)}
            </li>
          ))}
        </ul>
      </div>

      <div ref={boxRef} className="relative mt-4">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={t("metrics.trend.title")}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onFocus={() => setActive((cur) => cur ?? n - 1)}
          onBlur={() => setActive(null)}
          onPointerMove={(e) => setActive(indexFromPointer(e.clientX, e.currentTarget.getBoundingClientRect()))}
          onPointerLeave={() => setActive(null)}
          className="block touch-pan-y rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="var(--border)" strokeWidth={1} />
              <text
                x={pad.left - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-[var(--muted-foreground)] text-[11px] tabular-nums"
              >
                {fmt.count(tick)}
              </text>
            </g>
          ))}
          {labelIdx.map((i) => (
            <text
              key={i}
              x={x(i)}
              y={height - 8}
              textAnchor={n <= 1 ? "middle" : i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
              className="fill-[var(--muted-foreground)] text-[11px]"
            >
              {daily[i] ? fmt.day(daily[i].date) : ""}
            </text>
          ))}

          {!empty && (
            <>
              <path d={areaFor("visitors")} fill="var(--series-1)" fillOpacity={0.1} />
              {TREND_SERIES.map((s) => (
                <path
                  key={s.key}
                  d={pathFor(s.key)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
            </>
          )}

          {point && active !== null && (
            <g pointerEvents="none">
              <line x1={x(active)} x2={x(active)} y1={pad.top} y2={pad.top + innerH} stroke="var(--border-strong)" strokeWidth={1} />
              {TREND_SERIES.map((s) => (
                <circle
                  key={s.key}
                  cx={x(active)}
                  cy={y(point[s.key])}
                  r={4}
                  fill={s.color}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}
        </svg>

        {empty && (
          <p className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-sm font-semibold text-[var(--muted-foreground)]">
            {t("metrics.trend.empty")}
          </p>
        )}

        {point && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 min-w-[148px] -translate-x-1/2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--popover)] px-3 py-2 text-xs shadow-[var(--shadow-press-lg)]"
            style={{ left: tooltipLeft }}
          >
            <p className="font-semibold text-[var(--muted-foreground)]">{fmt.day(point.date)}</p>
            {TREND_SERIES.map((s) => (
              <p key={s.key} className="mt-1 flex items-center gap-2">
                <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />
                <span className="font-bold tabular-nums text-[var(--foreground)]">{fmt.whole(point[s.key])}</span>
                <span className="text-[var(--muted-foreground)]">{t(`metrics.trend.${s.key}`)}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs font-bold text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
          {t("metrics.trend.showTable")}
        </summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[var(--card)] text-[var(--muted-foreground)]">
              <tr>
                <th className="py-1.5 font-semibold">{t("metrics.trend.date")}</th>
                <th className="py-1.5 text-right font-semibold">{t("metrics.trend.visitors")}</th>
                <th className="py-1.5 text-right font-semibold">{t("metrics.trend.pageViews")}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {daily.map((d) => (
                <tr key={d.date} className="border-t border-[var(--border)]">
                  <td className="py-1.5">{fmt.day(d.date)}</td>
                  <td className="py-1.5 text-right">{fmt.whole(d.visitors)}</td>
                  <td className="py-1.5 text-right">{fmt.whole(d.pageViews)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}

// --- Funnels ------------------------------------------------------------------------------

function FunnelsSection({ data, fmt }: { data: AdminMetricsDto; fmt: Formatters }) {
  const { t } = useTranslation();
  const funnels = [data.funnels.guest, data.funnels.host, data.funnels.growth];
  return (
    <section aria-labelledby="metrics-funnels-title">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
        <h2 id="metrics-funnels-title" className="font-display text-lg font-extrabold tracking-[-0.02em]">
          {t("metrics.funnels.title")}
        </h2>
        <p className="text-xs text-[var(--muted-foreground)]">{t("metrics.funnels.subtitle")}</p>
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        {funnels.map((funnel) => (
          <FunnelTicket key={funnel.id} funnel={funnel} fmt={fmt} />
        ))}
      </div>
    </section>
  );
}

/** One funnel as a ticket: each step a stub torn off the one above, its bar against the first step. */
function FunnelTicket({ funnel, fmt }: { funnel: MetricsFunnelDto; fmt: Formatters }) {
  const { t } = useTranslation();
  return (
    <article className="festita-ticket flex flex-col px-5 pb-5 pt-4">
      <h3 className="font-display text-base font-extrabold tracking-[-0.02em]">{t(`metrics.funnels.${funnel.id}.title`)}</h3>
      <p className="mt-0.5 text-xs leading-snug text-[var(--muted-foreground)]">
        {t(`metrics.funnels.${funnel.id}.description`)}
      </p>
      <ol className="mt-1">
        {funnel.steps.map((step, i) => (
          <li key={`${step.id}-${i}`}>
            <div className="relative -mx-5 my-3 flex items-center" aria-hidden="true">
              <div className="-ml-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--background)]" />
              <div className="festita-perforation flex-1" />
              <div className="-mr-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--background)]" />
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold text-[var(--foreground)]">
                <span className="mr-1.5 text-[var(--muted-foreground)] tabular-nums">{i + 1}.</span>
                {t(`metrics.funnels.steps.${step.id}`)}
              </p>
              <p className="font-display text-xl font-extrabold tracking-[-0.02em]">{fmt.count(step.count)}</p>
            </div>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--fiesta-tint)]"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={1}
              aria-valuenow={step.fromStart ?? 0}
              aria-label={t(`metrics.funnels.steps.${step.id}`)}
            >
              <div
                className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${Math.round((step.fromStart ?? 0) * 1000) / 10}%` }}
              />
            </div>
            {i > 0 && (
              <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
                {step.fromPrevious === null
                  ? t("metrics.funnels.noBase")
                  : t("metrics.funnels.fromPrevious", { share: fmt.share(step.fromPrevious) })}
              </p>
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}

// --- Growth loop by source -----------------------------------------------------------

function GrowthBySourceCard({ data, fmt }: { data: AdminMetricsDto; fmt: Formatters }) {
  const { t } = useTranslation();
  const rows = data.growthBySource;
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-display text-lg font-extrabold tracking-[-0.02em]">{t("metrics.growth.title")}</h2>
      {rows.length === 0 ? (
        <p className="mt-6 rounded-[var(--radius-control)] border border-dashed border-[var(--border-strong)] px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">
          {t("metrics.growth.empty")}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="text-xs text-[var(--muted-foreground)]">
              <tr>
                <th className="py-2 pr-3 font-semibold">{t("metrics.growth.source")}</th>
                <th className="py-2 pl-3 text-right font-semibold">{t("metrics.growth.viewed")}</th>
                <th className="py-2 pl-3 text-right font-semibold">{t("metrics.growth.clicked")}</th>
                <th className="py-2 pl-3 text-right font-semibold">{t("metrics.growth.created")}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((row) => (
                <tr key={row.source} className="border-t border-[var(--border)]">
                  <td className="py-2.5 pr-3 font-semibold">
                    {t(`metrics.growth.sources.${row.source}`, { defaultValue: row.source })}
                  </td>
                  <td className="py-2.5 pl-3 text-right">{fmt.whole(row.viewed)}</td>
                  <td className="py-2.5 pl-3 text-right">
                    {fmt.whole(row.clicked)}
                    <span className="ml-1.5 text-xs text-[var(--muted-foreground)]">
                      {fmt.share(row.viewed > 0 ? row.clicked / row.viewed : null)}
                    </span>
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    {fmt.whole(row.created)}
                    <span className="ml-1.5 text-xs text-[var(--muted-foreground)]">
                      {fmt.share(row.clicked > 0 ? row.created / row.clicked : null)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// --- RSVPs per created event ----------------------------------------------------------

function RsvpsPerEventCard({ data, fmt }: { data: AdminMetricsDto; fmt: Formatters }) {
  const { t } = useTranslation();
  const r = data.rsvpsPerEvent;
  return (
    <Card className="flex flex-col p-5 sm:p-6">
      <h2 className="font-display text-lg font-extrabold tracking-[-0.02em]">{t("metrics.rsvps.title")}</h2>
      {r.perEvent === null ? (
        <p className="mt-6 rounded-[var(--radius-control)] border border-dashed border-[var(--border-strong)] px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">
          {t("metrics.rsvps.none")}
        </p>
      ) : (
        <>
          <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-[56px] font-extrabold leading-none tracking-[-0.04em]">
              {fmt.oneDecimal(r.perEvent)}
            </span>
            <span className="text-sm font-semibold text-[var(--muted-foreground)]">
              {t("metrics.rsvps.perEvent", { count: r.perEvent })}
            </span>
          </p>
          <p className="mt-3 text-sm leading-snug text-[var(--muted-foreground)]">
            {t("metrics.rsvps.detail", { rsvps: fmt.whole(r.rsvps), events: fmt.whole(r.eventsCreated) })}
          </p>
          {r.guestRsvps > 0 && (
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              {t("metrics.rsvps.guests", { count: r.guestRsvps })}
            </p>
          )}
        </>
      )}
    </Card>
  );
}

// --- Platforms --------------------------------------------------------------------------

const PLATFORM_COLOR: Record<PlatformSegment["platform"], string> = {
  web: "var(--series-1)",
  ios: "var(--series-2)",
  android: "var(--series-3)",
  unknown: "var(--series-neutral)",
};
/** Fill-relative label ink: series 3 (marigold) is light, so it takes near-black. */
const PLATFORM_INK: Record<PlatformSegment["platform"], string> = {
  web: "#ffffff",
  ios: "#ffffff",
  android: "#0b1f1e",
  unknown: "#ffffff",
};

function PlatformsCard({ data, fmt }: { data: AdminMetricsDto; fmt: Formatters }) {
  const { t } = useTranslation();
  const segments = platformSegments(data.platforms);
  const visible = segments.filter((s) => s.visitors > 0);
  const [hovered, setHovered] = React.useState<string | null>(null);

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-lg font-extrabold tracking-[-0.02em]">{t("metrics.platforms.title")}</h2>
        <p className="text-xs text-[var(--muted-foreground)]">{t("metrics.platforms.subtitle")}</p>
      </div>

      {visible.length === 0 ? (
        <div className="mt-4 h-7 rounded-[4px] bg-[var(--secondary)]" aria-label={t("metrics.platforms.empty")} role="img" />
      ) : (
        <div className="mt-4 flex h-7 gap-[2px]" role="list" aria-label={t("metrics.platforms.title")}>
          {visible.map((s) => {
            const label = `${t(`metrics.platforms.${s.platform}`)}: ${fmt.whole(s.visitors)} (${fmt.share(s.share)})`;
            return (
              <div
                key={s.platform}
                role="listitem"
                tabIndex={0}
                aria-label={label}
                title={label}
                onPointerEnter={() => setHovered(s.platform)}
                onPointerLeave={() => setHovered(null)}
                onFocus={() => setHovered(s.platform)}
                onBlur={() => setHovered(null)}
                className={cn(
                  "flex min-w-[3px] items-center rounded-[4px] px-2 text-xs font-bold transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2",
                  hovered && hovered !== s.platform && "opacity-60",
                )}
                style={{ flexGrow: s.visitors, flexBasis: 0, background: PLATFORM_COLOR[s.platform], color: PLATFORM_INK[s.platform] }}
              >
                {/* A share too narrow to print stays in the table below and the hover label. */}
                {(s.share ?? 0) >= 0.12 && <span className="tabular-nums">{fmt.share(s.share)}</span>}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[420px] text-left text-sm">
          <thead className="text-xs text-[var(--muted-foreground)]">
            <tr>
              <th className="py-2 pr-3 font-semibold">
                <span className="sr-only">{t("metrics.platforms.title")}</span>
              </th>
              <th className="py-2 pl-3 text-right font-semibold">{t("metrics.platforms.visitors")}</th>
              <th className="py-2 pl-3 text-right font-semibold">{t("metrics.platforms.pageViews")}</th>
              <th className="py-2 pl-3 text-right font-semibold">{t("metrics.platforms.events")}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {segments
              .filter((s) => s.platform !== "unknown" || s.events > 0)
              .map((s) => (
                <tr
                  key={s.platform}
                  className={cn("border-t border-[var(--border)]", hovered === s.platform && "bg-[var(--secondary)]")}
                >
                  <td className="py-2.5 pr-3 font-semibold">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                        style={{ background: PLATFORM_COLOR[s.platform] }}
                      />
                      {t(`metrics.platforms.${s.platform}`)}
                    </span>
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    {fmt.whole(s.visitors)}
                    <span className="ml-1.5 text-xs text-[var(--muted-foreground)]">{fmt.share(s.share)}</span>
                  </td>
                  <td className="py-2.5 pl-3 text-right">{fmt.whole(s.pageViews)}</td>
                  <td className="py-2.5 pl-3 text-right">{fmt.whole(s.events)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
