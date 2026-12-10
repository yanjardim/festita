import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, or } from "drizzle-orm";
import type { EventDetailDto, PayoutAccountDto, TicketOrderDto } from "@festita/shared";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import {
  accounts,
  communityPostReplies,
  communityPosts,
  eventComments,
  events,
  friendCircles,
  friendships,
  notifications,
  payments,
  rsvps,
  savedPaymentMethods,
  userBlocks,
  sessions,
  ticketOrders,
  userInterests,
  userSignals,
  users,
} from "../src/db/schema.js";
import { createApp } from "../src/app.js";
import { createMemoryMailer, type MemoryMailer } from "../src/lib/mailer.js";

const FUTURE_START = "2027-05-10T22:00:00.000Z";
const PAST_START = "2025-01-10T22:00:00.000Z";
const UPLOADS_DIR = path.join(os.tmpdir(), "festita-account-lifecycle-uploads");

describe("Account lifecycle: password reset, email verification and account deletion", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;
  let mailer: MemoryMailer;

  beforeAll(async () => {
    mkdirSync(UPLOADS_DIR, { recursive: true });
    bundle = await createDatabase({ inMemory: true });
    mailer = createMemoryMailer();
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-account-lifecycle",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: UPLOADS_DIR,
      mailer,
      payments: { sandboxConfirmDelayMs: 0, platformFeeBps: 500 },
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  const settle = () => app.services.sandbox.settle();

  async function req(
    url: string,
    options: { method?: string; token?: string; body?: unknown; form?: Record<string, string>; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    let body: string | undefined;
    if (options.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(options.form).toString();
    } else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    return app.request(url, { method: options.method ?? "GET", headers, body });
  }

  async function json<T>(res: Response, status?: number): Promise<T> {
    const body = (await res.json()) as T;
    if (status !== undefined && res.status !== status) {
      throw new Error(`Expected ${status}, got ${res.status}: ${JSON.stringify(body)}`);
    }
    return body;
  }

  async function registerUser(email: string, displayName: string, password = "password123") {
    const res = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password, name: displayName, displayName },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    const token = res.headers.get("set-auth-token") ?? body.token;
    const me = await json<{ user: { id: string; handle: string; emailVerified: boolean } }>(
      await req("/api/v1/auth/me", { token }),
      200,
    );
    return { token, id: me.user.id, handle: me.user.handle };
  }

  async function signIn(email: string, password: string) {
    return req("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  }

  async function createEvent(token: string, overrides: Record<string, unknown> = {}) {
    const { event } = await json<{ event: EventDetailDto }>(
      await req("/api/v1/events", {
        method: "POST",
        token,
        body: {
          title: "Sarau na Laje",
          startsAt: FUTURE_START,
          venueName: "Laje da Vila",
          neighborhood: "Vila Madalena",
          latitude: -23.55,
          longitude: -46.69,
          ...overrides,
        },
      }),
      201,
    );
    return event;
  }

  function linkIn(text: string, pattern: RegExp): string {
    const match = text.match(pattern);
    if (!match) throw new Error(`No link matching ${pattern} in:\n${text}`);
    return match[0];
  }

  async function verifyEmailOf(email: string) {
    const mail = mailer.latestTo(email);
    expect(mail).toBeTruthy();
    const link = new URL(linkIn(mail!.text, /http:\/\/localhost:4000\/api\/auth\/verify-email\?\S+/));
    const res = await req(`${link.pathname}${link.search}`);
    expect(res.status).toBe(302);
    return res;
  }

  describe("password reset", () => {
    it("emails a reset link, resets the password once, and revokes existing sessions", async () => {
      const ana = await registerUser("ana-reset@festita.com", "Ana Reset");
      mailer.clear();

      const res = await req("/api/auth/request-password-reset", {
        method: "POST",
        body: { email: "ana-reset@festita.com" },
      });
      expect(res.status).toBe(200);

      const mail = mailer.latestTo("ana-reset@festita.com");
      expect(mail).toBeTruthy();
      expect(mail!.subject.length).toBeGreaterThan(0);
      const link = linkIn(mail!.text, /http:\/\/localhost:3000\/redefinir-senha\?token=[\w-]+/);
      expect(mail!.html).toContain(link.replace(/&/g, "&amp;"));
      const token = new URL(link).searchParams.get("token")!;

      const reset = await req("/api/auth/reset-password", {
        method: "POST",
        body: { token, newPassword: "nova-senha-456" },
      });
      expect(reset.status).toBe(200);

      // The old session is revoked.
      expect((await req("/api/v1/auth/me", { token: ana.token })).status).toBe(401);
      // Old password no longer works; the new one does.
      expect((await signIn("ana-reset@festita.com", "password123")).status).toBe(401);
      expect((await signIn("ana-reset@festita.com", "nova-senha-456")).status).toBe(200);
      // Tokens are single-use.
      const reuse = await req("/api/auth/reset-password", {
        method: "POST",
        body: { token, newPassword: "outra-senha-789" },
      });
      expect(reuse.status).toBe(400);
    });

    it("answers identically for unknown emails and sends nothing", async () => {
      await registerUser("known-reset@festita.com", "Known Reset");
      mailer.clear();
      const known = await req("/api/auth/request-password-reset", {
        method: "POST",
        body: { email: "known-reset@festita.com" },
      });
      const unknown = await req("/api/auth/request-password-reset", {
        method: "POST",
        body: { email: "nobody-here@festita.com" },
      });
      expect(unknown.status).toBe(known.status);
      expect(await unknown.json()).toEqual(await known.json());
      expect(mailer.latestTo("nobody-here@festita.com")).toBeUndefined();
      expect(mailer.outbox).toHaveLength(1);
    });

    it("writes the email in English when the request prefers English, pt-BR otherwise", async () => {
      await registerUser("lang-reset@festita.com", "Lang Reset");
      mailer.clear();
      await req("/api/auth/request-password-reset", {
        method: "POST",
        body: { email: "lang-reset@festita.com" },
        headers: { "Accept-Language": "en-US,en;q=0.9" },
      });
      await req("/api/auth/request-password-reset", {
        method: "POST",
        body: { email: "lang-reset@festita.com" },
      });
      const [english, portuguese] = mailer.outbox;
      expect(english!.subject).toMatch(/password/i);
      expect(portuguese!.subject).toMatch(/senha/i);
    });
  });

  describe("email verification", () => {
    it("sends a verification email on sign-up without blocking sign-in, and verifies via the link", async () => {
      mailer.clear();
      const bia = await registerUser("bia-verify@festita.com", "Bia Verify");
      const me = await json<{ user: { emailVerified: boolean } }>(await req("/api/v1/auth/me", { token: bia.token }), 200);
      expect(me.user.emailVerified).toBe(false);
      expect((await signIn("bia-verify@festita.com", "password123")).status).toBe(200);

      const res = await verifyEmailOf("bia-verify@festita.com");
      expect(res.headers.get("location")).toMatch(/^http:\/\/localhost:3000\/verificar-email/);

      const after = await json<{ user: { emailVerified: boolean } }>(await req("/api/v1/auth/me", { token: bia.token }), 200);
      expect(after.user.emailVerified).toBe(true);
    });

    it("lets a signed-in user resend the verification email", async () => {
      const caio = await registerUser("caio-resend@festita.com", "Caio Resend");
      mailer.clear();
      const res = await req("/api/auth/send-verification-email", {
        method: "POST",
        token: caio.token,
        body: { email: "caio-resend@festita.com" },
      });
      expect(res.status).toBe(200);
      expect(mailer.latestTo("caio-resend@festita.com")).toBeTruthy();
    });

    it("only claims guest RSVPs for an email once that email is verified", async () => {
      const host = await registerUser("host-claimgate@festita.com", "Host Gate");
      const evt = await createEvent(host.token, { title: "Roda de Samba" });
      const guest = await req(`/api/v1/events/${evt.slug}/rsvp`, {
        method: "POST",
        body: { status: "going", plusOnes: 0, guestName: "Vitória", guestEmail: "vitoria-claim@festita.com" },
      });
      expect(guest.status).toBe(200);

      // Someone signs up with Vitória's email: nothing is claimed yet.
      const claimant = await registerUser("vitoria-claim@festita.com", "Claimant");
      const before = await json<{ upcoming: Array<{ slug: string }> }>(
        await req("/api/v1/calendar/me", { token: claimant.token }),
        200,
      );
      expect(before.upcoming.some((e) => e.slug === evt.slug)).toBe(false);
      const [stillGuest] = await bundle.db
        .select()
        .from(rsvps)
        .where(eq(rsvps.guestEmail, "vitoria-claim@festita.com"));
      expect(stillGuest?.userId).toBeNull();

      // Proving ownership of the inbox claims it.
      await verifyEmailOf("vitoria-claim@festita.com");
      const after = await json<{ upcoming: Array<{ slug: string }> }>(
        await req("/api/v1/calendar/me", { token: claimant.token }),
        200,
      );
      expect(after.upcoming.some((e) => e.slug === evt.slug)).toBe(true);
    });
  });

  describe("account deletion", () => {
    async function onboardHost(token: string) {
      const { account } = await json<{ account: PayoutAccountDto }>(
        await req("/api/v1/payouts/account/onboarding", {
          method: "POST",
          token,
          body: { returnUrl: "http://localhost:3000/payouts" },
        }),
        200,
      );
      const onboarding = new URL(account.onboardingUrl!);
      const submit = await req(`${onboarding.pathname}${onboarding.search}`, {
        method: "POST",
        form: { legalName: "Produtora Teste", document: "123.456.789-00", pixKey: "pix@festita.com" },
      });
      expect(submit.status).toBe(303);
    }

    async function buyTicket(token: string, slug: string, saveCard = false) {
      const { order } = await json<{ order: TicketOrderDto }>(
        await req(`/api/v1/events/${slug}/tickets/checkout`, { method: "POST", token, body: {} }),
        201,
      );
      const { token: cardToken } = await json<{ token: string }>(
        await req("/api/v1/payments/sandbox/tokenize", {
          method: "POST",
          body: { number: "4242424242424242", expMonth: 12, expYear: 2030, cvc: "123", holderName: "Comprador" },
        }),
        200,
      );
      await json(
        await req(`/api/v1/ticket-orders/${order.id}/pay`, {
          method: "POST",
          token,
          body: { method: "card", cardToken, saveCard },
        }),
        200,
      );
      await settle();
      return order;
    }

    function deleteAccount(token: string, password: string | null = "password123") {
      return req("/api/v1/me", { method: "DELETE", token, body: password === null ? {} : { password } });
    }

    it("requires the current password", async () => {
      const dani = await registerUser("dani-pw@festita.com", "Dani Password");
      expect((await deleteAccount(dani.token, null)).status).toBe(400);
      const wrong = await deleteAccount(dani.token, "not-my-password");
      expect(wrong.status).toBe(403);
      expect(((await wrong.json()) as { code: string }).code).toBe("invalid_password");
      expect((await req("/api/v1/auth/me", { token: dani.token })).status).toBe(200);
      expect((await req("/api/v1/me", { method: "DELETE", body: { password: "password123" } })).status).toBe(401);
    });

    it("is blocked while the user owns an active community, and allowed once it is archived", async () => {
      const owner = await registerUser("owner-delete@festita.com", "Owner Delete");
      await json(
        await req("/api/v1/communities", {
          method: "POST",
          token: owner.token,
          body: {
            name: "Clube da Caminhada",
            slug: "clube-caminhada-del",
            tagline: "Toda semana",
            description: "Caminhadas no parque.",
            category: "sports",
            homeCity: "São Paulo",
            visibility: "public",
            accent: "anil",
          },
        }),
        201,
      );

      const check = await json<{ blockers: Array<{ code: string; items: Array<{ slug: string }> }> }>(
        await req("/api/v1/me/deletion-blockers", { token: owner.token }),
        200,
      );
      expect(check.blockers.map((b) => b.code)).toEqual(["owns_community"]);
      expect(check.blockers[0]!.items[0]!.slug).toBe("clube-caminhada-del");

      const blocked = await deleteAccount(owner.token);
      expect(blocked.status).toBe(409);
      const body = (await blocked.json()) as { code: string; error: string };
      expect(body.code).toBe("owns_community");
      expect(body.error.length).toBeGreaterThan(0);
      expect((await req("/api/v1/auth/me", { token: owner.token })).status).toBe(200);

      await json(await req("/api/v1/communities/clube-caminhada-del", { method: "DELETE", token: owner.token }), 200);
      expect((await deleteAccount(owner.token)).status).toBe(204);
    });

    it("is blocked while the user hosts an upcoming paid event with tickets sold", async () => {
      const host = await registerUser("host-paid-del@festita.com", "Host Paid Delete");
      const buyer = await registerUser("buyer-paid-del@festita.com", "Buyer Paid Delete");
      await onboardHost(host.token);
      const evt = await createEvent(host.token, { title: "Festa Paga" });
      await json(
        await req(`/api/v1/events/${evt.slug}/ticketing`, {
          method: "PUT",
          token: host.token,
          body: { mode: "paid", priceCents: 4000, refundPolicy: "until_48h" },
        }),
        200,
      );
      await buyTicket(buyer.token, evt.slug);

      const blocked = await deleteAccount(host.token);
      expect(blocked.status).toBe(409);
      expect(((await blocked.json()) as { code: string }).code).toBe("paid_event_has_sales");

      // The buyer holds a ticket for an upcoming event: they must refund it (or wait) first.
      const buyerBlocked = await deleteAccount(buyer.token);
      expect(buyerBlocked.status).toBe(409);
      expect(((await buyerBlocked.json()) as { code: string }).code).toBe("has_upcoming_tickets");

      // Cancelling the event refunds buyers; deletion then goes through for both.
      await json(
        await req(`/api/v1/events/${evt.slug}`, { method: "PATCH", token: host.token, body: { status: "cancelled" } }),
        200,
      );
      await settle();
      expect((await deleteAccount(host.token)).status).toBe(204);
      expect((await deleteAccount(buyer.token)).status).toBe(204);

      // Financial records survive, pointing at the anonymized account.
      const [order] = await bundle.db.select().from(ticketOrders).where(eq(ticketOrders.eventId, evt.id));
      expect(order).toBeTruthy();
      const [buyerRow] = await bundle.db.select().from(users).where(eq(users.id, buyer.id));
      expect(buyerRow!.email).not.toContain("buyer-paid-del");
      const buyerPayments = await bundle.db.select().from(payments).where(eq(payments.payerUserId, buyer.id));
      expect(buyerPayments.length).toBeGreaterThan(0);
    });

    it("cancels hosted events, releases RSVPs, anonymizes content and removes personal data", async () => {
      const leaving = await registerUser("leaving@festita.com", "Lia Leaving");
      const friend = await registerUser("friend-leaving@festita.com", "Fred Friend");
      const host = await registerUser("host-leaving@festita.com", "Hana Host");
      const waiter = await registerUser("waiter-leaving@festita.com", "Wagner Waiter");

      // Avatar on disk.
      const avatarFile = "0f0e0d0c-aaaa-bbbb-cccc-000000000001.webp";
      writeFileSync(path.join(UPLOADS_DIR, avatarFile), Buffer.from("fake"));
      await bundle.db.update(users).set({ avatarUrl: `/uploads/${avatarFile}`, image: `/uploads/${avatarFile}`, bio: "Oi!", homeCity: "São Paulo", homeLatitude: -23.5, homeLongitude: -46.6 }).where(eq(users.id, leaving.id));

      // An upcoming free event Lia hosts, with Fred going.
      const hosted = await createEvent(leaving.token, { title: "Piquenique da Lia" });
      await json(await req(`/api/v1/events/${hosted.slug}/rsvp`, { method: "POST", token: friend.token, body: { status: "going" } }), 200);
      // A past event Lia hosted stays (attributed to the deleted user).
      const past = await createEvent(leaving.token, { title: "Festa Passada", startsAt: PAST_START });

      // Lia holds the only seat at Hana's event; Wagner waits.
      const capped = await createEvent(host.token, { title: "Jantar Pequeno", capacity: 2 });
      await json(await req(`/api/v1/events/${capped.slug}/rsvp`, { method: "POST", token: leaving.token, body: { status: "going" } }), 200);
      const waiting = await json<{ rsvp: { status: string } }>(
        await req(`/api/v1/events/${capped.slug}/rsvp`, { method: "POST", token: waiter.token, body: { status: "going" } }),
        200,
      );
      expect(waiting.rsvp.status).toBe("waitlisted");

      // Lia blocked Wagner, and Hana blocked Lia.
      await json(await req(`/api/v1/blocks/${waiter.id}`, { method: "POST", token: leaving.token }), 201);
      await json(await req(`/api/v1/blocks/${leaving.id}`, { method: "POST", token: host.token }), 201);

      // Lia chats on Hana's event.
      await json(await req(`/api/v1/events/${capped.slug}/messages`, { method: "POST", token: leaving.token, body: { body: "Levo sobremesa!" } }), 201);

      // Lia posts in Hana's community and Fred replies to her thread.
      await json(
        await req("/api/v1/communities", {
          method: "POST",
          token: host.token,
          body: { name: "Vizinhos do Bixiga", slug: "vizinhos-bixiga-del", tagline: "Bairro", description: "Vizinhança.", category: "community", homeCity: "São Paulo", visibility: "public", accent: "anil" },
        }),
        201,
      );
      for (const t of [leaving.token, friend.token]) {
        await req("/api/v1/communities/vizinhos-bixiga-del/join", { method: "POST", token: t });
      }
      const { post } = await json<{ post: { id: string } }>(
        await req("/api/v1/communities/vizinhos-bixiga-del/posts", {
          method: "POST",
          token: leaving.token,
          body: { type: "thread", title: "Feira no sábado?", body: "Alguém vai?" },
        }),
        201,
      );
      await json(await req(`/api/v1/communities/vizinhos-bixiga-del/posts/${post.id}/replies`, { method: "POST", token: friend.token, body: { body: "Eu vou!" } }), 201);
      await json(await req(`/api/v1/communities/vizinhos-bixiga-del/posts/${post.id}/replies`, { method: "POST", token: leaving.token, body: { body: "Combinado." } }), 201);

      // Friends, circles, interests, signals.
      const { friendship } = await json<{ friendship: { id: string } }>(
        await req("/api/v1/friends/request", { method: "POST", token: leaving.token, body: { targetUserId: friend.id } }),
        201,
      );
      expect(friendship.id).toBeTruthy();
      await req("/api/v1/circles", { method: "POST", token: leaving.token, body: { name: "Turma", memberIds: [friend.id] } });
      await req("/api/v1/profile/interests", { method: "PUT", token: leaving.token, body: { categories: ["music"], neighborhoods: [], timeSlots: [] } });
      await req("/api/v1/signals", { method: "POST", token: leaving.token, body: { signals: [{ signalType: "view", eventId: capped.id, surface: "discover" }] } });

      // Go.
      const res = await deleteAccount(leaving.token);
      expect(res.status).toBe(204);

      // Can't use the old session, can't sign in again.
      expect((await req("/api/v1/auth/me", { token: leaving.token })).status).toBe(401);
      expect((await signIn("leaving@festita.com", "password123")).status).toBe(401);

      // Hosted upcoming event cancelled and attendees notified.
      const hostedAfter = await json<{ event: EventDetailDto }>(await req(`/api/v1/events/${hosted.slug}`, { token: friend.token }), 200);
      expect(hostedAfter.event.status).toBe("cancelled");
      const fredInbox = await bundle.db.select().from(notifications).where(eq(notifications.userId, friend.id));
      expect(fredInbox.some((n) => n.eventId === hosted.id && n.type === "event_cancelled")).toBe(true);
      // Past event kept.
      expect((await req(`/api/v1/events/${past.slug}`)).status).toBe(200);

      // Waitlist promoted into Lia's freed seat.
      const cappedAfter = await json<{ event: EventDetailDto }>(await req(`/api/v1/events/${capped.slug}`, { token: waiter.token }), 200);
      expect(cappedAfter.event.myRsvpStatus).toBe("going");

      // Content kept, author anonymized.
      const [row] = await bundle.db.select().from(users).where(eq(users.id, leaving.id));
      expect(row).toBeTruthy();
      expect(row!.deletedAt).not.toBeNull();
      expect(row!.email).not.toContain("leaving@festita.com");
      expect(row!.displayName).toBe("Usuário excluído");
      expect(row!.handle).not.toContain("lia");
      expect([row!.avatarUrl, row!.image, row!.bio, row!.homeCity, row!.homeLatitude, row!.homeLongitude]).toEqual([null, null, null, null, null, null]);
      expect(existsSync(path.join(UPLOADS_DIR, avatarFile))).toBe(false);

      const chat = await bundle.db.select().from(eventComments).where(eq(eventComments.eventId, capped.id));
      expect(chat.map((m) => m.body)).toContain("Levo sobremesa!");
      const [thread] = await bundle.db.select().from(communityPosts).where(eq(communityPosts.id, post.id));
      expect(thread?.title).toBe("Feira no sábado?");
      const replies = await bundle.db.select().from(communityPostReplies).where(eq(communityPostReplies.postId, post.id));
      expect(replies).toHaveLength(2);
      const threadDto = await json<{ post: { author: { displayName: string } } }>(
        await req(`/api/v1/communities/vizinhos-bixiga-del/posts/${post.id}`, { token: friend.token }),
        200,
      );
      expect(threadDto.post.author.displayName).toBe("Usuário excluído");

      // Personal data gone.
      const count = async (rows: Promise<unknown[]>) => (await rows).length;
      expect(await count(bundle.db.select().from(sessions).where(eq(sessions.userId, leaving.id)))).toBe(0);
      expect(await count(bundle.db.select().from(accounts).where(eq(accounts.userId, leaving.id)))).toBe(0);
      expect(await count(bundle.db.select().from(friendships).where(or(eq(friendships.requesterId, leaving.id), eq(friendships.addresseeId, leaving.id))))).toBe(0);
      expect(await count(bundle.db.select().from(friendCircles).where(eq(friendCircles.ownerId, leaving.id)))).toBe(0);
      expect(await count(bundle.db.select().from(userInterests).where(eq(userInterests.userId, leaving.id)))).toBe(0);
      expect(await count(bundle.db.select().from(userSignals).where(eq(userSignals.userId, leaving.id)))).toBe(0);
      expect(await count(bundle.db.select().from(notifications).where(eq(notifications.userId, leaving.id)))).toBe(0);
      expect(await count(bundle.db.select().from(rsvps).where(eq(rsvps.userId, leaving.id)))).toBe(0);
      expect(await count(bundle.db.select().from(userBlocks).where(or(eq(userBlocks.blockerId, leaving.id), eq(userBlocks.blockedId, leaving.id))))).toBe(0);

      // Hidden from people search.
      const search = await json<{ users: Array<{ id: string }> }>(await req("/api/v1/friends/search?q=exclu", { token: friend.token }), 200);
      expect(search.users.some((u) => u.id === leaving.id)).toBe(false);

      // Hosted events no longer index the old name or handle.
      const [pastRow] = await bundle.db.select({ searchText: events.searchText }).from(events).where(eq(events.id, past.id));
      expect(pastRow!.searchText).not.toMatch(/leaving/i);
      expect(pastRow!.searchText).toMatch(/festa passada/i);

      // A new account can be created with the freed email.
      await registerUser("leaving@festita.com", "Lia Again");
    });

    it("detaches saved cards and is safe to run twice", async () => {
      const host = await registerUser("host-cards-del@festita.com", "Host Cards");
      const buyer = await registerUser("buyer-cards-del@festita.com", "Buyer Cards");
      await onboardHost(host.token);
      const evt = await createEvent(host.token, { title: "Show Pago", startsAt: FUTURE_START });
      await json(
        await req(`/api/v1/events/${evt.slug}/ticketing`, {
          method: "PUT",
          token: host.token,
          body: { mode: "paid", priceCents: 3000, refundPolicy: "until_48h" },
        }),
        200,
      );
      await buyTicket(buyer.token, evt.slug, true);
      const [order] = await bundle.db.select().from(ticketOrders).where(and(eq(ticketOrders.eventId, evt.id), eq(ticketOrders.buyerUserId, buyer.id)));
      await json(await req(`/api/v1/ticket-orders/${order!.id}/refund`, { method: "POST", token: buyer.token }), 200);
      await settle();
      expect((await bundle.db.select().from(savedPaymentMethods).where(eq(savedPaymentMethods.userId, buyer.id))).length).toBe(1);

      expect((await deleteAccount(buyer.token)).status).toBe(204);
      expect((await bundle.db.select().from(savedPaymentMethods).where(eq(savedPaymentMethods.userId, buyer.id))).length).toBe(0);

      // Running the deletion again is a no-op.
      await expect(app.services.accounts.deleteAccount(buyer.id)).resolves.toBeUndefined();
    });
  });
});
