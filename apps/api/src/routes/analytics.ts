import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { eq } from "drizzle-orm";
import { adminMetricsQuerySchema, analyticsBatchSchema } from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { isPlatformAdmin, type PlatformAdminPolicy } from "../lib/platform-admin.js";
import {
  findPiiShapedProp,
  isBotUserAgent,
  type AnalyticsRequestContext,
  type AnalyticsService,
} from "../services/analytics.js";

/** 20 events with bounded props fit in well under this. */
const MAX_BATCH_BYTES = 16 * 1024;

interface SessionInfo {
  userId: string;
  email: string;
  handle: string;
}

export interface AnalyticsRouteDeps {
  db: AppDb;
  analytics: AnalyticsService;
  adminPolicy: PlatformAdminPolicy;
  requireSession: (c: Context) => Promise<SessionInfo | null>;
  /** The request's analytics context; `signedIn` is resolved from the session. */
  requestContext: (c: Context) => Promise<AnalyticsRequestContext>;
}

export function registerAnalyticsRoutes(app: Hono, deps: AnalyticsRouteDeps) {
  const { db, analytics, adminPolicy, requireSession, requestContext } = deps;

  /**
   * Anonymous ingest. Accepts JSON sent as text/plain too, because navigator.sendBeacon
   * can't set a JSON content type cross-origin without a preflight.
   */
  app.post(
    "/api/v1/analytics/events",
    bodyLimit({
      maxSize: MAX_BATCH_BYTES,
      onError: (c) => c.json({ error: "Analytics batch too large." }, 413),
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      const text = await c.req.text();
      if (text.length > MAX_BATCH_BYTES) return c.json({ error: "Analytics batch too large." }, 413);
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        return c.json({ error: "Invalid analytics batch." }, 400);
      }
      const parsed = analyticsBatchSchema.safeParse(raw);
      if (!parsed.success) return c.json({ error: "Invalid analytics batch." }, 400);
      if (parsed.data.events.some((e) => findPiiShapedProp(e.props) !== null)) {
        return c.json({ error: "Analytics props must not contain personal data." }, 400);
      }

      if (isBotUserAgent(c.req.header("user-agent"))) return c.json({ recorded: 0 }, 202);
      const recorded = await analytics.ingest(parsed.data, await requestContext(c));
      return c.json({ recorded }, 202);
    },
  );

  /** Admin rights come from the live user row on every request, never from the client. */
  async function requireAdmin(c: Context) {
    const session = await requireSession(c);
    if (!session) return { error: c.json({ error: "Sign in to continue." }, 401) } as const;
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!isPlatformAdmin(adminPolicy, user)) {
      return { error: c.json({ error: "Only Festita admins can do this.", code: "forbidden" }, 403) } as const;
    }
    return { session } as const;
  }

  app.get("/api/v1/admin/metrics", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const auth = await requireAdmin(c);
    if ("error" in auth) return auth.error;
    const parsed = adminMetricsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "Pick 7, 30 or 90 days." }, 400);
    return c.json(await analytics.metrics(parsed.data.days));
  });
}
