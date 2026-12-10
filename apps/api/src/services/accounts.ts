import { and, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import type { AccountDeletionBlockerDto } from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  accounts,
  communities,
  communityBans,
  communityInvites,
  communityJoinRequests,
  communityMembers,
  eventBringItems,
  eventCohosts,
  eventComments,
  eventInvites,
  events,
  friendCircleMembers,
  friendCircles,
  friendships,
  notifications,
  paymentCustomers,
  payoutAccounts,
  rsvps,
  savedPaymentMethods,
  sessions,
  ticketOrders,
  userBlocks,
  userInterests,
  userSignals,
  users,
  verifications,
} from "../db/schema.js";
import { generateOpaqueToken } from "../lib/auth.js";
import type { Mailer } from "../lib/mailer.js";
import { renderAccountDeletedEmail, type MailLocale } from "../lib/mail-templates.js";
import type { EventRealtimeHub } from "../lib/sse.js";
import type { UploadStorage } from "../lib/storage.js";
import type { PaymentsService } from "../payments/service.js";
import { reconcileWaitlist, syncHostEventsSearchText } from "./events.js";
import { createNotificationsForUsers } from "./notifications.js";
import type { TicketingService } from "./ticketing.js";

/** Shown wherever a deleted account authored something (chat, posts, replies, past events). */
export const DELETED_USER_DISPLAY_NAME = "Usuário excluído";

const BLOCKER_MESSAGES: Record<AccountDeletionBlockerDto["code"], string> = {
  owns_community: "Transfer ownership of your communities, or archive them, before deleting your account.",
  paid_event_has_sales:
    "You host upcoming paid events with tickets sold. Cancel them first so buyers get refunded.",
  has_upcoming_tickets:
    "You have tickets for upcoming events. Request a refund (or wait until the event ends) before deleting your account.",
};

export class AccountDeletionBlockedError extends Error {
  readonly code: AccountDeletionBlockerDto["code"];
  constructor(readonly blockers: AccountDeletionBlockerDto[]) {
    super(BLOCKER_MESSAGES[blockers[0]!.code]);
    this.name = "AccountDeletionBlockedError";
    this.code = blockers[0]!.code;
  }
}

export interface AccountServiceDeps {
  db: AppDb;
  ticketing: TicketingService;
  payments: PaymentsService;
  storage: UploadStorage;
  sseHub: EventRealtimeHub;
  mailer: Mailer;
}

async function inTransaction<T>(db: AppDb, fn: (tx: AppDb) => Promise<T>): Promise<T> {
  // Both drivers expose the same transaction API; the union type just can't express it.
  const runner = db as unknown as { transaction: (cb: (tx: AppDb) => Promise<T>) => Promise<T> };
  return runner.transaction(fn);
}

