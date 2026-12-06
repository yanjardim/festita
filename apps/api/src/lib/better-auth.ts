import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";
import { expo } from "@better-auth/expo";
import { eq } from "drizzle-orm";
import { sanitizeHandle } from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { accounts, sessions, users, verifications } from "../db/schema.js";
import { generateOpaqueToken } from "./auth.js";
import { claimGuestRecordsForUser } from "../services/events.js";

export interface BetterAuthConfig {
  db: AppDb;
  secret: string;
  publicApiUrl: string;
  publicWebUrl: string;
}

function isLocalOrLanOrigin(origin: string): boolean {
  if (origin.startsWith("festita://") || origin.startsWith("exp://")) {
    return true;
  }
  try {
    const { hostname, protocol } = new URL(origin);
    if (protocol !== "http:" && protocol !== "https:") return false;
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return true;
    if (hostname.startsWith("192.168.") || hostname.startsWith("10.")) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return true;
    if (/^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(hostname)) return true;
    return false;
  } catch {
    return false;
  }
}

export interface FestitaAuthSession {
  user: {
    id: string;
    email: string;
    name?: string | null;
    image?: string | null;
    handle?: string | null;
    displayName?: string | null;
    avatarUrl?: string | null;
  };
}

export interface FestitaAuth {
  handler: (request: Request) => Promise<Response>;
  api: {
    getSession: (input: { headers: Headers }) => Promise<FestitaAuthSession | null>;
  };
}

export function createBetterAuth(config: BetterAuthConfig): FestitaAuth {
  const { db, secret, publicApiUrl, publicWebUrl } = config;
  const isProd = process.env.NODE_ENV === "production";

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    secret,
    baseURL: publicApiUrl,
    basePath: "/api/auth",
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: isProd,
      },
    },
    trustedOrigins: (request) => {
      const origins = new Set<string>([
        publicWebUrl,
        publicApiUrl,
        "http://localhost:3000",
        "http://localhost:4000",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:4000",
        "festita://",
        "exp://",
      ]);

      const reqOrigin = request?.headers.get("origin");
      if (reqOrigin && isLocalOrLanOrigin(reqOrigin)) {
        origins.add(reqOrigin);
      }

      const expoOrigin = request?.headers.get("expo-origin");
      if (expoOrigin && isLocalOrLanOrigin(expoOrigin)) {
        origins.add(expoOrigin);
      }

      return [...origins];
    },
    user: {
      additionalFields: {
        handle: {
          type: "string",
          required: false,
          input: true,
        },
        displayName: {
          type: "string",
          required: false,
          input: true,
        },
        avatarUrl: {
          type: "string",
          required: false,
          input: true,
        },
        bio: {
          type: "string",
          required: false,
          input: true,
        },
        homeCity: {
          type: "string",
          required: false,
          input: true,
        },
        homeLatitude: {
          type: "number",
          required: false,
          input: true,
        },
        homeLongitude: {
          type: "number",
          required: false,
          input: true,
        },
        calendarToken: {
          type: "string",
          required: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const rawDisplayName =
              typeof user.displayName === "string" && user.displayName.trim().length > 0
                ? user.displayName.trim()
                : typeof user.name === "string" && user.name.trim().length > 0
                  ? user.name.trim()
                  : "Festita Guest";

            const rawHandle =
              typeof user.handle === "string" && user.handle.trim().length > 0
                ? sanitizeHandle(user.handle)
                : sanitizeHandle(rawDisplayName);

            let handle = rawHandle;
            const existingHandle = await db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.handle, handle))
              .limit(1);
            if (existingHandle.length > 0) {
              handle = `${handle}_${Math.floor(100 + Math.random() * 899)}`;
            }

            const avatar =
              typeof user.avatarUrl === "string" && user.avatarUrl.trim().length > 0
                ? user.avatarUrl.trim()
                : typeof user.image === "string" && user.image.trim().length > 0
                  ? user.image.trim()
                  : null;

            return {
              data: {
                ...user,
                email: user.email.toLowerCase(),
                name: rawDisplayName,
                displayName: rawDisplayName,
                handle,
                image: avatar,
                avatarUrl: avatar,
                homeCity:
                  typeof user.homeCity === "string" && user.homeCity.trim().length > 0
                    ? user.homeCity.trim()
                    : null,
                homeLatitude:
                  typeof user.homeLatitude === "number" && Number.isFinite(user.homeLatitude)
                    ? user.homeLatitude
                    : null,
                homeLongitude:
                  typeof user.homeLongitude === "number" && Number.isFinite(user.homeLongitude)
                    ? user.homeLongitude
                    : null,
                bio:
                  typeof user.bio === "string" && user.bio.trim().length > 0
                    ? user.bio.trim()
                    : null,
                calendarToken: generateOpaqueToken(24),
              },
            };
          },
          after: async (user) => {
            await claimGuestRecordsForUser(db, user.id, user.email.toLowerCase());
          },
        },
      },
    },
    plugins: [bearer(), expo()],
  }) as unknown as FestitaAuth;
}
