import { and, desc, eq, isNull } from "drizzle-orm";
import {
  ENABLED_PAYMENT_METHODS,
  type CardBrand,
  type PaymentDto,
  type PaymentMethodType,
  type PaymentNextActionDto,
  type PaymentPurpose,
  type PaymentStatus,
  type PaymentsConfigDto,
  type PayoutAccountDto,
  type PayoutAccountStatus,
  type SavedPaymentMethodDto,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  paymentCustomers,
  paymentRefunds,
  payments,
  paymentWebhookEvents,
  payoutAccounts,
  savedPaymentMethods,
  users,
} from "../db/schema.js";
import { newId } from "../lib/auth.js";
import type { PaymentProviderRegistry } from "./registry.js";
import {
  PaymentProviderError,
  type NormalizedWebhookEvent,
  type PaymentProvider,
  type ProviderPaymentResult,
  type ProviderPaymentSource,
  type ProviderPayoutAccount,
} from "./types.js";

export type PaymentRow = typeof payments.$inferSelect;
export type RefundRow = typeof paymentRefunds.$inferSelect;
export type PayoutAccountRow = typeof payoutAccounts.$inferSelect;

/** Domain modules (ticketing, promotions) react to payment changes through these hooks. */
export interface PaymentPurposeHandler {
  onPaymentSucceeded?(payment: PaymentRow): Promise<void>;
  onPaymentFailed?(payment: PaymentRow): Promise<void>;
  onRefundSucceeded?(payment: PaymentRow, refund: RefundRow): Promise<void>;
  onRefundFailed?(payment: PaymentRow, refund: RefundRow): Promise<void>;
}

export class PaymentError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: 400 | 402 | 403 | 404 | 409 | 502 = 400,
  ) {
    super(message);
    this.name = "PaymentError";
  }
}

export interface CreatePaymentRequest {
  purpose: PaymentPurpose;
  referenceId: string;
  /** Unique per attempt; a retry with the same key returns the same payment. */
  idempotencyKey: string;
  payer: { userId: string; email: string; name: string };
  payoutAccount: PayoutAccountRow | null;
  baseAmountCents: number;
  platformFeeCents: number;
  currency: string;
  description: string;
  method: PaymentMethodType;
  card?: {
    cardToken?: string;
    savedPaymentMethodId?: string;
    saveCard: boolean;
    installments: number;
  };
  returnUrl: string | null;
  expiresAt: Date | null;
  metadata?: Record<string, unknown>;
}

type PaymentWebhookEvent = Extract<NormalizedWebhookEvent, { externalPaymentId: string }>;

const FINAL_PAYMENT_STATUSES = new Set<PaymentStatus>(["succeeded", "failed", "cancelled", "refunded"]);

export class PaymentsService {
  private readonly handlers = new Map<PaymentPurpose, PaymentPurposeHandler>();

  constructor(
    private readonly db: AppDb,
    private readonly providers: PaymentProviderRegistry,
    private readonly options: { platformFeeBps: number; publicApiUrl: string },
  ) {}

  get platformFeeBps() {
    return this.options.platformFeeBps;
  }

  get activeProvider(): PaymentProvider {
    return this.providers.active;
  }

  registerHandler(purpose: PaymentPurpose, handler: PaymentPurposeHandler) {
    this.handlers.set(purpose, handler);
  }

  getConfig(): PaymentsConfigDto {
    const p = this.providers.active;
    return {
      provider: p.id,
      isSandbox: p.isSandbox,
      platformFeeBps: this.options.platformFeeBps,
      methods: p.capabilities.methods.filter((m) => ENABLED_PAYMENT_METHODS.includes(m)),
      maxInstallments: p.capabilities.maxInstallments,
      supportsSavedCards: p.capabilities.savedCards,
      cardCollector: p.cardCollector({ publicApiUrl: this.options.publicApiUrl }),
      currencies: p.capabilities.currencies,
    };
  }

  isMethodEnabled(method: PaymentMethodType) {
    return this.getConfig().methods.includes(method);
  }

