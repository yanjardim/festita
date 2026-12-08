import { z } from "zod";
import { isEventHostOrCohost, type HostCtaEventLike } from "./host-cta";

// --- Product analytics: the launch funnel ------------------------------------
//
// First-party and cookieless. Clients send only an event name, a few bounded
// properties and the page path; never names, emails, free text or ids that
// identify a person. The server derives the platform and an anonymous,
// daily-rotating visitor hash itself.

export const ANALYTICS_EVENTS = [
  /** A page or screen was shown. `path` is required. */
  "page_view",
  /** Landing page call to action. props: source, channel (which CTA: "signup" | "explore" | "host") */
  "landing_cta_clicked",
  /** An account was created. props: method ("email") */
  "sign_up_completed",
  /** The create-event form was opened. props: source */
  "event_create_started",
  /** An event was published. props: category, ticketing ("free" | "paid"), community (boolean) */
  "event_created",
  /** Someone shared an event link. props: channel ("whatsapp" | "copy" | "native" | "qr" | "calendar") */
  "event_shared",
  /** An event page was opened. props: isHost (boolean), isGuest (boolean: not signed in) */
  "event_viewed",
  /** An RSVP was saved. props: status ("going" | "maybe" | "cant_go"), isGuest (boolean) */
  "rsvp_submitted",
  /** The "host your own plan" prompt was shown. props: source */
  "host_cta_viewed",
  /** The "host your own plan" prompt was used. props: source */
  "host_cta_clicked",
  /** Added to a calendar. props: channel ("google" | "ics" | "outlook" | "webcal" | "native") */
  "calendar_added",
  /** A community was created. */
  "community_created",
  /** Someone joined a community. */
  "community_joined",
  /** A paid ticket was confirmed. props: method ("card" | "pix") */
  "ticket_purchased",
  /** The support or contact page was used. props: channel ("email" | "report" | "faq") */
  "support_contact_clicked",
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

/** Where a prompt or button was shown, for `source` props. */
export const ANALYTICS_SOURCES = [
  "landing_hero",
  "landing_footer",
  "header",
  "bottom_nav",
  "rsvp_confirmation",
  "event_footer",
  "event_page",
  "email",
  "empty_state",
  "profile",
  "other",
] as const;
export type AnalyticsSource = (typeof ANALYTICS_SOURCES)[number];

/** Reads a `source` from untrusted input (a query string); anything unknown is dropped. */
export function parseAnalyticsSource(raw: unknown): AnalyticsSource | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  return (ANALYTICS_SOURCES as readonly string[]).includes(value) ? (value as AnalyticsSource) : undefined;
}

/** `channel` values for `event_shared`. */
export const EVENT_SHARE_CHANNELS = ["whatsapp", "copy", "native", "qr", "calendar"] as const;
export type EventShareChannel = (typeof EVENT_SHARE_CHANNELS)[number];

/** `channel` values for `calendar_added`. */
export const CALENDAR_ADD_CHANNELS = ["google", "ics", "outlook", "webcal", "native"] as const;
export type CalendarAddChannel = (typeof CALENDAR_ADD_CHANNELS)[number];

/** Props for `event_viewed`: is the viewer running the event, and are they signed out. */
export function buildEventViewedProps(
  event: HostCtaEventLike,
  viewerId: string | null | undefined,
): { isHost: boolean; isGuest: boolean } {
  return { isHost: isEventHostOrCohost(event, viewerId), isGuest: !viewerId };
}

const propValue = z.union([z.string().trim().max(40), z.number().finite(), z.boolean()]);

/** Bounded, non-identifying properties. Unknown keys are rejected. */
export const analyticsPropsSchema = z
  .object({
    source: z.enum(ANALYTICS_SOURCES).optional(),
    channel: z.string().trim().max(20).optional(),
    status: z.string().trim().max(20).optional(),
    category: z.string().trim().max(40).optional(),
    ticketing: z.enum(["free", "paid"]).optional(),
    method: z.string().trim().max(20).optional(),
    community: z.boolean().optional(),
    isGuest: z.boolean().optional(),
    isHost: z.boolean().optional(),
  })
  .strict();
export type AnalyticsProps = z.infer<typeof analyticsPropsSchema>;
export const analyticsPropValueSchema = propValue;

export const analyticsEventSchema = z.object({
  name: z.enum(ANALYTICS_EVENTS),
  /** Route path only, without query string or hash (e.g. "/e/:slug" or "/e/abc123"). */
  path: z.string().trim().max(200).optional(),
  props: analyticsPropsSchema.optional(),
});
export type AnalyticsEventInput = z.infer<typeof analyticsEventSchema>;

/** Clients batch events; the server accepts up to 20 per request. */
export const analyticsBatchSchema = z.object({
  events: z.array(analyticsEventSchema).min(1).max(20),
});
export type AnalyticsBatchInput = z.infer<typeof analyticsBatchSchema>;

// --- Who records each event -------------------------------------------------
//
// Every event has exactly one owner, so nothing is counted twice:
// - "server": the API records it where the state change happens (more reliable than a
//   client that may be offline, blocked or closed mid-request). The ingest endpoint
//   drops these names if a client sends them.
// - "client": only the web or mobile app can see it (views, clicks, shares).

export type AnalyticsEventOwner = "server" | "client";

export const ANALYTICS_EVENT_OWNER = {
  page_view: "client",
  landing_cta_clicked: "client",
  sign_up_completed: "server",
  event_create_started: "client",
  event_created: "server",
  event_shared: "client",
  event_viewed: "client",
  rsvp_submitted: "server",
  host_cta_viewed: "client",
  host_cta_clicked: "client",
  calendar_added: "client",
  community_created: "server",
  community_joined: "server",
  ticket_purchased: "server",
  support_contact_clicked: "client",
} as const satisfies Record<AnalyticsEventName, AnalyticsEventOwner>;

export type ServerAnalyticsEventName = {
  [K in AnalyticsEventName]: (typeof ANALYTICS_EVENT_OWNER)[K] extends "server" ? K : never;
}[AnalyticsEventName];
export type ClientAnalyticsEventName = Exclude<AnalyticsEventName, ServerAnalyticsEventName>;

export function isClientAnalyticsEvent(name: AnalyticsEventName): boolean {
  return ANALYTICS_EVENT_OWNER[name] === "client";
}

/** Sent by clients in the `X-Festita-Platform` header; the API defaults to "web". */
export const ANALYTICS_PLATFORMS = ["web", "ios", "android"] as const;
export type AnalyticsPlatform = (typeof ANALYTICS_PLATFORMS)[number];
export const ANALYTICS_PLATFORM_HEADER = "X-Festita-Platform";

const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const URL_LIKE = /https?:\/\/|www\./i;

/**
 * Props are bounded by {@link analyticsPropsSchema}; this also catches values that still look
 * like personal data (emails, phone numbers, CPFs, URLs). Returns the offending key, or null.
 * The API rejects a batch containing one, so clients drop such events before sending.
 */
export function findPiiShapedAnalyticsProp(props: AnalyticsProps | undefined): string | null {
  if (!props) return null;
  for (const [key, value] of Object.entries(props)) {
    if (typeof value !== "string") continue;
    if (EMAIL_LIKE.test(value) || URL_LIKE.test(value) || value.replace(/\D/g, "").length >= 8) return key;
  }
  return null;
}
