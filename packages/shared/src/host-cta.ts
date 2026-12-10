// --- "Host your own plan" prompt ----------------------------------------------
//
// Guests who RSVP to a friend's plan are invited to make their own. The prompt is
// never shown to the people running the event, and a dismissal is remembered on
// the device for 30 days. Web and mobile share these rules.

export const HOST_CTA_DISMISS_MS = 30 * 24 * 60 * 60 * 1000;
export const HOST_CTA_STORAGE_KEY = "festita_host_cta_dismissed_at";

export type HostCtaSource = "rsvp_confirmation" | "event_footer";

export interface HostCtaEventLike {
  canManage: boolean;
  host: { id: string };
  cohosts: Array<{ id: string }>;
}

/** True for the host, any co-host, and anyone else allowed to manage the event. */
export function isEventHostOrCohost(
  event: HostCtaEventLike,
  viewerId: string | null | undefined,
): boolean {
  if (event.canManage) return true;
  if (!viewerId) return false;
  return event.host.id === viewerId || event.cohosts.some((c) => c.id === viewerId);
}

/** A dismissal counts for 30 days; timestamps in the future are ignored. */
export function isHostCtaDismissed(
  dismissedAt: number | null | undefined,
  now: number = Date.now(),
): boolean {
  if (typeof dismissedAt !== "number" || !Number.isFinite(dismissedAt)) return false;
  if (dismissedAt > now) return false;
  return now - dismissedAt < HOST_CTA_DISMISS_MS;
}

/** Parses a stored dismissal timestamp; anything unreadable counts as no dismissal. */
export function parseHostCtaDismissedAt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export interface HostCtaVisibilityInput {
  event: HostCtaEventLike;
  viewerId: string | null | undefined;
  /** The viewer saved an RSVP on this page (this visit). */
  justRsvped: boolean;
  dismissedAt: number | null | undefined;
  now?: number;
}

export function getHostCtaVisibility(input: HostCtaVisibilityInput): {
  rsvpConfirmation: boolean;
  footer: boolean;
} {
  const hidden =
    isEventHostOrCohost(input.event, input.viewerId) ||
    isHostCtaDismissed(input.dismissedAt, input.now ?? Date.now());
  if (hidden) return { rsvpConfirmation: false, footer: false };
  return { rsvpConfirmation: input.justRsvped, footer: !input.justRsvped };
}
