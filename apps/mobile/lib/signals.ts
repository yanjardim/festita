import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import type {
  DiscoverySurface,
  EventCardDto,
  EventCategory,
  SignalPlatform,
  SignalType,
  TrackSignalInput,
} from "@festita/shared";
import { mobileApi } from "./auth";

const MOBILE_ANON_KEY = "festita_mobile_anon_id";
let cachedAnonId: string | null = null;
const seenImpressions = new Set<string>();

function resolvePlatform(): SignalPlatform {
  return Platform.OS === "ios" ? "ios" : "android";
}

export async function getMobileAnonId(): Promise<string> {
  if (cachedAnonId) return cachedAnonId;
  try {
    const stored = await SecureStore.getItemAsync(MOBILE_ANON_KEY);
    if (stored && stored.length >= 6) {
      cachedAnonId = stored;
      return stored;
    }
  } catch {
    // Fallback to in-memory generated ID if SecureStore unavailable
  }
  const generated = `mob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  cachedAnonId = generated;
  void SecureStore.setItemAsync(MOBILE_ANON_KEY, generated).catch(() => {});
  return generated;
}

export function trackMobileSignal(
  input: Omit<TrackSignalInput, "platform" | "anonId">,
): void {
  const platform = resolvePlatform();
  void getMobileAnonId()
    .then((anonId) => mobileApi.trackSignals([{ ...input, platform, anonId }], anonId))
    .catch(() => {
      // Telemetry is strictly best-effort
    });
}

export function trackMobileImpressions(
  events: EventCardDto[],
  surface: DiscoverySurface,
): void {
  if (events.length === 0) return;
  const platform = resolvePlatform();

  void getMobileAnonId()
    .then((anonId) => {
      const batch: TrackSignalInput[] = [];
      for (const evt of events) {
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
          platform,
          anonId,
        });
      }
      if (batch.length === 0) return;
      return mobileApi.trackSignals(batch, anonId);
    })
    .catch(() => {});
}

export function trackMobileEventClick(
  event: EventCardDto,
  surface: DiscoverySurface,
): void {
  trackMobileSignal({
    signalType: "click",
    eventId: event.id,
    campaignId: event.promotion?.campaignId,
    category: event.category,
    neighborhood: event.neighborhood,
    surface,
  });
}

export function trackMobileCategoryFilter(
  category: EventCategory,
  surface: DiscoverySurface,
): void {
  trackMobileSignal({
    signalType: "category_filter",
    category,
    surface,
  });
}

export function trackMobileEventSignal(
  signalType: SignalType,
  event: { id: string; category: EventCategory; neighborhood: string },
  surface: DiscoverySurface,
  campaignId?: string,
): void {
  trackMobileSignal({
    signalType,
    eventId: event.id,
    campaignId,
    category: event.category,
    neighborhood: event.neighborhood,
    surface,
  });
}
