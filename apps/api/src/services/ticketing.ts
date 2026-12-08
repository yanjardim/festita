import { and, asc, desc, eq, gt, inArray, isNotNull, lte, ne, or } from "drizzle-orm";
import {
  MAX_CARD_INSTALLMENTS,
  REFUND_POLICIES,
  TICKET_HOLD_MINUTES,
  WAITLIST_OFFER_HOURS,
  computePlatformFeeCents,
  refundDeadlineFor,
  type EventDetailDto,
  type EventTicketingDto,
  type InstallmentOptionDto,
  type MyTicketDto,
  type PayTicketOrderInput,
  type PaymentMethodType,
  type RefundPolicy,
  type TicketDto,
  type TicketOrderDto,
  type TicketOrderStatus,
  type TicketSalesSummaryDto,
  type TicketTypeDto,
  type UpdateTicketingInput,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  communities,
  communityMembers,
  events,
  eventTicketTypes,
  payments,
  rsvps,
  ticketOrders,
  users,
} from "../db/schema.js";
import { generateOpaqueToken, newId } from "../lib/auth.js";
import { PaymentError, toPaymentDto, type PaymentRow, type PaymentsService } from "../payments/service.js";

type EventRow = typeof events.$inferSelect;
type OrderRow = typeof ticketOrders.$inferSelect;
type TicketTypeRow = typeof eventTicketTypes.$inferSelect;

const HOLD_MS = TICKET_HOLD_MINUTES * 60 * 1000;
const OFFER_MS = WAITLIST_OFFER_HOURS * 60 * 60 * 1000;
const MIN_INSTALLMENT_CENTS = 500;
const DEFAULT_TICKET_TYPE_NAME = "General admission";

/** Serializes seat-affecting work per key. Single-process; use row locks when running several API instances. */
class KeyedMutex {
  private readonly tails = new Map<string, Promise<unknown>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    this.tails.set(key, next);
    try {
      return await next;
    } finally {
      if (this.tails.get(key) === next) this.tails.delete(key);
    }
  }
}

interface SeatState {
  capacity: number | null;
  going: number;
  held: number;
  offered: number;
  available: number | null;
}

export class TicketingService {
  private readonly locks = new KeyedMutex();

  constructor(
    private readonly db: AppDb,
    private readonly payments: PaymentsService,
    private readonly hooks: {
      /** Called whenever attendance for an event changes (for realtime updates). */
      onEventChanged: (slug: string) => void;
      /** Called once when a paid ticket is confirmed (for product analytics). */
      onTicketPurchased?: (info: { method: string }) => Promise<void> | void;
    },
  ) {
    payments.registerHandler("ticket_order", {
      onPaymentSucceeded: (p) => this.onPaymentSucceeded(p),
      onRefundSucceeded: (p) => this.onRefundSucceeded(p),
      onRefundFailed: (p) => this.onRefundFailed(p),
    });
  }

  // --- Reads -------------------------------------------------------------------

  async getTicketTypes(eventId: string, activeOnly = true): Promise<TicketTypeRow[]> {
    return this.db
      .select()
      .from(eventTicketTypes)
      .where(
        activeOnly
          ? and(eq(eventTicketTypes.eventId, eventId), eq(eventTicketTypes.isActive, true))
          : eq(eventTicketTypes.eventId, eventId),
      )
      .orderBy(asc(eventTicketTypes.sortOrder), asc(eventTicketTypes.priceCents));
  }

  private async seatState(evt: EventRow, now = new Date()): Promise<SeatState> {
    const [rsvpRows, orderRows] = await Promise.all([
      this.db.select().from(rsvps).where(eq(rsvps.eventId, evt.id)),
      this.db
        .select()
        .from(ticketOrders)
        .where(and(eq(ticketOrders.eventId, evt.id), eq(ticketOrders.status, "pending"), gt(ticketOrders.holdExpiresAt, now))),
    ]);
    // The host's own RSVP doesn't take a ticket: capacity is the number of tickets for sale.
    const going = rsvpRows
      .filter((r) => r.status === "going" && r.userId !== evt.hostId)
      .reduce((sum, r) => sum + 1 + r.plusOnes, 0);
    const held = orderRows.reduce((sum, o) => sum + o.quantity, 0);
    const holders = new Set(orderRows.map((o) => o.buyerUserId));
    // An offer holds a seat until its owner starts checkout (then the order hold counts instead).
    const offered = rsvpRows.filter(
      (r) => r.status === "waitlisted" && r.offerExpiresAt && r.offerExpiresAt > now && !holders.has(r.userId),
    ).length;
    const available = evt.capacity === null ? null : Math.max(0, evt.capacity - going - held - offered);
    return { capacity: evt.capacity, going, held, offered, available };
  }

  installmentOptions(amountCents: number): InstallmentOptionDto[] {
    const provider = this.payments.activeProvider;
    const max = Math.min(provider.capabilities.maxInstallments, MAX_CARD_INSTALLMENTS);
    const options: InstallmentOptionDto[] = [];
    for (let count = 1; count <= max; count++) {
      const interestCents = provider.installmentInterestCents({ amountCents, installments: count });
      const totalCents = amountCents + interestCents;
      const installmentCents = Math.ceil(totalCents / count);
      if (count > 1 && installmentCents < MIN_INSTALLMENT_CENTS) break;
      options.push({ count, installmentCents, totalCents, interestCents });
    }
    return options;
  }

