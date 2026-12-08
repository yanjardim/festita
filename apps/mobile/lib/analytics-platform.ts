import type { AnalyticsPlatform } from "@festita/shared";

/**
 * The `X-Festita-Platform` value for a React Native Platform.OS: "ios" and "android" are sent
 * as is; anything else (Expo web) is left to the API default ("web").
 */
export function analyticsPlatformFromOs(os: string): AnalyticsPlatform | undefined {
  return os === "ios" || os === "android" ? os : undefined;
}
