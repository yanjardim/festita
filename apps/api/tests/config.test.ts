import { describe, expect, it } from "vitest";
import { ConfigError, DEV_AUTH_SECRET, loadServerConfig } from "../src/lib/config.js";

const STRONG_SECRET = "f3a9c1d27b8e4f6a0c5d9e2b7a1f4c8d6e0b3a5f7c9d1e2a4b6c8d0f2a4c6e8b";
const PROD_DB = "postgres://festita:s3cure-Pa55word@postgres:5432/festita";

function prod(env: Record<string, string | undefined> = {}) {
  return loadServerConfig({
    NODE_ENV: "production",
    BETTER_AUTH_SECRET: STRONG_SECRET,
    DATABASE_URL: PROD_DB,
    PUBLIC_WEB_URL: "https://festita.com",
    PUBLIC_API_URL: "https://api.festita.com",
    ...env,
  });
}

function prodErrors(env: Record<string, string | undefined>): string[] {
  try {
    prod(env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems;
    throw err;
  }
  return [];
}

describe("loadServerConfig in development", () => {
  it("works with zero env vars", () => {
    const config = loadServerConfig({});
    expect(config.authSecret).toBe(DEV_AUTH_SECRET);
    expect(config.port).toBe(4000);
    expect(config.publicWebUrl).toBe("http://localhost:3000");
    expect(config.publicApiUrl).toBe("http://localhost:4000");
    expect(config.autoSeed).toBe(true);
    expect(config.isProduction).toBe(false);
  });

  it("keeps seeding on unless AUTO_SEED=false", () => {
    expect(loadServerConfig({ AUTO_SEED: "false" }).autoSeed).toBe(false);
    expect(loadServerConfig({ AUTO_SEED: "true" }).autoSeed).toBe(true);
  });

  it("accepts the placeholder secret outside production", () => {
    expect(() => loadServerConfig({ JWT_SECRET: "replace-with-a-64-char-random-secret" })).not.toThrow();
  });
});

describe("loadServerConfig in production", () => {
  it("boots with a strong secret and a real database password", () => {
    const config = prod();
    expect(config.authSecret).toBe(STRONG_SECRET);
    expect(config.isProduction).toBe(true);
  });

  it("prefers BETTER_AUTH_SECRET over JWT_SECRET", () => {
    const other = "b".repeat(16) + "c".repeat(16) + "d".repeat(16);
    expect(prod({ JWT_SECRET: other }).authSecret).toBe(STRONG_SECRET);
    expect(prod({ BETTER_AUTH_SECRET: undefined, JWT_SECRET: other }).authSecret).toBe(other);
  });

  it("refuses to start without a secret", () => {
    const problems = prodErrors({ BETTER_AUTH_SECRET: undefined });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/BETTER_AUTH_SECRET/);
  });

  it("treats a blank secret as missing", () => {
    expect(prodErrors({ BETTER_AUTH_SECRET: "   " })[0]).toMatch(/not set/);
  });

  it("refuses a secret shorter than 32 characters", () => {
    expect(prodErrors({ BETTER_AUTH_SECRET: "x".repeat(31) })[0]).toMatch(/at least 32/);
    expect(prodErrors({ BETTER_AUTH_SECRET: "x".repeat(32) })).toEqual([]);
  });

  it.each([DEV_AUTH_SECRET, "replace-with-a-64-char-random-secret"])(
    "refuses the known placeholder secret %s",
    (secret) => {
      expect(prodErrors({ BETTER_AUTH_SECRET: secret })[0]).toMatch(/placeholder/);
    },
  );

  it("checks JWT_SECRET when it is the secret in use", () => {
    expect(
      prodErrors({ BETTER_AUTH_SECRET: undefined, JWT_SECRET: "replace-with-a-64-char-random-secret" })[0],
    ).toMatch(/JWT_SECRET.*placeholder/);
  });

  it("refuses the default database password", () => {
    const problems = prodErrors({
      DATABASE_URL: "postgres://festita:festita_change_me@postgres:5432/festita",
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/DATABASE_URL/);
    expect(problems[0]).not.toContain("festita_change_me@");
  });

  it("reports every problem at once", () => {
    const problems = prodErrors({
      BETTER_AUTH_SECRET: "short",
      DATABASE_URL: "postgres://festita:festita_change_me@postgres:5432/festita",
    });
    expect(problems).toHaveLength(2);
  });

  it("only seeds demo data when AUTO_SEED=true is explicit", () => {
    expect(prod().autoSeed).toBe(false);
    expect(prod({ AUTO_SEED: "1" }).autoSeed).toBe(false);
    expect(prod({ AUTO_SEED: "true" }).autoSeed).toBe(true);
  });
});

describe("ConfigError", () => {
  it("lists every problem in its message", () => {
    const err = new ConfigError(["first problem", "second problem"]);
    expect(err.message).toContain("first problem");
    expect(err.message).toContain("second problem");
  });
});

describe("loadServerConfig production deployment settings", () => {
  it("refuses to start without DATABASE_URL, since embedded PGlite would lose data on redeploy", () => {
    expect(prodErrors({ DATABASE_URL: undefined }).join("\n")).toMatch(/DATABASE_URL is not set/);
  });

  it("allows embedded PGlite in production only on an explicit opt-in", () => {
    expect(prodErrors({ DATABASE_URL: undefined, ALLOW_EMBEDDED_DATABASE: "true" })).toEqual([]);
  });

  it("refuses to start without the public URLs that cookies, emails and links depend on", () => {
    const problems = prodErrors({ PUBLIC_WEB_URL: undefined, PUBLIC_API_URL: " " }).join("\n");
    expect(problems).toMatch(/PUBLIC_WEB_URL is not set/);
    expect(problems).toMatch(/PUBLIC_API_URL is not set/);
  });

  it("refuses non-https public URLs in production", () => {
    const problems = prodErrors({ PUBLIC_WEB_URL: "http://festita.com" }).join("\n");
    expect(problems).toMatch(/PUBLIC_WEB_URL must be an https:\/\/ URL/);
  });
});