  private async toOrderDto(order: OrderRow, payment?: PaymentRow | null): Promise<TicketOrderDto> {
    const pay = payment !== undefined ? payment : order.currentPaymentId ? await this.payments.getPayment(order.currentPaymentId) : null;
    let eventSlug: string | null = null;
    if (order.eventId) {
      const [evt] = await this.db.select({ slug: events.slug }).from(events).where(eq(events.id, order.eventId)).limit(1);
      eventSlug = evt?.slug ?? null;
    }
    return {
      id: order.id,
      eventId: order.eventId,
      eventSlug,
      eventTitle: order.eventTitle,
      ticketTypeId: order.ticketTypeId,
      ticketTypeName: order.ticketTypeName,
      status: order.status as TicketOrderStatus,
      quantity: order.quantity,
      unitPriceCents: order.unitPriceCents,
      subtotalCents: order.subtotalCents,
      currency: order.currency,
      holdExpiresAt: order.status === "pending" && order.holdExpiresAt ? order.holdExpiresAt.toISOString() : null,
      paidAt: order.paidAt?.toISOString() ?? null,
      refundedAt: order.refundedAt?.toISOString() ?? null,
      installmentOptions: order.status === "pending" ? this.installmentOptions(order.subtotalCents) : [],
      payment: pay ? toPaymentDto(pay) : null,
      createdAt: order.createdAt.toISOString(),
    };
  }

  private toTicketDto(order: OrderRow, evt: Pick<EventRow, "startsAt"> | null, rsvp: typeof rsvps.$inferSelect | null, pricePaidCents: number): TicketDto {
    const deadline = evt ? refundDeadlineFor(order.refundPolicy as RefundPolicy, evt.startsAt) : null;
    return {
      orderId: order.id,
      status: order.status as TicketOrderStatus,
      ticketTypeName: order.ticketTypeName,
      pricePaidCents,
      currency: order.currency,
      checkInToken: order.status === "paid" ? (rsvp?.checkInToken ?? null) : null,
      checkedInAt: rsvp?.checkedInAt?.toISOString() ?? null,
      paidAt: order.paidAt?.toISOString() ?? null,
      refundable: order.status === "paid" && deadline !== null && deadline.getTime() > Date.now(),
      refundDeadline: deadline?.toISOString() ?? null,
    };
  }

  /** Adds the viewer-specific ticketing state to an event detail payload. */
  async decorateDetail(detail: EventDetailDto, viewerUserId: string | null): Promise<EventDetailDto> {
    const [evt] = await this.db.select().from(events).where(eq(events.id, detail.id)).limit(1);
    if (!evt || evt.ticketingMode !== "paid") return detail;
    await this.sweep(evt.id);
    const ticketing = await this.getEventTicketing(evt, viewerUserId);
    return { ...detail, ticketingDetail: ticketing };
  }

