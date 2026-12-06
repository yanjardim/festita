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
): { weekday: string; day: string } {
  const date = new Date(iso);
  const raw = new Intl.DateTimeFormat(intlLocale(locale), { weekday: "short" })
    .format(date)
    .replace(/\.$/, "");
  return {
    weekday: capitalize(raw.slice(0, 3)),
    day: String(date.getDate()),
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

export function normalizeLocale(raw: string | null | undefined): SupportedLocale {
  if (!raw) return "pt-BR";
  return raw.toLowerCase().startsWith("en") ? "en" : "pt-BR";
}
