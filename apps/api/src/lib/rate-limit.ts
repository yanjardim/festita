import type { Context, MiddlewareHandler } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";

/**
 * Dependency-free, in-memory fixed-window rate limiting.
 *
 * State lives in one process, which matches the single API container we deploy. If the API
 * is ever scaled horizontally, swap {@link MemoryRateLimitStore} for a shared store.
 */

/** Header the API sets (overwriting any client value) so Better Auth sees the trusted client IP. */
export const CLIENT_IP_HEADER = "x-festita-client-ip";

export interface RateLimitRule {
  max: number;
  windowMs: number;
}

export const RATE_LIMIT_NAMES = ["global", "auth", "uploads", "content", "geo", "signals", "og", "analytics"] as const;
export type RateLimitName = (typeof RATE_LIMIT_NAMES)[number];
export type RateLimitRules = Record<RateLimitName, RateLimitRule>;

export const DEFAULT_RATE_LIMITS: RateLimitRules = {
  /** Every /api/* request; generous so normal browsing never trips it. */
  global: { max: 600, windowMs: 60_000 },
  /** Sign-in, sign-up and password-reset attempts, per IP. */
  auth: { max: 10, windowMs: 60_000 },
  /** Image uploads (resized with sharp, so CPU-heavy). */
  uploads: { max: 30, windowMs: 10 * 60_000 },
  /** Chat messages, community posts/replies, broadcasts, invites and friend requests. */
  content: { max: 30, windowMs: 60_000 },
  /** Geocoding proxy (as-you-type, debounced on the clients). */
  geo: { max: 120, windowMs: 60_000 },
  /** Recommendation signal batches. */
  signals: { max: 120, windowMs: 60_000 },
  /**
   * Link-preview images (rendered on a cache miss, so CPU-bound). Fetched by link-preview
   * crawlers and by phones building WhatsApp previews, and normally absorbed by the CDN, so
   * generous per IP; it only has to stop one client from forcing renders in a loop.
   */
  og: { max: 120, windowMs: 60_000 },
  /** Product analytics batches (clients flush every few seconds and on page hide). */
  analytics: { max: 60, windowMs: 60_000 },
};

interface WindowEntry {
  count: number;
  resetAt: number;
}

export class MemoryRateLimitStore {
  private readonly entries = new Map<string, WindowEntry>();
  private readonly now: () => number;
  private readonly maxKeys: number;
  private readonly timer: ReturnType<typeof setInterval> | null;

  constructor(options: { now?: () => number; cleanupIntervalMs?: number; maxKeys?: number } = {}) {
    this.now = options.now ?? Date.now;
    this.maxKeys = options.maxKeys ?? 100_000;
    const interval = options.cleanupIntervalMs ?? 60_000;
    this.timer = interval > 0 ? setInterval(() => this.cleanup(), interval) : null;
    this.timer?.unref?.();
  }

  get size(): number {
    return this.entries.size;
  }

  hit(key: string, windowMs: number): WindowEntry {
    const now = this.now();
    let entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      if (entry) this.entries.delete(key);
      if (this.entries.size >= this.maxKeys) this.evict();
      entry = { count: 0, resetAt: now + windowMs };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    return { ...entry };
  }

  cleanup(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) this.entries.delete(key);
    }
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.entries.clear();
  }

  /** Make room under memory pressure: expired keys first, then the oldest windows. */
  private evict(): void {
    this.cleanup();
    const excess = this.entries.size - this.maxKeys + 1;
    if (excess <= 0) return;
    let removed = 0;
    for (const key of this.entries.keys()) {
      this.entries.delete(key);
      if (++removed >= excess) break;
    }
  }
}

/** `TRUST_PROXY`: "true" trusts one proxy hop (Traefik), a number trusts that many hops. */
export function parseTrustProxy(value: string | undefined): number {
  const raw = value?.trim().toLowerCase();
  if (!raw || raw === "false") return 0;
  if (raw === "true") return 1;
  const hops = Number(raw);
  return Number.isInteger(hops) && hops > 0 ? hops : 0;
}

