import {
  ANALYTICS_EVENT_OWNER,
  analyticsEventSchema,
  findPiiShapedAnalyticsProp,
  type AnalyticsEventInput,
  type AnalyticsEventName,
  type AnalyticsProps,
} from "@festita/shared";

/** The API accepts up to 20 events per request. */
export const ANALYTICS_MAX_BATCH = 20;

export interface AnalyticsQueueOptions {
  /**
   * Delivers one batch (≤ 20 events). `final` is true when the page or app is going away,
   * so the sender should use a transport that survives that (sendBeacon / keepalive).
   * Fire-and-forget: errors are swallowed.
   */
  send: (events: AnalyticsEventInput[], options: { final: boolean }) => void | Promise<void>;
  /** Checked on every call; false (Do Not Track, Global Privacy Control) sends nothing. */
  isEnabled?: () => boolean;
  /** How long events wait before a flush. Default 5s. */
  flushIntervalMs?: number;
  /** Oldest events are dropped past this. Default 100. */
  maxQueue?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/**
 * Client-side batching for product analytics, shared by web and mobile. Only client-owned
 * events are queued (the API records server-owned ones itself), and events the API would
 * reject are dropped here so one bad event can't sink a whole batch.
 */
export class AnalyticsQueue {
  private queue: AnalyticsEventInput[] = [];
  private timer: unknown = null;
  private readonly options: Required<Omit<AnalyticsQueueOptions, "isEnabled">> & {
    isEnabled: () => boolean;
  };

  constructor(options: AnalyticsQueueOptions) {
    this.options = {
      send: options.send,
      isEnabled: options.isEnabled ?? (() => true),
      flushIntervalMs: options.flushIntervalMs ?? 5000,
      maxQueue: options.maxQueue ?? 100,
      setTimer: options.setTimer ?? ((fn, ms) => setTimeout(fn, ms)),
      clearTimer: options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)),
    };
  }

  get pending(): number {
    return this.queue.length;
  }

  track(name: AnalyticsEventName, props?: AnalyticsProps, path?: string | null): void {
    try {
      if (!this.options.isEnabled()) return;
      if (ANALYTICS_EVENT_OWNER[name] !== "client") return;
      const cleanPath = path ? path.split(/[?#]/, 1)[0] : undefined;
      const event: AnalyticsEventInput = { name, ...(cleanPath ? { path: cleanPath } : {}) };
      if (props && Object.keys(props).length > 0) event.props = props;

      const parsed = analyticsEventSchema.safeParse(event);
      if (!parsed.success || findPiiShapedAnalyticsProp(parsed.data.props) !== null) {
        console.warn(`[analytics] dropped invalid "${name}" event`);
        return;
      }
      this.queue.push(parsed.data);
      if (this.queue.length > this.options.maxQueue) {
        this.queue.splice(0, this.queue.length - this.options.maxQueue);
      }
      if (this.timer === null) {
        this.timer = this.options.setTimer(() => {
          this.timer = null;
          this.flush({ final: false });
        }, this.options.flushIntervalMs);
      }
    } catch {
      // Analytics never breaks the app.
    }
  }

  /** Sends everything queued now, in batches of at most 20. */
  flush(options: { final: boolean } = { final: false }): void {
    if (this.timer !== null) {
      this.options.clearTimer(this.timer);
      this.timer = null;
    }
    const events = this.queue;
    this.queue = [];
    if (events.length === 0 || !this.options.isEnabled()) return;
    for (let i = 0; i < events.length; i += ANALYTICS_MAX_BATCH) {
      try {
        const result = this.options.send(events.slice(i, i + ANALYTICS_MAX_BATCH), options);
        if (result && typeof (result as Promise<void>).catch === "function") {
          (result as Promise<void>).catch(() => {});
        }
      } catch {
        // Best effort: a failed batch is dropped, not retried.
      }
    }
  }
}
