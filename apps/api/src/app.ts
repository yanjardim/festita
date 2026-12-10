import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or } from "drizzle-orm";
import {
  CAMPAIGN_TIER_CONFIGS,
  DEFAULT_PLATFORM_FEE_BPS,
  buildCalendarFeedIcs,
  buildEventIcs,
  claimBringItemSchema,
  cloneEventSchema,
  createBringItemSchema,
  createBroadcastSchema,
  createCampaignSchema,
  createCircleSchema,
  createChatMessageSchema,
  toggleChatReactionSchema,
  createEventSchema,
  createEventSlug,
  createPollSchema,
  discoveryQuerySchema,
  eventSuggestQuerySchema,
  friendRequestSchema,
  geoReverseQuerySchema,
  geoSearchQuerySchema,
  respondFriendSchema,
  sendInvitesSchema,
  trackSignalBatchSchema,
  updateCampaignSchema,
  updateCircleSchema,
  updateEventSchema,
  updateInterestsSchema,
  updateProfileSchema,
  upsertRsvpSchema,
  votePollSchema,
  type AuthUser,
  type CommunityRole,
  type EventCategory,
  type FriendCircleDto,
  type FriendshipDto,
  canManageCommunityEvents,
  defaultEventVisibilityForCommunity,
} from "@festita/shared";
import type { AppDb } from "./db/client.js";
import {
  communities,
  communityMembers,
  eventBringItems,
  eventBroadcasts,
  eventCohosts,
  eventCommentReactions,
  eventComments,
  eventInvites,
  eventPollOptions,
  eventPolls,
  eventPollVotes,
  events,
  friendCircleMembers,
  friendCircles,
  friendships,
  promotionCampaigns,
  rsvps,
  users,
} from "./db/schema.js";
import { generateOpaqueToken, newId } from "./lib/auth.js";
import { createBetterAuth } from "./lib/better-auth.js";
import { installErrorHandling } from "./lib/http-errors.js";
import {
  CLIENT_IP_HEADER,
  MemoryRateLimitStore,
  createRateLimiter,
  festitaRateLimitPolicies,
  getClientIp,
  parseTrustProxy,
  resolveRateLimitRules,
  type RateLimitRules,
} from "./lib/rate-limit.js";
import { isDevelopmentOrigin, originOf } from "./lib/origins.js";
import { lookupIpLocation, reverseGeocodePoint, searchAddresses } from "./lib/geocoding.js";
import { EventRealtimeHub } from "./lib/sse.js";
import { notifyIndexNow } from "./lib/indexnow.js";
import { clampResponsiveWidth, createLocalStorage } from "./lib/storage.js";
import { createPaymentProviderRegistry } from "./payments/registry.js";
import { paymentErrorResponse, registerPaymentRoutes } from "./payments/routes.js";
import { registerCommunityRoutes } from "./routes/communities.js";
import { registerAccountRoutes } from "./routes/account.js";
import { createAccountService } from "./services/accounts.js";
import { createMailerFromEnv, type Mailer } from "./lib/mailer.js";
import { registerSafetyRoutes } from "./routes/safety.js";
import { registerOgRoutes } from "./routes/og.js";
import { registerAnalyticsRoutes } from "./routes/analytics.js";
import { AnalyticsService, parsePlatformHeader, type AnalyticsRequestContext } from "./services/analytics.js";
import { createPlatformAdminPolicy } from "./lib/platform-admin.js";
import { getBlockedPeerIds, isBlockedEitherWay, noBlockBetween } from "./services/safety.js";
import { PaymentsService } from "./payments/service.js";
import { TicketingService } from "./services/ticketing.js";
import { createNotificationsForUsers } from "./services/notifications.js";
import { getCommunityMembership, toCommunityBadge } from "./services/communities.js";
import {
  attributeRsvpToActiveCampaign,
  createSelfServeCampaign,
  getCampaignAnalytics,
  toPromotionCampaignDto,
  updateSelfServeCampaign,
} from "./services/campaigns.js";
import {
  buildEventCards,
  canUserManageEvent,
  computeEventSearchTextForHost,
  discoverEventsList,
  getAcceptedFriendIds,
  getEventDetailBySlug,
  reconcileWaitlist,
  suggestDiscoveryEvents,
  syncHostEventsSearchText,
  toUserSummary,
} from "./services/events.js";
import { listChatMessages, listMessageReactions } from "./services/chat.js";
import {
  computeViewerInterestProfile,
  recordUserSignals,
  saveExplicitUserInterests,
} from "./services/recommendations.js";

const AVATARS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets/avatars");

export interface AppConfig {
  db: AppDb;
  jwtSecret: string;
  publicWebUrl: string;
  publicApiUrl: string;
  uploadsDir: string;
  /** Transactional email transport (defaults to Resend when configured, else console). */
  mailer?: Mailer;
  payments?: {
    /** Provider that takes new payments (defaults to PAYMENT_PROVIDER or "sandbox"). */
    activeProvider?: string;
    /** Festita's fee in basis points (defaults to PLATFORM_FEE_BPS or 500). */
    platformFeeBps?: number;
    sandboxConfirmDelayMs?: number;
  };
  rateLimit?: {
    /** Defaults to on, except under NODE_ENV=test or with RATE_LIMIT_ENABLED=false. */
    enabled?: boolean;
    /** Per-limit overrides; otherwise RATE_LIMIT_<NAME>=max/windowSeconds or the defaults. */
    rules?: Partial<RateLimitRules>;
    /** Reverse-proxy hops whose X-Forwarded-For is trusted (defaults to TRUST_PROXY). */
    trustProxyHops?: number;
  };
  /** Platform admin emails (defaults to PLATFORM_ADMIN_EMAILS, comma-separated). */
  platformAdminEmails?: string[];
  analytics?: {
    /** Clock override for tests (visitor-hash salt rotation, metrics windows). */
    now?: () => Date;
  };
}

const PUBLIC_SHORT_CACHE = "public, max-age=15, stale-while-revalidate=60";
const PUBLIC_LONG_CACHE = "public, max-age=300, stale-while-revalidate=600";
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

function toAuthUser(u: typeof users.$inferSelect): AuthUser {
  return {
    id: u.id,
    email: u.email,
    emailVerified: u.emailVerified,
    handle: u.handle,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl ?? u.image ?? null,
    bio: u.bio,
    homeCity: u.homeCity,
    homeLatitude: u.homeLatitude ?? null,
    homeLongitude: u.homeLongitude ?? null,
    calendarToken: u.calendarToken,
    createdAt: u.createdAt.toISOString(),
  };
}