export function createAccountService(deps: AccountServiceDeps) {
  const { db, ticketing, payments, storage, sseHub, mailer } = deps;

  /** Reasons the account can't be deleted yet. Empty means deletion can proceed. */
  async function getDeletionBlockers(userId: string, now = new Date()): Promise<AccountDeletionBlockerDto[]> {
    const blockers: AccountDeletionBlockerDto[] = [];

    const owned = await db
      .select({ id: communities.id, slug: communities.slug, name: communities.name })
      .from(communities)
      .where(and(eq(communities.ownerId, userId), isNull(communities.archivedAt)));
    if (owned.length > 0) blockers.push({ code: "owns_community", items: owned });

    // Personal (non-community) upcoming paid events with at least one ticket sold.
    const soldOut = await db
      .selectDistinct({ id: events.id, slug: events.slug, name: events.title })
      .from(events)
      .innerJoin(ticketOrders, eq(ticketOrders.eventId, events.id))
      .where(
        and(
          eq(events.hostId, userId),
          isNull(events.communityId),
          ne(events.status, "cancelled"),
          gt(events.startsAt, now),
          eq(ticketOrders.status, "paid"),
        ),
      );
    if (soldOut.length > 0) blockers.push({ code: "paid_event_has_sales", items: soldOut });

    // Tickets they bought for upcoming events: money is involved, so they decide (refund or wait).
    const tickets = await db
      .selectDistinct({ id: events.id, slug: events.slug, name: events.title })
      .from(ticketOrders)
      .innerJoin(events, eq(ticketOrders.eventId, events.id))
      .where(
        and(
          eq(ticketOrders.buyerUserId, userId),
          eq(ticketOrders.status, "paid"),
          ne(events.status, "cancelled"),
          gt(events.startsAt, now),
        ),
      );
    if (tickets.length > 0) blockers.push({ code: "has_upcoming_tickets", items: tickets });

    return blockers;
  }

  /** Hosted upcoming personal events are cancelled through the regular cancellation path. */
  async function cancelHostedEvents(userId: string, now: Date) {
    const hosted = await db
      .select()
      .from(events)
      .where(
        and(
          eq(events.hostId, userId),
          isNull(events.communityId),
          ne(events.status, "cancelled"),
          gt(events.startsAt, now),
        ),
      );
    for (const evt of hosted) {
      // Closes open checkouts (no tickets were sold: that is a blocker).
      await ticketing.refundAllForEvent(evt, "event_cancelled", userId);
      await db.update(events).set({ status: "cancelled", updatedAt: new Date() }).where(eq(events.id, evt.id));
      sseHub.publish(evt.slug, "event_updated");

      const attendeeRows = await db
        .select({ userId: rsvps.userId })
        .from(rsvps)
        .where(and(eq(rsvps.eventId, evt.id), inArray(rsvps.status, ["going", "maybe", "waitlisted"])));
      await createNotificationsForUsers(
        db,
        attendeeRows.map((r) => r.userId).filter((id): id is string => Boolean(id)),
        {
          type: "event_cancelled",
          title: `${evt.title} foi cancelado`,
          body: "Quem organizava excluiu a conta na Festita, então este evento foi cancelado.",
          actorId: null,
          eventId: evt.id,
          linkPath: `/e/${evt.slug}`,
          excludeUserId: userId,
        },
      );
    }
  }

  /** Frees their seats at upcoming events; waitlists are promoted by the usual logic. */
  async function releaseUpcomingRsvps(userId: string, now: Date) {
    const pending = await db
      .select({ id: ticketOrders.id })
      .from(ticketOrders)
      .where(and(eq(ticketOrders.buyerUserId, userId), eq(ticketOrders.status, "pending")));
    for (const order of pending) {
      await ticketing.cancelPendingOrder(order.id, userId);
    }

    const upcoming = await db
      .select({ rsvpId: rsvps.id, evt: events })
      .from(rsvps)
      .innerJoin(events, eq(rsvps.eventId, events.id))
      .where(and(eq(rsvps.userId, userId), gt(events.startsAt, now)));
    if (upcoming.length === 0) return;

    await db.delete(rsvps).where(inArray(rsvps.id, upcoming.map((r) => r.rsvpId)));
    const touched = new Map(upcoming.map((r) => [r.evt.id, r.evt]));
    for (const evt of touched.values()) {
      if (evt.status !== "cancelled") {
        if (evt.ticketingMode === "paid") await ticketing.sweep(evt.id);
        else await reconcileWaitlist(db, evt.id, evt.capacity);
      }
      sseHub.publish(evt.slug, "rsvp_updated");
    }
  }

  async function detachSavedCards(userId: string) {
    const cards = await db.select().from(savedPaymentMethods).where(eq(savedPaymentMethods.userId, userId));
    for (const card of cards) {
      try {
        await payments.deleteSavedCard(userId, card.id);
      } catch (err) {
        // The local row is removed below regardless; the provider-side card is orphaned at worst.
        console.error("[festita-api] could not detach saved card during account deletion", card.id, err);
      }
    }
  }

  /** Wipes personal data and turns the user row into an anonymized tombstone, atomically. */
  async function erasePersonalData(userId: string) {
    await inTransaction(db, async (tx) => {
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId));
      // Password-reset tokens store the user id as their value.
      await tx.delete(verifications).where(eq(verifications.value, userId));
      await tx.delete(userInterests).where(eq(userInterests.userId, userId));
      await tx.delete(userSignals).where(eq(userSignals.userId, userId));
      await tx
        .delete(friendships)
        .where(or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)));
      await tx.delete(friendCircleMembers).where(eq(friendCircleMembers.memberUserId, userId));
      await tx.delete(friendCircles).where(eq(friendCircles.ownerId, userId));
      await tx.delete(notifications).where(eq(notifications.userId, userId));
      await tx.delete(rsvps).where(eq(rsvps.userId, userId));
      await tx.delete(eventCohosts).where(eq(eventCohosts.userId, userId));
      await tx.delete(eventInvites).where(eq(eventInvites.inviteeUserId, userId));
      await tx.delete(communityMembers).where(eq(communityMembers.userId, userId));
      await tx.delete(communityJoinRequests).where(eq(communityJoinRequests.userId, userId));
      await tx
        .delete(communityInvites)
        .where(or(eq(communityInvites.inviteeUserId, userId), eq(communityInvites.inviterId, userId)));
      await tx.delete(communityBans).where(eq(communityBans.userId, userId));
      await tx.delete(savedPaymentMethods).where(eq(savedPaymentMethods.userId, userId));
      await tx.delete(paymentCustomers).where(eq(paymentCustomers.userId, userId));
      await tx.delete(userBlocks).where(or(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, userId)));
      await tx
        .update(eventBringItems)
        .set({ claimedByUserId: null, claimedByName: null })
        .where(eq(eventBringItems.claimedByUserId, userId));
      await tx.update(eventComments).set({ guestName: null }).where(eq(eventComments.authorId, userId));
      // Payout records stay for accounting, without the person's name.
      await tx.update(payoutAccounts).set({ displayName: null, updatedAt: new Date() }).where(eq(payoutAccounts.userId, userId));

      // The row stays so authored content, past events and financial records keep a valid
      // owner, but nothing in it identifies the person any more.
      const tombstoneId = generateOpaqueToken(9).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 10);
      await tx
        .update(users)
        .set({
          name: DELETED_USER_DISPLAY_NAME,
          displayName: DELETED_USER_DISPLAY_NAME,
          email: `deleted+${userId}@deleted.festita.invalid`,
          emailVerified: false,
          handle: `excluido_${tombstoneId}`,
          image: null,
          avatarUrl: null,
          bio: null,
          homeCity: null,
          homeLatitude: null,
          homeLongitude: null,
          passwordHash: null,
          calendarToken: generateOpaqueToken(24),
          deletedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
    });
  }

  /**
   * Deletes the account. Throws AccountDeletionBlockedError when something must be
   * resolved first. Idempotent: every step is safe to repeat, and a deleted account is a no-op.
   */
  async function deleteAccount(userId: string, options: { locale?: MailLocale } = {}): Promise<void> {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || user.deletedAt) return;

    const now = new Date();
    const blockers = await getDeletionBlockers(userId, now);
    if (blockers.length > 0) throw new AccountDeletionBlockedError(blockers);

    // Steps that go through existing flows (refunds, waitlists, provider calls) run first;
    // each is idempotent, so a crash before the final transaction can simply be retried.
    await cancelHostedEvents(userId, now);
    await releaseUpcomingRsvps(userId, now);
    await detachSavedCards(userId);
    await erasePersonalData(userId);
    // Hosted events index the host's name and handle for search; reindex with the tombstone.
    await syncHostEventsSearchText(db, userId);

    const avatar = user.avatarUrl ?? user.image;
    if (avatar?.startsWith("/uploads/")) {
      await storage.removeUpload(avatar.slice("/uploads/".length)).catch(() => undefined);
    }

    try {
      const mail = renderAccountDeletedEmail({ locale: options.locale ?? "pt-BR", name: user.displayName });
      await mailer.sendMail({ to: user.email, ...mail });
    } catch (err) {
      console.error("[festita-api] account deletion confirmation email failed", err);
    }
  }

  return { getDeletionBlockers, deleteAccount };
}

export type AccountService = ReturnType<typeof createAccountService>;
