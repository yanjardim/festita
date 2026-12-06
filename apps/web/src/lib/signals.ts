import type {
  DiscoverySurface,
  EventCardDto,
  EventCategory,
  SignalType,
  TrackSignalInput,
} from "@festita/shared";
import { getApiClient } from "./api";

const ANON_ID_KEY = "festita_anon_id";
const seenImpressions = new Set<string>();

export function getWebAnonId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    let existing = window.localStorage.getItem(ANON_ID_KEY);
    if (!existing || existing.length < 6) {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replace(/-/g, "")
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
      existing = `web_${rand}`;
      window.localStorage.setItem(ANON_ID_KEY, existing);
    }
    return existing;
  } catch {
    return null;
  }
}

export function trackWebSignal(
  input: Omit<TrackSignalInput, "platform" | "anonId">,
): void {
  if (typeof window === "undefined") return;
  const anonId = getWebAnonId() ?? undefined;
  void getApiClient()
    .trackSignals([{ ...input, platform: "web", anonId }], anonId)
    .catch(() => {
      // Telemetry is strictly best-effort and never blocks UX
    });
}

export function trackWebImpressions(
  events: EventCardDto[],
  surface: DiscoverySurface,
): void {
  if (typeof window === "undefined" || events.length === 0) return;
  const anonId = getWebAnonId() ?? undefined;
  const batch: TrackSignalInput[] = [];

  for (const evt of events) {
    // Always track promoted impressions + top 8 organic impressions once per session/surface
    const isPromoted = Boolean(evt.promotion?.campaignId);
    if (!isPromoted && batch.length >= 8) continue;
    const key = `${surface}:${evt.id}:${evt.promotion?.campaignId ?? "org"}`;
    if (seenImpressions.has(key)) continue;
    seenImpressions.add(key);

    batch.push({
      signalType: "impression",
      eventId: evt.id,
      campaignId: evt.promotion?.campaignId,
      category: evt.category,
      neighborhood: evt.neighborhood,
      surface,
      platform: "web",
      anonId,
    });
  }

  if (batch.length === 0) return;
  void getApiClient()
    .trackSignals(batch, anonId)
    .catch(() => {});
}

export function trackWebEventClick(
  event: EventCardDto,
  surface: DiscoverySurface,
): void {
  trackWebSignal({
    signalType: "click",
    eventId: event.id,
    campaignId: event.promotion?.campaignId,
    category: event.category,
    neighborhood: event.neighborhood,
    surface,
  });
}

export function trackWebCategoryFilter(
  category: EventCategory,
  surface: DiscoverySurface,
): void {
  trackWebSignal({
    signalType: "category_filter",
    category,
    surface,
  });
}

export function trackWebEventSignal(
  signalType: SignalType,
  event: { id: string; category: EventCategory; neighborhood: string },
  surface: DiscoverySurface,
  campaignId?: string,
): void {
  trackWebSignal({
    signalType,
    eventId: event.id,
    campaignId,
    category: event.category,
    neighborhood: event.neighborhood,
    surface,
  });
}
