export interface CalendarEventInput {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  startsAt: string | Date;
  endsAt?: string | Date | null;
  location?: string | null;
  url?: string | null;
}

const DEFAULT_DURATION_MS = 2 * 60 * 60 * 1000;

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

export function formatIcsUtc(date: Date): string {
  const iso = date.toISOString().replace(/[-:]/g, "");
  return `${iso.slice(0, 15)}Z`;
}

/**
 * Escapes RFC 5545 TEXT values and strips raw CR/LF to prevent ICS header injection.
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function foldIcsLine(line: string): string {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    const chunkLen = cursor === 0 ? 74 : 73;
    const chunk = line.slice(cursor, cursor + chunkLen);
    parts.push(cursor === 0 ? chunk : ` ${chunk}`);
    cursor += chunkLen;
  }
  return parts.join("\r\n");
}

function buildVEventLines(event: CalendarEventInput, dtStamp: Date): string[] {
  const start = toDate(event.startsAt);
  const end = event.endsAt ? toDate(event.endsAt) : new Date(start.getTime() + DEFAULT_DURATION_MS);

  const lines = [
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(event.id)}@festita.com`,
    `DTSTAMP:${formatIcsUtc(dtStamp)}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
  ];

  const descParts: string[] = [];
  if (event.description?.trim()) descParts.push(event.description.trim());
  if (event.url?.trim()) descParts.push(`Event page: ${event.url.trim()}`);
  if (descParts.length > 0) {
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n\n"))}`);
  }

  if (event.location?.trim()) {
    lines.push(`LOCATION:${escapeIcsText(event.location.trim())}`);
  }

  if (event.url?.trim()) {
    lines.push(`URL:${event.url.trim().replace(/[\r\n]/g, "")}`);
  }

  lines.push("END:VEVENT");
  return lines.map(foldIcsLine);
}

export function buildEventIcs(event: CalendarEventInput, now = new Date()): string {
  return buildCalendarFeedIcs([event], "Festita Event", now);
}

export function buildCalendarFeedIcs(
  events: CalendarEventInput[],
  calendarName = "My Festita Plans",
  now = new Date(),
): string {
  const header = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Festita//Social Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(calendarName)}`),
  ];

  const body = events.flatMap((evt) => buildVEventLines(evt, now));
  return [...header, ...body, "END:VCALENDAR", ""].join("\r\n");
}

export function buildGoogleCalendarUrl(event: CalendarEventInput): string {
  const start = toDate(event.startsAt);
  const end = event.endsAt ? toDate(event.endsAt) : new Date(start.getTime() + DEFAULT_DURATION_MS);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${formatIcsUtc(start)}/${formatIcsUtc(end)}`,
  });
  const details = [event.description?.trim(), event.url ? `Festita: ${event.url}` : ""]
    .filter(Boolean)
    .join("\n\n");
  if (details) params.set("details", details);
  if (event.location?.trim()) params.set("location", event.location.trim());
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildOutlookCalendarUrl(event: CalendarEventInput): string {
  const start = toDate(event.startsAt);
  const end = event.endsAt ? toDate(event.endsAt) : new Date(start.getTime() + DEFAULT_DURATION_MS);
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: event.title,
    startdt: start.toISOString(),
    enddt: end.toISOString(),
  });
  const body = [event.description?.trim(), event.url ? `Festita: ${event.url}` : ""]
    .filter(Boolean)
    .join("\n\n");
  if (body) params.set("body", body);
  if (event.location?.trim()) params.set("location", event.location.trim());
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
}
