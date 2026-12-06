import * as React from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const QUICK_TIMES = ["17:00", "18:30", "19:30", "20:00", "21:00", "22:00", "23:00"] as const;

function buildMonthGrid(year: number, month: number): (Date | null)[] {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function toLocalInputString(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function formatReadable(d: Date): string {
  const datePart = d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${datePart} at ${hh}:${mm}`;
}

export function DateCalendarPicker({
  label,
  value,
  onChange,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (nextLocalIso: string) => void;
  optional?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  const parsed = React.useMemo(() => {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [value]);

  const fallbackDate = React.useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(19, 30, 0, 0);
    return d;
  }, []);

  const activeDate = parsed ?? fallbackDate;
  const [viewYear, setViewYear] = React.useState(activeDate.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(activeDate.getMonth());

  React.useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const today = React.useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);

  const cells = React.useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const selectDay = (day: Date) => {
    const next = new Date(activeDate);
    next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    onChange(toLocalInputString(next));
  };

  const selectTime = (hhmm: string) => {
    const [hStr, mStr] = hhmm.split(":");
    const next = new Date(activeDate);
    next.setHours(Number(hStr), Number(mStr), 0, 0);
    onChange(toLocalInputString(next));
  };

  const timeValue = `${String(activeDate.getHours()).padStart(2, "0")}:${String(
    activeDate.getMinutes(),
  ).padStart(2, "0")}`;

  return (
    <div ref={containerRef} className="relative">
      <label className="mb-1.5 block text-xs font-bold text-[var(--foreground)]">{label}</label>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setViewYear(activeDate.getFullYear());
            setViewMonth(activeDate.getMonth());
            setOpen((v) => !v);
          }}
          className={cn(
            "flex h-10 flex-1 items-center gap-2.5 rounded-xl border border-[var(--input)] bg-[var(--card)] px-3.5 text-left text-sm transition-colors hover:border-[var(--border-strong)] cursor-pointer",
            parsed ? "font-semibold text-[var(--foreground)]" : "text-[var(--muted-foreground)]",
          )}
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-[var(--primary)]" />
          <span className="truncate">{parsed ? formatReadable(parsed) : "Choose date & time"}</span>
        </button>

        {optional && parsed && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear end time"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--input)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-2 w-full min-w-[272px] max-w-[min(316px,calc(100vw-2rem))] rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--popover)] p-4 shadow-[var(--shadow-ticket)]">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] hover:bg-[var(--secondary)] cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-display text-sm font-bold text-[var(--foreground)]">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] hover:bg-[var(--secondary)] cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((w) => (
              <span key={w} className="text-[11px] font-bold text-[var(--muted-foreground)]">
                {w}
              </span>
            ))}
            {cells.map((day, idx) => {
              if (!day) return <span key={`e-${idx}`} />;
              const selected = parsed ? isSameDay(day, parsed) : false;
              const isToday = isSameDay(day, today);
              const isPast = day < today;
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  disabled={isPast}
                  onClick={() => selectDay(day)}
                  className={cn(
                    "mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35",
                    selected
                      ? "bg-[var(--primary)] text-white"
                      : isToday
                        ? "border border-[var(--accent)] bg-[var(--marigold-tint)] text-[var(--foreground)]"
                        : "text-[var(--foreground)] hover:bg-[var(--secondary)]",
                  )}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--foreground)]">
                <Clock className="h-3.5 w-3.5 text-[var(--primary)]" />
                Time
              </span>
              <input
                type="time"
                value={timeValue}
                onChange={(e) => {
                  if (e.target.value) selectTime(e.target.value);
                }}
                className="h-8 rounded-lg border border-[var(--input)] bg-[var(--background)] px-2 text-xs font-bold text-[var(--foreground)]"
              />
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_TIMES.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => selectTime(slot)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                    timeValue === slot
                      ? "bg-[var(--stage)] text-[var(--stage-foreground)]"
                      : "bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70",
                  )}
                >
                  {slot}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-3 w-full rounded-full bg-[var(--primary)] py-2 text-xs font-bold text-white hover:brightness-95 cursor-pointer"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}