function socketAddress(c: Context): string | null {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

/**
 * The client's IP. `X-Forwarded-For` is only consulted when proxies are trusted, and then
 * read from the right: each trusted proxy appends the address it saw, so anything further
 * left was supplied by the client and can be spoofed.
 */
export function getClientIp(c: Context, trustProxyHops: number): string {
  if (trustProxyHops > 0) {
    const forwarded = (c.req.header("x-forwarded-for") ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (forwarded.length > 0) {
      return forwarded[Math.max(0, forwarded.length - trustProxyHops)]!;
    }
  }
  return socketAddress(c) ?? "unknown";
}

export interface RateLimitPolicy {
  name: string;
  rule: RateLimitRule;
  /** HTTP methods this policy applies to; all methods when omitted. */
  methods?: readonly string[];
  match: (path: string) => boolean;
  /** "user" (default) keys signed-in requests by user id and falls back to IP. */
  keyBy?: "ip" | "user";
}

export interface RateLimiterOptions {
  policies: readonly RateLimitPolicy[];
  store: MemoryRateLimitStore;
  trustProxyHops: number;
  resolveUserId?: (c: Context) => Promise<string | null>;
}

export function createRateLimiter(options: RateLimiterOptions): MiddlewareHandler {
  const { policies, store, trustProxyHops, resolveUserId } = options;

  return async (c, next) => {
    const method = c.req.method;
    const path = c.req.path;
    const applicable = policies.filter((p) => (!p.methods || p.methods.includes(method)) && p.match(path));
    if (applicable.length === 0) return next();

    const ip = getClientIp(c, trustProxyHops);
    let userId: string | null | undefined;
    let retryAfterMs = 0;

    for (const policy of applicable) {
      let subject = `ip:${ip}`;
      if ((policy.keyBy ?? "user") === "user" && resolveUserId) {
        if (userId === undefined) userId = await resolveUserId(c).catch(() => null);
        if (userId) subject = `user:${userId}`;
      }
      const { count, resetAt } = store.hit(`${policy.name}|${subject}`, policy.rule.windowMs);
      if (count > policy.rule.max) {
        retryAfterMs = Math.max(retryAfterMs, resetAt - Date.now());
      }
    }

    if (retryAfterMs > 0) {
      const retryAfter = Math.max(1, Math.ceil(retryAfterMs / 1000));
      c.header("Retry-After", String(retryAfter));
      return c.json(
        { error: `Too many requests. Try again in ${retryAfter} seconds.`, retryAfter },
        429,
      );
    }
    return next();
  };
}

/** Parse `RATE_LIMIT_<NAME>=<max>/<windowSeconds>` from the environment, then apply overrides. */
export function resolveRateLimitRules(
  env: Record<string, string | undefined>,
  overrides: Partial<RateLimitRules> = {},
): RateLimitRules {
  const rules = { ...DEFAULT_RATE_LIMITS };
  for (const name of RATE_LIMIT_NAMES) {
    const raw = env[`RATE_LIMIT_${name.toUpperCase()}`]?.trim();
    const match = raw?.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (match) {
      const max = Number(match[1]);
      const windowSeconds = Number(match[2]);
      if (max > 0 && windowSeconds > 0) rules[name] = { max, windowMs: windowSeconds * 1000 };
    }
    const override = overrides[name];
    if (override) rules[name] = override;
  }
  return rules;
}

const AUTH_ABUSE_PATH =
  /^\/api\/auth\/(sign-in|sign-up|forget-password|request-password-reset|reset-password|send-verification-email|change-password)(\/|$)/;
const CONTENT_PATH = new RegExp(
  [
    "^/api/v1/events/[^/]+/(messages|broadcasts|invites)/?$",
    "^/api/v1/communities/[^/]+/(posts|invites)/?$",
    "^/api/v1/communities/[^/]+/posts/[^/]+/replies/?$",
    "^/api/v1/friends/request/?$",
    "^/api/v1/reports/?$",
    "^/api/v1/blocks/[^/]+/?$",
  ].join("|"),
);

/** Which Festita routes each limit covers. */
export function festitaRateLimitPolicies(rules: RateLimitRules): RateLimitPolicy[] {
  return [
    // Better Auth routes resolve their own sessions; keying them by IP avoids an extra lookup.
    { name: "global", rule: rules.global, match: (path) => path.startsWith("/api/auth/"), keyBy: "ip" },
    {
      name: "global",
      rule: rules.global,
      // Payment provider webhooks arrive in bursts from the provider's IPs and must not be dropped.
      match: (path) =>
        path.startsWith("/api/") && !path.startsWith("/api/auth/") && !path.startsWith("/api/v1/payments/webhooks/"),
    },
    { name: "auth", rule: rules.auth, methods: ["POST"], match: (path) => AUTH_ABUSE_PATH.test(path), keyBy: "ip" },
    // Account deletion asks for the password again, so cap guesses per account like sign-in.
    { name: "auth", rule: rules.auth, methods: ["DELETE"], match: (path) => path === "/api/v1/me" },
    { name: "uploads", rule: rules.uploads, methods: ["POST"], match: (path) => path.startsWith("/api/v1/uploads/") },
    { name: "content", rule: rules.content, methods: ["POST"], match: (path) => CONTENT_PATH.test(path) },
    // Geocoding never needs the session, so key it by IP instead of paying for a lookup per keystroke.
    { name: "geo", rule: rules.geo, methods: ["GET"], match: (path) => path.startsWith("/api/v1/geo/"), keyBy: "ip" },
    { name: "signals", rule: rules.signals, methods: ["POST"], match: (path) => path === "/api/v1/signals" },
    // Crawlers never send a session, so key by IP and skip the session lookup.
    { name: "og", rule: rules.og, methods: ["GET"], match: (path) => path.startsWith("/api/v1/og/"), keyBy: "ip" },
    // Anonymous and cheap to send, so keyed by IP: a session must not buy a bigger budget.
    {
      name: "analytics",
      rule: rules.analytics,
      methods: ["POST"],
      match: (path) => path === "/api/v1/analytics/events",
      keyBy: "ip",
    },
  ];
}
