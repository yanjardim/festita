import path from "node:path";

/** Secret used when nothing is configured; fine for local dev, refused in production. */
export const DEV_AUTH_SECRET = "festita-dev-jwt-secret-change-me-in-production-32bytes";

/** Values that ship in docs/templates. A production server must never run with one of them. */
const PLACEHOLDER_SECRETS = new Set([DEV_AUTH_SECRET, "replace-with-a-64-char-random-secret"]);
const PLACEHOLDER_DB_PASSWORDS = new Set(["festita_change_me"]);
const MIN_SECRET_LENGTH = 32;

type Env = Record<string, string | undefined>;

export interface ServerConfig {
  isProduction: boolean;
  port: number;
  authSecret: string;
  publicWebUrl: string;
  publicApiUrl: string;
  uploadsDir: string;
  /** Seed demo events/accounts (with a well-known password) on boot. */
  autoSeed: boolean;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(
      `Refusing to start: invalid or insecure production configuration.\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
    this.name = "ConfigError";
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function databasePassword(databaseUrl: string): string | null {
  try {
    const password = new URL(databaseUrl).password;
    return password ? decodeURIComponent(password) : null;
  } catch {
    return null;
  }
}

/** Auth cookies are `Secure` in production and emails link to these URLs, so they must be real https origins. */
function publicUrlProblem(name: string, value: string | undefined): string | null {
  const example = name === "PUBLIC_API_URL" ? "https://api.festita.com" : "https://festita.com";
  if (!value) return `${name} is not set. Set it to the public https:// URL (e.g. ${example}).`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `${name} is not a valid URL.`;
  }
  const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !isLoopback) return `${name} must be an https:// URL.`;
  return null;
}

/**
 * Resolve the API's runtime config from the environment. In production
 * (`NODE_ENV=production`) it throws a {@link ConfigError} listing every insecure
 * setting instead of silently falling back to development defaults.
 */
export function loadServerConfig(env: Env = process.env): ServerConfig {
  const isProduction = env.NODE_ENV === "production";
  const port = Number(env.PORT ?? 4000);
  const problems: string[] = [];

  const secretVar = nonEmpty(env.BETTER_AUTH_SECRET) ? "BETTER_AUTH_SECRET" : "JWT_SECRET";
  const configuredSecret = nonEmpty(env.BETTER_AUTH_SECRET) ?? nonEmpty(env.JWT_SECRET);

  if (isProduction) {
    if (!configuredSecret) {
      problems.push(
        "BETTER_AUTH_SECRET (or JWT_SECRET) is not set. Generate one with `openssl rand -hex 32`.",
      );
    } else if (PLACEHOLDER_SECRETS.has(configuredSecret)) {
      problems.push(`${secretVar} is a known placeholder value. Generate one with \`openssl rand -hex 32\`.`);
    } else if (configuredSecret.length < MIN_SECRET_LENGTH) {
      problems.push(`${secretVar} must be at least ${MIN_SECRET_LENGTH} characters long.`);
    }

    const databaseUrl = nonEmpty(env.DATABASE_URL);
    const dbPassword = databaseUrl ? databasePassword(databaseUrl) : null;
    if (dbPassword && PLACEHOLDER_DB_PASSWORDS.has(dbPassword)) {
      problems.push("DATABASE_URL uses the default example password. Set a strong POSTGRES_PASSWORD.");
    }
    if (!databaseUrl && env.ALLOW_EMBEDDED_DATABASE !== "true") {
      problems.push(
        "DATABASE_URL is not set, so the embedded PGlite database inside the container would be used and lost on redeploy. " +
          "Point DATABASE_URL at Postgres (or set ALLOW_EMBEDDED_DATABASE=true for a throwaway instance).",
      );
    }

    for (const name of ["PUBLIC_WEB_URL", "PUBLIC_API_URL"] as const) {
      const problem = publicUrlProblem(name, nonEmpty(env[name]));
      if (problem) problems.push(problem);
    }
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    isProduction,
    port,
    authSecret: configuredSecret ?? DEV_AUTH_SECRET,
    publicWebUrl: env.PUBLIC_WEB_URL ?? "http://localhost:3000",
    publicApiUrl: env.PUBLIC_API_URL ?? `http://localhost:${port}`,
    uploadsDir: env.UPLOADS_DIR ?? path.resolve(process.cwd(), "uploads"),
    // Demo accounts share a public password, so production only seeds on an explicit opt-in.
    autoSeed: isProduction ? env.AUTO_SEED === "true" : env.AUTO_SEED !== "false",
  };
}
