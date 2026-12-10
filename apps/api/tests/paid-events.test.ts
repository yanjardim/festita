import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type {
  EventDetailDto,
  MyTicketDto,
  PaymentsConfigDto,
  PayoutAccountDto,
  SavedPaymentMethodDto,
  TicketOrderDto,
  TicketSalesSummaryDto,
} from "@festita/shared";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { events, payments, ticketOrders } from "../src/db/schema.js";
import { createApp } from "../src/app.js";

const FUTURE_START = "2027-03-20T22:00:00.000Z";

describe("Paid events: payments core, ticketing, refunds and waitlist offers", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-api-tests-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-test-uploads"),
      payments: { sandboxConfirmDelayMs: 0, platformFeeBps: 500 },
      platformAdminEmails: ["paid-admin@festita.com"],
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  const settle = () => app.services.sandbox.settle();

  async function req(url: string, options: { method?: string; token?: string; body?: unknown; form?: Record<string, string> } = {}) {
    const headers: Record<string, string> = {};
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

  async function registerUser(email: string, displayName: string) {
    const res = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password: "password123", name: displayName, displayName },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    const token = res.headers.get("set-auth-token") ?? body.token;
    const me = await json<{ user: { id: string } }>(await req("/api/v1/auth/me", { token }), 200);
    return { token, id: me.user.id };
  }

  async function createEvent(token: string, overrides: Record<string, unknown> = {}) {
    const res = await req("/api/v1/events", {
      method: "POST",
      token,
      body: {
        title: "Rooftop Listening Party",
        startsAt: FUTURE_START,
        venueName: "Edifício Copan",
        neighborhood: "República",
        latitude: -23.546,
        longitude: -46.644,
        ...overrides,
      },
    });
    const { event } = await json<{ event: EventDetailDto }>(res, 201);
    return event;
  }

  async function onboardHost(token: string) {
    const { account } = await json<{ account: PayoutAccountDto }>(
      await req("/api/v1/payouts/account/onboarding", {
        method: "POST",
        token,
        body: { returnUrl: "http://localhost:3000/payouts" },
      }),
      200,
    );
    expect(account.status).toBe("onboarding");
    expect(account.onboardingUrl).toContain("/api/v1/payments/sandbox/onboarding/");
    const onboardingPath = new URL(account.onboardingUrl!);
    const submit = await req(`${onboardingPath.pathname}${onboardingPath.search}`, {
      method: "POST",
      form: { legalName: "Marina Produções", document: "123.456.789-00", pixKey: "marina@festita.com" },
    });
    expect(submit.status).toBe(303);
    const { account: after } = await json<{ account: PayoutAccountDto }>(await req("/api/v1/payouts/account", { token }), 200);
    expect(after.status).toBe("active");
    expect(after.chargesEnabled).toBe(true);
  }

  async function setPaid(token: string, slug: string, priceCents: number, refundPolicy = "until_48h") {
    return json<{ event: EventDetailDto }>(
      await req(`/api/v1/events/${slug}/ticketing`, {
        method: "PUT",
        token,
        body: { mode: "paid", priceCents, refundPolicy },
      }),
      200,
    );
  }

  async function tokenizeCard(number: string) {
    return json<{ token: string; card: { brand: string; last4: string } }>(
      await req("/api/v1/payments/sandbox/tokenize", {
        method: "POST",
        body: { number, expMonth: 12, expYear: 2030, cvc: "123", holderName: "Ana Souza" },
      }),
      200,
    );
  }

  async function checkout(token: string, slug: string) {
    return json<{ order: TicketOrderDto }>(
      await req(`/api/v1/events/${slug}/tickets/checkout`, { method: "POST", token, body: {} }),
      201,
    );
  }

  async function pay(token: string, orderId: string, body: unknown) {
    return req(`/api/v1/ticket-orders/${orderId}/pay`, { method: "POST", token, body });
  }

  async function buyWithCard(token: string, slug: string, number = "4242424242424242") {
    const { order } = await checkout(token, slug);
    const { token: cardToken } = await tokenizeCard(number);
    await json(await pay(token, order.id, { method: "card", cardToken }), 200);
    await settle();
    return order;
  }

  async function detail(token: string, slug: string) {
    return (await json<{ event: EventDetailDto }>(await req(`/api/v1/events/${slug}`, { token }), 200)).event;
  }

  it("exposes provider config and only accepts valid cards at the sandbox collector", async () => {
    const config = await json<PaymentsConfigDto>(await req("/api/v1/payments/config"), 200);
    expect(config.provider).toBe("sandbox");
    expect(config.platformFeeBps).toBe(500);
    expect(config.methods).toEqual(["card", "pix"]);
    expect(config.cardCollector.kind).toBe("sandbox_fields");

    const bad = await req("/api/v1/payments/sandbox/tokenize", {
      method: "POST",
      body: { number: "4242424242424241", expMonth: 12, expYear: 2030, cvc: "123", holderName: "Ana" },
    });
    expect(bad.status).toBe(400);

    const ok = await tokenizeCard("4242 4242 4242 4242");
    expect(ok.card).toEqual({ brand: "visa", last4: "4242", expMonth: 12, expYear: 2030 });
    // The token never carries the full card number.
    expect(Buffer.from(ok.token.split("_sbx_")[1]!.split(".")[0]!, "base64url").toString()).not.toContain("4242424242424242");
  });

  it("requires payout onboarding and valid prices before an event goes paid; only the host can price", async () => {
    const host = await registerUser("host-paid@festita.com", "Host Paid");
    const outsider = await registerUser("outsider-paid@festita.com", "Outsider");
    const evt = await createEvent(host.token);

    const noAccount = await req(`/api/v1/events/${evt.slug}/ticketing`, {
      method: "PUT",
      token: host.token,
      body: { mode: "paid", priceCents: 4000 },
    });
    expect(noAccount.status).toBe(409);
    expect(((await noAccount.json()) as { code: string }).code).toBe("payout_account_required");

    await onboardHost(host.token);

    const tooCheap = await req(`/api/v1/events/${evt.slug}/ticketing`, {
      method: "PUT",
      token: host.token,
      body: { mode: "paid", priceCents: 300 },
    });
    expect(tooCheap.status).toBe(400);

    const forbidden = await req(`/api/v1/events/${evt.slug}/ticketing`, {
      method: "PUT",
      token: outsider.token,
      body: { mode: "paid", priceCents: 4000 },
    });
    expect(forbidden.status).toBe(403);

    const { event } = await setPaid(host.token, evt.slug, 4000);
    expect(event.ticketing).toEqual({ mode: "paid", priceCents: 4000, currency: "BRL", soldOut: false });
    expect(event.ticketingDetail?.refundPolicy).toBe("until_48h");
    expect(event.ticketingDetail?.salesOpen).toBe(true);

    // Discovery cards carry the price.
    const list = await json<{ events: Array<{ slug: string; ticketing?: { priceCents: number | null } | null }> }>(
      await req("/api/v1/events?includePast=false&limit=100"),
      200,
    );
    expect(list.events.find((e) => e.slug === evt.slug)?.ticketing?.priceCents).toBe(4000);

    const estimate = await json<{ platformFeeCents: number; netCents: number }>(
      await req(`/api/v1/events/${evt.slug}/ticketing/estimate?priceCents=4000`),
      200,
    );
    expect(estimate.platformFeeCents).toBe(200);
    expect(estimate.netCents).toBeLessThan(3800);
  });

  it("sells a ticket by card: hold, async confirmation, saved card, check-in token, RSVP rules", async () => {
    const host = await registerUser("host-card@festita.com", "Host Card");
    const buyer = await registerUser("buyer-card@festita.com", "Buyer Card");
    await onboardHost(host.token);
    const evt = await createEvent(host.token);
    await setPaid(host.token, evt.slug, 5000);

    // RSVP shortcuts are closed on paid events.
    const going = await req(`/api/v1/events/${evt.slug}/rsvp`, { method: "POST", token: buyer.token, body: { status: "going" } });
    expect(going.status).toBe(402);
    const maybe = await req(`/api/v1/events/${evt.slug}/rsvp`, { method: "POST", token: buyer.token, body: { status: "maybe" } });
    expect(maybe.status).toBe(400);
    const guest = await req(`/api/v1/events/${evt.slug}/rsvp`, {
      method: "POST",
      body: { status: "going", guestName: "Guest", guestEmail: "guest@festita.com" },
    });
    expect(guest.status).toBe(401);

    const hostBuy = await req(`/api/v1/events/${evt.slug}/tickets/checkout`, { method: "POST", token: host.token, body: {} });
    expect(hostBuy.status).toBe(409);

    const { order } = await checkout(buyer.token, evt.slug);
    expect(order.status).toBe("pending");
    expect(order.subtotalCents).toBe(5000);
    expect(order.holdExpiresAt).toBeTruthy();
    expect(order.installmentOptions[0]).toMatchObject({ count: 1, totalCents: 5000, interestCents: 0 });
    expect(order.installmentOptions.length).toBeGreaterThan(1);

    // Starting checkout again returns the same hold.
    const again = await checkout(buyer.token, evt.slug);
    expect(again.order.id).toBe(order.id);

    // A declined card leaves the hold open for another try.
    const declined = await tokenizeCard("4000000000000002");
    const declinedRes = await json<{ order: TicketOrderDto }>(
      await pay(buyer.token, order.id, { method: "card", cardToken: declined.token }),
      200,
    );
    expect(declinedRes.order.status).toBe("pending");
    expect(declinedRes.order.payment?.status).toBe("failed");
    expect(declinedRes.order.payment?.failureMessage).toMatch(/declined/i);

    const good = await tokenizeCard("4242424242424242");
    const paying = await json<{ order: TicketOrderDto }>(
      await pay(buyer.token, order.id, { method: "card", cardToken: good.token, saveCard: true }),
      200,
    );
    expect(paying.order.payment?.status).toBe("processing");
    expect(paying.order.payment?.card).toEqual({ brand: "visa", last4: "4242" });

    await settle();
    const paid = await json<{ order: TicketOrderDto }>(await req(`/api/v1/ticket-orders/${order.id}`, { token: buyer.token }), 200);
    expect(paid.order.status).toBe("paid");
    expect(paid.order.payment?.status).toBe("succeeded");

    const d = await detail(buyer.token, evt.slug);
    expect(d.myRsvp?.status).toBe("going");
    expect(d.ticketingDetail?.myTicket?.status).toBe("paid");
    expect(d.ticketingDetail?.myTicket?.checkInToken).toBe(d.myRsvp?.checkInToken);
    expect(d.ticketingDetail?.myTicket?.refundable).toBe(true);

    const { methods } = await json<{ methods: SavedPaymentMethodDto[] }>(await req("/api/v1/payments/methods", { token: buyer.token }), 200);
    expect(methods).toHaveLength(1);
    expect(methods[0]).toMatchObject({ brand: "visa", last4: "4242" });

    const outsiderOrder = await req(`/api/v1/ticket-orders/${order.id}`, { token: host.token });
    expect(outsiderOrder.status).toBe(404);

    const dupe = await req(`/api/v1/events/${evt.slug}/tickets/checkout`, { method: "POST", token: buyer.token, body: {} });
    expect(dupe.status).toBe(409);

    const cantGo = await req(`/api/v1/events/${evt.slug}/rsvp`, { method: "POST", token: buyer.token, body: { status: "cant_go" } });
    expect(cantGo.status).toBe(409);

    const { tickets } = await json<{ tickets: MyTicketDto[] }>(await req("/api/v1/tickets/me", { token: buyer.token }), 200);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]!.event?.slug).toBe(evt.slug);
    expect(tickets[0]!.pricePaidCents).toBe(5000);

    // The saved card works for the next purchase.
    const evt2 = await createEvent(host.token, { title: "Second Night" });
    await setPaid(host.token, evt2.slug, 2500);
    const { order: order2 } = await checkout(buyer.token, evt2.slug);
    await json(await pay(buyer.token, order2.id, { method: "card", savedPaymentMethodId: methods[0]!.id }), 200);
    await settle();
    const paid2 = await json<{ order: TicketOrderDto }>(await req(`/api/v1/ticket-orders/${order2.id}`, { token: buyer.token }), 200);
    expect(paid2.order.status).toBe("paid");

    const sales = await json<TicketSalesSummaryDto>(await req(`/api/v1/events/${evt.slug}/sales`, { token: host.token }), 200);
    expect(sales.ticketsSold).toBe(1);
    expect(sales.grossCents).toBe(5000);
    expect(sales.platformFeeCents).toBe(250);
    expect(sales.processingFeeCents).toBeGreaterThan(0);
    expect(sales.netCents).toBe(5000 - 250 - sales.processingFeeCents);
    const outsiderSales = await req(`/api/v1/events/${evt.slug}/sales`, { token: buyer.token });
    expect(outsiderSales.status).toBe(403);
  });

  it("supports Pix, 3-D Secure and installments (buyer pays interest, organizer fee unchanged)", async () => {
    const host = await registerUser("host-pix@festita.com", "Host Pix");
    const pixBuyer = await registerUser("buyer-pix@festita.com", "Pix Buyer");
    const tdsBuyer = await registerUser("buyer-3ds@festita.com", "3DS Buyer");
    const installBuyer = await registerUser("buyer-inst@festita.com", "Installments Buyer");
    await onboardHost(host.token);
    const evt = await createEvent(host.token);
    await setPaid(host.token, evt.slug, 12000);

    const { order: pixOrder } = await checkout(pixBuyer.token, evt.slug);
    const pixRes = await json<{ order: TicketOrderDto }>(await pay(pixBuyer.token, pixOrder.id, { method: "pix" }), 200);
    expect(pixRes.order.payment?.status).toBe("requires_action");
    const action = pixRes.order.payment?.nextAction;
    expect(action?.type).toBe("pix");
    expect(action?.pix?.copyPasteCode).toContain("br.gov.bcb.pix");
    expect(action?.pix?.qrCodeSvg).toContain("<svg");
    const simulatePath = new URL(action!.sandboxSimulateUrl!).pathname;
    await json(await req(simulatePath, { method: "POST", body: { outcome: "succeed" } }), 200);
    const pixPaid = await json<{ order: TicketOrderDto }>(await req(`/api/v1/ticket-orders/${pixOrder.id}`, { token: pixBuyer.token }), 200);
    expect(pixPaid.order.status).toBe("paid");

    const { order: tdsOrder } = await checkout(tdsBuyer.token, evt.slug);
    const tdsCard = await tokenizeCard("4000000000003220");
    const tdsRes = await json<{ order: TicketOrderDto }>(
      await pay(tdsBuyer.token, tdsOrder.id, { method: "card", cardToken: tdsCard.token, returnUrl: "http://localhost:3000/e/x" }),
      200,
    );
    expect(tdsRes.order.payment?.status).toBe("requires_action");
    expect(tdsRes.order.payment?.nextAction?.type).toBe("redirect");
    const challenge = new URL(tdsRes.order.payment!.nextAction!.url!);
    const challengeSubmit = await req(`${challenge.pathname}${challenge.search}`, { method: "POST", form: { outcome: "approve" } });
    expect(challengeSubmit.status).toBe(303);
    expect(challengeSubmit.headers.get("location")).toBe("http://localhost:3000/e/x");
    const tdsPaid = await json<{ order: TicketOrderDto }>(await req(`/api/v1/ticket-orders/${tdsOrder.id}`, { token: tdsBuyer.token }), 200);
    expect(tdsPaid.order.status).toBe("paid");

    const { order: instOrder } = await checkout(installBuyer.token, evt.slug);
    const threeX = instOrder.installmentOptions.find((o) => o.count === 3)!;
    expect(threeX.interestCents).toBeGreaterThan(0);
    const instCard = await tokenizeCard("5555555555554444");
    const instRes = await json<{ order: TicketOrderDto }>(
      await pay(installBuyer.token, instOrder.id, { method: "card", cardToken: instCard.token, installments: 3 }),
      200,
    );
    expect(instRes.order.payment?.amountCents).toBe(threeX.totalCents);
    expect(instRes.order.payment?.installments).toBe(3);
    await settle();
    const [payRow] = await bundle.db.select().from(payments).where(eq(payments.id, instRes.order.payment!.id));
    expect(payRow!.platformFeeCents).toBe(600);
    expect(payRow!.baseAmountCents).toBe(12000);

    // Rejects return addresses outside Festita.
    const evil = await req(`/api/v1/ticket-orders/${instOrder.id}/pay`, {
      method: "POST",
      token: installBuyer.token,
      body: { method: "card", cardToken: instCard.token, returnUrl: "https://evil.example.com/" },
    });
    expect(evil.status).toBe(400);
  });

  it("holds seats, sells out, offers freed seats to the waitlist and expires lapsed holds", async () => {
    const host = await registerUser("host-cap-paid@festita.com", "Host Cap Paid");
    const a = await registerUser("a-cap@festita.com", "Buyer A");
    const b = await registerUser("b-cap@festita.com", "Buyer B");
    const c = await registerUser("c-cap@festita.com", "Buyer C");
    await onboardHost(host.token);
    // Capacity counts tickets for sale; the host's own RSVP doesn't use one.
    const evt = await createEvent(host.token, { capacity: 2 });
    await setPaid(host.token, evt.slug, 3000, "until_7d");

    await buyWithCard(a.token, evt.slug);
    const { order: bOrder } = await checkout(b.token, evt.slug);

    const soldOut = await req(`/api/v1/events/${evt.slug}/tickets/checkout`, { method: "POST", token: c.token, body: {} });
    expect(soldOut.status).toBe(409);
    expect(((await soldOut.json()) as { code: string }).code).toBe("sold_out");

    const join = await json<{ event: EventDetailDto }>(
      await req(`/api/v1/events/${evt.slug}/rsvp`, { method: "POST", token: c.token, body: { status: "going" } }),
      200,
    );
    expect(join.event.myRsvp?.status).toBe("waitlisted");
    expect(join.event.ticketingDetail?.soldOut).toBe(true);

    // B abandons checkout: the seat goes to C as a time-limited offer.
    await json(await req(`/api/v1/ticket-orders/${bOrder.id}/cancel`, { method: "POST", token: b.token }), 200);
    const cView = await detail(c.token, evt.slug);
    expect(cView.ticketingDetail?.myWaitlistOffer?.expiresAt).toBeTruthy();
    // ...and nobody else can take that seat.
    const bAgain = await req(`/api/v1/events/${evt.slug}/tickets/checkout`, { method: "POST", token: b.token, body: {} });
    expect(bAgain.status).toBe(409);

    const cOrder = await checkout(c.token, evt.slug);
    // Simulate C's hold lapsing; the background sweep releases it and C's offer has not expired yet.
    await bundle.db
      .update(ticketOrders)
      .set({ holdExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(ticketOrders.id, cOrder.order.id));
    await app.services.ticketing.sweepDue();
    const expired = await json<{ order: TicketOrderDto }>(await req(`/api/v1/ticket-orders/${cOrder.order.id}`, { token: c.token }), 200);
    expect(expired.order.status).toBe("expired");
    const lapsedPay = await pay(c.token, cOrder.order.id, { method: "pix" });
    expect(lapsedPay.status).toBe(409);

    await buyWithCard(c.token, evt.slug);
    const final = await detail(host.token, evt.slug);
    expect(final.goingCount).toBe(3);
    expect(final.ticketingDetail?.soldOut).toBe(true);

    // A refunds inside the window: full refund, seat released.
    const aTickets = await json<{ tickets: MyTicketDto[] }>(await req("/api/v1/tickets/me", { token: a.token }), 200);
    const refund = await json<{ order: TicketOrderDto }>(
      await req(`/api/v1/ticket-orders/${aTickets.tickets[0]!.orderId}/refund`, { method: "POST", token: a.token }),
      200,
    );
    expect(refund.order.status).toBe("refund_pending");
    await settle();
    const aAfter = await json<{ tickets: MyTicketDto[] }>(await req("/api/v1/tickets/me", { token: a.token }), 200);
    expect(aAfter.tickets[0]!.status).toBe("refunded");
    const aDetail = await detail(a.token, evt.slug);
    expect(aDetail.myRsvp?.status).toBe("cant_go");

    const sales = await json<TicketSalesSummaryDto>(await req(`/api/v1/events/${evt.slug}/sales`, { token: host.token }), 200);
    expect(sales.ticketsSold).toBe(1);
    expect(sales.refundedCents).toBe(3000);
    expect(sales.platformFeeCents).toBe(150);
  });

  it("enforces refund policies and refunds everyone when an event is cancelled, made free or deleted", async () => {
    const host = await registerUser("host-refund@festita.com", "Host Refund");
    const buyer = await registerUser("buyer-refund@festita.com", "Buyer Refund");
    const buyer2 = await registerUser("buyer2-refund@festita.com", "Buyer Two Refund");
    await onboardHost(host.token);

    const strict = await createEvent(host.token, { title: "No Refund Night" });
    await setPaid(host.token, strict.slug, 2000, "none");
    const strictOrder = await buyWithCard(buyer.token, strict.slug);
    const refused = await req(`/api/v1/ticket-orders/${strictOrder.id}/refund`, { method: "POST", token: buyer.token });
    expect(refused.status).toBe(409);

    // Making the event free needs explicit confirmation, then refunds everyone.
    const needsConfirm = await req(`/api/v1/events/${strict.slug}/ticketing`, {
      method: "PUT",
      token: host.token,
      body: { mode: "free" },
    });
    expect(needsConfirm.status).toBe(409);
    expect(((await needsConfirm.json()) as { code: string }).code).toBe("refund_confirmation_required");
    const free = await json<{ event: EventDetailDto }>(
      await req(`/api/v1/events/${strict.slug}/ticketing`, {
        method: "PUT",
        token: host.token,
        body: { mode: "free", confirmRefundAll: true },
      }),
      200,
    );
    expect(free.event.ticketing).toBeNull();
    await settle();
    const [freedOrder] = await bundle.db.select().from(ticketOrders).where(eq(ticketOrders.id, strictOrder.id));
    expect(freedOrder!.status).toBe("refunded");

    const cancelMe = await createEvent(host.token, { title: "Rained Out" });
    await setPaid(host.token, cancelMe.slug, 2000, "none");
    const cancelOrder = await buyWithCard(buyer.token, cancelMe.slug);
    await json(await req(`/api/v1/events/${cancelMe.slug}`, { method: "PATCH", token: host.token, body: { status: "cancelled" } }), 200);
    await settle();
    const [cancelled] = await bundle.db.select().from(ticketOrders).where(eq(ticketOrders.id, cancelOrder.id));
    expect(cancelled!.status).toBe("refunded");

    const deleteMe = await createEvent(host.token, { title: "Never Mind" });
    await setPaid(host.token, deleteMe.slug, 2000, "until_48h");
    const deleteOrder = await buyWithCard(buyer2.token, deleteMe.slug);
    const del = await req(`/api/v1/events/${deleteMe.slug}`, { method: "DELETE", token: host.token });
    expect(del.status).toBe(204);
    await settle();
    const [deleted] = await bundle.db.select().from(ticketOrders).where(eq(ticketOrders.id, deleteOrder.id));
    expect(deleted!.status).toBe("refunded");
    expect(deleted!.eventId).toBeNull();
    const history = await json<{ tickets: MyTicketDto[] }>(await req("/api/v1/tickets/me", { token: buyer2.token }), 200);
    expect(history.tickets[0]!.eventTitle).toBe("Never Mind");
  });

  it("refunds buyers and stops sales when an admin takes a paid event down", async () => {
    const admin = await registerUser("paid-admin@festita.com", "Admin Paid");
    const host = await registerUser("host-takedown@festita.com", "Host Takedown");
    const buyer = await registerUser("buyer-takedown@festita.com", "Buyer Takedown");
    const late = await registerUser("late-takedown@festita.com", "Late Buyer");
    await onboardHost(host.token);
    const evt = await createEvent(host.token, { title: "Golpe do Ingresso" });
    await setPaid(host.token, evt.slug, 3000, "none");
    const order = await buyWithCard(buyer.token, evt.slug);

    await json(
      await req("/api/v1/admin/content/remove", { method: "POST", token: admin.token, body: { targetType: "event", targetId: evt.id } }),
      200,
    );
    await settle();

    const [refunded] = await bundle.db.select().from(ticketOrders).where(eq(ticketOrders.id, order.id));
    expect(refunded!.status).toBe("refunded");
    const [row] = await bundle.db.select().from(events).where(eq(events.id, evt.id));
    expect(row!.status).toBe("cancelled");
    // Nobody can buy into a removed event, even with the slug.
    expect((await req(`/api/v1/events/${evt.slug}/tickets/checkout`, { method: "POST", token: late.token, body: {} })).status).toBe(404);
    // The host keeps access to the sales record.
    expect((await req(`/api/v1/events/${evt.slug}/sales`, { token: host.token })).status).toBe(200);
  });

  it("rejects forged webhooks and ignores replays", async () => {
    const forged = await req("/api/v1/payments/webhooks/sandbox", {
      method: "POST",
      body: { id: "evt_fake", data: { type: "payment.succeeded", externalPaymentId: "pay_sbx_x", externalEventId: "evt_fake" } },
    });
    expect(forged.status).toBe(401);
    const unknown = await req("/api/v1/payments/webhooks/nope", { method: "POST", body: {} });
    expect(unknown.status).toBe(404);
  });

  it("keeps self-serve promotions working through the shared payments ledger", async () => {
    const host = await registerUser("host-promo-pay@festita.com", "Host Promo Pay");
    const evt = await createEvent(host.token);
    const res = await json<{ campaign: { id: string; paymentStatus: string; externalCheckoutId: string } }>(
      await req(`/api/v1/events/${evt.slug}/campaigns`, { method: "POST", token: host.token, body: { tier: "boost_local" } }),
      201,
    );
    expect(res.campaign.paymentStatus).toBe("demo_credited");
    const [row] = await bundle.db.select().from(payments).where(eq(payments.id, res.campaign.externalCheckoutId));
    expect(row).toMatchObject({ purpose: "promotion", referenceId: res.campaign.id, status: "succeeded", amountCents: 4900 });
  });

  it("creates an event as paid from the start, once payouts are set up", async () => {
    const host = await registerUser("paid-create-host@festita.test", "Paid Create Host");
    const fan = await registerUser("paid-create-fan@festita.test", "Paid Create Fan");
    const ticketing = { priceCents: 3500, refundPolicy: "until_7d" };

    // Without payouts nothing is created.
    const blocked = await req("/api/v1/events", {
      method: "POST",
      token: host.token,
      body: {
        title: "Sold From Day One",
        startsAt: FUTURE_START,
        venueName: "Casa",
        neighborhood: "Pinheiros",
        latitude: -23.56,
        longitude: -46.69,
        capacity: 2,
        ticketing,
      },
    });
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { code: string }).code).toBe("payout_account_required");
    expect(await bundle.db.select().from(events).where(eq(events.title, "Sold From Day One"))).toHaveLength(0);

    await onboardHost(host.token);
    const event = await createEvent(host.token, { title: "Sold From Day One", capacity: 2, ticketing });
    expect(event.ticketing).toMatchObject({ mode: "paid", priceCents: 3500, soldOut: false });
    expect(event.ticketingDetail?.refundPolicy).toBe("until_7d");
    // The host's own RSVP doesn't use up one of the two tickets.
    const asFan = await json<{ event: EventDetailDto }>(await req(`/api/v1/events/${event.slug}`, { token: fan.token }), 200);
    expect(asFan.event.ticketingDetail?.seatsAvailable).toBe(2);

    // Ticketing settings aren't accepted through the regular event update.
    const patched = await req(`/api/v1/events/${event.slug}`, {
      method: "PATCH",
      token: host.token,
      body: { ticketing: null, title: "Sold From Day One!" },
    });
    expect(patched.status).toBe(200);
    const after = await json<{ event: EventDetailDto }>(await req(`/api/v1/events/${event.slug}`, { token: host.token }), 200);
    expect(after.event.ticketing?.mode).toBe("paid");
  });
});
