import type { Context, Hono } from "hono";
import { eq } from "drizzle-orm";
import {
  adminReportsQuerySchema,
  createReportSchema,
  removeContentSchema,
  suspendUserSchema,
  updateReportSchema,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { isPlatformAdmin, type PlatformAdminPolicy } from "../lib/platform-admin.js";
import type { EventRealtimeHub } from "../lib/sse.js";
import {
  SafetyError,
  blockUser,
  createReport,
  listBlockedUsers,
  listReportsForAdmin,
  removeReportedContent,
  type TakedownHooks,
  suspendUser,
  unblockUser,
  unsuspendUser,
  updateReportStatus,
} from "../services/safety.js";

interface SessionInfo {
  userId: string;
  email: string;
  handle: string;
}

export interface SafetyRouteDeps {
  db: AppDb;
  sseHub: EventRealtimeHub;
  adminPolicy: PlatformAdminPolicy;
  requireSession: (c: Context) => Promise<SessionInfo | null>;
  takedownHooks?: TakedownHooks;
}

function safetyErrorResponse(c: Context, err: unknown) {
  if (err instanceof SafetyError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  console.error("[safety] unexpected error", err);
  return c.json({ error: "Something went wrong. Try again.", code: "internal_error" }, 500);
}

export function registerSafetyRoutes(app: Hono, deps: SafetyRouteDeps) {
  const { db, sseHub, adminPolicy, requireSession } = deps;

  /**
   * Admin rights come from the live user row (email, verification, suspension), never from
   * anything the client sends, and are checked on every admin request.
   */
  async function requireAdmin(c: Context) {
    const session = await requireSession(c);
    if (!session) return { error: c.json({ error: "Sign in to continue." }, 401) } as const;
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!isPlatformAdmin(adminPolicy, user)) {
      return { error: c.json({ error: "Only Festita admins can do this.", code: "forbidden" }, 403) } as const;
    }
    return { session } as const;
  }

  // --- Reports ---
  app.post("/api/v1/reports", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to report content." }, 401);
    const parsed = createReportSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Pick a reason for the report.", code: "invalid_report" }, 400);
    try {
      const result = await createReport(db, adminPolicy, session.userId, parsed.data);
      return c.json(result.body, result.status);
    } catch (err) {
      return safetyErrorResponse(c, err);
    }
  });

  // --- Blocks ---
  app.get("/api/v1/blocks", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage blocked people." }, 401);
    c.header("Cache-Control", "private, no-cache");
    return c.json({ blocks: await listBlockedUsers(db, session.userId) });
  });

  app.post("/api/v1/blocks/:userId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to block people." }, 401);
    try {
      const { created, block } = await blockUser(db, session.userId, c.req.param("userId"));
      return c.json({ block }, created ? 201 : 200);
    } catch (err) {
      return safetyErrorResponse(c, err);
    }
  });

  app.delete("/api/v1/blocks/:userId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to unblock people." }, 401);
    await unblockUser(db, session.userId, c.req.param("userId"));
    return c.body(null, 204);
  });

  // --- Platform admin ---
  app.get("/api/v1/admin/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to continue." }, 401);
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    c.header("Cache-Control", "private, no-store");
    return c.json({ isAdmin: isPlatformAdmin(adminPolicy, user) });
  });

  app.get("/api/v1/admin/reports", async (c) => {
    const auth = await requireAdmin(c);
    if ("error" in auth) return auth.error;
    const parsed = adminReportsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "Invalid report filters." }, 400);
    c.header("Cache-Control", "private, no-store");
    return c.json(await listReportsForAdmin(db, parsed.data));
  });

  app.patch("/api/v1/admin/reports/:reportId", async (c) => {
    const auth = await requireAdmin(c);
    if ("error" in auth) return auth.error;
    const parsed = updateReportSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Choose resolve or dismiss." }, 400);
    try {
      const report = await updateReportStatus(db, auth.session.userId, c.req.param("reportId"), parsed.data);
      return c.json({ report });
    } catch (err) {
      return safetyErrorResponse(c, err);
    }
  });

  app.post("/api/v1/admin/content/remove", async (c) => {
    const auth = await requireAdmin(c);
    if ("error" in auth) return auth.error;
    const parsed = removeContentSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "That content type can't be removed. Suspend the person instead.", code: "invalid_target" }, 400);
    }
    try {
      return c.json({ removed: true, ...(await removeReportedContent(db, auth.session.userId, parsed.data, sseHub, deps.takedownHooks)) });
    } catch (err) {
      return safetyErrorResponse(c, err);
    }
  });

  app.post("/api/v1/admin/users/:userId/suspend", async (c) => {
    const auth = await requireAdmin(c);
    if ("error" in auth) return auth.error;
    const parsed = suspendUserSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid suspension." }, 400);
    try {
      return c.json(await suspendUser(db, adminPolicy, auth.session.userId, c.req.param("userId"), parsed.data));
    } catch (err) {
      return safetyErrorResponse(c, err);
    }
  });

  app.post("/api/v1/admin/users/:userId/unsuspend", async (c) => {
    const auth = await requireAdmin(c);
    if ("error" in auth) return auth.error;
    try {
      return c.json(await unsuspendUser(db, auth.session.userId, c.req.param("userId")));
    } catch (err) {
      return safetyErrorResponse(c, err);
    }
  });
}
