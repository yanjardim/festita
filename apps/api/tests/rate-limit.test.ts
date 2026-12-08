import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_RATE_LIMITS,
  MemoryRateLimitStore,
  createRateLimiter,
  festitaRateLimitPolicies,
  getClientIp,
  parseTrustProxy,
  resolveRateLimitRules,
  type RateLimitPolicy,
} from "../src/lib/rate-limit.js";

function socketEnv(address: string) {
  return { incoming: { socket: { remoteAddress: address, remotePort: 5555, remoteFamily: "IPv4" } } };
}

describe("MemoryRateLimitStore", () => {
  let now = 1_000_000;
  const clock = () => now;
  const stores: MemoryRateLimitStore[] = [];
  function makeStore(opts: { maxKeys?: number } = {}) {
    const store = new MemoryRateLimitStore({ now: clock, cleanupIntervalMs: 0, ...opts });
    stores.push(store);
    return store;
  }
  afterEach(() => {
    for (const s of stores.splice(0)) s.dispose();
    now = 1_000_000;
  });

  it("counts hits inside a window and resets afterwards", () => {
    const store = makeStore();
    expect(store.hit("k", 1000).count).toBe(1);
    expect(store.hit("k", 1000).count).toBe(2);
    expect(store.hit("k", 1000).resetAt).toBe(1_001_000);
    now += 1000;
    expect(store.hit("k", 1000).count).toBe(1);
  });

  it("keeps keys independent", () => {
    const store = makeStore();
    store.hit("a", 1000);
    store.hit("a", 1000);
    expect(store.hit("b", 1000).count).toBe(1);
  });

  it("drops expired keys on cleanup", () => {
    const store = makeStore();
    store.hit("old", 1000);
    now += 500;
    store.hit("fresh", 1000);
    now += 600;
    store.cleanup();
    expect(store.size).toBe(1);
  });

  it("never holds more than maxKeys entries", () => {
    const store = makeStore({ maxKeys: 3 });
    for (let i = 0; i < 10; i++) store.hit(`k${i}`, 60_000);
    expect(store.size).toBeLessThanOrEqual(3);
  });
});

describe("parseTrustProxy", () => {
  it.each([
    [undefined, 0],
    ["", 0],
    ["false", 0],
    ["true", 1],
    ["2", 2],
    ["nonsense", 0],
    ["-1", 0],
  ])("parses %s as %d hops", (value, hops) => {
    expect(parseTrustProxy(value)).toBe(hops);
  });
});

describe("getClientIp", () => {
  function ipApp(hops: number) {
    const app = new Hono();
    app.get("/", (c) => c.text(getClientIp(c, hops)));
    return app;
  }

  it("ignores X-Forwarded-For unless a proxy is trusted", async () => {
    const res = await ipApp(0).request("/", { headers: { "X-Forwarded-For": "6.6.6.6" } }, socketEnv("10.0.0.5"));
    expect(await res.text()).toBe("10.0.0.5");
  });

  it("takes the address appended by the trusted proxy, not a spoofed one", async () => {
    const res = await ipApp(1).request(
      "/",
      { headers: { "X-Forwarded-For": "6.6.6.6, 203.0.113.9" } },
      socketEnv("10.0.0.2"),
    );
    expect(await res.text()).toBe("203.0.113.9");
  });

  it("walks back one entry per trusted hop", async () => {
    const res = await ipApp(2).request(
      "/",
      { headers: { "X-Forwarded-For": "6.6.6.6, 203.0.113.9, 10.0.0.3" } },
      socketEnv("10.0.0.2"),
    );
    expect(await res.text()).toBe("203.0.113.9");
  });

  it("falls back to the socket address when the proxy sent no header", async () => {
    const res = await ipApp(1).request("/", {}, socketEnv("10.0.0.5"));
    expect(await res.text()).toBe("10.0.0.5");
  });

  it("reports unknown when there is no connection info", async () => {
    const res = await ipApp(0).request("/");
    expect(await res.text()).toBe("unknown");
  });
});

