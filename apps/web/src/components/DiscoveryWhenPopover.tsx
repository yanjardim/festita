import * as React from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import {
  TIME_FILTERS,
  countInclusiveDays,
  getPresetCalendarDates,
  parseLocalDateKey,
  toLocalDateKey,
  type TimeFilter,
} from "@festita/shared";
import {
  formatMonthYear,
  getWeekdayHeaders,
  useFestitaLocale,
  useTranslation,
  type SupportedLocale,
} from "@festita/i18n";
import { cn } from "@/lib/utils";

function buildMonthGrid(year: number, month: number): (Date | null)[] {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function formatCompactMonthDay(date: Date, locale: SupportedLocale): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatWeekdayMonthDay(date: Date, locale: SupportedLocale): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatWhenSummary(
  timeFilter: TimeFilter,
  dateFrom: string | null,
  dateTo: string | null,
  locale: SupportedLocale,
  t: (key: string, opts?: Record<string, unknown>) => string,
): { label: string; isActive: boolean } {
  if (dateFrom) {
    const start = parseLocalDateKey(dateFrom);
    const end = dateTo ? parseLocalDateKey(dateTo) : null;
    if (start && end && dateTo !== dateFrom) {
      return {
        label: `${formatCompactMonthDay(start, locale)} – ${formatCompactMonthDay(end, locale)}`,
        isActive: true,
      };
    }
    if (start) {
      return {
        label: formatWeekdayMonthDay(start, locale),
        isActive: true,
      };
    }
  }
  if (timeFilter !== "all") {
    return {
      label: t(`timeFilters.${timeFilter}`),
      isActive: true,
    };
  }
  return {
    label: t("discover.searchWhenPlaceholder"),
    isActive: false,
  };
}

export interface DiscoveryWhenPopoverProps {
  timeFilter: TimeFilter;
  dateFrom: string | null;
  dateTo: string | null;
  onSelectPreset: (preset: TimeFilter) => void;
  onSelectRange: (from: string | null, to: string | null) => void;
  onClose: () => void;
}

export function DiscoveryWhenPopover({
  timeFilter,
  dateFrom,
  dateTo,
  onSelectPreset,
  onSelectRange,
  onClose,
}: DiscoveryWhenPopoverProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const weekdays = React.useMemo(() => getWeekdayHeaders(locale), [locale]);

  const today = React.useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);
  const todayKey = React.useMemo(() => toLocalDateKey(today), [today]);

  const initialAnchor = React.useMemo(() => {
    const parsed = dateFrom ? parseLocalDateKey(dateFrom) : null;
    return parsed ?? today;
  }, [dateFrom, today]);

  const [viewYear, setViewYear] = React.useState(initialAnchor.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(initialAnchor.getMonth());
  const [draftFrom, setDraftFrom] = React.useState<string | null>(dateFrom);
  const [draftTo, setDraftTo] = React.useState<string | null>(dateTo);
  const [hoveredKey, setHoveredKey] = React.useState<string | null>(null);

  // Sync draft when external props change (e.g., reset)
  React.useEffect(() => {
    setDraftFrom(dateFrom);
    setDraftTo(dateTo);
  }, [dateFrom, dateTo]);

  const presetPreview = React.useMemo(() => {
    if (draftFrom) return null;
    const range = getPresetCalendarDates(timeFilter, today);
    if (!range) return null;
    return { from: toLocalDateKey(range.from), to: toLocalDateKey(range.to) };
  }, [draftFrom, timeFilter, today]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const canGoPrev =
    viewYear > today.getFullYear() ||
    (viewYear === today.getFullYear() && viewMonth > today.getMonth());

  const secondMonthDate = React.useMemo(
    () => new Date(viewYear, viewMonth + 1, 1),
    [viewYear, viewMonth],
  );

  const monthsToRender = React.useMemo(
    () => [
      {
        year: viewYear,
        month: viewMonth,
        label: formatMonthYear(viewYear, viewMonth, locale),
        cells: buildMonthGrid(viewYear, viewMonth),
      },
      {
        year: secondMonthDate.getFullYear(),
        month: secondMonthDate.getMonth(),
        label: formatMonthYear(secondMonthDate.getFullYear(), secondMonthDate.getMonth(), locale),
        cells: buildMonthGrid(secondMonthDate.getFullYear(), secondMonthDate.getMonth()),
      },
    ],
    [viewYear, viewMonth, secondMonthDate, locale],
  );

  const handleDayClick = (dayKey: string) => {
    if (dayKey < todayKey) return;

    // Starting a brand-new range
    if (!draftFrom || (draftFrom && draftTo)) {
      setDraftFrom(dayKey);
      setDraftTo(null);
      onSelectRange(dayKey, null);
      return;
    }

    // Clicked before start -> restart range from the earlier day
    if (dayKey < draftFrom) {
      setDraftFrom(dayKey);
      setDraftTo(null);
      onSelectRange(dayKey, null);
      return;
    }

    // Clicked same day -> keep single-day filter and close
    if (dayKey === draftFrom) {
      setDraftTo(dayKey);
      onSelectRange(dayKey, dayKey);
      return;
    }

    // Completed a multi-day range!
    setDraftTo(dayKey);
    onSelectRange(draftFrom, dayKey);
  };

  const getPresetSubtitle = (preset: TimeFilter): string => {
    if (preset === "all") return t("discover.whenAllUpcomingSub");
    if (preset === "week") return t("discover.whenNext7Days");
    if (preset === "month") return t("discover.whenNext30Days");
    const range = getPresetCalendarDates(preset, today);
    if (!range) return "";
    const a = formatWeekdayMonthDay(range.from, locale);
    const b = formatWeekdayMonthDay(range.to, locale);
    return toLocalDateKey(range.from) === toLocalDateKey(range.to) ? a : `${a} – ${b}`;
  };

  // Determine effective visual start/end for hover-preview range ribbon
  const visualFrom = draftFrom;
  const visualTo =
    draftTo ?? (draftFrom && hoveredKey && hoveredKey > draftFrom ? hoveredKey : null);
  const isHoverPreviewing = Boolean(draftFrom && !draftTo && visualTo);

  const summaryText = React.useMemo(() => {
    if (draftFrom) {
      const start = parseLocalDateKey(draftFrom);
      const end = draftTo ? parseLocalDateKey(draftTo) : null;
      if (start && end && draftTo !== draftFrom) {
        const days = countInclusiveDays(draftFrom, draftTo!);
        return `${formatWeekdayMonthDay(start, locale)} – ${formatWeekdayMonthDay(end, locale)} · ${t(
          "discover.whenDaysCount",
          { count: days },
        )}`;
      }
      if (start) {
        return `${formatWeekdayMonthDay(start, locale)} · ${t("discover.whenSelectEndHint")}`;
      }
    }
    if (timeFilter !== "all") {
      return `${t(`timeFilters.${timeFilter}`)} · ${getPresetSubtitle(timeFilter)}`;
    }
    return t("discover.whenAllUpcomingSub");
  }, [draftFrom, draftTo, timeFilter, locale, t]);

  return (
    <div
      role="dialog"
      aria-label={t("discover.searchWhenLabel")}
      className="absolute right-0 top-[calc(100%+10px)] z-50 w-full overflow-hidden rounded-[26px] border border-[var(--border)] bg-[var(--card)] shadow-[0_22px_54px_rgba(11,31,30,0.22)] md:w-[690px]"
    >
      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Left Quick-Range Preset Rail */}
        <div className="border-b border-[var(--border)] bg-[var(--background)]/70 p-3.5 md:col-span-4 md:border-b-0 md:border-r">
          <p className="mb-2 px-2 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]">
            {t("discover.whenQuickRanges")}
          </p>
          <div className="grid grid-cols-2 gap-1.5 md:grid-cols-1">
            {TIME_FILTERS.map((preset) => {
              const isSelected = !draftFrom && timeFilter === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setDraftFrom(null);
                    setDraftTo(null);
                    onSelectPreset(preset);
                    onClose();
                  }}
                  className={cn(
                    "group flex w-full flex-col rounded-2xl px-3 py-2 text-left transition-all cursor-pointer",
                    isSelected
                      ? "bg-[var(--stage)] text-[var(--stage-foreground)] shadow-xs"
                      : "bg-transparent text-[var(--foreground)] hover:bg-[var(--card)]",
                  )}
                >
                  <span className="flex items-center justify-between gap-1.5 text-xs font-bold">
                    <span>
                      {preset === "all"
                        ? t("discover.searchWhenPlaceholder")
                        : t(`timeFilters.${preset}`)}
                    </span>
                    {isSelected && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                    )}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 truncate text-[11px]",
                      isSelected
                        ? "text-[var(--stage-foreground)]/75"
                        : "text-[var(--muted-foreground)]",
                    )}
                  >
                    {getPresetSubtitle(preset)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Dual-Month Interactive Calendar */}
        <div className="p-4 md:col-span-8">
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!canGoPrev}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => shiftMonth(-1)}
              aria-label={t("calendar.prevMonth")}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="flex flex-1 items-center justify-around gap-4 text-center">
              <span className="font-display text-sm font-extrabold text-[var(--foreground)]">
                {monthsToRender[0]!.label}
              </span>
              <span className="hidden font-display text-sm font-extrabold text-[var(--foreground)] md:inline">
                {monthsToRender[1]!.label}
              </span>
            </div>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => shiftMonth(1)}
              aria-label={t("calendar.nextMonth")}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div
            className="grid grid-cols-1 gap-5 md:grid-cols-2"
            onMouseLeave={() => setHoveredKey(null)}
          >
            {monthsToRender.map((m, monthIdx) => (
              <div
                key={`${m.year}-${m.month}`}
                className={cn(monthIdx === 1 && "hidden md:block")}
              >
                <div className="mb-1.5 grid grid-cols-7 text-center">
                  {weekdays.map((w, wIdx) => (
                    <span
                      key={`${m.month}-${wIdx}`}
                      className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted-foreground)]"
                    >
                      {w}
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-y-1 text-center">
                  {m.cells.map((day, cellIdx) => {
                    if (!day) return <span key={`e-${m.month}-${cellIdx}`} className="h-8" />;
                    const key = toLocalDateKey(day);
                    const isPast = key < todayKey;
                    const isToday = key === todayKey;

                    const isStart = visualFrom === key;
                    const isEnd = visualTo === key;
                    const isEndpoint = isStart || isEnd;
                    const isInCustomRange = Boolean(
                      visualFrom && visualTo && key > visualFrom && key < visualTo,
                    );
                    const hasSpan = Boolean(visualFrom && visualTo && visualFrom !== visualTo);

                    const isInPreset = Boolean(
                      !visualFrom &&
                        presetPreview &&
                        key >= presetPreview.from &&
                        key <= presetPreview.to,
                    );

                    return (
                      <div
                        key={key}
                        className={cn(
                          "relative flex h-8 items-center justify-center",
                          isInCustomRange &&
                            (isHoverPreviewing
                              ? "bg-[var(--fiesta-tint)]/75"
                              : "bg-[var(--fiesta-tint)]"),
                          isStart && hasSpan && "rounded-l-full bg-[var(--fiesta-tint)]",
                          isEnd && hasSpan && "rounded-r-full bg-[var(--fiesta-tint)]",
                          isInPreset && "rounded-full bg-[var(--marigold-tint)]",
                        )}
                      >
                        <button
                          type="button"
                          disabled={isPast}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => {
                            if (!isPast) setHoveredKey(key);
                          }}
                          onClick={() => handleDayClick(key)}
                          className={cn(
                            "relative z-10 flex h-8 w-8 items-center justify-center rounded-full tabular-nums text-xs font-bold transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-30",
                            isEndpoint
                              ? "bg-[var(--primary)] text-white shadow-[0_4px_12px_rgba(242,46,91,0.35)]"
                              : isInCustomRange
                                ? "text-[var(--foreground)] hover:bg-[var(--primary)]/15"
                                : isInPreset
                                  ? "text-[var(--foreground)] hover:bg-[var(--accent)]/35"
                                  : isToday
                                    ? "ring-1 ring-[var(--accent)] text-[var(--foreground)] hover:bg-[var(--secondary)]"
                                    : "text-[var(--foreground)] hover:bg-[var(--secondary)]",
                          )}
                        >
                          {day.getDate()}
                          {isToday && !isEndpoint && (
                            <span className="absolute bottom-1 h-1 w-1 rounded-full bg-[var(--accent)]" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Editorial Summary Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--background)]/60 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
          {draftFrom ? (
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          )}
          <span className="truncate">{summaryText}</span>
        </div>

        <div className="flex items-center gap-2">
          {(draftFrom || timeFilter !== "all") && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setDraftFrom(null);
                setDraftTo(null);
                onSelectPreset("all");
              }}
              className="rounded-full px-3 py-1.5 text-xs font-bold text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] cursor-pointer"
            >
              {t("discover.whenClearDates")}
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
            className="rounded-full bg-[var(--primary)] px-4 py-1.5 text-xs font-bold text-white shadow-xs transition-transform hover:brightness-95 active:scale-[0.98] cursor-pointer"
          >
            {t("discover.whenApplyDates")}
          </button>
        </div>
      </div>
    </div>
  );
}
