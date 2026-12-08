import type { SupportedLocale } from "./index";

function intlLocale(locale: string): string {
  return locale.startsWith("en") ? "en-US" : "pt-BR";
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function formatShortDate(iso: string | Date, locale: string = "pt-BR"): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const formatted = new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
  return capitalize(formatted.replace(/\.$/, ""));
}

export function formatTime24(iso: string | Date, locale: string = "pt-BR"): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(intlLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatDateRange(
  startsAt: string,
  endsAt: string | null | undefined,
  locale: string = "pt-BR",
): string {
  const start = new Date(startsAt);
  const datePart = formatShortDate(start, locale);
  const startTime = formatTime24(start, locale);
  const joiner = locale.startsWith("en") ? "at" : "às";
  if (!endsAt) return `${datePart} ${joiner} ${startTime}`;
  const end = new Date(endsAt);
  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();
  if (sameDay) {
    return `${datePart}, ${startTime}–${formatTime24(end, locale)}`;
  }
  return `${datePart} ${startTime} → ${formatShortDate(end, locale)} ${formatTime24(end, locale)}`;
}

export function formatDateSealParts(
  iso: string,
  locale: string = "pt-BR",
): { weekday: string; day: string; month: string } {
  const date = new Date(iso);
  const raw = new Intl.DateTimeFormat(intlLocale(locale), { weekday: "short" })
    .format(date)
    .replace(/\.$/, "");
  const month = new Intl.DateTimeFormat(intlLocale(locale), { month: "short" })
    .format(date)
    .replace(/\.$/, "");
  return {
    weekday: capitalize(raw.slice(0, 3)),
    day: String(date.getDate()),
    month,
  };
}

export function formatMonthYear(year: number, month: number, locale: string = "pt-BR"): string {
  const date = new Date(year, month, 1);
  return capitalize(
    new Intl.DateTimeFormat(intlLocale(locale), {
      month: "long",
      year: "numeric",
    }).format(date),
  );
}

export function formatDayHeading(dayKey: string, locale: string = "pt-BR"): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  return capitalize(
    new Intl.DateTimeFormat(intlLocale(locale), {
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(date),
  );
}

export function getWeekdayHeaders(locale: string = "pt-BR"): readonly string[] {
  if (locale.startsWith("en")) {
    return ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
  }
  return ["Do", "Se", "Te", "Qa", "Qi", "Sx", "Sá"] as const;
}

export function formatFriendlyDateTime(date: Date, locale: string = "pt-BR"): string {
  const datePart = formatShortDate(date, locale);
  const timePart = formatTime24(date, locale);
  return locale.startsWith("en") ? `${datePart} at ${timePart}` : `${datePart} às ${timePart}`;
}

/**
 * Compact timestamp for chat messages: "now", "12 min", "3 h", then "Sat, Dec 6 20:15".
 * Hand-rolled (no Intl.RelativeTimeFormat) so it renders identically on Hermes.
 */
export function formatChatTime(
  iso: string | Date,
  locale: string = "pt-BR",
  now: Date = new Date(),
): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return locale.startsWith("en") ? "now" : "agora";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${formatShortDate(date, locale)} ${formatTime24(date, locale)}`;
}

/** Local calendar day of a chat message, used to place day separators ("2026-12-07"). */
export function chatDayKey(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "today" or "yesterday" relative to `now`; `null` for older days. */
export function chatRelativeDay(iso: string | Date, now: Date = new Date()): "today" | "yesterday" | null {
  const key = chatDayKey(iso);
  if (key === chatDayKey(now)) return "today";
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  return key === chatDayKey(y) ? "yesterday" : null;
}

export function normalizeLocale(raw: string | null | undefined): SupportedLocale {
  if (!raw) return "pt-BR";
  return raw.toLowerCase().startsWith("en") ? "en" : "pt-BR";
}

const KM_TO_MILES = 0.621371192;
const FEET_PER_MILE = 5280;

function formatLocalizedDecimal(value: number, locale: string, maxDecimals: number): string {
  const rounded = maxDecimals === 0 ? Math.round(value) : Number(value.toFixed(maxDecimals));
  return new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: maxDecimals === 1 && rounded < 10 ? 1 : 0,
    maximumFractionDigits: maxDecimals,
  }).format(rounded);
}

/**
 * Formats an event distance in km or miles, localized for English and Portuguese (BR).
 * Automatically drops to meters (< 1 km) or feet (< 0.1 mi) when very close,
 * and omits decimals for long distances (>= 100 km / >= 100 mi).
 */
export function formatEventDistance(
  km: number | null | undefined,
  options?: {
    unit?: "km" | "mi";
    locale?: string;
    style?: "away" | "compact";
    approximate?: boolean;
  },
): string | null {
  if (km === null || km === undefined || !Number.isFinite(km) || km < 0) return null;
  const unit = options?.unit ?? "km";
  const locale = options?.locale ?? "pt-BR";
  const style = options?.style ?? "away";
  const prefix = options?.approximate ? "~" : "";
  const isEn = locale.startsWith("en");

  if (unit === "mi") {
    const miles = km * KM_TO_MILES;
    if (miles < 0.1) {
      const feet = Math.max(100, Math.round((miles * FEET_PER_MILE) / 50) * 50);
      const formatted = new Intl.NumberFormat(intlLocale(locale)).format(feet);
      if (style === "compact") return `${prefix}${formatted} ${isEn ? "ft" : "pés"}`;
      return isEn ? `${prefix}${formatted} ft away` : `a ${prefix}${formatted} pés`;
    }
    const decimals = miles >= 100 ? 0 : 1;
    const formatted = formatLocalizedDecimal(miles, locale, decimals);
    if (style === "compact") return `${prefix}${formatted} mi`;
    return isEn ? `${prefix}${formatted} mi away` : `a ${prefix}${formatted} mi`;
  }

  if (km < 1) {
    const meters = Math.max(100, Math.round((km * 1000) / 10) * 10);
    if (meters < 1000) {
      const formatted = new Intl.NumberFormat(intlLocale(locale)).format(meters);
      if (style === "compact") return `${prefix}${formatted} m`;
      return isEn ? `${prefix}${formatted} m away` : `a ${prefix}${formatted} m`;
    }
  }

  const decimals = km >= 100 ? 0 : 1;
  const formatted = formatLocalizedDecimal(km, locale, decimals);
  if (style === "compact") return `${prefix}${formatted} km`;
  return isEn ? `${prefix}${formatted} km away` : `a ${prefix}${formatted} km`;
}