  // --- Payout accounts -------------------------------------------------------

  async getPayoutAccount(userId: string): Promise<PayoutAccountRow | null> {
    const provider = this.providers.active;
    const [row] = await this.db
      .select()
      .from(payoutAccounts)
      .where(
        and(
          eq(payoutAccounts.userId, userId),
          eq(payoutAccounts.provider, provider.id),
          isNull(payoutAccounts.communityId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async getCommunityPayoutAccount(communityId: string): Promise<PayoutAccountRow | null> {
    const provider = this.providers.active;
    const [row] = await this.db
      .select()
      .from(payoutAccounts)
      .where(
        and(
          eq(payoutAccounts.communityId, communityId),
          eq(payoutAccounts.provider, provider.id),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async startPayoutOnboarding(userId: string, returnUrl: string): Promise<PayoutAccountDto> {
    const provider = this.providers.active;
    let row = await this.getPayoutAccount(userId);
    if (!row) {
      const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) throw new PaymentError("Account not found.", "not_found", 404);
      const created = await provider.createPayoutAccount({
        userId,
        email: user.email,
        displayName: user.displayName,
        country: "BR",
      });
      const [inserted] = await this.db
        .insert(payoutAccounts)
        .values({
          id: newId("pacct"),
          userId,
          communityId: null,
          provider: provider.id,
          externalAccountId: created.externalAccountId,
          status: created.status,
          chargesEnabled: created.chargesEnabled,
          payoutsEnabled: created.payoutsEnabled,
          displayName: created.displayName,
        })
        .returning();
      row = inserted!;
    }
    const link =
      row.status === "active" ? null : await provider.createOnboardingLink({ externalAccountId: row.externalAccountId, returnUrl });
    return toPayoutAccountDto(row, link?.url ?? null);
  }

  async startCommunityPayoutOnboarding(
    communityId: string,
    ownerUserId: string,
    communityName: string,
    returnUrl: string,
  ): Promise<PayoutAccountDto> {
    const provider = this.providers.active;
    let row = await this.getCommunityPayoutAccount(communityId);
    if (!row) {
      const [owner] = await this.db.select().from(users).where(eq(users.id, ownerUserId)).limit(1);
      if (!owner) throw new PaymentError("Account not found.", "not_found", 404);
      const created = await provider.createPayoutAccount({
        userId: `${ownerUserId}:${communityId}`,
        email: owner.email,
        displayName: communityName,
        country: "BR",
      });
      const [inserted] = await this.db
        .insert(payoutAccounts)
        .values({
          id: newId("pacct"),
          userId: ownerUserId,
          communityId,
          provider: provider.id,
          externalAccountId: created.externalAccountId,
          status: created.status,
          chargesEnabled: created.chargesEnabled,
          payoutsEnabled: created.payoutsEnabled,
          displayName: created.displayName ?? communityName,
        })
        .returning();
      row = inserted!;
    }
    const link =
      row.status === "active" ? null : await provider.createOnboardingLink({ externalAccountId: row.externalAccountId, returnUrl });
    return toPayoutAccountDto(row, link?.url ?? null);
  }

  async refreshPayoutAccount(row: PayoutAccountRow): Promise<PayoutAccountRow> {
    const provider = this.providers.get(row.provider);
    try {
      const remote = await provider.getPayoutAccount(row.externalAccountId);
      return await this.applyAccountUpdate(row.provider, remote) ?? row;
    } catch {
      return row;
    }
  }

  private async applyAccountUpdate(providerId: string, account: ProviderPayoutAccount) {
    const [updated] = await this.db
      .update(payoutAccounts)
      .set({
        status: account.status,
        chargesEnabled: account.chargesEnabled,
        payoutsEnabled: account.payoutsEnabled,
        displayName: account.displayName,
        updatedAt: new Date(),
      })
      .where(and(eq(payoutAccounts.provider, providerId), eq(payoutAccounts.externalAccountId, account.externalAccountId)))
      .returning();
    return updated ?? null;
  }

  // --- Saved cards ------------------------------------------------------------

  async listSavedCards(userId: string): Promise<SavedPaymentMethodDto[]> {
    const rows = await this.db
      .select()
      .from(savedPaymentMethods)
      .where(and(eq(savedPaymentMethods.userId, userId), eq(savedPaymentMethods.provider, this.providers.active.id)))
      .orderBy(desc(savedPaymentMethods.createdAt));
    return rows.map(toSavedCardDto);
  }

  async deleteSavedCard(userId: string, savedPaymentMethodId: string) {
    const [row] = await this.db
      .select()
      .from(savedPaymentMethods)
      .where(and(eq(savedPaymentMethods.id, savedPaymentMethodId), eq(savedPaymentMethods.userId, userId)))
      .limit(1);
    if (!row) throw new PaymentError("Card not found.", "not_found", 404);
    await this.providers.get(row.provider).detachCard({ externalPaymentMethodId: row.externalPaymentMethodId });
    await this.db.delete(savedPaymentMethods).where(eq(savedPaymentMethods.id, row.id));
  }

  private async ensureCustomer(provider: PaymentProvider, payer: CreatePaymentRequest["payer"]) {
    const [existing] = await this.db
      .select()
      .from(paymentCustomers)
      .where(and(eq(paymentCustomers.userId, payer.userId), eq(paymentCustomers.provider, provider.id)))
      .limit(1);
    if (existing) return existing.externalCustomerId;
    const { externalCustomerId } = await provider.ensureCustomer(payer);
    await this.db
      .insert(paymentCustomers)
      .values({ id: newId("pcus"), userId: payer.userId, provider: provider.id, externalCustomerId })
      .onConflictDoNothing();
    return externalCustomerId;
  }

  // --- Payments ---------------------------------------------------------------

  async getPayment(paymentId: string): Promise<PaymentRow | null> {
    const [row] = await this.db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    return row ?? null;
  }

  async listPaymentsFor(purpose: PaymentPurpose, referenceId: string): Promise<PaymentRow[]> {
    return this.db
      .select()
      .from(payments)
      .where(and(eq(payments.purpose, purpose), eq(payments.referenceId, referenceId)))
      .orderBy(desc(payments.createdAt));
  }

  /**
   * Starts a payment with the active provider. The payment row is written before the provider is
   * called so a webhook that races the response can always find it.
   */
  async createPayment(req: CreatePaymentRequest): Promise<PaymentRow> {
    const [dupe] = await this.db.select().from(payments).where(eq(payments.idempotencyKey, req.idempotencyKey)).limit(1);
    if (dupe) return dupe;

    const provider = this.providers.active;
    if (!provider.capabilities.currencies.includes(req.currency)) {
      throw new PaymentError(`Payments in ${req.currency} aren't available yet.`, "unsupported_currency");
    }
    if (!this.isMethodEnabled(req.method)) {
      throw new PaymentError("This payment method isn't available.", "method_unavailable");
    }
    if (req.payoutAccount && (!req.payoutAccount.chargesEnabled || req.payoutAccount.provider !== provider.id)) {
      throw new PaymentError("The organizer can't accept payments right now.", "payee_unavailable", 409);
    }

    const installments = req.method === "card" ? (req.card?.installments ?? 1) : 1;
    if (installments > provider.capabilities.maxInstallments) {
      throw new PaymentError(`Choose up to ${provider.capabilities.maxInstallments} installments.`, "invalid_installments");
    }
    const interestCents = provider.installmentInterestCents({ amountCents: req.baseAmountCents, installments });
    const amountCents = req.baseAmountCents + interestCents;

    // Resolve the payment source without ever touching raw card data.
    let source: ProviderPaymentSource;
    let savedPaymentMethodId: string | null = null;
    let card: { brand: CardBrand; last4: string } | null = null;
    let externalCustomerId: string | null = null;
    try {
      if (req.method === "card") {
        if (req.card?.savedPaymentMethodId) {
          const [saved] = await this.db
            .select()
            .from(savedPaymentMethods)
            .where(
              and(
                eq(savedPaymentMethods.id, req.card.savedPaymentMethodId),
                eq(savedPaymentMethods.userId, req.payer.userId),
                eq(savedPaymentMethods.provider, provider.id),
              ),
            )
            .limit(1);
          if (!saved) throw new PaymentError("That saved card is no longer available.", "card_not_found", 404);
          externalCustomerId = await this.ensureCustomer(provider, req.payer);
          source = { method: "card", externalPaymentMethodId: saved.externalPaymentMethodId, externalCustomerId };
          savedPaymentMethodId = saved.id;
          card = { brand: saved.brand as CardBrand, last4: saved.last4 };
        } else if (req.card?.cardToken) {
          if (req.card.saveCard && provider.capabilities.savedCards) {
            externalCustomerId = await this.ensureCustomer(provider, req.payer);
            const savedCard = await provider.saveCard({ externalCustomerId, cardToken: req.card.cardToken });
            const [existing] = await this.db
              .select()
              .from(savedPaymentMethods)
              .where(
                and(
                  eq(savedPaymentMethods.provider, provider.id),
                  eq(savedPaymentMethods.externalPaymentMethodId, savedCard.externalPaymentMethodId),
                ),
              )
              .limit(1);
            const savedRow =
              existing ??
              (
                await this.db
                  .insert(savedPaymentMethods)
                  .values({
                    id: newId("spm"),
                    userId: req.payer.userId,
                    provider: provider.id,
                    externalPaymentMethodId: savedCard.externalPaymentMethodId,
                    type: "card",
                    brand: savedCard.brand,
                    last4: savedCard.last4,
                    expMonth: savedCard.expMonth,
                    expYear: savedCard.expYear,
                    holderName: savedCard.holderName,
                  })
                  .returning()
              )[0]!;
            source = { method: "card", externalPaymentMethodId: savedRow.externalPaymentMethodId, externalCustomerId };
            savedPaymentMethodId = savedRow.id;
            card = { brand: savedCard.brand, last4: savedCard.last4 };
          } else {
            const described = await provider.describeCardToken(req.card.cardToken);
            source = { method: "card", cardToken: req.card.cardToken };
            card = { brand: described.brand, last4: described.last4 };
          }
        } else {
          throw new PaymentError("Add a card to pay.", "card_required");
        }
      } else if (req.method === "pix") {
        source = { method: "pix" };
      } else {
        source = { method: "boleto" };
      }
    } catch (err) {
      throw translateProviderError(err);
    }

    const paymentId = newId("pay");
    const [row] = await this.db
      .insert(payments)
      .values({
        id: paymentId,
        purpose: req.purpose,
        referenceId: req.referenceId,
        payerUserId: req.payer.userId,
        payoutAccountId: req.payoutAccount?.id ?? null,
        provider: provider.id,
        method: req.method,
        status: "processing",
        currency: req.currency,
        amountCents,
        baseAmountCents: req.baseAmountCents,
        platformFeeCents: req.platformFeeCents,
        processingFeeCents: provider.estimateProcessingFeeCents({
          method: req.method,
          amountCents: req.baseAmountCents,
          installments,
        }),
        installments,
        interestCents,
        savedPaymentMethodId,
        cardBrand: card?.brand ?? null,
        cardLast4: card?.last4 ?? null,
        idempotencyKey: req.idempotencyKey,
        metadataJson: req.metadata ? JSON.stringify(req.metadata) : null,
      })
      .returning();

    let result: ProviderPaymentResult;
    try {
      result = await provider.createPayment({
        paymentId,
        amountCents,
        currency: req.currency,
        installments,
        source,
        description: req.description,
        payer: { ...req.payer, externalCustomerId },
        split: req.payoutAccount
          ? { externalPayoutAccountId: req.payoutAccount.externalAccountId, platformFeeCents: req.platformFeeCents }
          : null,
        returnUrl: req.returnUrl,
        expiresAt: req.expiresAt,
      });
    } catch (err) {
      const translated = translateProviderError(err);
      await this.db
        .update(payments)
        .set({ status: "failed", failureCode: translated.code, failureMessage: translated.message, updatedAt: new Date() })
        .where(eq(payments.id, paymentId));
      throw translated;
    }

    await this.db
      .update(payments)
      .set({
        externalPaymentId: result.externalPaymentId,
        nextActionJson: result.nextAction ? JSON.stringify(result.nextAction) : null,
        cardBrand: result.card?.brand ?? row!.cardBrand,
        cardLast4: result.card?.last4 ?? row!.cardLast4,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, paymentId));

    // Some outcomes (declines, instant approvals) are known synchronously.
    if (result.status !== "processing") {
      await this.transitionPayment(paymentId, result.status, {
        failureCode: result.failureCode,
        failureMessage: result.failureMessage,
        nextAction: result.nextAction,
      });
    }
    return (await this.getPayment(paymentId))!;
  }

  /** Records a charge Festita credits itself (demo promotions) through the same ledger. */
  async recordPlatformCredit(req: {
    purpose: PaymentPurpose;
    referenceId: string;
    payerUserId: string;
    amountCents: number;
    currency: string;
    metadata?: Record<string, unknown>;
  }): Promise<PaymentRow> {
    const now = new Date();
    const [row] = await this.db
      .insert(payments)
      .values({
        id: newId("pay"),
        purpose: req.purpose,
        referenceId: req.referenceId,
        payerUserId: req.payerUserId,
        provider: this.providers.active.id,
        method: "platform_credit",
        status: "succeeded",
        currency: req.currency,
        amountCents: req.amountCents,
        baseAmountCents: req.amountCents,
        idempotencyKey: newId("idem"),
        metadataJson: req.metadata ? JSON.stringify(req.metadata) : null,
        succeededAt: now,
      })
      .returning();
    return row!;
  }

  /** Abandons an unfinished payment (e.g. the seat hold expired). */
  async cancelPayment(paymentId: string) {
    const payment = await this.getPayment(paymentId);
    if (!payment || FINAL_PAYMENT_STATUSES.has(payment.status as PaymentStatus)) return;
    if (payment.externalPaymentId) {
      await this.providers
        .get(payment.provider)
        .cancelPayment(payment.externalPaymentId)
        .catch(() => undefined);
    }
    await this.transitionPayment(payment.id, "cancelled", { failureCode: "abandoned", failureMessage: null });
  }

  /** Full refund of what the buyer paid, with the platform fee reversed. */
  async refundPayment(
    paymentId: string,
    opts: { reason: string; requestedByUserId: string | null },
  ): Promise<RefundRow> {
    const payment = await this.getPayment(paymentId);
    if (!payment) throw new PaymentError("Payment not found.", "not_found", 404);
    if (payment.status !== "succeeded") throw new PaymentError("Only completed payments can be refunded.", "not_refundable", 409);

    const [open] = await this.db
      .select()
      .from(paymentRefunds)
      .where(and(eq(paymentRefunds.paymentId, payment.id), eq(paymentRefunds.status, "pending")))
      .limit(1);
    if (open) return open;

    const amountCents = payment.amountCents - payment.refundedCents;
    if (amountCents <= 0) throw new PaymentError("This payment was already refunded.", "already_refunded", 409);

    const refundId = newId("rfd");
    const [refund] = await this.db
      .insert(paymentRefunds)
      .values({
        id: refundId,
        paymentId: payment.id,
        amountCents,
        platformFeeRefundCents: payment.platformFeeCents,
        reason: opts.reason,
        status: "pending",
        requestedByUserId: opts.requestedByUserId,
      })
      .returning();

    if (payment.method === "platform_credit" || !payment.externalPaymentId) {
      return (await this.applyRefundStatus(refundId, "succeeded", null))!;
    }

    try {
      const result = await this.providers.get(payment.provider).refundPayment({
        refundId,
        externalPaymentId: payment.externalPaymentId,
        amountCents,
        platformFeeRefundCents: payment.platformFeeCents,
      });
      await this.db
        .update(paymentRefunds)
        .set({ externalRefundId: result.externalRefundId, updatedAt: new Date() })
        .where(eq(paymentRefunds.id, refundId));
      if (result.status !== "pending") {
        return (await this.applyRefundStatus(refundId, result.status, result.failureMessage))!;
      }
    } catch (err) {
      const translated = translateProviderError(err);
      return (await this.applyRefundStatus(refundId, "failed", translated.message))!;
    }
    return { ...refund!, status: "pending" };
  }

  // --- Webhooks ---------------------------------------------------------------

  /**
   * Verifies and applies a provider webhook. Events are deduplicated by (provider, event id) so
   * provider retries are harmless. Throws when the payload is not authentic.
   */
  async handleWebhook(providerId: string, input: { headers: Headers; rawBody: string }) {
    const provider = this.providers.find(providerId);
    if (!provider) throw new PaymentError("Unknown payment provider.", "unknown_provider", 404);
    const events = await provider.parseWebhook(input);
    let processed = 0;
    for (const event of events) {
      const inserted = await this.db
        .insert(paymentWebhookEvents)
        .values({
          id: newId("whk"),
          provider: provider.id,
          externalEventId: event.externalEventId,
          type: event.type,
          payloadJson: JSON.stringify(event),
        })
        .onConflictDoNothing()
        .returning();
      if (inserted.length === 0) {
        const [prior] = await this.db
          .select()
          .from(paymentWebhookEvents)
          .where(
            and(eq(paymentWebhookEvents.provider, provider.id), eq(paymentWebhookEvents.externalEventId, event.externalEventId)),
          )
          .limit(1);
        if (prior?.status === "processed") continue;
      }
      try {
        await this.applyWebhookEvent(provider.id, event);
        await this.db
          .update(paymentWebhookEvents)
          .set({ status: "processed", processedAt: new Date(), error: null })
          .where(and(eq(paymentWebhookEvents.provider, provider.id), eq(paymentWebhookEvents.externalEventId, event.externalEventId)));
        processed += 1;
      } catch (err) {
        await this.db
          .update(paymentWebhookEvents)
          .set({ status: "failed", error: err instanceof Error ? err.message : String(err) })
          .where(and(eq(paymentWebhookEvents.provider, provider.id), eq(paymentWebhookEvents.externalEventId, event.externalEventId)));
        throw err;
      }
    }
    return { processed };
  }

  private async applyWebhookEvent(providerId: string, event: NormalizedWebhookEvent) {
    if (event.type === "account.updated") {
      await this.applyAccountUpdate(providerId, event.account);
      return;
    }
    if (event.type === "refund.succeeded" || event.type === "refund.failed") {
      const [refund] = await this.db
        .select()
        .from(paymentRefunds)
        .where(eq(paymentRefunds.externalRefundId, event.externalRefundId))
        .limit(1);
      if (!refund) throw new Error(`Refund ${event.externalRefundId} not found yet.`);
      await this.applyRefundStatus(refund.id, event.type === "refund.succeeded" ? "succeeded" : "failed", event.failureMessage ?? null);
      return;
    }
    return this.applyPaymentEvent(providerId, event as PaymentWebhookEvent);
  }

  private async applyPaymentEvent(providerId: string, event: PaymentWebhookEvent) {
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(and(eq(payments.provider, providerId), eq(payments.externalPaymentId, event.externalPaymentId)))
      .limit(1);
    if (!payment) throw new Error(`Payment ${event.externalPaymentId} not found yet.`);
    const status: PaymentStatus =
      event.type === "payment.succeeded"
        ? "succeeded"
        : event.type === "payment.failed"
          ? "failed"
          : event.type === "payment.cancelled"
            ? "cancelled"
            : "requires_action";
    await this.transitionPayment(payment.id, status, {
      failureCode: event.failureCode ?? null,
      failureMessage: event.failureMessage ?? null,
      nextAction: event.nextAction ?? undefined,
    });
  }

  private async transitionPayment(
    paymentId: string,
    status: PaymentStatus,
    extra: { failureCode?: string | null; failureMessage?: string | null; nextAction?: PaymentNextActionDto | null },
  ) {
    const current = await this.getPayment(paymentId);
    if (!current) return;
    if (FINAL_PAYMENT_STATUSES.has(current.status as PaymentStatus) || current.status === status) return;

    const now = new Date();
    const [updated] = await this.db
      .update(payments)
      .set({
        status,
        failureCode: extra.failureCode ?? null,
        failureMessage: extra.failureMessage ?? null,
        nextActionJson:
          status === "requires_action"
            ? extra.nextAction
              ? JSON.stringify(extra.nextAction)
              : current.nextActionJson
            : null,
        succeededAt: status === "succeeded" ? now : current.succeededAt,
        updatedAt: now,
      })
      .where(eq(payments.id, paymentId))
      .returning();

    const handler = this.handlers.get(updated!.purpose as PaymentPurpose);
    if (status === "succeeded") await handler?.onPaymentSucceeded?.(updated!);
    if (status === "failed" || status === "cancelled") await handler?.onPaymentFailed?.(updated!);
  }

  private async applyRefundStatus(refundId: string, status: "succeeded" | "failed", failureMessage: string | null) {
    const [refund] = await this.db.select().from(paymentRefunds).where(eq(paymentRefunds.id, refundId)).limit(1);
    if (!refund || refund.status !== "pending") return refund ?? null;
    const [updated] = await this.db
      .update(paymentRefunds)
      .set({ status, failureMessage, updatedAt: new Date() })
      .where(eq(paymentRefunds.id, refundId))
      .returning();
    const payment = await this.getPayment(refund.paymentId);
    if (!payment) return updated!;
    const handler = this.handlers.get(payment.purpose as PaymentPurpose);
    if (status === "succeeded") {
      const refundedCents = payment.refundedCents + refund.amountCents;
      const [paymentAfter] = await this.db
        .update(payments)
        .set({
          refundedCents,
          status: refundedCents >= payment.amountCents ? "refunded" : payment.status,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, payment.id))
        .returning();
      await handler?.onRefundSucceeded?.(paymentAfter!, updated!);
    } else {
      await handler?.onRefundFailed?.(payment, updated!);
    }
    return updated!;
  }
}

export function toPaymentDto(row: PaymentRow): PaymentDto {
  let nextAction: PaymentNextActionDto | null = null;
  if (row.nextActionJson && row.status === "requires_action") {
    try {
      nextAction = JSON.parse(row.nextActionJson) as PaymentNextActionDto;
    } catch {
      nextAction = null;
    }
  }
  return {
    id: row.id,
    provider: row.provider,
    method: row.method as PaymentMethodType,
    status: row.status as PaymentStatus,
    amountCents: row.amountCents,
    currency: row.currency,
    installments: row.installments,
    card: row.cardBrand && row.cardLast4 ? { brand: row.cardBrand as CardBrand, last4: row.cardLast4 } : null,
    nextAction,
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toPayoutAccountDto(row: PayoutAccountRow, onboardingUrl: string | null = null): PayoutAccountDto {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status as PayoutAccountStatus,
    chargesEnabled: row.chargesEnabled,
    payoutsEnabled: row.payoutsEnabled,
    displayName: row.displayName,
    onboardingUrl,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSavedCardDto(row: typeof savedPaymentMethods.$inferSelect): SavedPaymentMethodDto {
  return {
    id: row.id,
    provider: row.provider,
    type: "card",
    brand: row.brand as CardBrand,
    last4: row.last4,
    expMonth: row.expMonth,
    expYear: row.expYear,
    holderName: row.holderName,
    createdAt: row.createdAt.toISOString(),
  };
}

function translateProviderError(err: unknown): PaymentError {
  if (err instanceof PaymentError) return err;
  if (err instanceof PaymentProviderError) return new PaymentError(err.message, err.code, 402);
  console.error("[payments] provider call failed", err);
  return new PaymentError("The payment provider is unavailable. Try again in a moment.", "provider_unavailable", 502);
}