export function createApp(config: AppConfig) {
  const { db, jwtSecret, publicWebUrl, publicApiUrl, uploadsDir } = config;
  const sseHub = new EventRealtimeHub();
  const { registry: paymentProviders, sandbox } = createPaymentProviderRegistry({
    secret: jwtSecret,
    publicApiUrl,
    activeProvider: config.payments?.activeProvider,
    sandboxConfirmDelayMs: config.payments?.sandboxConfirmDelayMs,
  });
  const platformFeeBps =
    config.payments?.platformFeeBps ?? (Number(process.env.PLATFORM_FEE_BPS) || DEFAULT_PLATFORM_FEE_BPS);
  const payments = new PaymentsService(db, paymentProviders, { platformFeeBps, publicApiUrl });
  sandbox.setWebhookDeliverer((input) => payments.handleWebhook(sandbox.id, input).then(() => undefined));
  const analytics = new AnalyticsService(db, { now: config.analytics?.now });
  const ticketing = new TicketingService(db, payments, {
    onEventChanged: (slug) => sseHub.publish(slug, "rsvp_updated"),
    // Confirmed by the payment provider, not by a client request: no visitor hash.
    onTicketPurchased: ({ method }) =>
      analytics.recordServer("ticket_purchased", { props: { method }, ctx: null, signedIn: true }),
  });

  async function loadEventDetail(slug: string, viewerUserId: string | null, guestEmail?: string | null) {
    const detail = await getEventDetailBySlug(db, slug, viewerUserId, guestEmail);
    return detail ? ticketing.decorateDetail(detail, viewerUserId) : null;
  }
  const storage = createLocalStorage(uploadsDir);
  const mailer = config.mailer ?? createMailerFromEnv();
  const accountService = createAccountService({ db, ticketing, payments, storage, sseHub, mailer });
  const allowedOrigins = new Set<string>(
    [
      publicWebUrl,
      publicApiUrl,
      ...(process.env.CORS_ALLOWED_ORIGINS ?? "").split(","),
    ]
      .map((o) => o.trim())
      .filter(Boolean)
      .map((o) => originOf(o) ?? o.replace(/\/+$/, "")),
  );
  const allowDevOrigins = process.env.NODE_ENV !== "production";
  const defaultOrigin = originOf(publicWebUrl) ?? publicWebUrl;

  const rateLimitEnabled =
    config.rateLimit?.enabled ?? (process.env.NODE_ENV !== "test" && process.env.RATE_LIMIT_ENABLED !== "false");
  const trustProxyHops = config.rateLimit?.trustProxyHops ?? parseTrustProxy(process.env.TRUST_PROXY);

  const auth = createBetterAuth({
    db,
    secret: jwtSecret,
    publicApiUrl,
    publicWebUrl,
    allowedOrigins,
    rateLimitEnabled,
    mailer,
    // The handler below forwards the trusted client IP in CLIENT_IP_HEADER.
    onUserCreated: ({ headers, method }) =>
      analytics.recordServer("sign_up_completed", {
        props: { method },
        ctx: {
          ip: headers.get(CLIENT_IP_HEADER),
          userAgent: headers.get("user-agent"),
          platform: parsePlatformHeader(headers.get("x-festita-platform")),
          signedIn: true,
        },
      }),
  });
  const app = new Hono();
  installErrorHandling(app, { isProduction: process.env.NODE_ENV === "production" });

  // Lightweight security headers on every response.
  app.use("*", async (c, next) => {
    await next();
    const apply = (headers: Headers) => {
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
      headers.set("X-Frame-Options", "DENY");
    };
    try {
      apply(c.res.headers);
    } catch {
      // Immutable headers (e.g. a proxied fetch Response): clone and retry.
      c.res = new Response(c.res.body, c.res);
      apply(c.res.headers);
    }
  });

  // gzip/deflate for everything except long-lived SSE streams (must never be buffered).
  const compressMiddleware = compress();
  app.use("*", async (c, next) => {
    if (
      /\/stream\/?$/.test(c.req.path) ||
      (c.req.header("accept") ?? "").includes("text/event-stream")
    ) {
      return next();
    }
    return compressMiddleware(c, next);
  });

  app.use(
    "*",
    cors({
      origin: (origin) => {
        // Non-browser clients (native mobile, curl, server-to-server) send no Origin.
        if (!origin) return defaultOrigin;
        if (allowedOrigins.has(origin)) return origin;
        if (allowDevOrigins && isDevelopmentOrigin(origin)) return origin;
        return null;
      },
      credentials: true,
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "Cookie",
        "expo-origin",
        "x-skip-oauth-proxy",
        "x-festita-anon-id",
        "x-festita-platform",
      ],
      exposeHeaders: ["set-auth-token", "set-cookie", "Retry-After", "X-Request-Id"],
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    }),
  );

  // After CORS so 429s stay readable by browsers and preflights are never counted.
  if (rateLimitEnabled) {
    const rateLimitStore = new MemoryRateLimitStore();
    app.use(
      "*",
      createRateLimiter({
        policies: festitaRateLimitPolicies(resolveRateLimitRules(process.env, config.rateLimit?.rules)),
        store: rateLimitStore,
        trustProxyHops,
        resolveUserId: async (c) => {
          if (!c.req.header("authorization") && !c.req.header("cookie")) return null;
          return (await resolveSession(c))?.userId ?? null;
        },
      }),
    );
  }

  function resolveAnonId(c: Context): string | null {
    const raw = c.req.header("x-festita-anon-id")?.trim();
    if (!raw || raw.length < 6 || raw.length > 120) return null;
    return raw;
  }

  // Memoized per request: the rate limiter and the route handler share one session lookup.
  const sessionLookups = new WeakMap<Request, ReturnType<typeof lookupSession>>();
  function resolveSession(c: Context) {
    let lookup = sessionLookups.get(c.req.raw);
    if (!lookup) {
      lookup = lookupSession(c);
      sessionLookups.set(c.req.raw, lookup);
    }
    return lookup;
  }

  async function lookupSession(c: Context) {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session?.user) return null;
    // Suspended accounts lose their sessions on suspension; this also covers any that linger.
    if ((session.user as { suspendedAt?: unknown }).suspendedAt) return null;
    const handle = (session.user as { handle?: string }).handle ?? "";
    return {
      userId: session.user.id,
      email: session.user.email,
      handle,
    };
  }

  async function requireSession(c: Context) {
    const session = await resolveSession(c);
    if (!session) return null;
    return session;
  }

  /** What analytics may know about this request (hashed, never stored as is). */
  async function analyticsContext(c: Context, signedIn?: boolean): Promise<AnalyticsRequestContext> {
    const hasCredentials = Boolean(c.req.header("authorization") || c.req.header("cookie"));
    return {
      ip: getClientIp(c, trustProxyHops),
      userAgent: c.req.header("user-agent") ?? null,
      platform: parsePlatformHeader(c.req.header("x-festita-platform")),
      signedIn: signedIn ?? (hasCredentials && (await resolveSession(c)) !== null),
    };
  }

  function isAnonymousRequest(c: Context, session: unknown): boolean {
    return (
      !session &&
      !c.req.header("authorization") &&
      !c.req.header("cookie") &&
      !resolveAnonId(c)
    );
  }

  /** Short-lived shared caching for anonymous reads; personalized responses stay private. */
  function applyPersonalizedCacheHeaders(c: Context, cacheable: boolean) {
    c.header("Vary", "Cookie, Authorization, Accept-Encoding, X-Festita-Anon-Id");
    c.header("Cache-Control", cacheable ? PUBLIC_SHORT_CACHE : "private, no-cache");
  }

  /** Where payment providers may send people back to: our web app, the native app, or dev hosts. */
  function isAllowedReturnUrl(raw: string): boolean {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return false;
    }
    if (["festita:", "exp:", "exps:"].includes(url.protocol)) return true;
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (allowedOrigins.has(url.origin)) return true;
    return allowDevOrigins && isDevelopmentOrigin(url.origin);
  }

  registerPaymentRoutes(app, {
    db,
    payments,
    ticketing,
    sandbox: paymentProviders.find("sandbox") ? sandbox : null,
    publicWebUrl,
    requireSession,
    loadEventDetail,
    isAllowedReturnUrl,
  });

  registerOgRoutes(app, { db });
  const adminPolicy = createPlatformAdminPolicy({ emails: config.platformAdminEmails });
  registerAnalyticsRoutes(app, {
    db,
    analytics,
    adminPolicy,
    requireSession,
    requestContext: (c) => analyticsContext(c),
  });

  registerSafetyRoutes(app, {
    db,
    sseHub,
    adminPolicy,
    requireSession,
    takedownHooks: {
      // A taken-down event is gone for everyone, so ticket buyers get their money back
      // and upcoming attendees are told, the same way a host cancellation works.
      async onEventsRemoved(removed, adminId) {
        const now = new Date();
        for (const evt of removed) {
          await ticketing.refundAllForEvent(evt, "event_cancelled", adminId);
          if (evt.status === "cancelled" || evt.startsAt <= now) continue;
          await db.update(events).set({ status: "cancelled", updatedAt: new Date() }).where(eq(events.id, evt.id));
          const attendees = await db
            .select({ userId: rsvps.userId })
            .from(rsvps)
            .where(and(eq(rsvps.eventId, evt.id), inArray(rsvps.status, ["going", "maybe", "waitlisted"])));
          await createNotificationsForUsers(
            db,
            attendees.map((r) => r.userId).filter((id): id is string => Boolean(id)),
            {
              type: "event_cancelled",
              title: `${evt.title} foi cancelado`,
              body: "Este evento foi removido pela equipe da Festita por violar as regras da plataforma. Ingressos pagos serão reembolsados.",
              actorId: null,
              eventId: evt.id,
              linkPath: "/calendar",
              excludeUserId: evt.hostId,
            },
          );
        }
      },
    },
  });

  registerCommunityRoutes(app, {
    db,
    sseHub,
    payments,
    ticketing,
    publicWebUrl,
    resolveSession,
    requireSession,
    isAllowedReturnUrl,
    recordAnalytics: async (c, name) =>
      analytics.recordServer(name, { ctx: c ? await analyticsContext(c, true) : null, signedIn: true }),
  });

  registerAccountRoutes(app, { db, auth, accounts: accountService, requireSession });

  // --- Health ---
  app.get("/health", (c) => c.json({ ok: true, service: "festita-api", auth: "better-auth", timestamp: new Date().toISOString() }));

  // --- Better Auth Handler (/api/auth/*) ---
  // Better Auth's own limiter reads the client IP from a header we set from the trusted address.
  app.on(["POST", "GET"], "/api/auth/*", (c) => {
    const headers = new Headers(c.req.raw.headers);
    const ip = getClientIp(c, trustProxyHops);
    if (ip === "unknown") headers.delete(CLIENT_IP_HEADER);
    else headers.set(CLIENT_IP_HEADER, ip);
    return auth.handler(new Request(c.req.raw, { headers }));
  });

  // --- Profile Routes (backed by Better Auth session) ---
  app.get("/api/v1/auth/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to continue." }, 401);
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user) return c.json({ error: "Account not found." }, 401);
    return c.json({ user: toAuthUser(user) });
  });

  app.patch("/api/v1/auth/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to update your profile." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = updateProfileSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid profile update." }, 400);
    }

    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.displayName !== undefined) {
      updates.displayName = parsed.data.displayName;
      updates.name = parsed.data.displayName;
    }
    if (parsed.data.bio !== undefined) updates.bio = parsed.data.bio;
    if (parsed.data.homeCity !== undefined) updates.homeCity = parsed.data.homeCity;
    if (parsed.data.homeLatitude !== undefined) updates.homeLatitude = parsed.data.homeLatitude;
    if (parsed.data.homeLongitude !== undefined) updates.homeLongitude = parsed.data.homeLongitude;
    if (parsed.data.avatarUrl !== undefined) {
      updates.avatarUrl = parsed.data.avatarUrl;
      updates.image = parsed.data.avatarUrl;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, session.userId))
      .returning();
    if (!updated) return c.json({ error: "Account not found." }, 404);
    if (parsed.data.displayName !== undefined) {
      await syncHostEventsSearchText(db, session.userId);
    }
    return c.json({ user: toAuthUser(updated) });
  });

  // --- Public Geocoding & Address Autocomplete (Photon / OpenStreetMap + ViaCEP) ---
  app.get("/api/v1/geo/search", async (c) => {
    const parsed = geoSearchQuerySchema.safeParse({
      q: c.req.query("q"),
      lat: c.req.query("lat"),
      lng: c.req.query("lng"),
      limit: c.req.query("limit"),
      mode: c.req.query("mode"),
      lang:
        c.req.query("lang") ||
        c.req.header("accept-language")?.split(",")[0]?.split(";")[0]?.trim() ||
        undefined,
    });
    if (!parsed.success) {
      return c.json({ places: [] });
    }
    const places = await searchAddresses(parsed.data);
    c.header("Cache-Control", PUBLIC_LONG_CACHE);
    c.header("Vary", "Accept-Language, Accept-Encoding");
    return c.json({ places });
  });

  app.get("/api/v1/geo/reverse", async (c) => {
    const parsed = geoReverseQuerySchema.safeParse({
      lat: c.req.query("lat"),
      lng: c.req.query("lng"),
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid coordinates." }, 400);
    }
    const place = await reverseGeocodePoint(parsed.data.lat, parsed.data.lng);
    c.header("Cache-Control", PUBLIC_LONG_CACHE);
    return c.json({ place });
  });

  app.get("/api/v1/geo/ip", async (c) => {
    const clientIp =
      c.req.header("cf-connecting-ip") ??
      c.req.header("x-forwarded-for") ??
      c.req.header("x-real-ip") ??
      null;
    const location = await lookupIpLocation(clientIp);
    return c.json({ location });
  });

  // --- Events & Personalized Geospatial Discovery ---
  app.get("/api/v1/events", async (c) => {
    const session = await resolveSession(c);
    const anonId = resolveAnonId(c);
    const parsed = discoveryQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: "Invalid discovery query parameters.", details: parsed.error.flatten() }, 400);
    }
    const result = await discoverEventsList(db, parsed.data, session?.userId ?? null, anonId);
    applyPersonalizedCacheHeaders(c, isAnonymousRequest(c, session));
    return c.json({ events: result.events, meta: result.meta });
  });

  // Lightweight GIN-indexed autocomplete for Discovery "What" search (mounted before :slug)
  app.get("/api/v1/events/suggest", async (c) => {
    const session = await resolveSession(c);
    const parsed = eventSuggestQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ inArea: [], otherPlaces: [], categories: [], venues: [] });
    }
    const suggestions = await suggestDiscoveryEvents(db, parsed.data, session?.userId ?? null);
    return c.json(suggestions);
  });

  // --- User Interest Profile & Cross-Platform Behavioral Signals ---
  app.get("/api/v1/profile/interests", async (c) => {
    const session = await resolveSession(c);
    const anonId = resolveAnonId(c);
    if (!session && !anonId) {
      return c.json({ error: "Sign in to view your interest profile." }, 401);
    }
    const computed = await computeViewerInterestProfile(db, session?.userId ?? null, anonId);
    return c.json({ profile: computed.dto });
  });

  app.put("/api/v1/profile/interests", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to save your interests." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = updateInterestsSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid interests payload." },
        400,
      );
    }
    const profile = await saveExplicitUserInterests(db, session.userId, parsed.data);
    return c.json({ profile });
  });

  app.post("/api/v1/signals", async (c) => {
    const session = await resolveSession(c);
    const headerAnonId = resolveAnonId(c);
    const raw = await c.req.json().catch(() => null);
    const parsed = trackSignalBatchSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "Invalid signal batch." }, 400);
    }
    const effectiveAnonId = parsed.data.anonId ?? headerAnonId;
    if (!session && !effectiveAnonId) {
      return c.json({ recorded: 0 });
    }
    const recorded = await recordUserSignals(db, {
      userId: session?.userId ?? null,
      anonId: effectiveAnonId,
      signals: parsed.data.signals,
    });
    return c.json({ recorded }, 201);
  });

  // --- Self-Serve Promotion Campaigns (Payment-Ready) ---
  app.get("/api/v1/campaigns/tiers", (c) => {
    c.header("Cache-Control", PUBLIC_LONG_CACHE);
    return c.json({ tiers: Object.values(CAMPAIGN_TIER_CONFIGS) });
  });

  app.get("/api/v1/campaigns/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to view your campaigns." }, 401);
    const rows = await db
      .select()
      .from(promotionCampaigns)
      .where(eq(promotionCampaigns.ownerId, session.userId))
      .orderBy(desc(promotionCampaigns.createdAt));

    const eventIds = [...new Set(rows.map((r) => r.eventId))];
    const evtRows =
      eventIds.length > 0
        ? await db
            .select({ id: events.id, slug: events.slug, title: events.title })
            .from(events)
            .where(inArray(events.id, eventIds))
        : [];
    const evtMap = new Map(evtRows.map((e) => [e.id, { slug: e.slug, title: e.title }]));

    return c.json({
      campaigns: rows.map((r) => toPromotionCampaignDto(r, evtMap.get(r.eventId))),
    });
  });

  app.get("/api/v1/events/:slug/campaigns", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage promotions." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const canManage = await canUserManageEvent(db, evt, session.userId);
    if (!canManage) return c.json({ error: "Only the host or co-hosts can manage promotions." }, 403);

    const rows = await db
      .select()
      .from(promotionCampaigns)
      .where(eq(promotionCampaigns.eventId, evt.id))
      .orderBy(desc(promotionCampaigns.createdAt));

    return c.json({
      campaigns: rows.map((r) => toPromotionCampaignDto(r, { slug: evt.slug, title: evt.title })),
    });
  });

  app.post("/api/v1/events/:slug/campaigns", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to promote this event." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const canManage = await canUserManageEvent(db, evt, session.userId);
    if (!canManage) return c.json({ error: "Only the host or co-hosts can promote this event." }, 403);

    if (evt.visibility !== "public") {
      return c.json({ error: "Only public events can be promoted." }, 400);
    }
    if (evt.status !== "published") {
      return c.json({ error: "Cancelled events cannot be promoted." }, 400);
    }

    const raw = await c.req.json().catch(() => ({}));
    const parsed = createCampaignSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid campaign configuration." },
        400,
      );
    }

    try {
      const campaign = await createSelfServeCampaign(db, payments, evt, session.userId, parsed.data);
      return c.json({ campaign }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not create campaign." }, 400);
    }
  });

  app.patch("/api/v1/campaigns/:campaignId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to update this campaign." }, 401);
    const campaignId = c.req.param("campaignId");
    const [campaignRow] = await db
      .select()
      .from(promotionCampaigns)
      .where(eq(promotionCampaigns.id, campaignId))
      .limit(1);
    if (!campaignRow) return c.json({ error: "Campaign not found." }, 404);

    const [evt] = await db.select().from(events).where(eq(events.id, campaignRow.eventId)).limit(1);
    const cohosts = evt
      ? await db.select().from(eventCohosts).where(eq(eventCohosts.eventId, evt.id))
      : [];
    const canManage =
      campaignRow.ownerId === session.userId ||
      evt?.hostId === session.userId ||
      cohosts.some((ch) => ch.userId === session.userId);
    if (!canManage) return c.json({ error: "Only the campaign owner or host can update it." }, 403);

    const raw = await c.req.json().catch(() => null);
    const parsed = updateCampaignSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid campaign update." }, 400);
    }

    try {
      const updated = await updateSelfServeCampaign(db, campaignRow, parsed.data, session.userId);
      return c.json({ campaign: updated });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Could not update campaign." }, 400);
    }
  });

  app.get("/api/v1/campaigns/:campaignId/analytics", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to view campaign analytics." }, 401);
    const campaignId = c.req.param("campaignId");
    const [campaignRow] = await db
      .select()
      .from(promotionCampaigns)
      .where(eq(promotionCampaigns.id, campaignId))
      .limit(1);
    if (!campaignRow) return c.json({ error: "Campaign not found." }, 404);

    const [evt] = await db.select().from(events).where(eq(events.id, campaignRow.eventId)).limit(1);
    const cohosts = evt
      ? await db.select().from(eventCohosts).where(eq(eventCohosts.eventId, evt.id))
      : [];
    const canManage =
      campaignRow.ownerId === session.userId ||
      evt?.hostId === session.userId ||
      cohosts.some((ch) => ch.userId === session.userId);
    if (!canManage) return c.json({ error: "Only the campaign owner or host can view analytics." }, 403);

    const analytics = await getCampaignAnalytics(db, campaignRow);
    return c.json(analytics);
  });

  app.post("/api/v1/events", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to create an event." }, 401);

    const raw = await c.req.json().catch(() => null);
    const parsed = createEventSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Check your event details.", details: parsed.error.flatten() }, 400);
    }

    const d = parsed.data;
    const startsAt = new Date(d.startsAt);
    const endsAt = d.endsAt ? new Date(d.endsAt) : null;
    if (endsAt && endsAt.getTime() <= startsAt.getTime()) {
      return c.json({ error: "End time must be after the start time." }, 400);
    }

    let hostingCommunity: typeof communities.$inferSelect | null = null;
    let effectiveVisibility = d.visibility;
    if (d.communityId) {
      const [comm] = await db
        .select()
        .from(communities)
        .where(eq(communities.id, d.communityId))
        .limit(1);
      if (!comm || comm.archivedAt) {
        return c.json({ error: "Community not found or archived." }, 404);
      }
      const membership = await getCommunityMembership(db, comm.id, session.userId);
      if (!canManageCommunityEvents(membership?.role as CommunityRole | undefined)) {
        return c.json(
          { error: "Only community owners and admins can create community events." },
          403,
        );
      }
      if (d.visibility === "friends") {
        return c.json(
          { error: "Community events can be public, members-only, or invite-only." },
          400,
        );
      }
      hostingCommunity = comm;
      // If caller omitted visibility in JSON, follow community default
      const rawObj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      if (!rawObj || rawObj.visibility === undefined) {
        effectiveVisibility = defaultEventVisibilityForCommunity(
          comm.visibility as "public" | "approval" | "invite_only",
        );
      }
    }

    if (d.ticketing) {
      if (startsAt.getTime() <= Date.now()) {
        return c.json({ error: "Paid events need a start time in the future.", code: "event_started" }, 400);
      }
      // Check before inserting so a paid event never ends up created as free.
      try {
        if (hostingCommunity) {
          await ticketing.assertCanSellCommunity(hostingCommunity.id, d.ticketing.currency);
        } else {
          await ticketing.assertCanSell(session.userId, d.ticketing.currency);
        }
      } catch (err) {
        return paymentErrorResponse(c, err);
      }
    }

    const eventId = newId("evt");
    const slug = createEventSlug(d.title);
    const searchText = await computeEventSearchTextForHost(db, session.userId, {
      title: d.title,
      venueName: d.venueName,
      neighborhood: d.neighborhood,
      description: d.description,
      category: d.category,
      communityId: hostingCommunity?.id ?? null,
    });

    await db.insert(events).values({
      id: eventId,
      slug,
      hostId: session.userId,
      communityId: hostingCommunity?.id ?? null,
      title: d.title,
      description: d.description,
      category: d.category,
      coverUrl: d.coverUrl ?? null,
      coverPreset: d.coverPreset,
      startsAt,
      endsAt,
      timezone: d.timezone,
      venueName: d.venueName,
      address: d.address,
      neighborhood: d.neighborhood,
      accessInstructions: d.accessInstructions ?? null,
      revealAddressOnRsvp: d.revealAddressOnRsvp,
      discussionEnabled: d.discussionEnabled,
      latitude: d.latitude,
      longitude: d.longitude,
      visibility: effectiveVisibility,
      capacity: d.capacity ?? null,
      status: "published",
      searchText,
    });

    // Host automatically RSVPs Going
    await db.insert(rsvps).values({
      id: newId("rsvp"),
      eventId,
      userId: session.userId,
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    });

    if (d.cohostIds.length > 0) {
      const uniqueCohosts = [...new Set(d.cohostIds)].filter((uid) => uid !== session.userId);
      if (uniqueCohosts.length > 0) {
        await db.insert(eventCohosts).values(uniqueCohosts.map((userId) => ({ eventId, userId })));
      }
    }

    if (d.initialBringItems.length > 0) {
      await db.insert(eventBringItems).values(
        d.initialBringItems.map((item) => ({
          id: newId("bi"),
          eventId,
          label: item.label,
          quantity: item.quantity,
        })),
      );
    }

    const inviteeSet = new Set<string>(d.inviteUserIds);
    if (d.inviteCircleIds.length > 0) {
      const circleMembers = await db
        .select()
        .from(friendCircleMembers)
        .where(inArray(friendCircleMembers.circleId, d.inviteCircleIds));
      for (const cm of circleMembers) inviteeSet.add(cm.memberUserId);
    }
    inviteeSet.delete(session.userId);
    if (inviteeSet.size > 0) {
      await db.insert(eventInvites).values(
        [...inviteeSet].map((inviteeUserId) => ({
          id: newId("inv"),
          eventId,
          inviterId: session.userId,
          inviteeUserId,
          status: "sent",
        })),
      );
    }

    if (d.ticketing) {
      const [created] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
      await ticketing.updateTicketing(created!, session.userId, {
        mode: "paid",
        priceCents: d.ticketing.priceCents,
        currency: d.ticketing.currency,
        refundPolicy: d.ticketing.refundPolicy,
        confirmRefundAll: false,
      });
    }

    if (hostingCommunity) {
      const memberRows = await db
        .select({ userId: communityMembers.userId })
        .from(communityMembers)
        .where(eq(communityMembers.communityId, hostingCommunity.id));
      await createNotificationsForUsers(
        db,
        memberRows.map((m) => m.userId),
        {
          type: "community_event_created",
          title: `Novo evento em ${hostingCommunity.name}`,
          body: d.title,
          actorId: session.userId,
          communityId: hostingCommunity.id,
          eventId,
          linkPath: `/e/${slug}`,
          excludeUserId: session.userId,
          respectCommunityMute: true,
        },
      );
      sseHub.publishCommunity(hostingCommunity.slug, "event_created");
    }

    if (effectiveVisibility === "public") {
      void notifyIndexNow([eventPublicUrl(slug)], publicWebUrl);
    }

    await analytics.recordServer("event_created", {
      props: { category: d.category, ticketing: d.ticketing ? "paid" : "free", community: Boolean(hostingCommunity) },
      ctx: await analyticsContext(c, true),
    });

    const detail = await loadEventDetail(slug, session.userId);
    return c.json({ event: detail }, 201);
  });

  // --- Technical SEO: lightweight feed for the web sitemap ---
  app.get("/api/v1/sitemap/events", async (c) => {
    const rows = await db
      .select({
        slug: events.slug,
        updatedAt: events.updatedAt,
        startsAt: events.startsAt,
        category: events.category,
        neighborhood: events.neighborhood,
      })
      .from(events)
      .where(and(eq(events.status, "published"), eq(events.visibility, "public"), isNull(events.removedAt)))
      .orderBy(desc(events.updatedAt))
      .limit(5000);
    c.header("Cache-Control", PUBLIC_LONG_CACHE);
    return c.json({
      events: rows.map((r) => ({
        slug: r.slug,
        updatedAt: r.updatedAt.toISOString(),
        startsAt: r.startsAt.toISOString(),
        category: r.category,
        neighborhood: r.neighborhood,
      })),
    });
  });

  function eventPublicUrl(slug: string): string {
    return `${publicWebUrl.replace(/\/+$/, "")}/e/${slug}`;
  }

  app.get("/api/v1/events/:slug", async (c) => {
    const session = await resolveSession(c);
    const slug = c.req.param("slug");
    const guestEmail = c.req.query("guestEmail");
    const [rawEvt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!rawEvt) return c.json({ error: "Event not found." }, 404);

    if (rawEvt.visibility === "members_only" && rawEvt.communityId) {
      const membership = await getCommunityMembership(db, rawEvt.communityId, session?.userId ?? null);
      let isInvited = false;
      if (!membership && session) {
        const [inv] = await db
          .select({ id: eventInvites.id })
          .from(eventInvites)
          .where(and(eq(eventInvites.eventId, rawEvt.id), eq(eventInvites.inviteeUserId, session.userId)))
          .limit(1);
        isInvited = Boolean(inv);
      }
      if (!membership && !isInvited) {
        const [comm] = await db
          .select()
          .from(communities)
          .where(eq(communities.id, rawEvt.communityId))
          .limit(1);
        const communityBadge = comm ? toCommunityBadge(comm) : null;
        return c.json(
          {
            error: "This event is only visible to community members.",
            code: "community_members_only",
            community: communityBadge,
            details: { community: communityBadge },
          },
          403,
        );
      }
    }

    const detail = await loadEventDetail(slug, session?.userId ?? null, guestEmail);
    if (!detail) return c.json({ error: "Event not found." }, 404);
    // Guest-email lookups may reveal RSVP-gated details, so they are never shared-cached.
    applyPersonalizedCacheHeaders(c, !guestEmail && rawEvt.visibility === "public" && isAnonymousRequest(c, session));
    return c.json({ event: detail });
  });

  app.patch("/api/v1/events/:slug", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to edit this event." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const canManage = await canUserManageEvent(db, evt, session.userId);
    if (!canManage) return c.json({ error: "Only the host or co-hosts can edit this event." }, 403);

    const raw = await c.req.json().catch(() => null);
    const parsed = updateEventSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid event update." }, 400);
    }

    const d = parsed.data;
    const updates: Partial<typeof events.$inferInsert> = { updatedAt: new Date() };
    if (d.title !== undefined) updates.title = d.title;
    if (d.description !== undefined) updates.description = d.description;
    if (d.category !== undefined) updates.category = d.category;
    if (d.coverUrl !== undefined) updates.coverUrl = d.coverUrl;
    if (d.coverPreset !== undefined) updates.coverPreset = d.coverPreset;
    if (d.startsAt !== undefined) updates.startsAt = new Date(d.startsAt);
    if (d.endsAt !== undefined) updates.endsAt = d.endsAt ? new Date(d.endsAt) : null;
    if (d.timezone !== undefined) updates.timezone = d.timezone;
    if (d.venueName !== undefined) updates.venueName = d.venueName;
    if (d.address !== undefined) updates.address = d.address;
    if (d.neighborhood !== undefined) updates.neighborhood = d.neighborhood;
    if (d.accessInstructions !== undefined) updates.accessInstructions = d.accessInstructions;
    if (d.revealAddressOnRsvp !== undefined) updates.revealAddressOnRsvp = d.revealAddressOnRsvp;
    if (d.discussionEnabled !== undefined) updates.discussionEnabled = d.discussionEnabled;
    if (d.latitude !== undefined) updates.latitude = d.latitude;
    if (d.longitude !== undefined) updates.longitude = d.longitude;
    if (d.visibility !== undefined) updates.visibility = d.visibility;
    if (d.capacity !== undefined) updates.capacity = d.capacity;
    if (d.status !== undefined) updates.status = d.status;
    if (
      d.title !== undefined ||
      d.description !== undefined ||
      d.category !== undefined ||
      d.venueName !== undefined ||
      d.neighborhood !== undefined
    ) {
      updates.searchText = await computeEventSearchTextForHost(db, evt.hostId, {
        title: d.title ?? evt.title,
        venueName: d.venueName ?? evt.venueName,
        neighborhood: d.neighborhood ?? evt.neighborhood,
        description: d.description ?? evt.description,
        category: (d.category ?? evt.category) as EventCategory,
        communityId: evt.communityId,
      });
    }

    await db.update(events).set(updates).where(eq(events.id, evt.id));

    if (d.cohostIds !== undefined) {
      const nextCohostIds = [...new Set(d.cohostIds)].filter((uid) => uid !== evt.hostId);
      await db.delete(eventCohosts).where(eq(eventCohosts.eventId, evt.id));
      if (nextCohostIds.length > 0) {
        await db.insert(eventCohosts).values(
          nextCohostIds.map((userId) => ({
            eventId: evt.id,
            userId,
          })),
        );
      }
    }

    if (d.status === "cancelled" && evt.status !== "cancelled") {
      await ticketing.refundAllForEvent(evt, "event_cancelled", session.userId);
    }
    if (d.capacity !== undefined) {
      if (evt.ticketingMode === "paid") {
        await ticketing.sweep(evt.id);
      } else {
        await reconcileWaitlist(db, evt.id, d.capacity ?? null);
      }
    }

    sseHub.publish(slug, "event_updated");
    if ((d.visibility ?? evt.visibility) === "public") {
      void notifyIndexNow([eventPublicUrl(slug)], publicWebUrl);
    }
    const detail = await loadEventDetail(slug, session.userId);
    return c.json({ event: detail });
  });

  app.delete("/api/v1/events/:slug", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to delete this event." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);
    const canDeleteEvent = evt.communityId
      ? await canUserManageEvent(db, evt, session.userId)
      : evt.hostId === session.userId;
    if (!canDeleteEvent) {
      return c.json({ error: "Only the event host can delete this event." }, 403);
    }
    // Buyers get their money back before the event (and its seats) disappear.
    await ticketing.refundAllForEvent(evt, "event_deleted", session.userId);
    await db.delete(events).where(eq(events.id, evt.id));
    return c.body(null, 204);
  });

  // "Run it back" — Clone event for a new date & optionally pre-invite previous attendees
  app.post("/api/v1/events/:slug/clone", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to run this plan back." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = cloneEventSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "Pick a valid date and time for the new event." }, 400);
    }

    const newEventId = newId("evt");
    const newTitle = parsed.data.title ?? evt.title;
    const newSlug = createEventSlug(newTitle);
    const clonedSearchText = await computeEventSearchTextForHost(db, session.userId, {
      title: newTitle,
      venueName: evt.venueName,
      neighborhood: evt.neighborhood,
      description: evt.description,
      category: evt.category as EventCategory,
    });

    await db.insert(events).values({
      id: newEventId,
      slug: newSlug,
      hostId: session.userId,
      title: newTitle,
      description: evt.description,
      category: evt.category,
      coverUrl: evt.coverUrl,
      coverPreset: evt.coverPreset,
      startsAt: new Date(parsed.data.startsAt),
      endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null,
      timezone: evt.timezone,
      venueName: evt.venueName,
      address: evt.address,
      neighborhood: evt.neighborhood,
      accessInstructions: evt.accessInstructions,
      revealAddressOnRsvp: evt.revealAddressOnRsvp,
      discussionEnabled: evt.discussionEnabled,
      latitude: evt.latitude,
      longitude: evt.longitude,
      visibility: evt.visibility,
      capacity: evt.capacity,
      status: "published",
      searchText: clonedSearchText,
    });

    await db.insert(rsvps).values({
      id: newId("rsvp"),
      eventId: newEventId,
      userId: session.userId,
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    });

    if (parsed.data.invitePreviousAttendees) {
      const prevRsvps = await db
        .select()
        .from(rsvps)
        .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.status, "going")));
      const inviteRows = prevRsvps
        .filter((r) => r.userId !== session.userId && (r.userId || r.guestEmail))
        .map((r) => ({
          id: newId("inv"),
          eventId: newEventId,
          inviterId: session.userId,
          inviteeUserId: r.userId,
          inviteeEmail: r.userId ? null : r.guestEmail,
          status: "sent",
        }));
      if (inviteRows.length > 0) {
        await db.insert(eventInvites).values(inviteRows);
      }
    }

    if (evt.visibility === "public") {
      void notifyIndexNow([eventPublicUrl(newSlug)], publicWebUrl);
    }

    // A run-back is published as a new free event (ticketing isn't cloned).
    await analytics.recordServer("event_created", {
      props: { category: evt.category, ticketing: "free", community: false },
      ctx: await analyticsContext(c, true),
    });

    const detail = await loadEventDetail(newSlug, session.userId);
    return c.json({ event: detail }, 201);
  });

  // --- Realtime SSE Stream ---
  app.get("/api/v1/events/:slug/stream", (c) => {
    const slug = c.req.param("slug");
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: "connected", data: JSON.stringify({ slug }) });
      const unsubscribe = sseHub.subscribe(slug, (packet) => {
        void stream.writeSSE({ event: "update", data: JSON.stringify(packet) });
      });
      const heartbeat = setInterval(() => {
        void stream.writeSSE({ event: "ping", data: "ok" });
      }, 25000);
      stream.onAbort(() => {
        clearInterval(heartbeat);
        unsubscribe();
      });
      await new Promise<void>(() => {
        // Keep stream open until client disconnects
      });
    });
  });

  // --- RSVPs (Authenticated + Zero-Friction Guest + Capacity & Auto-Waitlist) ---
  app.post("/api/v1/events/:slug/rsvp", async (c) => {
    const session = await resolveSession(c);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt || evt.removedAt) return c.json({ error: "Event not found." }, 404);
    if (evt.status === "cancelled") {
      return c.json({ error: "This event has been cancelled." }, 400);
    }
    if (evt.visibility === "members_only" && evt.communityId) {
      if (!session) {
        return c.json({ error: "Sign in and join the community to RSVP.", code: "community_members_only" }, 403);
      }
      const membership = await getCommunityMembership(db, evt.communityId, session.userId);
      if (!membership) {
        return c.json({ error: "Join the community to RSVP to this event.", code: "community_members_only" }, 403);
      }
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = upsertRsvpSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid RSVP payload." }, 400);
    }

    const { status: requestedStatus, plusOnes, note, guestName, guestEmail } = parsed.data;
    const normalizedGuestEmail = guestEmail?.trim().toLowerCase() ?? null;

    if (evt.ticketingMode === "paid") {
      if (!session) {
        return c.json({ error: "Sign in to get a ticket.", code: "sign_in_required" }, 401);
      }
      try {
        await ticketing.applyPaidRsvp(evt, session.userId, requestedStatus, note);
      } catch (err) {
        return paymentErrorResponse(c, err);
      }
      sseHub.publish(slug, "rsvp_updated");
      const paidDetail = await loadEventDetail(slug, session.userId);
      return c.json({
        rsvp: paidDetail?.attendees.find((a) => a.userId === session.userId),
        promotedWaitlist: false,
        event: paidDetail,
      });
    }

    if (!session && (!guestName || !normalizedGuestEmail)) {
      return c.json({ error: "Enter your name and email to RSVP as a guest." }, 400);
    }

    const allEventRsvps = await db
      .select()
      .from(rsvps)
      .where(eq(rsvps.eventId, evt.id))
      .orderBy(asc(rsvps.createdAt));

    const existing = session
      ? allEventRsvps.find((r) => r.userId === session.userId)
      : allEventRsvps.find((r) => r.guestEmail?.toLowerCase() === normalizedGuestEmail);

    const otherGoingSeats = allEventRsvps
      .filter((r) => r.status === "going" && r.id !== existing?.id)
      .reduce((sum, r) => sum + 1 + r.plusOnes, 0);

    const requestedSeats = 1 + plusOnes;
    let finalStatus: "going" | "maybe" | "cant_go" | "waitlisted" = requestedStatus;
    let waitlistPosition: number | null = null;

    if (requestedStatus === "going" && evt.capacity !== null) {
      if (otherGoingSeats + requestedSeats > evt.capacity) {
        finalStatus = "waitlisted";
        const maxPos = allEventRsvps.reduce((m, r) => Math.max(m, r.waitlistPosition ?? 0), 0);
        waitlistPosition = existing?.status === "waitlisted" && existing.waitlistPosition
          ? existing.waitlistPosition
          : maxPos + 1;
      }
    }

    let rsvpId: string;
    if (existing) {
      rsvpId = existing.id;
      await db
        .update(rsvps)
        .set({
          status: finalStatus,
          plusOnes: finalStatus === "cant_go" ? 0 : plusOnes,
          note: note ?? existing.note,
          guestName: session ? existing.guestName : (guestName ?? existing.guestName),
          waitlistPosition,
          updatedAt: new Date(),
        })
        .where(eq(rsvps.id, existing.id));
    } else {
      rsvpId = newId("rsvp");
      await db.insert(rsvps).values({
        id: rsvpId,
        eventId: evt.id,
        userId: session?.userId ?? null,
        guestName: session ? null : guestName,
        guestEmail: session ? null : normalizedGuestEmail,
        status: finalStatus,
        plusOnes: finalStatus === "cant_go" ? 0 : plusOnes,
        note: note ?? null,
        waitlistPosition,
        checkInToken: generateOpaqueToken(12),
      });
    }

    // Mark any pending invite as accepted/declined
    if (session) {
      await db
        .update(eventInvites)
        .set({ status: finalStatus === "cant_go" ? "declined" : "accepted" })
        .where(and(eq(eventInvites.eventId, evt.id), eq(eventInvites.inviteeUserId, session.userId)));
    }

    // Auto-promote waitlisted guests if seats freed up
    const promotedWaitlist = await reconcileWaitlist(db, evt.id, evt.capacity);

    // Attribute conversion to any active promotion campaign on this event
    const rsvpViewerKey = session?.userId ?? resolveAnonId(c) ?? normalizedGuestEmail ?? rsvpId;
    if (finalStatus === "going" || finalStatus === "maybe" || finalStatus === "waitlisted") {
      await attributeRsvpToActiveCampaign(db, evt.id, rsvpViewerKey);
    }

    // Count new answers and changes of mind, not re-saves of the same answer (e.g. a note edit).
    if (existing?.status !== finalStatus) {
      await analytics.recordServer("rsvp_submitted", {
        props: { status: finalStatus, isGuest: !session },
        ctx: await analyticsContext(c, Boolean(session)),
      });
    }

    sseHub.publish(slug, "rsvp_updated");
    const detail = await loadEventDetail(slug, session?.userId ?? null, normalizedGuestEmail);
    const updatedAttendee = detail?.attendees.find((a) => a.id === rsvpId);
    return c.json({
      rsvp: updatedAttendee,
      promotedWaitlist,
      event: detail,
    });
  });

  // --- Attendee Check-in (host/co-host for personal events, owner/admin for community events) ---
  app.post("/api/v1/events/:slug/check-in", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to check attendees in." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    if (!(await canUserManageEvent(db, evt, session.userId))) {
      return c.json({ error: "You don't have permission to check people in at this event." }, 403);
    }

    const raw = (await c.req.json().catch(() => null)) as { token?: string; rsvpId?: string } | null;
    const rawToken = raw?.token?.trim().replace(/^festita-checkin:/, "") ?? "";
    const rsvpIdParam = raw?.rsvpId?.trim() ?? "";
    if (!rawToken && !rsvpIdParam) {
      return c.json({ error: "Provide a check-in token or RSVP id." }, 400);
    }

    const [target] = await db
      .select()
      .from(rsvps)
      .where(
        and(
          eq(rsvps.eventId, evt.id),
          rawToken ? or(eq(rsvps.checkInToken, rawToken), eq(rsvps.id, rawToken)) : eq(rsvps.id, rsvpIdParam),
        ),
      )
      .limit(1);
    if (!target || target.status !== "going") {
      return c.json({ error: "Attendee pass not found." }, 404);
    }

    const checkedInAt = target.checkedInAt ?? new Date();
    if (!target.checkedInAt) {
      await db.update(rsvps).set({ checkedInAt, updatedAt: checkedInAt }).where(eq(rsvps.id, target.id));
    }
    sseHub.publish(slug, "rsvp_updated");
    return c.json({ ok: true, rsvpId: target.id, checkedInAt: checkedInAt.toISOString() });
  });

  // --- Invites ---
  app.post("/api/v1/events/:slug/invites", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to send invites." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = sendInvitesSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Invalid invite list." }, 400);

    const targetUserIds = new Set<string>(parsed.data.userIds);
    if (parsed.data.circleIds.length > 0) {
      const members = await db
        .select()
        .from(friendCircleMembers)
        .where(inArray(friendCircleMembers.circleId, parsed.data.circleIds));
      for (const m of members) targetUserIds.add(m.memberUserId);
    }
    targetUserIds.delete(session.userId);
    // No direct invites to or from people with a block between them.
    const blockedPeers = await getBlockedPeerIds(db, session.userId);
    for (const id of blockedPeers) targetUserIds.delete(id);

    const existingInvites = await db.select().from(eventInvites).where(eq(eventInvites.eventId, evt.id));
    const alreadyInvitedUsers = new Set(existingInvites.map((i) => i.inviteeUserId).filter(Boolean));
    const alreadyInvitedEmails = new Set(existingInvites.map((i) => i.inviteeEmail?.toLowerCase()).filter(Boolean));

    const toInsert: (typeof eventInvites.$inferInsert)[] = [];
    for (const uid of targetUserIds) {
      if (!alreadyInvitedUsers.has(uid)) {
        toInsert.push({
          id: newId("inv"),
          eventId: evt.id,
          inviterId: session.userId,
          inviteeUserId: uid,
          status: "sent",
        });
      }
    }
    for (const rawEmail of parsed.data.emails) {
      const email = rawEmail.toLowerCase();
      if (!alreadyInvitedEmails.has(email)) {
        const [matchedUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (matchedUser && blockedPeers.has(matchedUser.id)) continue;
        toInsert.push({
          id: newId("inv"),
          eventId: evt.id,
          inviterId: session.userId,
          inviteeUserId: matchedUser?.id ?? null,
          inviteeEmail: matchedUser ? null : email,
          status: "sent",
        });
      }
    }

    if (toInsert.length > 0) {
      await db.insert(eventInvites).values(toInsert);
    }

    return c.json({ sentCount: toInsert.length });
  });

  // --- Event Hub: Broadcasts, Polls, Bring List, Comments ---
  app.post("/api/v1/events/:slug/broadcasts", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to post a host broadcast." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const canManage = await canUserManageEvent(db, evt, session.userId);
    if (!canManage) return c.json({ error: "Only the host or co-hosts can pin broadcasts." }, 403);

    const raw = await c.req.json().catch(() => null);
    const parsed = createBroadcastSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Write a short update message." }, 400);

    const id = newId("bc");
    const [inserted] = await db
      .insert(eventBroadcasts)
      .values({
        id,
        eventId: evt.id,
        authorId: session.userId,
        message: parsed.data.message,
        pinned: parsed.data.pinned,
      })
      .returning();

    const [author] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    sseHub.publish(slug, "broadcast_added");
    return c.json(
      {
        broadcast: {
          id: inserted!.id,
          message: inserted!.message,
          pinned: inserted!.pinned,
          author: toUserSummary(author!),
          createdAt: inserted!.createdAt.toISOString(),
        },
      },
      201,
    );
  });

  app.delete("/api/v1/events/:slug/broadcasts/:broadcastId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage announcements." }, 401);
    const slug = c.req.param("slug");
    const broadcastId = c.req.param("broadcastId");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const canManage = await canUserManageEvent(db, evt, session.userId);
    if (!canManage) return c.json({ error: "Only the host or co-hosts can delete announcements." }, 403);

    const deleted = await db
      .delete(eventBroadcasts)
      .where(and(eq(eventBroadcasts.id, broadcastId), eq(eventBroadcasts.eventId, evt.id)))
      .returning();
    if (deleted.length === 0) return c.json({ error: "Announcement not found." }, 404);

    sseHub.publish(slug, "broadcast_added");
    return c.body(null, 204);
  });

  app.post("/api/v1/events/:slug/polls", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to create a poll." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = createPollSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Add a question and at least 2 options." }, 400);

    const pollId = newId("poll");
    const [poll] = await db
      .insert(eventPolls)
      .values({
        id: pollId,
        eventId: evt.id,
        authorId: session.userId,
        question: parsed.data.question,
        allowMultiple: parsed.data.allowMultiple,
      })
      .returning();

    const optValues = parsed.data.options.map((label, idx) => ({
      id: newId("popt"),
      pollId,
      label,
      sortOrder: idx,
    }));
    await db.insert(eventPollOptions).values(optValues);

    sseHub.publish(slug, "poll_updated");
    return c.json(
      {
        poll: {
          id: poll!.id,
          question: poll!.question,
          allowMultiple: poll!.allowMultiple,
          totalVotes: 0,
          options: optValues.map((o) => ({
            id: o.id,
            label: o.label,
            voteCount: 0,
            votedByMe: false,
          })),
          createdAt: poll!.createdAt.toISOString(),
        },
      },
      201,
    );
  });

  app.post("/api/v1/events/:slug/polls/:pollId/vote", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to vote in polls." }, 401);
    const slug = c.req.param("slug");
    const pollId = c.req.param("pollId");
    const [poll] = await db.select().from(eventPolls).where(eq(eventPolls.id, pollId)).limit(1);
    if (!poll) return c.json({ error: "Poll not found." }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = votePollSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Select a poll option." }, 400);

    const [opt] = await db
      .select()
      .from(eventPollOptions)
      .where(and(eq(eventPollOptions.id, parsed.data.optionId), eq(eventPollOptions.pollId, pollId)))
      .limit(1);
    if (!opt) return c.json({ error: "Poll option not found." }, 404);

    const existingVote = await db
      .select()
      .from(eventPollVotes)
      .where(
        and(
          eq(eventPollVotes.pollId, pollId),
          eq(eventPollVotes.optionId, opt.id),
          eq(eventPollVotes.userId, session.userId),
        ),
      )
      .limit(1);

    if (existingVote.length > 0) {
      await db
        .delete(eventPollVotes)
        .where(
          and(
            eq(eventPollVotes.pollId, pollId),
            eq(eventPollVotes.optionId, opt.id),
            eq(eventPollVotes.userId, session.userId),
          ),
        );
    } else {
      if (!poll.allowMultiple) {
        await db
          .delete(eventPollVotes)
          .where(and(eq(eventPollVotes.pollId, pollId), eq(eventPollVotes.userId, session.userId)));
      }
      await db.insert(eventPollVotes).values({
        pollId,
        optionId: opt.id,
        userId: session.userId,
      });
    }

    sseHub.publish(slug, "poll_updated");
    const detail = await loadEventDetail(slug, session.userId);
    const updatedPoll = detail?.polls.find((p) => p.id === pollId);
    return c.json({ poll: updatedPoll });
  });

  app.delete("/api/v1/events/:slug/polls/:pollId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage polls." }, 401);
    const slug = c.req.param("slug");
    const pollId = c.req.param("pollId");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const [poll] = await db
      .select()
      .from(eventPolls)
      .where(and(eq(eventPolls.id, pollId), eq(eventPolls.eventId, evt.id)))
      .limit(1);
    if (!poll) return c.json({ error: "Poll not found." }, 404);

    const canManage = (await canUserManageEvent(db, evt, session.userId)) || poll.authorId === session.userId;
    if (!canManage) return c.json({ error: "Only the host, co-hosts, or poll author can delete this poll." }, 403);

    await db.delete(eventPolls).where(eq(eventPolls.id, poll.id));
    sseHub.publish(slug, "poll_updated");
    return c.body(null, 204);
  });

  app.post("/api/v1/events/:slug/bring-items", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to add items to the bring list." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = createBringItemSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Enter an item name." }, 400);

    const [item] = await db
      .insert(eventBringItems)
      .values({
        id: newId("bi"),
        eventId: evt.id,
        label: parsed.data.label,
        quantity: parsed.data.quantity,
      })
      .returning();

    sseHub.publish(slug, "bring_updated");
    return c.json(
      {
        item: {
          id: item!.id,
          label: item!.label,
          quantity: item!.quantity,
          claimedByUserId: item!.claimedByUserId,
          claimedByName: item!.claimedByName,
        },
      },
      201,
    );
  });

  app.post("/api/v1/events/:slug/bring-items/:itemId/claim", async (c) => {
    const session = await resolveSession(c);
    const slug = c.req.param("slug");
    const itemId = c.req.param("itemId");
    const raw = await c.req.json().catch(() => ({}));
    const parsed = claimBringItemSchema.safeParse(raw);
    const guestName = parsed.success ? parsed.data.guestName : undefined;

    if (!session && !guestName) {
      return c.json({ error: "Sign in or enter your name to claim this item." }, 400);
    }

    const [item] = await db
      .select()
      .from(eventBringItems)
      .where(eq(eventBringItems.id, itemId))
      .limit(1);
    if (!item) return c.json({ error: "Item not found." }, 404);

    let claimerName = guestName ?? "Guest";
    if (session) {
      const [u] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
      claimerName = u?.displayName ?? session.handle;
    }

    const isUnclaiming =
      (session && item.claimedByUserId === session.userId) ||
      (!session && item.claimedByName === guestName);

    if (item.claimedByName && !isUnclaiming) {
      return c.json({ error: `Already claimed by ${item.claimedByName}.` }, 409);
    }

    const [updated] = await db
      .update(eventBringItems)
      .set({
        claimedByUserId: isUnclaiming ? null : (session?.userId ?? null),
        claimedByName: isUnclaiming ? null : claimerName,
      })
      .where(eq(eventBringItems.id, item.id))
      .returning();

    sseHub.publish(slug, "bring_updated");
    return c.json({
      item: {
        id: updated!.id,
        label: updated!.label,
        quantity: updated!.quantity,
        claimedByUserId: updated!.claimedByUserId,
        claimedByName: updated!.claimedByName,
      },
    });
  });

  app.delete("/api/v1/events/:slug/bring-items/:itemId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage bring list items." }, 401);
    const slug = c.req.param("slug");
    const itemId = c.req.param("itemId");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const canManage = await canUserManageEvent(db, evt, session.userId);
    if (!canManage) return c.json({ error: "Only the host or co-hosts can remove bring list items." }, 403);

    const deleted = await db
      .delete(eventBringItems)
      .where(and(eq(eventBringItems.id, itemId), eq(eventBringItems.eventId, evt.id)))
      .returning();
    if (deleted.length === 0) return c.json({ error: "Item not found." }, 404);

    sseHub.publish(slug, "bring_updated");
    return c.body(null, 204);
  });

  // --- Event chat (messenger timeline; posting, replying and reacting need an account) ---
  async function loadChatEvent(c: Context, slug: string) {
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt || evt.removedAt) return { error: c.json({ error: "Event not found." }, 404) } as const;
    if (!evt.discussionEnabled) {
      return { error: c.json({ error: "The host turned off the chat for this event." }, 403) } as const;
    }
    return { evt } as const;
  }

  async function findLiveMessage(eventId: string, messageId: string) {
    const [row] = await db
      .select()
      .from(eventComments)
      .where(and(eq(eventComments.id, messageId), eq(eventComments.eventId, eventId), isNull(eventComments.deletedAt)))
      .limit(1);
    return row ?? null;
  }

  app.get("/api/v1/events/:slug/messages", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to open the chat." }, 401);
    const loaded = await loadChatEvent(c, c.req.param("slug"));
    if ("error" in loaded) return loaded.error;
    const { messages, count } = await listChatMessages(db, loaded.evt, session.userId);
    applyPersonalizedCacheHeaders(c, false);
    return c.json({ messages, count });
  });

  app.post("/api/v1/events/:slug/messages", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to join the chat." }, 401);
    const slug = c.req.param("slug");
    const loaded = await loadChatEvent(c, slug);
    if ("error" in loaded) return loaded.error;
    const { evt } = loaded;

    const raw = await c.req.json().catch(() => null);
    const parsed = createChatMessageSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Write a message before sending." }, 400);

    let parentId: string | null = null;
    if (parsed.data.replyToId) {
      const quoted = await findLiveMessage(evt.id, parsed.data.replyToId);
      if (!quoted) return c.json({ error: "The message you replied to was removed." }, 404);
      parentId = quoted.id;
    }

    const [inserted] = await db
      .insert(eventComments)
      .values({ id: newId("cmt"), eventId: evt.id, authorId: session.userId, parentId, body: parsed.data.body })
      .returning();

    sseHub.publish(slug, "comment_added");
    return c.json({ message: { id: inserted!.id } }, 201);
  });

  app.delete("/api/v1/events/:slug/messages/:messageId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to delete messages." }, 401);
    const slug = c.req.param("slug");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt) return c.json({ error: "Event not found." }, 404);

    const message = await findLiveMessage(evt.id, c.req.param("messageId"));
    if (!message) return c.json({ error: "Message not found." }, 404);

    const canDelete = (await canUserManageEvent(db, evt, session.userId)) || message.authorId === session.userId;
    if (!canDelete) return c.json({ error: "Only the host, co-hosts, or the author can delete this message." }, 403);

    // Soft delete so replies that quoted it can say "Message removed".
    await db.update(eventComments).set({ deletedAt: new Date() }).where(eq(eventComments.id, message.id));
    await db.delete(eventCommentReactions).where(eq(eventCommentReactions.commentId, message.id));
    sseHub.publish(slug, "comment_added");
    return c.body(null, 204);
  });

  app.post("/api/v1/events/:slug/messages/:messageId/reactions", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to react." }, 401);
    const slug = c.req.param("slug");
    const loaded = await loadChatEvent(c, slug);
    if ("error" in loaded) return loaded.error;

    const raw = await c.req.json().catch(() => null);
    const parsed = toggleChatReactionSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Pick one of the chat reactions." }, 400);

    const message = await findLiveMessage(loaded.evt.id, c.req.param("messageId"));
    if (!message) return c.json({ error: "Message not found." }, 404);

    const mine = and(
      eq(eventCommentReactions.commentId, message.id),
      eq(eventCommentReactions.userId, session.userId),
      eq(eventCommentReactions.emoji, parsed.data.emoji),
    );
    const [existing] = await db.select().from(eventCommentReactions).where(mine).limit(1);
    if (existing) {
      await db.delete(eventCommentReactions).where(mine);
    } else {
      await db
        .insert(eventCommentReactions)
        .values({ commentId: message.id, userId: session.userId, emoji: parsed.data.emoji });
    }

    sseHub.publish(slug, "comment_added");
    return c.json({ reactions: await listMessageReactions(db, message.id, session.userId) });
  });

  // --- Calendar Integration (.ics + Personal Live webcal:// Feed + Schedule) ---
  app.get("/api/v1/calendar/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to view your calendar." }, 401);

    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user) return c.json({ error: "Account not found." }, 404);

    const friendIds = await getAcceptedFriendIds(db, session.userId);
    const [myRsvps, myHosted, myCohosted, myInvites, myAdminCommunities] = await Promise.all([
      db.select().from(rsvps).where(eq(rsvps.userId, session.userId)),
      db.select().from(events).where(eq(events.hostId, session.userId)),
      db.select().from(eventCohosts).where(eq(eventCohosts.userId, session.userId)),
      db.select().from(eventInvites).where(eq(eventInvites.inviteeUserId, session.userId)),
      db
        .select({ communityId: communityMembers.communityId })
        .from(communityMembers)
        .where(and(eq(communityMembers.userId, session.userId), inArray(communityMembers.role, ["owner", "admin"]))),
    ]);

    const adminCommIds = myAdminCommunities.map((c) => c.communityId);
    const myCommunityHosted =
      adminCommIds.length > 0
        ? await db.select().from(events).where(inArray(events.communityId, adminCommIds))
        : [];

    const allIds = new Set<string>([
      ...myRsvps.map((r) => r.eventId),
      ...myHosted.map((e) => e.id),
      ...myCohosted.map((ch) => ch.eventId),
      ...myInvites.map((inv) => inv.eventId),
      ...myCommunityHosted.map((e) => e.id),
    ]);

    const eventRows =
      allIds.size > 0
        ? await db
            .select()
            .from(events)
            .where(and(inArray(events.id, [...allIds]), isNull(events.removedAt)))
            .orderBy(asc(events.startsAt))
        : [];

    const cards = await buildEventCards(db, eventRows, session.userId, friendIds);
    const cardMap = new Map(cards.map((card) => [card.id, card]));
    const nowMs = Date.now();

    const hostingIds = new Set([
      ...myHosted.filter((e) => !e.communityId).map((e) => e.id),
      ...myCohosted.map((ch) => ch.eventId),
      ...myCommunityHosted.map((e) => e.id),
    ]);
    const activeRsvpIds = new Set(
      myRsvps.filter((r) => r.status === "going" || r.status === "maybe" || r.status === "waitlisted").map((r) => r.eventId),
    );
    const invitedOnlyIds = new Set(
      myInvites.filter((inv) => !activeRsvpIds.has(inv.eventId)).map((inv) => inv.eventId),
    );

    const upcoming = cards.filter(
      (e) => activeRsvpIds.has(e.id) && e.status === "published" && new Date(e.startsAt).getTime() >= nowMs - 3 * 3600 * 1000,
    );
    const hosting = cards.filter((e) => hostingIds.has(e.id));
    const invited = [...invitedOnlyIds]
      .map((id) => cardMap.get(id))
      .filter((e): e is NonNullable<typeof e> => Boolean(e && e.status === "published"));
    const past = cards.filter(
      (e) => (activeRsvpIds.has(e.id) || hostingIds.has(e.id)) && new Date(e.startsAt).getTime() < nowMs - 3 * 3600 * 1000,
    );

    const feedPath = `/api/v1/calendar/feed/${user.calendarToken}.ics`;
    const calendarFeedUrl = `${publicApiUrl.replace(/\/+$/, "")}${feedPath}`;
    const webcalUrl = calendarFeedUrl.replace(/^https?:\/\//, "webcal://");

    return c.json({
      upcoming,
      hosting,
      invited,
      past,
      calendarFeedUrl,
      webcalUrl,
    });
  });

  app.get("/api/v1/calendar/event/:slugIcs", async (c) => {
    const rawParam = c.req.param("slugIcs");
    const slug = rawParam.endsWith(".ics") ? rawParam.slice(0, -4) : rawParam;
    const session = await resolveSession(c);
    const guestEmail = c.req.query("guestEmail");
    const detail = await loadEventDetail(slug, session?.userId ?? null, guestEmail);
    if (!detail) return c.json({ error: "Event not found." }, 404);

    const location = detail.addressHidden
      ? `${detail.neighborhood} (RSVP Going on Festita for exact address)`
      : [detail.venueName, detail.address].filter(Boolean).join(" — ");

    const ics = buildEventIcs({
      id: detail.id,
      slug: detail.slug,
      title: detail.title,
      description: detail.description,
      startsAt: detail.startsAt,
      endsAt: detail.endsAt,
      location,
      url: `${publicWebUrl.replace(/\/+$/, "")}/e/${detail.slug}`,
    });

    return new Response(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${detail.slug}.ics"`,
      },
    });
  });

  app.get("/api/v1/calendar/feed/:tokenIcs", async (c) => {
    const rawParam = c.req.param("tokenIcs");
    const token = rawParam.endsWith(".ics") ? rawParam.slice(0, -4) : rawParam;
    const [user] = await db.select().from(users).where(eq(users.calendarToken, token)).limit(1);
    if (!user) return c.json({ error: "Calendar feed not found." }, 404);

    const goingRsvps = await db
      .select()
      .from(rsvps)
      .where(and(eq(rsvps.userId, user.id), eq(rsvps.status, "going")));
    const eventIds = goingRsvps.map((r) => r.eventId);

    const goingEvents =
      eventIds.length > 0
        ? await db
            .select()
            .from(events)
            .where(and(inArray(events.id, eventIds), eq(events.status, "published"), isNull(events.removedAt)))
            .orderBy(asc(events.startsAt))
        : [];

    const ics = buildCalendarFeedIcs(
      goingEvents.map((e) => ({
        id: e.id,
        slug: e.slug,
        title: e.title,
        description: e.description,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        location: [e.venueName, e.address].filter(Boolean).join(" — "),
        url: `${publicWebUrl.replace(/\/+$/, "")}/e/${e.slug}`,
      })),
      `${user.displayName}'s Festita`,
    );

    return new Response(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  });

  // --- Friends & Circles ---
  app.get("/api/v1/friends", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to view your friends." }, 401);

    const rows = await db
      .select()
      .from(friendships)
      .where(or(eq(friendships.requesterId, session.userId), eq(friendships.addresseeId, session.userId)))
      .orderBy(desc(friendships.createdAt));

    const otherIds = rows.map((r) => (r.requesterId === session.userId ? r.addresseeId : r.requesterId));
    const userRows =
      otherIds.length > 0 ? await db.select().from(users).where(inArray(users.id, otherIds)) : [];
    const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));

    const friends: FriendshipDto[] = rows
      .map((r) => {
        const otherId = r.requesterId === session.userId ? r.addresseeId : r.requesterId;
        const friend = userMap.get(otherId);
        if (!friend) return null;
        return {
          id: r.id,
          status: r.status as "pending" | "accepted",
          direction: r.requesterId === session.userId ? ("outgoing" as const) : ("incoming" as const),
          friend,
          createdAt: r.createdAt.toISOString(),
        };
      })
      .filter((x): x is FriendshipDto => x !== null);

    const connectedSet = new Set([session.userId, ...otherIds]);
    const allUsers = await db
      .select()
      .from(users)
      .where(
        and(
          ne(users.id, session.userId),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          noBlockBetween(session.userId, users.id),
        ),
      )
      .limit(20);
    const suggestions = allUsers.filter((u) => !connectedSet.has(u.id)).slice(0, 6).map(toUserSummary);

    return c.json({ friends, suggestions });
  });

  app.get("/api/v1/friends/search", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to search people." }, 401);
    const q = (c.req.query("q") ?? "").trim();
    if (!q) return c.json({ users: [] });

    const pattern = `%${q}%`;
    const matched = await db
      .select()
      .from(users)
      .where(
        and(
          ne(users.id, session.userId),
          isNull(users.deletedAt),
          noBlockBetween(session.userId, users.id),
          or(ilike(users.handle, pattern), ilike(users.displayName, pattern)),
        ),
      )
      .limit(12);

    return c.json({ users: matched.map(toUserSummary) });
  });

  app.post("/api/v1/friends/request", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to add friends." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = friendRequestSchema.safeParse(raw);
    if (!parsed.success || (!parsed.data.targetUserId && !parsed.data.handle)) {
      return c.json({ error: "Specify a friend to invite." }, 400);
    }

    const [target] = parsed.data.targetUserId
      ? await db.select().from(users).where(eq(users.id, parsed.data.targetUserId)).limit(1)
      : await db.select().from(users).where(eq(users.handle, parsed.data.handle!)).limit(1);

    if (!target || target.deletedAt || target.suspendedAt) return c.json({ error: "Person not found." }, 404);
    if (target.id === session.userId) return c.json({ error: "You cannot add yourself." }, 400);
    if (await isBlockedEitherWay(db, session.userId, target.id)) {
      return c.json({ error: "You can't add this person.", code: "blocked" }, 403);
    }

    const [existing] = await db
      .select()
      .from(friendships)
      .where(
        or(
          and(eq(friendships.requesterId, session.userId), eq(friendships.addresseeId, target.id)),
          and(eq(friendships.requesterId, target.id), eq(friendships.addresseeId, session.userId)),
        ),
      )
      .limit(1);

    if (existing) {
      return c.json({
        friendship: {
          id: existing.id,
          status: existing.status,
          direction: existing.requesterId === session.userId ? "outgoing" : "incoming",
          friend: toUserSummary(target),
          createdAt: existing.createdAt.toISOString(),
        },
      });
    }

    const [created] = await db
      .insert(friendships)
      .values({
        id: newId("fr"),
        requesterId: session.userId,
        addresseeId: target.id,
        status: "pending",
      })
      .returning();

    return c.json(
      {
        friendship: {
          id: created!.id,
          status: "pending",
          direction: "outgoing",
          friend: toUserSummary(target),
          createdAt: created!.createdAt.toISOString(),
        },
      },
      201,
    );
  });

  app.post("/api/v1/friends/:id/respond", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to respond." }, 401);
    const id = c.req.param("id");
    const raw = await c.req.json().catch(() => null);
    const parsed = respondFriendSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Choose accept or decline." }, 400);

    const [row] = await db.select().from(friendships).where(eq(friendships.id, id)).limit(1);
    if (!row || row.addresseeId !== session.userId) {
      return c.json({ error: "Friend request not found." }, 404);
    }

    if (parsed.data.action === "decline") {
      await db.delete(friendships).where(eq(friendships.id, id));
    } else {
      await db.update(friendships).set({ status: "accepted" }).where(eq(friendships.id, id));
    }
    return c.json({ ok: true });
  });

  // --- Friend Circles ---
  async function hydrateCircles(ownerId: string): Promise<FriendCircleDto[]> {
    const circleRows = await db
      .select()
      .from(friendCircles)
      .where(eq(friendCircles.ownerId, ownerId))
      .orderBy(asc(friendCircles.createdAt));
    if (circleRows.length === 0) return [];

    const memberRows = await db
      .select()
      .from(friendCircleMembers)
      .where(inArray(friendCircleMembers.circleId, circleRows.map((c) => c.id)));
    const memberIds = [...new Set(memberRows.map((m) => m.memberUserId))];
    const userRows =
      memberIds.length > 0 ? await db.select().from(users).where(inArray(users.id, memberIds)) : [];
    const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));

    return circleRows.map((circle) => ({
      id: circle.id,
      name: circle.name,
      members: memberRows
        .filter((m) => m.circleId === circle.id)
        .map((m) => userMap.get(m.memberUserId))
        .filter((u): u is NonNullable<typeof u> => Boolean(u)),
      createdAt: circle.createdAt.toISOString(),
    }));
  }

  app.get("/api/v1/circles", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage circles." }, 401);
    const circles = await hydrateCircles(session.userId);
    return c.json({ circles });
  });

  app.post("/api/v1/circles", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to create a circle." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = createCircleSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Give your circle a name." }, 400);

    const circleId = newId("cir");
    await db.insert(friendCircles).values({
      id: circleId,
      ownerId: session.userId,
      name: parsed.data.name,
    });

    const uniqueMembers = [...new Set(parsed.data.memberIds)].filter((id) => id !== session.userId);
    if (uniqueMembers.length > 0) {
      await db.insert(friendCircleMembers).values(
        uniqueMembers.map((memberUserId) => ({ circleId, memberUserId })),
      );
    }

    const circles = await hydrateCircles(session.userId);
    return c.json({ circle: circles.find((cir) => cir.id === circleId) }, 201);
  });

  app.patch("/api/v1/circles/:id", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to update circles." }, 401);
    const circleId = c.req.param("id");
    const [existing] = await db
      .select()
      .from(friendCircles)
      .where(and(eq(friendCircles.id, circleId), eq(friendCircles.ownerId, session.userId)))
      .limit(1);
    if (!existing) return c.json({ error: "Circle not found." }, 404);

    const raw = await c.req.json().catch(() => null);
    const parsed = updateCircleSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: "Invalid circle update." }, 400);

    if (parsed.data.name !== undefined) {
      await db.update(friendCircles).set({ name: parsed.data.name }).where(eq(friendCircles.id, circleId));
    }
    if (parsed.data.memberIds !== undefined) {
      await db.delete(friendCircleMembers).where(eq(friendCircleMembers.circleId, circleId));
      const uniqueMembers = [...new Set(parsed.data.memberIds)].filter((id) => id !== session.userId);
      if (uniqueMembers.length > 0) {
        await db.insert(friendCircleMembers).values(
          uniqueMembers.map((memberUserId) => ({ circleId, memberUserId })),
        );
      }
    }

    const circles = await hydrateCircles(session.userId);
    return c.json({ circle: circles.find((cir) => cir.id === circleId) });
  });

  app.delete("/api/v1/circles/:id", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to delete circles." }, 401);
    const circleId = c.req.param("id");
    await db
      .delete(friendCircles)
      .where(and(eq(friendCircles.id, circleId), eq(friendCircles.ownerId, session.userId)));
    return c.body(null, 204);
  });

  // --- Media Uploads & Avatars ---
  async function extractUploadedImage(c: Context): Promise<{ buffer: Buffer; mimeType?: string } | null> {
    const contentType = c.req.header("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const json = (await c.req.json().catch(() => null)) as {
        base64?: string;
        mimeType?: string;
      } | null;
      if (!json?.base64 || typeof json.base64 !== "string") return null;
      const cleaned = json.base64.includes(",") ? json.base64.slice(json.base64.indexOf(",") + 1) : json.base64;
      const buffer = Buffer.from(cleaned, "base64");
      return { buffer, mimeType: json.mimeType };
    }
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) return null;
    const buffer = Buffer.from(await file.arrayBuffer());
    return { buffer, mimeType: file.type };
  }

  app.post("/api/v1/uploads/cover", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to upload cover art." }, 401);

    const payload = await extractUploadedImage(c);
    if (!payload) {
      return c.json({ error: "Select a JPEG, PNG, or WebP image file." }, 400);
    }
    try {
      const { filename } = await storage.saveBuffer(payload.buffer, payload.mimeType, { kind: "cover" });
      return c.json({ url: `/uploads/${filename}` }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Upload failed." }, 400);
    }
  });

  app.post("/api/v1/uploads/image", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to upload an image." }, 401);

    const kind = c.req.query("kind") === "avatar" ? "avatar" : "cover";
    const payload = await extractUploadedImage(c);
    if (!payload) {
      return c.json({ error: "Select a JPEG, PNG, or WebP image file." }, 400);
    }
    try {
      const { filename } = await storage.saveBuffer(payload.buffer, payload.mimeType, { kind });
      return c.json({ url: `/uploads/${filename}` }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Upload failed." }, 400);
    }
  });

  app.post("/api/v1/uploads/avatar", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to update your photo." }, 401);

    const payload = await extractUploadedImage(c);
    if (!payload) {
      return c.json({ error: "Select a JPEG, PNG, or WebP photo." }, 400);
    }
    try {
      const { filename } = await storage.saveBuffer(payload.buffer, payload.mimeType, { kind: "avatar" });
      const avatarPath = `/uploads/${filename}`;
      const [updated] = await db
        .update(users)
        .set({
          avatarUrl: avatarPath,
          image: avatarPath,
          updatedAt: new Date(),
        })
        .where(eq(users.id, session.userId))
        .returning();
      if (!updated) return c.json({ error: "Account not found." }, 404);
      return c.json({ url: avatarPath, user: toAuthUser(updated) }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Upload failed." }, 400);
    }
  });

  app.get("/avatars/:filename", async (c) => {
    const safe = path.basename(c.req.param("filename"));
    if (!safe || safe.includes("..")) return c.json({ error: "File not found." }, 404);
    try {
      const buffer = await readFile(path.join(AVATARS_DIR, safe));
      const ext = path.extname(safe).toLowerCase();
      const contentType =
        ext === ".png"
          ? "image/png"
          : ext === ".webp"
            ? "image/webp"
            : "image/jpeg";
      return new Response(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": IMMUTABLE_CACHE,
        },
      });
    } catch {
      return c.json({ error: "Avatar not found." }, 404);
    }
  });

  app.get("/uploads/:filename", async (c) => {
    const filename = c.req.param("filename");
    const width = clampResponsiveWidth(c.req.query("w"));
    const result =
      width !== null
        ? await storage.readCoverVariant(filename, width)
        : await storage.readCover(filename);
    if (!result) return c.json({ error: "File not found." }, 404);
    return new Response(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": IMMUTABLE_CACHE,
      },
    });
  });

  return Object.assign(app, { services: { payments, ticketing, sandbox, accounts: accountService, mailer, analytics } });
}