describe("createRateLimiter", () => {
  const stores: MemoryRateLimitStore[] = [];
  afterEach(() => {
    for (const s of stores.splice(0)) s.dispose();
  });

  function limitedApp(policies: RateLimitPolicy[], resolveUserId?: (c: unknown) => Promise<string | null>) {
    const store = new MemoryRateLimitStore({ cleanupIntervalMs: 0 });
    stores.push(store);
    const app = new Hono();
    app.use("*", createRateLimiter({ policies, store, trustProxyHops: 0, resolveUserId }));
    app.all("*", (c) => c.json({ ok: true }));
    return app;
  }

  const loginPolicy: RateLimitPolicy = {
    name: "auth",
    rule: { max: 2, windowMs: 60_000 },
    methods: ["POST"],
    match: (path) => path.startsWith("/login"),
  };

  it("answers 429 with JSON and Retry-After once the limit is exceeded", async () => {
    const app = limitedApp([loginPolicy]);
    const hit = () => app.request("/login", { method: "POST" }, socketEnv("1.1.1.1"));
    expect((await hit()).status).toBe(200);
    expect((await hit()).status).toBe(200);
    const blocked = await hit();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(Number(blocked.headers.get("Retry-After"))).toBeLessThanOrEqual(60);
    expect(await blocked.json()).toMatchObject({ error: expect.stringMatching(/too many/i), retryAfter: expect.any(Number) });
  });

  it("limits each client IP separately", async () => {
    const app = limitedApp([loginPolicy]);
    for (let i = 0; i < 2; i++) await app.request("/login", { method: "POST" }, socketEnv("1.1.1.1"));
    expect((await app.request("/login", { method: "POST" }, socketEnv("1.1.1.1"))).status).toBe(429);
    expect((await app.request("/login", { method: "POST" }, socketEnv("2.2.2.2"))).status).toBe(200);
  });

  it("only applies to matching paths and methods", async () => {
    const app = limitedApp([loginPolicy]);
    for (let i = 0; i < 5; i++) {
      expect((await app.request("/login", { method: "GET" }, socketEnv("1.1.1.1"))).status).toBe(200);
      expect((await app.request("/other", { method: "POST" }, socketEnv("1.1.1.1"))).status).toBe(200);
    }
  });

  it("keys signed-in requests by user id rather than IP", async () => {
    const app = limitedApp([{ ...loginPolicy, name: "content" }], async (c) => {
      const auth = (c as { req: { header(n: string): string | undefined } }).req.header("authorization");
      return auth ? auth.replace("Bearer ", "") : null;
    });
    const asUser = (user: string, ip: string) =>
      app.request("/login", { method: "POST", headers: { Authorization: `Bearer ${user}` } }, socketEnv(ip));
    expect((await asUser("alice", "1.1.1.1")).status).toBe(200);
    expect((await asUser("alice", "2.2.2.2")).status).toBe(200);
    expect((await asUser("alice", "3.3.3.3")).status).toBe(429);
    // Bob shares Alice's IP (e.g. carrier NAT) but has his own budget.
    expect((await asUser("bob", "1.1.1.1")).status).toBe(200);
  });

  it("keeps IP keying for policies that ask for it", async () => {
    const app = limitedApp([{ ...loginPolicy, keyBy: "ip" }], async () => "someone");
    for (let i = 0; i < 2; i++) await app.request("/login", { method: "POST" }, socketEnv("1.1.1.1"));
    expect((await app.request("/login", { method: "POST" }, socketEnv("1.1.1.1"))).status).toBe(429);
  });
});

