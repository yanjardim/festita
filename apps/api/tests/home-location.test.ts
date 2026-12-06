import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { createApp } from "../src/app.js";

interface MeUser {
  homeCity: string | null;
  homeLatitude: number | null;
  homeLongitude: number | null;
}

describe("Home location (city + coordinates) on user profile", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-home-loc-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-home-loc-test-uploads"),
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  async function req(url: string, options: { method?: string; token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = {};
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    return app.request(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  async function me(token: string): Promise<MeUser> {
    const res = await req("/api/v1/auth/me", { token });
    expect(res.status).toBe(200);
    return ((await res.json()) as { user: MeUser }).user;
  }

  it("stores home coordinates on signup and lets the user change and clear them", async () => {
    const signUp = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: {
        email: "curitiba@example.com",
        password: "password123",
        name: "Ana",
        displayName: "Ana",
        homeCity: "Curitiba",
        homeLatitude: -25.4284,
        homeLongitude: -49.2733,
      },
    });
    expect(signUp.status).toBe(200);
    const token =
      signUp.headers.get("set-auth-token") ?? ((await signUp.json()) as { token: string }).token;

    expect(await me(token)).toMatchObject({
      homeCity: "Curitiba",
      homeLatitude: -25.4284,
      homeLongitude: -49.2733,
    });

    const patch = await req("/api/v1/auth/me", {
      method: "PATCH",
      token,
      body: { homeCity: "Batel, Curitiba", homeLatitude: -25.4425, homeLongitude: -49.2898 },
    });
    expect(patch.status).toBe(200);
    expect(await me(token)).toMatchObject({
      homeCity: "Batel, Curitiba",
      homeLatitude: -25.4425,
      homeLongitude: -49.2898,
    });

    const clear = await req("/api/v1/auth/me", {
      method: "PATCH",
      token,
      body: { homeCity: null, homeLatitude: null, homeLongitude: null },
    });
    expect(clear.status).toBe(200);
    expect(await me(token)).toMatchObject({
      homeCity: null,
      homeLatitude: null,
      homeLongitude: null,
    });
  });

  it("rejects out-of-range coordinates", async () => {
    const signUp = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email: "bad@example.com", password: "password123", name: "Bo", displayName: "Bo" },
    });
    const token =
      signUp.headers.get("set-auth-token") ?? ((await signUp.json()) as { token: string }).token;

    const res = await req("/api/v1/auth/me", {
      method: "PATCH",
      token,
      body: { homeLatitude: 123, homeLongitude: -49.27 },
    });
    expect(res.status).toBe(400);
  });
});
