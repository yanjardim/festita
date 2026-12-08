import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";
import { expo } from "@better-auth/expo";
import { eq } from "drizzle-orm";
import { sanitizeHandle } from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { accounts, sessions, users, verifications } from "../db/schema.js";
import { generateOpaqueToken } from "./auth.js";
import { CLIENT_IP_HEADER } from "./rate-limit.js";
import { isDevelopmentOrigin, isNativeAppOrigin } from "./origins.js";
import { claimGuestRecordsForUser } from "../services/events.js";
import type { Mailer } from "./mailer.js";
import { mailLocaleFromRequest, renderPasswordResetEmail, renderVerifyEmail } from "./mail-templates.js";

/** Reset links are short-lived and single-use. */
export const RESET_PASSWORD_TOKEN_TTL_SECONDS = 30 * 60;
export const EMAIL_VERIFICATION_TTL_SECONDS = 24 * 60 * 60;

export interface BetterAuthConfig {
  db: AppDb;
  secret: string;
  publicApiUrl: string;
  publicWebUrl: string;
  allowedOrigins?: Iterable<string>;
  /** Better Auth's built-in per-IP limiter (off in tests). */
  rateLimitEnabled?: boolean;
  mailer: Mailer;
  /**
   * Called once after an account is created from a client request (not from server-side
   * calls such as seeding). Must not throw.
   */
  onUserCreated?: (info: { headers: Headers; method: "email" | "social" | "other" }) => Promise<void>;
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
    /** Checks the signed-in user's current password; throws (APIError) when it doesn't match. */
    verifyPassword: (input: { body: { password: string }; headers: Headers }) => Promise<{ status: boolean }>;
  };
}

export function createBetterAuth(config: BetterAuthConfig): FestitaAuth {
  const { db, secret, publicApiUrl, publicWebUrl, allowedOrigins = [], mailer } = config;
  const webBase = publicWebUrl.replace(/\/+$/, "");
  const isProd = process.env.NODE_ENV === "production";
  const allowDevOrigins = !isProd;
  const configuredOrigins = [...allowedOrigins];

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
      // Never blocks sign-in for now; verification gates guest-record claiming instead.
      requireEmailVerification: false,
      resetPasswordTokenExpiresIn: RESET_PASSWORD_TOKEN_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }, request) => {
        // Link straight to the web reset page (mobile opens it in the browser too).
        const url = `${webBase}/redefinir-senha?token=${encodeURIComponent(token)}`;
        const mail = renderPasswordResetEmail({
          locale: mailLocaleFromRequest(request),
          name: (user as { displayName?: string | null }).displayName ?? user.name,
          url,
          expiresInMinutes: RESET_PASSWORD_TOKEN_TTL_SECONDS / 60,
        });
        await mailer.sendMail({ to: user.email, ...mail });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: false,
      expiresIn: EMAIL_VERIFICATION_TTL_SECONDS,
      sendVerificationEmail: async ({ user, token }, request) => {
        const callbackURL = `${webBase}/verificar-email`;
        const url = `${publicApiUrl.replace(/\/+$/, "")}/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent(callbackURL)}`;
        const mail = renderVerifyEmail({
          locale: mailLocaleFromRequest(request),
          name: (user as { displayName?: string | null }).displayName ?? user.name,
          url,
        });
        await mailer.sendMail({ to: user.email, ...mail });
      },
      // Guest RSVPs/invites made with this email only move to the account once the
      // person proves they own the inbox (otherwise anyone could sign up with someone
      // else's email and take over their RSVPs).
      afterEmailVerification: async (user) => {
        await claimGuestRecordsForUser(db, user.id, user.email.toLowerCase());
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    // Second line of defence behind the API's own limiter (lib/rate-limit.ts), slightly looser
    // so the API's JSON 429 is what clients normally see.
    rateLimit: {
      enabled: config.rateLimitEnabled ?? process.env.NODE_ENV !== "test",
      storage: "memory",
      window: 60,
      max: 200,
      customRules: {
        "/sign-in/*": { window: 60, max: 20 },
        "/sign-up/*": { window: 60, max: 20 },
        "/request-password-reset": { window: 300, max: 10 },
        "/forget-password": { window: 300, max: 10 },
        "/forget-password/*": { window: 300, max: 10 },
        "/reset-password": { window: 300, max: 10 },
        "/reset-password/*": { window: 300, max: 10 },
        "/send-verification-email": { window: 300, max: 10 },
      },
    },
    advanced: {
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: isProd,
      },
      // Set by app.ts from the socket address (or trusted X-Forwarded-For); clients cannot spoof it.
      ipAddress: {
        ipAddressHeaders: [CLIENT_IP_HEADER],
      },
    },
    trustedOrigins: (request) => {
      const origins = new Set<string>([
        publicWebUrl,
        publicApiUrl,
        ...configuredOrigins,
        "festita://",
        "exp://",
        "exps://",
      ]);

      if (allowDevOrigins) {
        origins.add("http://localhost:3000");
        origins.add("http://localhost:4000");
        origins.add("http://127.0.0.1:3000");
        origins.add("http://127.0.0.1:4000");
      }

      const maybeTrust = (origin: string | null | undefined) => {
        if (!origin) return;
        if (isNativeAppOrigin(origin) || (allowDevOrigins && isDevelopmentOrigin(origin))) {
          origins.add(origin);
        }
      };

      maybeTrust(request?.headers.get("origin"));
      maybeTrust(request?.headers.get("expo-origin"));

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
        // Set only by platform admins; `input: false` keeps people from clearing it themselves.
        suspendedAt: {
          type: "date",
          required: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Suspended accounts can't start a session (sign-in, sign-up auto sign-in, social).
          before: async (session) => {
            const [owner] = await db
              .select({ suspendedAt: users.suspendedAt })
              .from(users)
              .where(eq(users.id, session.userId))
              .limit(1);
            if (owner?.suspendedAt) {
              throw new APIError("FORBIDDEN", {
                message: "This account is suspended for breaking the Festita Terms.",
                code: "ACCOUNT_SUSPENDED",
              });
            }
          },
        },
      },
      user: {
        create: {
          after: async (_user, ctx) => {
            const headers = ctx?.request?.headers ?? ctx?.headers;
            if (!config.onUserCreated || !headers) return;
            const path = ctx?.path ?? "";
            const method = path.includes("/sign-up/email") ? "email" : path.includes("/callback") ? "social" : "other";
            await config.onUserCreated({ headers, method });
          },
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
        },
      },
    },
    plugins: [bearer(), expo()],
  }) as unknown as FestitaAuth;
}
