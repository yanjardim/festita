import type { Context, Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { deleteAccountSchema } from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { accounts } from "../db/schema.js";
import type { FestitaAuth } from "../lib/better-auth.js";
import { mailLocaleFromRequest } from "../lib/mail-templates.js";
import { AccountDeletionBlockedError, type AccountService } from "../services/accounts.js";

export interface AccountRouteDeps {
  db: AppDb;
  auth: FestitaAuth;
  accounts: AccountService;
  requireSession: (c: Context) => Promise<{ userId: string; email: string; handle: string } | null>;
}

export function registerAccountRoutes(app: Hono, deps: AccountRouteDeps) {
  const { db, auth, requireSession } = deps;

  app.get("/api/v1/me/deletion-blockers", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to continue." }, 401);
    c.header("Cache-Control", "private, no-store");
    return c.json({ blockers: await deps.accounts.getDeletionBlockers(session.userId) });
  });

  app.delete("/api/v1/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to delete your account." }, 401);

    const raw = await c.req.json().catch(() => null);
    const parsed = deleteAccountSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Enter your password to confirm.", code: "password_required" }, 400);
    }

    // Email/password accounts must re-enter their password (a stolen session alone isn't enough).
    const [credential] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, session.userId), eq(accounts.providerId, "credential")))
      .limit(1);
    if (credential) {
      const ok = await auth.api
        .verifyPassword({ body: { password: parsed.data.password }, headers: c.req.raw.headers })
        .then((r) => r.status === true)
        .catch(() => false);
      if (!ok) return c.json({ error: "That password isn't right.", code: "invalid_password" }, 403);
    }

    try {
      await deps.accounts.deleteAccount(session.userId, { locale: mailLocaleFromRequest(c.req.raw) });
    } catch (err) {
      if (err instanceof AccountDeletionBlockedError) {
        return c.json({ error: err.message, code: err.code, blockers: err.blockers }, 409);
      }
      throw err;
    }
    return c.body(null, 204);
  });
}
