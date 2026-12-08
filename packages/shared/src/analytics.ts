import { z } from "zod";

// --- Product analytics: the launch funnel ------------------------------------
//
// First-party and cookieless. Clients send only an event name, a few bounded
// properties and the page path; never names, emails, free text or ids that
// identify a person. The server derives the platform and an anonymous,
// daily-rotating visitor hash itself.

export const ANALYTICS_EVENTS = [
  /** A page or screen was shown. `path` is required. */
  "page_view",
  /** Landing page call to action. props: source */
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
  /** Added to a calendar. props: channel ("google" | "ics" | "webcal" | "native") */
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
