import type { AnalyticsEventName, AnalyticsProps } from "@festita/shared";

/**
 * Records a product analytics event (see ANALYTICS_EVENTS in @festita/shared).
 * Fire-and-forget: never throws and never blocks the UI. Send no personal data.
 *
 * Placeholder until the analytics pipeline lands; call sites can use it already.
 */
export function track(_name: AnalyticsEventName, _props?: AnalyticsProps): void {
  // Implemented by the analytics pipeline.
}
