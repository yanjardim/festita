/**
 * What goes on a link-preview (Open Graph) card.
 *
 * This is the privacy boundary for OG images: the renderer only ever sees the model built
 * here, so anything left out of it cannot leak into a preview. Keep it a pure function of the
 * database row and unit-test every new field.
 */
import { createHash } from "node:crypto";
import {
  getCommunityAccent,
  getCoverPreset,
  type CommunityAccentPalette,
  type CoverPreset,
} from "@festita/design-tokens";
import type { communities, events } from "../db/schema.js";

/** Bump when the card layout changes so CDNs, crawlers and the in-memory cache pick it up. */
export const OG_RENDER_VERSION = "1";

export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

/** Browsers and crawlers revalidate after 5 min; CDNs keep a day and may serve stale for a week. */
// Short shared cache: edits change the ?v= URL anyway, and a taken-down event must not
// keep previewing from a CDN for days (there is no purge hook).
export const OG_CACHE_CONTROL = "public, max-age=300, s-maxage=3600, stale-while-revalidate=3600";

/** Events created without a real zone are stored as "UTC"; Festita is Brazil-first. */
export const OG_FALLBACK_TIMEZONE = "America/Sao_Paulo";

const TITLE_MAX_CHARS = 90;
const TAGLINE_MAX_CHARS = 110;

type EventRow = typeof events.$inferSelect;
type CommunityRow = typeof communities.$inferSelect;

/**
 * The event fields the card model may read. Venue, address and access notes are listed so
 * callers can pass a full row, but the model never copies them: the card shows the
 * neighborhood only, which every visitor (and the page's own meta tags) already sees.
 */
export type EventOgSource = Pick<
  EventRow,
  | "slug"
  | "title"
  | "coverPreset"
  | "startsAt"
  | "timezone"
  | "neighborhood"
  | "venueName"
  | "address"
  | "accessInstructions"
  | "revealAddressOnRsvp"
  | "visibility"
  | "status"
  | "removedAt"
>;

export type CommunityOgSource = Pick<
  CommunityRow,
  "slug" | "name" | "tagline" | "homeCity" | "coverPreset" | "accent" | "visibility" | "removedAt" | "archivedAt"
>;

export interface EventOgCard {
  kind: "event";
  title: string;
  /** e.g. "Sábado, 20 de março, 18h" in the event's timezone. */
  when: string;
  /** The circular date seal: "sáb" / "20" / "mar". */
  seal: { weekday: string; day: string; month: string };
  /** Neighborhood only, never the venue or street address. */
  place: string;
  cancelled: boolean;
  preset: CoverPreset;
}

export interface CommunityOgCard {
  kind: "community";
  name: string;
  tagline: string;
  place: string;
  preset: CoverPreset;
  accent: CommunityAccentPalette;
}

/** A Festita-branded card that says nothing about the event or community behind the link. */
export interface GenericOgCard {
  kind: "generic";
}

export type OgCardModel = EventOgCard | CommunityOgCard | GenericOgCard;

/** `null` means the link should 404: the event was taken down. */
export function buildEventOgCard(evt: EventOgSource): EventOgCard | GenericOgCard | null {
  if (evt.removedAt) return null;
  // The event page refuses anonymous visitors (403), so the preview must not describe the event.
  if (evt.visibility === "members_only") return { kind: "generic" };

  const timeZone = resolveTimeZone(evt.timezone);
  return {
    kind: "event",
    title: clampText(evt.title, TITLE_MAX_CHARS),
    when: formatWhen(evt.startsAt, timeZone),
    seal: formatSeal(evt.startsAt, timeZone),
    place: evt.neighborhood.trim(),
    cancelled: evt.status === "cancelled",
    preset: getCoverPreset(evt.coverPreset),
  };
}

/** `null` means the link should 404: taken down, or archived (hidden from non-members). */
export function buildCommunityOgCard(community: CommunityOgSource): CommunityOgCard | GenericOgCard | null {
  if (community.removedAt || community.archivedAt) return null;
  // Invite-only communities are noindex and gate their page; keep their previews anonymous.
  if (community.visibility !== "public" && community.visibility !== "approval") return { kind: "generic" };
  return {
    kind: "community",
    name: clampText(community.name, TITLE_MAX_CHARS),
    tagline: clampText(community.tagline, TAGLINE_MAX_CHARS),
    place: community.homeCity.trim(),
    preset: getCoverPreset(community.coverPreset),
    accent: getCommunityAccent(community.accent),
  };
}

/**
 * A strong ETag for one rendered image. It changes whenever the row's `updatedAt` or the
 * render version changes, which is also what the web's `?v=` query tracks.
 */
export function ogEtag(kind: "event" | "community", slug: string, updatedAt: Date): string {
  const digest = createHash("sha1")
    .update(`${OG_RENDER_VERSION}|${kind}|${slug}|${updatedAt.toISOString()}`)
    .digest("hex")
    .slice(0, 20);
  return `"og-${digest}"`;
}

/** Whether an `If-None-Match` header matches `etag` (handles lists, `*` and weak validators). */
export function etagMatches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag);
}

// --- helpers ------------------------------------------------------------------

const UNSET_TIMEZONES = new Set(["utc", "etc/utc", "gmt", "etc/gmt", "z"]);

function resolveTimeZone(raw: string | null | undefined): string {
  const tz = raw?.trim();
  if (!tz || UNSET_TIMEZONES.has(tz.toLowerCase())) return OG_FALLBACK_TIMEZONE;
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: tz });
    return tz;
  } catch {
    return OG_FALLBACK_TIMEZONE;
  }
}

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((p) => p.type === type)?.value ?? "";
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Sábado, 20 de março, 18h" / "…, 18h30" — the way people write times in Brazil. */
function formatWhen(date: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat("pt-BR", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(date);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const hour = String(Number(part(time, "hour")));
  const minute = part(time, "minute");
  return `${capitalize(day)}, ${hour}h${minute === "00" ? "" : minute}`;
}

function formatSeal(date: Date, timeZone: string): EventOgCard["seal"] {
  const parts = new Intl.DateTimeFormat("pt-BR", { timeZone, weekday: "short", day: "numeric", month: "short" }).formatToParts(date);
  const clean = (s: string) => s.replace(/\.$/, "").toLowerCase();
  return { weekday: clean(part(parts, "weekday")).slice(0, 3), day: part(parts, "day"), month: clean(part(parts, "month")) };
}

/** Collapse whitespace and cut on a word boundary with an ellipsis when over `max` chars. */
export function clampText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const sliced = clean.slice(0, max - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > max * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[\s,.;:!?–-]+$/, "")}…`;
}
