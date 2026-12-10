import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { createApp } from "../src/app.js";

const socket = (address: string) => ({
  incoming: { socket: { remoteAddress: address, remotePort: 4321, remoteFamily: "IPv4" } },
});

describe("rate limiting wired into the app", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-api-tests-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-test-uploads"),
      rateLimit: {
        enabled: true,
        trustProxyHops: 0,
        rules: { auth: { max: 2, windowMs: 60_000 }, geo: { max: 1, windowMs: 60_000 } },
      },
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  function signUp(email: string, ip: string) {
    return app.request(
      "/api/auth/sign-up/email",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email, password: "password123", name: "Rate Test", displayName: "Rate Test" }),
      },
      socket(ip),
    );
  }

  it("lets Better Auth requests through with their body intact, then answers 429", async () => {
    const first = await signUp("limit-1@festita.test", "198.51.100.7");
    expect(first.status).toBe(200);
    expect(((await first.json()) as { user: { email: string } }).user.email).toBe("limit-1@festita.test");
    expect((await signUp("limit-2@festita.test", "198.51.100.7")).status).toBe(200);

    const blocked = await signUp("limit-3@festita.test", "198.51.100.7");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(blocked.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:3000");
    expect(await blocked.json()).toMatchObject({ error: expect.stringMatching(/too many/i) });

    // A different client is unaffected.
    expect((await signUp("limit-4@festita.test", "198.51.100.8")).status).toBe(200);
  });

  it("does not trust X-Forwarded-For without TRUST_PROXY", async () => {
    const lookup = (spoofed: string) =>
      app.request("/api/v1/geo/search?q=x", { headers: { "X-Forwarded-For": spoofed } }, socket("198.51.100.20"));
    expect((await lookup("1.1.1.1")).status).toBe(200);
    expect((await lookup("2.2.2.2")).status).toBe(429);
  });

  it("leaves health checks alone", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await app.request("/health", {}, socket("198.51.100.20"))).status).toBe(200);
    }
  });
});
