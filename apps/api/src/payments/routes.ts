import type { Context, Hono } from "hono";
import { eq } from "drizzle-orm";
import {
  TICKET_MAX_PRICE_CENTS,
  TICKET_MIN_PRICE_CENTS,
  payTicketOrderSchema,
  startCheckoutSchema,
  startPayoutOnboardingSchema,
  updateTicketingSchema,
  type EventDetailDto,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { eventCohosts, events, users } from "../db/schema.js";
import { canUserManageEvent } from "../services/events.js";
import type { TicketingService } from "../services/ticketing.js";
import type { SandboxPaymentProvider } from "./sandbox-provider.js";
import { PaymentError, toPayoutAccountDto, type PaymentsService } from "./service.js";
import { PaymentProviderError } from "./types.js";

interface SessionInfo {
  userId: string;
  email: string;
  handle: string;
}

export interface PaymentRouteDeps {
  db: AppDb;
  payments: PaymentsService;
  ticketing: TicketingService;
  sandbox: SandboxPaymentProvider | null;
  publicWebUrl: string;
  requireSession: (c: Context) => Promise<SessionInfo | null>;
  loadEventDetail: (slug: string, viewerUserId: string | null) => Promise<EventDetailDto | null>;
  isAllowedReturnUrl: (url: string) => boolean;
}

export function paymentErrorResponse(c: Context, err: unknown) {
  if (err instanceof PaymentError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  if (err instanceof PaymentProviderError) {
    return c.json({ error: err.message, code: err.code }, 402);
  }
  console.error("[payments] unexpected error", err);
  return c.json({ error: "Something went wrong with the payment. Try again.", code: "internal_error" }, 500);
}

export function registerPaymentRoutes(app: Hono, deps: PaymentRouteDeps) {
  const { db, payments, ticketing, sandbox, requireSession, loadEventDetail } = deps;

  /** Taken-down events are gone for buyers; hosts can still open their sales records. */
  async function loadEvent(slug: string, options: { includeRemoved?: boolean } = {}) {
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    if (!evt || (evt.removedAt && !options.includeRemoved)) return null;
    return evt;
  }

  async function canManageEvent(evt: typeof events.$inferSelect, userId: string) {
    return canUserManageEvent(db, evt, userId);
  }

  async function buyerOf(session: SessionInfo) {
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    return { userId: session.userId, email: user?.email ?? session.email, name: user?.displayName ?? session.handle };
  }

  // --- Provider-facing --------------------------------------------------------

  app.get("/api/v1/payments/config", (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json(payments.getConfig());
  });

  app.post("/api/v1/payments/webhooks/:provider", async (c) => {
    const rawBody = await c.req.text();
    try {
      const result = await payments.handleWebhook(c.req.param("provider"), { headers: c.req.raw.headers, rawBody });
      return c.json({ received: true, ...result });
    } catch (err) {
      if (err instanceof PaymentProviderError && err.code === "invalid_signature") {
        return c.json({ error: "Invalid signature." }, 401);
      }
      if (err instanceof PaymentError) return paymentErrorResponse(c, err);
      // Non-2xx makes the provider retry later (e.g. the payment row isn't visible yet).
      console.error("[payments] webhook processing failed", err);
      return c.json({ error: "Webhook processing failed." }, 500);
    }
  });

  if (sandbox) {
    app.route("/api/v1/payments/sandbox", sandbox.routes());
  }

  // --- Saved cards ---------------------------------------------------------------

  app.get("/api/v1/payments/methods", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to see your cards." }, 401);
    return c.json({ methods: await payments.listSavedCards(session.userId) });
  });

  app.delete("/api/v1/payments/methods/:id", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage your cards." }, 401);
    try {
      await payments.deleteSavedCard(session.userId, c.req.param("id"));
      return c.body(null, 204);
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  // --- Organizer payouts -----------------------------------------------------------

  app.get("/api/v1/payouts/account", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage payouts." }, 401);
    let account = await payments.getPayoutAccount(session.userId);
    if (account && !account.chargesEnabled) account = await payments.refreshPayoutAccount(account);
    return c.json({ account: account ? toPayoutAccountDto(account) : null });
  });

  app.post("/api/v1/payouts/account/onboarding", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to set up payouts." }, 401);
    const parsed = startPayoutOnboardingSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid return address." }, 400);
    const returnUrl = parsed.data.returnUrl ?? deps.publicWebUrl;
    if (!deps.isAllowedReturnUrl(returnUrl)) return c.json({ error: "Invalid return address." }, 400);
    try {
      return c.json({ account: await payments.startPayoutOnboarding(session.userId, returnUrl) });
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  // --- Organizer: pricing & sales ---------------------------------------------------

  app.put("/api/v1/events/:slug/ticketing", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to edit this event." }, 401);
    const evt = await loadEvent(c.req.param("slug"));
    if (!evt) return c.json({ error: "Event not found." }, 404);
    const parsed = updateTicketingSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Check the ticket settings." }, 400);
    }
    try {
      await ticketing.updateTicketing(evt, session.userId, parsed.data);
      return c.json({ event: await loadEventDetail(evt.slug, session.userId) });
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  // What the organizer keeps per ticket. Doesn't depend on the event, so the create form can use it.
  const estimateRoute = (c: Context) => {
    const priceCents = Number(c.req.query("priceCents"));
    if (!Number.isInteger(priceCents) || priceCents < TICKET_MIN_PRICE_CENTS || priceCents > TICKET_MAX_PRICE_CENTS) {
      return c.json({ error: "Enter a price between R$5 and R$5,000." }, 400);
    }
    return c.json(ticketing.estimatePayout(priceCents));
  };
  app.get("/api/v1/payments/estimate", estimateRoute);
  app.get("/api/v1/events/:slug/ticketing/estimate", estimateRoute);

  app.get("/api/v1/events/:slug/sales", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to see sales." }, 401);
    const evt = await loadEvent(c.req.param("slug"), { includeRemoved: true });
    if (!evt) return c.json({ error: "Event not found." }, 404);
    if (!(await canManageEvent(evt, session.userId))) {
      return c.json({ error: "Only the host or co-hosts can see sales." }, 403);
    }
    c.header("Cache-Control", "private, no-cache");
    return c.json(await ticketing.getSalesSummary(evt));
  });

  // --- Buyer: checkout ---------------------------------------------------------------

  app.post("/api/v1/events/:slug/tickets/checkout", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to get a ticket.", code: "sign_in_required" }, 401);
    const evt = await loadEvent(c.req.param("slug"));
    if (!evt) return c.json({ error: "Event not found." }, 404);
    const parsed = startCheckoutSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid checkout." }, 400);
    try {
      const order = await ticketing.startCheckout(evt, session.userId, parsed.data.ticketTypeId);
      return c.json({ order }, 201);
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  app.get("/api/v1/ticket-orders/:orderId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to see this order." }, 401);
    c.header("Cache-Control", "private, no-store");
    try {
      return c.json({ order: await ticketing.getOrder(c.req.param("orderId"), session.userId) });
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  app.post("/api/v1/ticket-orders/:orderId/pay", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to pay." }, 401);
    const parsed = payTicketOrderSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Check your payment details." }, 400);
    }
    if (parsed.data.method === "card" && parsed.data.returnUrl && !deps.isAllowedReturnUrl(parsed.data.returnUrl)) {
      return c.json({ error: "Invalid return address." }, 400);
    }
    try {
      const order = await ticketing.payOrder(c.req.param("orderId"), await buyerOf(session), parsed.data);
      return c.json({ order });
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  app.post("/api/v1/ticket-orders/:orderId/cancel", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage this order." }, 401);
    try {
      return c.json({ order: await ticketing.cancelPendingOrder(c.req.param("orderId"), session.userId) });
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  app.post("/api/v1/ticket-orders/:orderId/refund", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to manage this ticket." }, 401);
    try {
      return c.json({ order: await ticketing.requestRefund(c.req.param("orderId"), session.userId) });
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  app.get("/api/v1/tickets/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to see your tickets." }, 401);
    c.header("Cache-Control", "private, no-cache");
    return c.json({ tickets: await ticketing.listMyTickets(session.userId) });
  });
}