  async getEventTicketing(evt: EventRow, viewerUserId: string | null): Promise<EventTicketingDto | null> {
    if (evt.ticketingMode !== "paid") return null;
    const now = new Date();
    const types = await this.getTicketTypes(evt.id);
    const seats = await this.seatState(evt, now);
    const cheapest = types[0] ?? null;
    const policy = evt.refundPolicy as RefundPolicy;
    const deadline = refundDeadlineFor(policy, evt.startsAt);

    let myTicket: TicketDto | null = null;
    let myPendingOrder: TicketOrderDto | null = null;
    let myWaitlistOffer: { expiresAt: string } | null = null;
    if (viewerUserId) {
      const orders = await this.db
        .select()
        .from(ticketOrders)
        .where(and(eq(ticketOrders.eventId, evt.id), eq(ticketOrders.buyerUserId, viewerUserId)))
        .orderBy(desc(ticketOrders.createdAt));
      const [rsvp] = await this.db
        .select()
        .from(rsvps)
        .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.userId, viewerUserId)))
        .limit(1);
      const ticketOrder = orders.find((o) => o.status === "paid" || o.status === "refund_pending");
      if (ticketOrder) {
        const pay = ticketOrder.currentPaymentId ? await this.payments.getPayment(ticketOrder.currentPaymentId) : null;
        myTicket = this.toTicketDto(ticketOrder, evt, rsvp ?? null, pay?.amountCents ?? ticketOrder.subtotalCents);
      }
      const pending = orders.find((o) => o.status === "pending" && o.holdExpiresAt && o.holdExpiresAt > now);
      if (pending) myPendingOrder = await this.toOrderDto(pending);
      if (rsvp?.status === "waitlisted" && rsvp.offerExpiresAt && rsvp.offerExpiresAt > now) {
        myWaitlistOffer = { expiresAt: rsvp.offerExpiresAt.toISOString() };
      }
    }

    return {
      mode: "paid",
      priceCents: cheapest?.priceCents ?? null,
      currency: cheapest?.currency ?? null,
      soldOut: seats.available !== null && seats.available <= 0,
      refundPolicy: policy,
      ticketTypes: types.map(toTicketTypeDto),
      seatsAvailable: seats.available,
      salesOpen: evt.status === "published" && evt.startsAt > now && types.length > 0,
      refundWindowOpen: deadline !== null && deadline > now,
      refundDeadline: deadline?.toISOString() ?? null,
      myTicket,
      myPendingOrder,
      myWaitlistOffer,
    };
  }

  // --- Organizer: pricing ----------------------------------------------------------

  /** Throws unless `hostId` can sell tickets in `currency` right now (active payout account, supported currency). */
  async assertCanSell(hostId: string, currency: string) {
    let account = await this.payments.getPayoutAccount(hostId);
    if (account && !account.chargesEnabled) account = await this.payments.refreshPayoutAccount(account);
    if (!account?.chargesEnabled) {
      throw new PaymentError("Set up payouts before selling tickets.", "payout_account_required", 409);
    }
    if (!this.payments.activeProvider.capabilities.currencies.includes(currency)) {
      throw new PaymentError(`Tickets in ${currency} aren't available yet.`, "unsupported_currency");
    }
  }

  /** Throws unless `communityId` has an active community payout account and supports `currency`. */
  async assertCanSellCommunity(communityId: string, currency: string) {
    let account = await this.payments.getCommunityPayoutAccount(communityId);
    if (account && !account.chargesEnabled) account = await this.payments.refreshPayoutAccount(account);
    if (!account?.chargesEnabled) {
      throw new PaymentError(
        "The community owner needs to connect a payout account before selling tickets.",
        "payout_account_required",
        409,
      );
    }
    if (!this.payments.activeProvider.capabilities.currencies.includes(currency)) {
      throw new PaymentError(`Tickets in ${currency} aren't available yet.`, "unsupported_currency");
    }
  }

  async updateTicketing(evt: EventRow, actorUserId: string, input: UpdateTicketingInput) {
    if (evt.communityId) {
      const [membership] = await this.db
        .select({ role: communityMembers.role })
        .from(communityMembers)
        .where(and(eq(communityMembers.communityId, evt.communityId), eq(communityMembers.userId, actorUserId)))
        .limit(1);
      if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
        throw new PaymentError("Only community owners and admins can change ticket pricing.", "forbidden", 403);
      }
    } else if (evt.hostId !== actorUserId) {
      throw new PaymentError("Only the event host can change ticket pricing.", "forbidden", 403);
    }

    if (input.mode === "paid") {
      if (evt.status !== "published") throw new PaymentError("Cancelled events can't sell tickets.", "event_cancelled", 409);
      if (evt.startsAt <= new Date()) throw new PaymentError("This event has already started.", "event_started", 409);
      if (evt.communityId) {
        await this.assertCanSellCommunity(evt.communityId, input.currency);
      } else {
        await this.assertCanSell(evt.hostId, input.currency);
      }

      const [existing] = await this.getTicketTypes(evt.id, false);
      if (existing) {
        await this.db
          .update(eventTicketTypes)
          .set({ priceCents: input.priceCents!, currency: input.currency, isActive: true, updatedAt: new Date() })
          .where(eq(eventTicketTypes.id, existing.id));
      } else {
        await this.db.insert(eventTicketTypes).values({
          id: newId("tkt"),
          eventId: evt.id,
          name: DEFAULT_TICKET_TYPE_NAME,
          priceCents: input.priceCents!,
          currency: input.currency,
        });
      }
      const refundPolicy = input.refundPolicy ?? (REFUND_POLICIES.includes(evt.refundPolicy as RefundPolicy) ? evt.refundPolicy : "none");
      await this.db
        .update(events)
        .set({ ticketingMode: "paid", refundPolicy, updatedAt: new Date() })
        .where(eq(events.id, evt.id));
      // Paid events carry no +1s and no "maybe".
      await this.db.update(rsvps).set({ plusOnes: 0 }).where(and(eq(rsvps.eventId, evt.id), ne(rsvps.status, "going")));
      await this.sweep(evt.id);
    } else {
      if (evt.ticketingMode === "paid") {
        const sold = await this.db
          .select({ id: ticketOrders.id })
          .from(ticketOrders)
          .where(and(eq(ticketOrders.eventId, evt.id), eq(ticketOrders.status, "paid")));
        if (sold.length > 0 && !input.confirmRefundAll) {
          throw new PaymentError(
            `Switching to free refunds ${sold.length} ticket${sold.length === 1 ? "" : "s"}. Confirm to continue.`,
            "refund_confirmation_required",
            409,
          );
        }
        await this.refundAllForEvent(evt, "switched_to_free", actorUserId);
        await this.db
          .update(eventTicketTypes)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(eventTicketTypes.eventId, evt.id));
        await this.db
          .update(rsvps)
          .set({ offerExpiresAt: null })
          .where(and(eq(rsvps.eventId, evt.id), isNotNull(rsvps.offerExpiresAt)));
      }
      await this.db
        .update(events)
        .set({ ticketingMode: "free", refundPolicy: input.refundPolicy ?? evt.refundPolicy, updatedAt: new Date() })
        .where(eq(events.id, evt.id));
    }
    this.hooks.onEventChanged(evt.slug);
    const [fresh] = await this.db.select().from(events).where(eq(events.id, evt.id)).limit(1);
    return fresh!;
  }

  /**
   * RSVP rules for paid events: "going" requires a ticket (or joins the waitlist when sold out),
   * "maybe" doesn't exist, and "can't go" with a ticket must go through the refund flow.
   */
  async applyPaidRsvp(
    evt: EventRow,
    userId: string,
    status: "going" | "maybe" | "cant_go",
    note: string | null | undefined,
  ): Promise<{ waitlisted: boolean }> {
    if (status === "maybe") {
      throw new PaymentError("Paid events don't have a Maybe option.", "maybe_not_available", 400);
    }
    const ticketOrder = await this.db
      .select({ id: ticketOrders.id })
      .from(ticketOrders)
      .where(
        and(
          eq(ticketOrders.eventId, evt.id),
          eq(ticketOrders.buyerUserId, userId),
          inArray(ticketOrders.status, ["paid", "refund_pending"]),
        ),
      )
      .limit(1);
    const hasTicket = ticketOrder.length > 0;

    return this.locks.run(`event:${evt.id}`, async () => {
      await this.sweepLocked(evt);
      const now = new Date();
      const [existing] = await this.db
        .select()
        .from(rsvps)
        .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.userId, userId)))
        .limit(1);

      if (status === "cant_go") {
        if (hasTicket) {
          throw new PaymentError("Cancel your ticket to give up your seat.", "ticket_refund_required", 409);
        }
        if (existing) {
          await this.db
            .update(rsvps)
            .set({ status: "cant_go", plusOnes: 0, waitlistPosition: null, offerExpiresAt: null, note: note ?? existing.note, updatedAt: now })
            .where(eq(rsvps.id, existing.id));
        } else {
          await this.db.insert(rsvps).values({
            id: newId("rsvp"),
            eventId: evt.id,
            userId,
            status: "cant_go",
            note: note ?? null,
            checkInToken: generateOpaqueToken(12),
          });
        }
        await this.sweepLocked(evt);
        return { waitlisted: false };
      }

      if (hasTicket || existing?.status === "going") return { waitlisted: false };
      if (existing?.status === "waitlisted") return { waitlisted: true };

      const seats = await this.seatState(evt, now);
      if (seats.available === null || seats.available > 0) {
        throw new PaymentError("Get a ticket to join this event.", "payment_required", 402);
      }
      const [{ maxPos } = { maxPos: 0 }] = await this.db
        .select({ maxPos: rsvps.waitlistPosition })
        .from(rsvps)
        .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.status, "waitlisted")))
        .orderBy(desc(rsvps.waitlistPosition))
        .limit(1);
      const position = (maxPos ?? 0) + 1;
      if (existing) {
        await this.db
          .update(rsvps)
          .set({ status: "waitlisted", plusOnes: 0, waitlistPosition: position, offerExpiresAt: null, note: note ?? existing.note, updatedAt: now })
          .where(eq(rsvps.id, existing.id));
      } else {
        await this.db.insert(rsvps).values({
          id: newId("rsvp"),
          eventId: evt.id,
          userId,
          status: "waitlisted",
          waitlistPosition: position,
          note: note ?? null,
          checkInToken: generateOpaqueToken(12),
        });
      }
      return { waitlisted: true };
    });
  }

  // --- Buyer: checkout -----------------------------------------------------------

  async startCheckout(evt: EventRow, buyerUserId: string, ticketTypeId?: string): Promise<TicketOrderDto> {
    if (evt.ticketingMode !== "paid") throw new PaymentError("This event is free. RSVP instead.", "event_is_free", 409);
    if (evt.status !== "published") throw new PaymentError("This event has been cancelled.", "event_cancelled", 409);
    if (evt.startsAt <= new Date()) throw new PaymentError("Ticket sales have closed.", "sales_closed", 409);
    if (!evt.communityId && evt.hostId === buyerUserId) {
      throw new PaymentError("You're hosting this event.", "host_cannot_buy", 409);
    }
    if (evt.communityId) {
      const [comm] = await this.db.select().from(communities).where(eq(communities.id, evt.communityId)).limit(1);
      if (comm?.archivedAt) {
        throw new PaymentError("This community has been archived.", "community_archived", 409);
      }
      if (evt.visibility === "members_only") {
        const [member] = await this.db
          .select({ role: communityMembers.role })
          .from(communityMembers)
          .where(and(eq(communityMembers.communityId, evt.communityId), eq(communityMembers.userId, buyerUserId)))
          .limit(1);
        if (!member) {
          throw new PaymentError("Join the community to buy tickets for this event.", "community_members_only", 403);
        }
      }
    }

    const types = await this.getTicketTypes(evt.id);
    const type = ticketTypeId ? types.find((t) => t.id === ticketTypeId) : types[0];
    if (!type) throw new PaymentError("Tickets aren't on sale.", "no_ticket_type", 409);

    return this.locks.run(`event:${evt.id}`, async () => {
      await this.sweepLocked(evt);
      const now = new Date();
      const orders = await this.db
        .select()
        .from(ticketOrders)
        .where(and(eq(ticketOrders.eventId, evt.id), eq(ticketOrders.buyerUserId, buyerUserId)));
      if (orders.some((o) => o.status === "paid" || o.status === "refund_pending")) {
        throw new PaymentError("You already have a ticket.", "already_has_ticket", 409);
      }
      const live = orders.find((o) => o.status === "pending" && o.holdExpiresAt && o.holdExpiresAt > now);
      if (live) return this.toOrderDto(live);

      const [rsvp] = await this.db
        .select()
        .from(rsvps)
        .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.userId, buyerUserId)))
        .limit(1);
      const hasOffer = rsvp?.status === "waitlisted" && rsvp.offerExpiresAt !== null && rsvp.offerExpiresAt > now;
      if (!hasOffer) {
        const seats = await this.seatState(evt, now);
        if (seats.available !== null && seats.available < 1) {
          throw new PaymentError("Sold out. Join the waitlist to get the next free seat.", "sold_out", 409);
        }
      }

      const [order] = await this.db
        .insert(ticketOrders)
        .values({
          id: newId("ord"),
          eventId: evt.id,
          eventTitle: evt.title,
          ticketTypeId: type.id,
          ticketTypeName: type.name,
          buyerUserId,
          status: "pending",
          quantity: 1,
          unitPriceCents: type.priceCents,
          subtotalCents: type.priceCents,
          currency: type.currency,
          platformFeeBps: this.payments.platformFeeBps,
          platformFeeCents: computePlatformFeeCents(type.priceCents, this.payments.platformFeeBps),
          refundPolicy: evt.refundPolicy,
          source: hasOffer ? "waitlist_offer" : "direct",
          holdExpiresAt: new Date(now.getTime() + HOLD_MS),
        })
        .returning();
      this.hooks.onEventChanged(evt.slug);
      return this.toOrderDto(order!);
    });
  }

  private async loadBuyerOrder(orderId: string, buyerUserId: string) {
    const [order] = await this.db.select().from(ticketOrders).where(eq(ticketOrders.id, orderId)).limit(1);
    if (!order || order.buyerUserId !== buyerUserId) throw new PaymentError("Order not found.", "not_found", 404);
    return order;
  }

  async getOrder(orderId: string, buyerUserId: string): Promise<TicketOrderDto> {
    const order = await this.loadBuyerOrder(orderId, buyerUserId);
    if (order.eventId && order.status === "pending") await this.sweep(order.eventId);
    return this.toOrderDto(await this.loadBuyerOrder(orderId, buyerUserId));
  }

  async payOrder(
    orderId: string,
    buyer: { userId: string; email: string; name: string },
    input: PayTicketOrderInput,
  ): Promise<TicketOrderDto> {
    return this.locks.run(`order:${orderId}`, async () => {
      const order = await this.loadBuyerOrder(orderId, buyer.userId);
      if (order.status !== "pending") {
        throw new PaymentError(
          order.status === "paid" ? "This order is already paid." : "This checkout has ended. Start again.",
          order.status === "paid" ? "already_paid" : "order_closed",
          409,
        );
      }
      if (!order.holdExpiresAt || order.holdExpiresAt <= new Date()) {
        if (order.eventId) await this.sweep(order.eventId);
        throw new PaymentError("Your seat hold expired. Start again.", "hold_expired", 409);
      }
      if (!order.eventId) throw new PaymentError("This event no longer exists.", "event_missing", 409);
      const [evt] = await this.db.select().from(events).where(eq(events.id, order.eventId)).limit(1);
      if (!evt || evt.status !== "published" || evt.ticketingMode !== "paid") {
        throw new PaymentError("Tickets for this event are no longer on sale.", "sales_closed", 409);
      }

      if (order.currentPaymentId) {
        const current = await this.payments.getPayment(order.currentPaymentId);
        if (current?.status === "processing") {
          throw new PaymentError("Your payment is still being processed.", "payment_in_progress", 409);
        }
        if (current?.status === "requires_action") await this.payments.cancelPayment(current.id);
      }

      const payoutAccount = evt.communityId
        ? await this.payments.getCommunityPayoutAccount(evt.communityId)
        : await this.payments.getPayoutAccount(evt.hostId);
      if (!payoutAccount?.chargesEnabled) {
        throw new PaymentError("The organizer can't accept payments right now.", "payee_unavailable", 409);
      }

      const method: PaymentMethodType = input.method;
      const payment = await this.payments.createPayment({
        purpose: "ticket_order",
        referenceId: order.id,
        idempotencyKey: newId("idem"),
        payer: buyer,
        payoutAccount,
        baseAmountCents: order.subtotalCents,
        platformFeeCents: order.platformFeeCents,
        currency: order.currency,
        description: `${order.ticketTypeName} · ${order.eventTitle}`,
        method,
        card:
          input.method === "card"
            ? {
                cardToken: input.cardToken,
                savedPaymentMethodId: input.savedPaymentMethodId,
                saveCard: input.saveCard,
                installments: input.installments,
              }
            : undefined,
        returnUrl: input.method === "card" ? (input.returnUrl ?? null) : null,
        expiresAt: order.holdExpiresAt,
        metadata: { eventId: evt.id, orderId: order.id },
      });

      // The payment may already have settled synchronously and updated the order.
      const [latest] = await this.db.select().from(ticketOrders).where(eq(ticketOrders.id, order.id)).limit(1);
      if (latest!.status === "pending") {
        await this.db
          .update(ticketOrders)
          .set({ currentPaymentId: payment.id, updatedAt: new Date() })
          .where(eq(ticketOrders.id, order.id));
      }
      return this.toOrderDto((await this.loadBuyerOrder(order.id, buyer.userId))!, await this.payments.getPayment(payment.id));
    });
  }

  /** Buyer abandons checkout: releases the seat immediately. */
  async cancelPendingOrder(orderId: string, buyerUserId: string) {
    const order = await this.loadBuyerOrder(orderId, buyerUserId);
    if (order.status !== "pending") return this.toOrderDto(order);
    if (order.currentPaymentId) {
      const pay = await this.payments.getPayment(order.currentPaymentId);
      if (pay?.status === "processing") {
        throw new PaymentError("Your payment is still being processed.", "payment_in_progress", 409);
      }
      await this.payments.cancelPayment(order.currentPaymentId);
    }
    await this.db
      .update(ticketOrders)
      .set({ status: "cancelled", holdExpiresAt: null, updatedAt: new Date() })
      .where(eq(ticketOrders.id, order.id));
    if (order.eventId) await this.sweep(order.eventId);
    return this.toOrderDto((await this.loadBuyerOrder(orderId, buyerUserId))!);
  }

  // --- Buyer: refunds ------------------------------------------------------------

  async requestRefund(orderId: string, buyerUserId: string): Promise<TicketOrderDto> {
    const order = await this.loadBuyerOrder(orderId, buyerUserId);
    if (order.status === "refund_pending" || order.status === "refunded") return this.toOrderDto(order);
    if (order.status !== "paid" || !order.currentPaymentId) {
      throw new PaymentError("Only paid tickets can be refunded.", "not_refundable", 409);
    }
    const [evt] = order.eventId ? await this.db.select().from(events).where(eq(events.id, order.eventId)).limit(1) : [];
    const deadline = evt ? refundDeadlineFor(order.refundPolicy as RefundPolicy, evt.startsAt) : null;
    if (!deadline || deadline <= new Date()) {
      throw new PaymentError(
        deadline ? "The refund window for this event has closed." : "This event doesn't offer refunds.",
        "refund_window_closed",
        409,
      );
    }
    await this.beginRefund(order, "buyer_cancelled", buyerUserId);
    return this.toOrderDto((await this.loadBuyerOrder(orderId, buyerUserId))!);
  }

  /** Refunds every paid ticket and closes every open checkout (event cancelled, deleted or made free). */
  async refundAllForEvent(evt: EventRow, reason: "event_cancelled" | "event_deleted" | "switched_to_free", actorUserId: string) {
    const orders = await this.db
      .select()
      .from(ticketOrders)
      .where(and(eq(ticketOrders.eventId, evt.id), inArray(ticketOrders.status, ["paid", "pending"])));
    for (const order of orders) {
      if (order.status === "pending") {
        if (order.currentPaymentId) await this.payments.cancelPayment(order.currentPaymentId);
        await this.db
          .update(ticketOrders)
          .set({ status: "cancelled", holdExpiresAt: null, updatedAt: new Date() })
          .where(eq(ticketOrders.id, order.id));
      } else {
        await this.beginRefund(order, reason, actorUserId);
      }
    }
    return orders.filter((o) => o.status === "paid").length;
  }

  private async beginRefund(order: OrderRow, reason: string, requestedByUserId: string | null) {
    await this.db
      .update(ticketOrders)
      .set({ status: "refund_pending", updatedAt: new Date() })
      .where(eq(ticketOrders.id, order.id));
    // The seat is released as soon as the refund starts.
    if (order.rsvpId) {
      await this.db
        .update(rsvps)
        .set({ status: "cant_go", waitlistPosition: null, offerExpiresAt: null, updatedAt: new Date() })
        .where(eq(rsvps.id, order.rsvpId));
    }
    await this.payments.refundPayment(order.currentPaymentId!, { reason, requestedByUserId });
    if (order.eventId) await this.sweep(order.eventId);
  }

  // --- Payment hooks -------------------------------------------------------------

  private async onPaymentSucceeded(payment: PaymentRow) {
    const [order] = await this.db.select().from(ticketOrders).where(eq(ticketOrders.id, payment.referenceId)).limit(1);
    if (!order) return;
    const [evt] = order.eventId ? await this.db.select().from(events).where(eq(events.id, order.eventId)).limit(1) : [];

    let confirmed = false;
    const refundReason = await (async (): Promise<string | null> => {
      if (order.status === "paid" || order.status === "refund_pending" || order.status === "refunded") {
        // A second payment for the same order (e.g. Pix paid after a card succeeded).
        return order.currentPaymentId === payment.id ? null : "duplicate_payment";
      }
      if (!evt || evt.status !== "published" || evt.ticketingMode !== "paid") return "seat_unavailable";
      return this.locks.run(`event:${evt.id}`, async () => {
        const now = new Date();
        const holdLive = order.status === "pending" && order.holdExpiresAt !== null && order.holdExpiresAt > now;
        if (!holdLive) {
          // Paid after the hold lapsed: honour it only if a seat is still free.
          const seats = await this.seatState(evt, now);
          if (seats.available !== null && seats.available < 1) return "seat_unavailable";
        }
        await this.confirmOrder(order, evt, payment);
        confirmed = true;
        return null;
      });
    })();

    if (confirmed) {
      await this.hooks.onTicketPurchased?.({ method: payment.method });
    }

    if (refundReason) {
      if (refundReason !== "duplicate_payment") {
        await this.db
          .update(ticketOrders)
          .set({ status: "refund_pending", currentPaymentId: payment.id, holdExpiresAt: null, updatedAt: new Date() })
          .where(eq(ticketOrders.id, order.id));
      }
      await this.payments.refundPayment(payment.id, { reason: refundReason, requestedByUserId: null });
    }
    if (evt) this.hooks.onEventChanged(evt.slug);
  }

  private async confirmOrder(order: OrderRow, evt: EventRow, payment: PaymentRow) {
    const now = new Date();
    const [existing] = await this.db
      .select()
      .from(rsvps)
      .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.userId, order.buyerUserId!)))
      .limit(1);
    let rsvpId: string;
    if (existing) {
      rsvpId = existing.id;
      await this.db
        .update(rsvps)
        .set({ status: "going", plusOnes: 0, waitlistPosition: null, offerExpiresAt: null, updatedAt: now })
        .where(eq(rsvps.id, existing.id));
    } else {
      rsvpId = newId("rsvp");
      await this.db.insert(rsvps).values({
        id: rsvpId,
        eventId: evt.id,
        userId: order.buyerUserId,
        status: "going",
        plusOnes: 0,
        checkInToken: generateOpaqueToken(12),
      });
    }
    await this.db
      .update(ticketOrders)
      .set({ status: "paid", paidAt: now, holdExpiresAt: null, rsvpId, currentPaymentId: payment.id, updatedAt: now })
      .where(eq(ticketOrders.id, order.id));
  }

  private async onRefundSucceeded(payment: PaymentRow) {
    const [order] = await this.db.select().from(ticketOrders).where(eq(ticketOrders.id, payment.referenceId)).limit(1);
    if (!order || order.currentPaymentId !== payment.id) return;
    await this.db
      .update(ticketOrders)
      .set({ status: "refunded", refundedAt: new Date(), updatedAt: new Date() })
      .where(eq(ticketOrders.id, order.id));
    if (order.eventId) await this.sweep(order.eventId);
  }

  private async onRefundFailed(payment: PaymentRow) {
    console.error(`[ticketing] refund failed for payment ${payment.id}; order ${payment.referenceId} needs attention`);
  }

  // --- Holds & waitlist offers -----------------------------------------------------

  /** Expires holds and offers, and offers freed seats to the waitlist. Safe to call often. */
  async sweep(eventId: string) {
    const [evt] = await this.db.select().from(events).where(eq(events.id, eventId)).limit(1);
    if (!evt) return;
    await this.locks.run(`event:${evt.id}`, () => this.sweepLocked(evt));
  }

  private async sweepLocked(evt: EventRow) {
    const now = new Date();
    let changed = false;

    const expiredHolds = await this.db
      .select()
      .from(ticketOrders)
      .where(and(eq(ticketOrders.eventId, evt.id), eq(ticketOrders.status, "pending"), lte(ticketOrders.holdExpiresAt, now)));
    for (const order of expiredHolds) {
      await this.db
        .update(ticketOrders)
        .set({ status: "expired", updatedAt: now })
        .where(and(eq(ticketOrders.id, order.id), eq(ticketOrders.status, "pending")));
      if (order.currentPaymentId) await this.payments.cancelPayment(order.currentPaymentId);
      changed = true;
    }

    if (evt.ticketingMode !== "paid") {
      if (changed) this.hooks.onEventChanged(evt.slug);
      return;
    }

    const liveOrders = await this.db
      .select({ buyerUserId: ticketOrders.buyerUserId })
      .from(ticketOrders)
      .where(and(eq(ticketOrders.eventId, evt.id), eq(ticketOrders.status, "pending"), gt(ticketOrders.holdExpiresAt, now)));
    const checkingOut = new Set(liveOrders.map((o) => o.buyerUserId));

    const expiredOffers = await this.db
      .select()
      .from(rsvps)
      .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.status, "waitlisted"), lte(rsvps.offerExpiresAt, now)));
    for (const r of expiredOffers) {
      if (checkingOut.has(r.userId)) continue;
      await this.db
        .update(rsvps)
        .set({ status: "cant_go", waitlistPosition: null, offerExpiresAt: null, updatedAt: now })
        .where(eq(rsvps.id, r.id));
      changed = true;
    }

    // Offer freed seats to the next people in line.
    const seats = await this.seatState(evt, now);
    const waitlisted = await this.db
      .select()
      .from(rsvps)
      .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.status, "waitlisted")))
      .orderBy(asc(rsvps.waitlistPosition), asc(rsvps.createdAt));
    let free = seats.available === null ? Number.POSITIVE_INFINITY : seats.available;
    const salesOpen = evt.status === "published" && evt.startsAt > now;
    let position = 1;
    for (const r of waitlisted) {
      const hasOffer = r.offerExpiresAt !== null && r.offerExpiresAt > now;
      if (!hasOffer && salesOpen && free > 0) {
        const offerEnds = new Date(Math.min(now.getTime() + OFFER_MS, evt.startsAt.getTime()));
        await this.db
          .update(rsvps)
          .set({ offerExpiresAt: offerEnds, updatedAt: now })
          .where(eq(rsvps.id, r.id));
        free -= 1;
        changed = true;
      }
      if (r.waitlistPosition !== position) {
        await this.db.update(rsvps).set({ waitlistPosition: position }).where(eq(rsvps.id, r.id));
      }
      position += 1;
    }

    if (changed) this.hooks.onEventChanged(evt.slug);
  }

  /** Background sweep across every event with holds or offers that may have lapsed. */
  async sweepDue() {
    const now = new Date();
    const [orderEvents, offerEvents] = await Promise.all([
      this.db
        .selectDistinct({ eventId: ticketOrders.eventId })
        .from(ticketOrders)
        .where(and(eq(ticketOrders.status, "pending"), lte(ticketOrders.holdExpiresAt, now))),
      this.db
        .selectDistinct({ eventId: rsvps.eventId })
        .from(rsvps)
        .where(and(eq(rsvps.status, "waitlisted"), lte(rsvps.offerExpiresAt, now))),
    ]);
    const ids = new Set<string>();
    for (const r of [...orderEvents, ...offerEvents]) if (r.eventId) ids.add(r.eventId);
    for (const id of ids) await this.sweep(id);
    return ids.size;
  }

  // --- Lists & reports -------------------------------------------------------------

  async listMyTickets(userId: string): Promise<MyTicketDto[]> {
    const orders = await this.db
      .select()
      .from(ticketOrders)
      .where(
        and(eq(ticketOrders.buyerUserId, userId), inArray(ticketOrders.status, ["paid", "refund_pending", "refunded"])),
      )
      .orderBy(desc(ticketOrders.createdAt));
    if (orders.length === 0) return [];
    const eventIds = [...new Set(orders.map((o) => o.eventId).filter((id): id is string => !!id))];
    const paymentIds = orders.map((o) => o.currentPaymentId).filter((id): id is string => !!id);
    const rsvpIds = orders.map((o) => o.rsvpId).filter((id): id is string => !!id);
    const [eventRows, paymentRows, rsvpRows] = await Promise.all([
      eventIds.length ? this.db.select().from(events).where(inArray(events.id, eventIds)) : [],
      paymentIds.length ? this.db.select().from(payments).where(inArray(payments.id, paymentIds)) : [],
      rsvpIds.length ? this.db.select().from(rsvps).where(inArray(rsvps.id, rsvpIds)) : [],
    ]);
    const eventMap = new Map(eventRows.map((e) => [e.id, e]));
    const payMap = new Map(paymentRows.map((p) => [p.id, p]));
    const rsvpMap = new Map(rsvpRows.map((r) => [r.id, r]));
    return orders
      .map((o) => {
        const evt = o.eventId ? (eventMap.get(o.eventId) ?? null) : null;
        const ticket = this.toTicketDto(
          o,
          evt,
          o.rsvpId ? (rsvpMap.get(o.rsvpId) ?? null) : null,
          (o.currentPaymentId ? payMap.get(o.currentPaymentId)?.amountCents : undefined) ?? o.subtotalCents,
        );
        return {
          ...ticket,
          eventTitle: o.eventTitle,
          event: evt
            ? {
                id: evt.id,
                slug: evt.slug,
                title: evt.title,
                startsAt: evt.startsAt.toISOString(),
                endsAt: evt.endsAt?.toISOString() ?? null,
                venueName: evt.venueName,
                neighborhood: evt.neighborhood,
                coverUrl: evt.coverUrl,
                coverPreset: evt.coverPreset,
                status: evt.status,
              }
            : null,
        };
      })
      .sort((a, b) => {
        const aStart = a.event ? new Date(a.event.startsAt).getTime() : 0;
        const bStart = b.event ? new Date(b.event.startsAt).getTime() : 0;
        return bStart - aStart;
      });
  }

  async getSalesSummary(evt: EventRow): Promise<TicketSalesSummaryDto> {
    await this.sweep(evt.id);
    const now = new Date();
    const orders = await this.db
      .select()
      .from(ticketOrders)
      .where(
        and(
          eq(ticketOrders.eventId, evt.id),
          or(
            inArray(ticketOrders.status, ["paid", "refund_pending", "refunded"]),
            and(eq(ticketOrders.status, "pending"), gt(ticketOrders.holdExpiresAt, now)),
          ),
        ),
      )
      .orderBy(desc(ticketOrders.createdAt));
    const paymentIds = orders.map((o) => o.currentPaymentId).filter((id): id is string => !!id);
    const buyerIds = [...new Set(orders.map((o) => o.buyerUserId).filter((id): id is string => !!id))];
    const rsvpIds = orders.map((o) => o.rsvpId).filter((id): id is string => !!id);
    const [paymentRows, buyerRows, rsvpRows, waitlistRows] = await Promise.all([
      paymentIds.length ? this.db.select().from(payments).where(inArray(payments.id, paymentIds)) : [],
      buyerIds.length ? this.db.select().from(users).where(inArray(users.id, buyerIds)) : [],
      rsvpIds.length ? this.db.select().from(rsvps).where(inArray(rsvps.id, rsvpIds)) : [],
      this.db
        .select({ id: rsvps.id })
        .from(rsvps)
        .where(and(eq(rsvps.eventId, evt.id), eq(rsvps.status, "waitlisted"))),
    ]);
    const payMap = new Map(paymentRows.map((p) => [p.id, p]));
    const buyerMap = new Map(buyerRows.map((u) => [u.id, u]));
    const rsvpMap = new Map(rsvpRows.map((r) => [r.id, r]));

    let ticketsSold = 0;
    let grossCents = 0;
    let platformFeeCents = 0;
    let processingFeeCents = 0;
    let refundedCents = 0;
    let pendingHolds = 0;
    const rows = orders.map((o) => {
      const pay = o.currentPaymentId ? payMap.get(o.currentPaymentId) : undefined;
      const processing = pay && pay.status !== "processing" && pay.status !== "requires_action" ? pay.processingFeeCents : 0;
      let orderPlatform = 0;
      let orderNet = 0;
      if (o.status === "paid") {
        ticketsSold += o.quantity;
        grossCents += o.subtotalCents;
        orderPlatform = o.platformFeeCents;
        platformFeeCents += o.platformFeeCents;
        processingFeeCents += processing;
        orderNet = o.subtotalCents - o.platformFeeCents - processing;
      } else if (o.status === "refunded" || o.status === "refund_pending") {
        refundedCents += o.subtotalCents;
        processingFeeCents += processing;
        orderNet = -processing;
      } else {
        pendingHolds += o.quantity;
      }
      const buyer = o.buyerUserId ? buyerMap.get(o.buyerUserId) : undefined;
      return {
        id: o.id,
        buyer: buyer
          ? { id: buyer.id, displayName: buyer.displayName, handle: buyer.handle, avatarUrl: buyer.avatarUrl ?? buyer.image ?? null }
          : null,
        status: o.status as TicketOrderStatus,
        method: (pay?.method as PaymentMethodType | undefined) ?? null,
        subtotalCents: o.subtotalCents,
        platformFeeCents: orderPlatform,
        processingFeeCents: processing,
        netCents: orderNet,
        paidAt: o.paidAt?.toISOString() ?? null,
        refundedAt: o.refundedAt?.toISOString() ?? null,
        checkedInAt: o.rsvpId ? (rsvpMap.get(o.rsvpId)?.checkedInAt?.toISOString() ?? null) : null,
      };
    });

    const [firstType] = await this.getTicketTypes(evt.id, false);
    return {
      currency: firstType?.currency ?? "BRL",
      ticketsSold,
      capacity: evt.capacity,
      grossCents,
      platformFeeCents,
      processingFeeCents,
      refundedCents,
      netCents: grossCents - platformFeeCents - processingFeeCents,
      platformFeeBps: this.payments.platformFeeBps,
      pendingHolds,
      waitlistCount: waitlistRows.length,
      orders: rows,
    };
  }

  /** Price breakdown shown to organizers while they set a price. */
  estimatePayout(priceCents: number, method: PaymentMethodType = "card") {
    const platformFeeCents = computePlatformFeeCents(priceCents, this.payments.platformFeeBps);
    const processingFeeCents = this.payments.activeProvider.estimateProcessingFeeCents({
      method,
      amountCents: priceCents,
      installments: 1,
    });
    return { priceCents, platformFeeCents, processingFeeCents, netCents: priceCents - platformFeeCents - processingFeeCents };
  }

  async hasActivePaidOrders(eventId: string) {
    const rows = await this.db
      .select({ id: ticketOrders.id })
      .from(ticketOrders)
      .where(and(eq(ticketOrders.eventId, eventId), eq(ticketOrders.status, "paid")))
      .limit(1);
    return rows.length > 0;
  }
}

function toTicketTypeDto(t: TicketTypeRow): TicketTypeDto {
  return {
    id: t.id,
    name: t.name,
    priceCents: t.priceCents,
    currency: t.currency,
    capacity: t.capacity,
    isActive: t.isActive,
  };
}