describe("resolveRateLimitRules", () => {
  it("uses the defaults when nothing is configured", () => {
    expect(resolveRateLimitRules({})).toEqual(DEFAULT_RATE_LIMITS);
  });

  it("reads RATE_LIMIT_<NAME>=max/windowSeconds from the environment", () => {
    const rules = resolveRateLimitRules({ RATE_LIMIT_AUTH: "5/120", RATE_LIMIT_GLOBAL: "1000/60" });
    expect(rules.auth).toEqual({ max: 5, windowMs: 120_000 });
    expect(rules.global).toEqual({ max: 1000, windowMs: 60_000 });
  });

  it("ignores malformed values", () => {
    expect(resolveRateLimitRules({ RATE_LIMIT_AUTH: "lots" }).auth).toEqual(DEFAULT_RATE_LIMITS.auth);
  });

  it("lets explicit overrides win over the environment", () => {
    const rules = resolveRateLimitRules({ RATE_LIMIT_AUTH: "5/120" }, { auth: { max: 1, windowMs: 1000 } });
    expect(rules.auth).toEqual({ max: 1, windowMs: 1000 });
  });
});

describe("festitaRateLimitPolicies", () => {
  const policies = festitaRateLimitPolicies(DEFAULT_RATE_LIMITS);
  function matching(method: string, path: string) {
    return policies
      .filter((p) => (!p.methods || p.methods.includes(method)) && p.match(path))
      .map((p) => p.name)
      .sort();
  }

  it.each([
    ["POST", "/api/auth/sign-in/email", ["auth", "global"]],
    ["POST", "/api/auth/sign-up/email", ["auth", "global"]],
    ["POST", "/api/auth/request-password-reset", ["auth", "global"]],
    ["POST", "/api/auth/forget-password", ["auth", "global"]],
    ["POST", "/api/auth/reset-password", ["auth", "global"]],
    ["GET", "/api/auth/get-session", ["global"]],
    ["POST", "/api/auth/send-verification-email", ["auth", "global"]],
    ["DELETE", "/api/v1/me", ["auth", "global"]],
    ["GET", "/api/v1/me", ["global"]],
    ["POST", "/api/v1/uploads/avatar", ["global", "uploads"]],
    ["POST", "/api/v1/events/my-party/messages", ["content", "global"]],
    ["POST", "/api/v1/communities/runners/posts", ["content", "global"]],
    ["POST", "/api/v1/communities/runners/posts/p1/replies", ["content", "global"]],
    ["POST", "/api/v1/friends/request", ["content", "global"]],
    ["POST", "/api/v1/reports", ["content", "global"]],
    ["POST", "/api/v1/blocks/u1", ["content", "global"]],
    ["GET", "/api/v1/geo/search", ["geo", "global"]],
    ["GET", "/api/v1/geo/reverse", ["geo", "global"]],
    ["POST", "/api/v1/signals", ["global", "signals"]],
    ["POST", "/api/v1/analytics/events", ["analytics", "global"]],
    ["GET", "/api/v1/events", ["global"]],
    ["GET", "/api/v1/og/events/my-party.png", ["global", "og"]],
    ["GET", "/api/v1/og/communities/runners.png", ["global", "og"]],
    ["POST", "/api/v1/payments/webhooks/stripe", []],
    ["GET", "/health", []],
    ["GET", "/uploads/cover.webp", []],
  ])("%s %s is limited by %j", (method, path, names) => {
    expect(matching(method, path)).toEqual(names);
  });

  it("keys auth and geo limits by IP", () => {
    expect(policies.find((p) => p.name === "auth")!.keyBy).toBe("ip");
    expect(policies.find((p) => p.name === "geo")!.keyBy).toBe("ip");
    expect(policies.find((p) => p.name === "analytics")!.keyBy).toBe("ip");
  });

  it("keys the link-preview image limit by IP, since crawlers never sign in", () => {
    expect(policies.find((p) => p.name === "og")!.keyBy).toBe("ip");
  });

  it("keys the global limit by IP on Better Auth routes and by user elsewhere", () => {
    const globalFor = (path: string) => policies.find((p) => p.name === "global" && p.match(path))!;
    expect(globalFor("/api/auth/get-session").keyBy).toBe("ip");
    expect(globalFor("/api/v1/events").keyBy ?? "user").toBe("user");
  });
});
