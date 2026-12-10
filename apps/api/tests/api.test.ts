import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { createApp } from "../src/app.js";
import type { MemoryMailer } from "../src/lib/mailer.js";

describe("Festita API integration & security invariants", () => {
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
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  async function req(
    url: string,
    options: { method?: string; token?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = {};
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    return app.request(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  async function registerUser(email: string, displayName: string) {
    const res = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password: "password123", name: displayName, displayName },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      token: string;
      user: { id: string; email: string; handle: string; displayName: string; calendarToken: string };
    };
    const token = res.headers.get("set-auth-token") ?? body.token;
    expect(token).toBeTruthy();
    const meRes = await req("/api/v1/auth/me", { token });
    expect(meRes.status).toBe(200);
    const { user } = (await meRes.json()) as {
      user: { id: string; calendarToken: string; email: string; avatarUrl: string | null };
    };
    return { accessToken: token, user };
  }

  it("enforces reveal-on-RSVP privacy: hides exact address & rounds coords until confirmed going", async () => {
    const host = await registerUser("host-priv@festita.com", "Host Privacy");
    const viewer = await registerUser("viewer-priv@festita.com", "Viewer Privacy");

    const createRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Secret Loft Listening Session",
        startsAt: "2026-12-20T22:00:00.000Z",
        venueName: "Apt 904 Loft",
        address: "Rua Secreta, 904",
        neighborhood: "Pinheiros",
        accessInstructions: "Door code #4821",
        revealAddressOnRsvp: true,
        latitude: -23.56684,
        longitude: -46.69173,
        visibility: "public",
      },
    });
    expect(createRes.status).toBe(201);
    const { event: created } = (await createRes.json()) as { event: { slug: string; address: string; accessInstructions: string } };
    expect(created.address).toBe("Rua Secreta, 904");
    expect(created.accessInstructions).toBe("Door code #4821");

    // Unauthenticated viewer MUST NOT see exact address, code, or exact coords
    const anonRes = await req(`/api/v1/events/${created.slug}`);
    const { event: anonEvt } = (await anonRes.json()) as { event: { address: string | null; accessInstructions: string | null; addressHidden: boolean; latitude: number; longitude: number } };
    expect(anonEvt.addressHidden).toBe(true);
    expect(anonEvt.address).toBeNull();
    expect(anonEvt.accessInstructions).toBeNull();
    expect(anonEvt.latitude).toBe(-23.565);
    expect(anonEvt.longitude).toBe(-46.69);

    // "maybe" RSVP still MUST NOT reveal address
    await req(`/api/v1/events/${created.slug}/rsvp`, {
      method: "POST",
      token: viewer.accessToken,
      body: { status: "maybe", plusOnes: 0 },
    });
    const maybeRes = await req(`/api/v1/events/${created.slug}`, { token: viewer.accessToken });
    const { event: maybeEvt } = (await maybeRes.json()) as { event: { address: string | null; addressHidden: boolean } };
    expect(maybeEvt.addressHidden).toBe(true);
    expect(maybeEvt.address).toBeNull();

    // Switching to "going" MUST reveal exact address & door code
    await req(`/api/v1/events/${created.slug}/rsvp`, {
      method: "POST",
      token: viewer.accessToken,
      body: { status: "going", plusOnes: 0 },
    });
    const goingRes = await req(`/api/v1/events/${created.slug}`, { token: viewer.accessToken });
    const { event: goingEvt } = (await goingRes.json()) as { event: { address: string | null; accessInstructions: string | null; addressHidden: boolean; latitude: number } };
    expect(goingEvt.addressHidden).toBe(false);
    expect(goingEvt.address).toBe("Rua Secreta, 904");
    expect(goingEvt.accessInstructions).toBe("Door code #4821");
    expect(goingEvt.latitude).toBe(-23.56684);
  });

  it("enforces capacity and automatically promotes earliest waitlisted guest on cancellation", async () => {
    const host = await registerUser("host-cap@festita.com", "Host Cap");
    const guest1 = await registerUser("guest1-cap@festita.com", "Guest One");
    const guest2 = await registerUser("guest2-cap@festita.com", "Guest Two");

    // Host auto-takes 1 seat; capacity=2 leaves 1 seat open
    const createRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Tiny Pasta Supper",
        startsAt: "2026-12-21T20:00:00.000Z",
        venueName: "Kitchen Table",
        neighborhood: "Vila Madalena",
        latitude: -23.555,
        longitude: -46.69,
        capacity: 2,
      },
    });
    const { event: evt } = (await createRes.json()) as { event: { slug: string } };

    // Guest 1 takes seat #2 -> going
    const r1 = await req(`/api/v1/events/${evt.slug}/rsvp`, {
      method: "POST",
      token: guest1.accessToken,
      body: { status: "going", plusOnes: 0 },
    });
    const d1 = (await r1.json()) as { rsvp: { status: string } };
    expect(d1.rsvp.status).toBe("going");

    // Guest 2 tries to go -> waitlisted at position 1
    const r2 = await req(`/api/v1/events/${evt.slug}/rsvp`, {
      method: "POST",
      token: guest2.accessToken,
      body: { status: "going", plusOnes: 0 },
    });
    const d2 = (await r2.json()) as { rsvp: { status: string; waitlistPosition: number } };
    expect(d2.rsvp.status).toBe("waitlisted");
    expect(d2.rsvp.waitlistPosition).toBe(1);

    // Guest 1 cancels -> Guest 2 MUST auto-promote to going
    const cancelRes = await req(`/api/v1/events/${evt.slug}/rsvp`, {
      method: "POST",
      token: guest1.accessToken,
      body: { status: "cant_go", plusOnes: 0 },
    });
    const cancelBody = (await cancelRes.json()) as {
      promotedWaitlist: boolean;
      event: { attendees: { userId: string | null; status: string }[] };
    };
    expect(cancelBody.promotedWaitlist).toBe(true);
    const g2 = cancelBody.event.attendees.find((a) => a.userId === guest2.user.id);
    expect(g2?.status).toBe("going");
  });

  it("claims guest RSVPs cleanly once the guest creates an account with the same email and verifies it", async () => {
    const host = await registerUser("host-claim@festita.com", "Host Claim");
    const createRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Open Park Hang",
        startsAt: "2026-12-22T17:00:00.000Z",
        venueName: "Praça",
        neighborhood: "Jardins",
        latitude: -23.56,
        longitude: -46.66,
      },
    });
    const { event: evt } = (await createRes.json()) as { event: { slug: string } };

    // Anonymous guest RSVPs without account
    const guestRsvpRes = await req(`/api/v1/events/${evt.slug}/rsvp`, {
      method: "POST",
      body: {
        status: "going",
        plusOnes: 0,
        guestName: "Alex Guest",
        guestEmail: "alex-claim@festita.com",
      },
    });
    expect(guestRsvpRes.status).toBe(200);

    // Later, Alex registers with alex-claim@festita.com and confirms the inbox is theirs
    const alex = await registerUser("alex-claim@festita.com", "Alex Claimed");
    const mailer = app.services.mailer as MemoryMailer;
    const verifyLink = new URL(mailer.latestTo("alex-claim@festita.com")!.text.match(/http:\/\/\S+verify-email\S+/)![0]);
    expect((await req(`${verifyLink.pathname}${verifyLink.search}`)).status).toBe(302);

    // Alex's schedule MUST immediately contain the event with zero duplicate RSVPs
    const calRes = await req("/api/v1/calendar/me", { token: alex.accessToken });
    const cal = (await calRes.json()) as { upcoming: { slug: string }[] };
    expect(cal.upcoming.some((e) => e.slug === evt.slug)).toBe(true);

    const detailRes = await req(`/api/v1/events/${evt.slug}`, { token: alex.accessToken });
    const { event: detail } = (await detailRes.json()) as {
      event: { myRsvpStatus: string; attendees: { userId: string | null }[] };
    };
    expect(detail.myRsvpStatus).toBe("going");
    expect(detail.attendees.filter((a) => a.userId === alex.user.id).length).toBe(1);
  });

  it("generates valid RFC 5545 .ics files and personal webcal feeds containing only active going events", async () => {
    const host = await registerUser("host-cal@festita.com", "Host Cal");
    const createGoing = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Vinyl, Drinks; & Sunset",
        description: "First line\nSecond line",
        startsAt: "2026-12-23T21:00:00.000Z",
        venueName: "Rooftop",
        address: "Av Paulista, 100",
        neighborhood: "Paulista",
        latitude: -23.561,
        longitude: -46.655,
      },
    });
    const { event: goingEvt } = (await createGoing.json()) as { event: { slug: string } };

    // Create a second event then cancel it — must NOT appear in personal feed
    const createCancelled = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Cancelled Rainy Hike",
        startsAt: "2026-12-24T10:00:00.000Z",
        venueName: "Trailhead",
        neighborhood: "Cantareira",
        latitude: -23.45,
        longitude: -46.63,
      },
    });
    const { event: cancelledEvt } = (await createCancelled.json()) as { event: { slug: string } };
    await req(`/api/v1/events/${cancelledEvt.slug}`, {
      method: "PATCH",
      token: host.accessToken,
      body: { status: "cancelled" },
    });

    const singleIcsRes = await req(`/api/v1/calendar/event/${goingEvt.slug}.ics`, { token: host.accessToken });
    expect(singleIcsRes.status).toBe(200);
    const singleIcs = await singleIcsRes.text();
    expect(singleIcs).toContain("BEGIN:VCALENDAR");
    expect(singleIcs).toContain("SUMMARY:Vinyl\\, Drinks\\; & Sunset");

    const feedRes = await req(`/api/v1/calendar/feed/${host.user.calendarToken}.ics`);
    expect(feedRes.status).toBe(200);
    const feedText = await feedRes.text();
    expect(feedText).toContain("Vinyl\\, Drinks\\; & Sunset");
    expect(feedText).not.toContain("Cancelled Rainy Hike");
  });

  it("filters map bounding boxes accurately and never leaks invite_only events onto public discovery", async () => {
    const host = await registerUser("host-geo@festita.com", "Host Geo");

    await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Public Pinheiros Acoustic",
        category: "music",
        startsAt: "2026-12-25T20:00:00.000Z",
        venueName: "Bar Acoustic",
        neighborhood: "Pinheiros",
        latitude: -23.566,
        longitude: -46.692,
        visibility: "public",
      },
    });

    await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Secret Invite-Only Birthday",
        category: "music",
        startsAt: "2026-12-25T21:00:00.000Z",
        venueName: "Hidden Terrace",
        neighborhood: "Pinheiros",
        latitude: -23.5662,
        longitude: -46.6921,
        visibility: "invite_only",
      },
    });

    const publicMapRes = await req(
      "/api/v1/events?north=-23.55&south=-23.58&east=-46.68&west=-46.71&category=music",
    );
    expect(publicMapRes.status).toBe(200);
    const { events: visible } = (await publicMapRes.json()) as { events: { title: string }[] };
    expect(visible.some((e) => e.title === "Public Pinheiros Acoustic")).toBe(true);
    expect(visible.some((e) => e.title === "Secret Invite-Only Birthday")).toBe(false);
  });

  it("supports Event Hub (broadcasts, polls, bring list, comments), friend circles, and Run-it-back cloning", async () => {
    const host = await registerUser("host-hub@festita.com", "Host Hub");
    const friend = await registerUser("friend-hub@festita.com", "Friend Hub");

    // Friend circle
    const cirRes = await req("/api/v1/circles", {
      method: "POST",
      token: host.accessToken,
      body: { name: "Dinner Squad", memberIds: [friend.user.id] },
    });
    expect(cirRes.status).toBe(201);
    const { circle } = (await cirRes.json()) as { circle: { id: string; members: { id: string }[] } };
    expect(circle.members.length).toBe(1);

    // Event with initial bring item + circle invite
    const evtRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Taco Fiesta",
        startsAt: "2026-12-26T20:00:00.000Z",
        venueName: "Casa Sol",
        neighborhood: "Jardins",
        latitude: -23.563,
        longitude: -46.662,
        initialBringItems: [{ label: "Fresh limes", quantity: "12" }],
        inviteCircleIds: [circle.id],
      },
    });
    const { event } = (await evtRes.json()) as {
      event: { slug: string; bringItems: { id: string }[] };
    };

    // Broadcast
    const bcRes = await req(`/api/v1/events/${event.slug}/broadcasts`, {
      method: "POST",
      token: host.accessToken,
      body: { message: "Bring appetite!", pinned: true },
    });
    expect(bcRes.status).toBe(201);

    // Poll + vote
    const pollRes = await req(`/api/v1/events/${event.slug}/polls`, {
      method: "POST",
      token: host.accessToken,
      body: { question: "Salsa spice level?", options: ["Mild", "Fire"] },
    });
    const { poll } = (await pollRes.json()) as { poll: { id: string; options: { id: string }[] } };
    const voteRes = await req(`/api/v1/events/${event.slug}/polls/${poll.id}/vote`, {
      method: "POST",
      token: friend.accessToken,
      body: { optionId: poll.options[1]!.id },
    });
    expect(voteRes.status).toBe(200);

    // Claim bring item
    const claimRes = await req(
      `/api/v1/events/${event.slug}/bring-items/${event.bringItems[0]!.id}/claim`,
      { method: "POST", token: friend.accessToken, body: {} },
    );
    const { item } = (await claimRes.json()) as { item: { claimedByName: string } };
    expect(item.claimedByName).toBe("Friend Hub");

    // Comment
    const cmtRes = await req(`/api/v1/events/${event.slug}/messages`, {
      method: "POST",
      token: friend.accessToken,
      body: { body: "On my way with limes!" },
    });
    expect(cmtRes.status).toBe(201);

    // Clone ("Run it back")
    const cloneRes = await req(`/api/v1/events/${event.slug}/clone`, {
      method: "POST",
      token: host.accessToken,
      body: { startsAt: "2027-01-02T20:00:00.000Z", title: "Taco Fiesta Vol. 2" },
    });
    expect(cloneRes.status).toBe(201);
    const { event: cloned } = (await cloneRes.json()) as { event: { title: string; slug: string } };
    expect(cloned.title).toBe("Taco Fiesta Vol. 2");
    expect(cloned.slug).not.toBe(event.slug);
  });

  it("runs the event chat: quoted replies, reactions, removed quotes, and the host off switch", async () => {
    const host = await registerUser("host-thread@festita.com", "Host Thread");
    const guest = await registerUser("guest-thread@festita.com", "Guest Thread");

    const evtRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Threaded Churrasco",
        startsAt: "2026-12-27T18:00:00.000Z",
        venueName: "Quintal",
        neighborhood: "Pinheiros",
        latitude: -23.56,
        longitude: -46.69,
      },
    });
    expect(evtRes.status).toBe(201);
    const { event } = (await evtRes.json()) as {
      event: { slug: string; discussionEnabled: boolean; commentCount: number };
    };
    expect(event.discussionEnabled).toBe(true);
    expect(event.commentCount).toBe(0);

    type Msg = {
      id: string;
      body: string;
      fromHost: boolean;
      replyTo: { id: string; authorName: string; body: string | null; removed: boolean } | null;
      reactions: { emoji: string; count: number; reactedByMe: boolean }[];
    };
    const base = `/api/v1/events/${event.slug}/messages`;
    const post = (body: Record<string, unknown>, token?: string) => req(base, { method: "POST", token, body });
    const timeline = async (token: string) =>
      ((await (await req(base, { token })).json()) as { messages: Msg[]; count: number });

    // Only signed-in people can post or read the full timeline
    expect((await post({ body: "Hi!" })).status).toBe(401);
    expect((await req(base)).status).toBe(401);

    const rootRes = await post({ body: "Is there parking?" }, guest.accessToken);
    expect(rootRes.status).toBe(201);
    const { message: root } = (await rootRes.json()) as { message: { id: string } };

    const replyRes = await post({ body: "Street parking only.", replyToId: root.id }, host.accessToken);
    const { message: reply } = (await replyRes.json()) as { message: { id: string } };
    // A reply quotes the exact message it answers, even another reply
    const nestedRes = await post({ body: "Thanks!", replyToId: reply.id }, guest.accessToken);
    expect(nestedRes.status).toBe(201);
    expect((await post({ body: "Hello?", replyToId: "cmt_missing" }, guest.accessToken)).status).toBe(404);
    await post({ body: "See you there" }, guest.accessToken);

    let chat = await timeline(guest.accessToken);
    expect(chat.count).toBe(4);
    expect(chat.messages.map((m) => m.body)).toEqual([
      "Is there parking?",
      "Street parking only.",
      "Thanks!",
      "See you there",
    ]);
    expect(chat.messages[1]!.fromHost).toBe(true);
    expect(chat.messages[2]!.replyTo).toMatchObject({ id: reply.id, authorName: "Host Thread", removed: false });

    // The event page previews the newest three, oldest first
    const detail = (await (await req(`/api/v1/events/${event.slug}`)).json()) as {
      event: { commentCount: number; recentMessages: Msg[] };
    };
    expect(detail.event.commentCount).toBe(4);
    expect(detail.event.recentMessages.map((m) => m.body)).toEqual(["Street parking only.", "Thanks!", "See you there"]);

    // Reactions toggle per person and emoji
    const react = (id: string, emoji: string, token?: string) =>
      req(`${base}/${id}/reactions`, { method: "POST", token, body: { emoji } });
    expect((await react(reply.id, "🎉")).status).toBe(401);
    expect((await react(reply.id, "🦄", guest.accessToken)).status).toBe(400);
    await react(reply.id, "🎉", guest.accessToken);
    const both = (await (await react(reply.id, "🎉", host.accessToken)).json()) as { reactions: Msg["reactions"] };
    expect(both.reactions).toEqual([{ emoji: "🎉", count: 2, reactedByMe: true }]);
    const undone = (await (await react(reply.id, "🎉", host.accessToken)).json()) as { reactions: Msg["reactions"] };
    expect(undone.reactions).toEqual([{ emoji: "🎉", count: 1, reactedByMe: false }]);

    // Removing a message keeps the replies that quoted it, with a removed quote
    const delRes = await req(`${base}/${reply.id}`, { method: "DELETE", token: host.accessToken });
    expect(delRes.status).toBe(204);
    chat = await timeline(guest.accessToken);
    expect(chat.count).toBe(3);
    expect(chat.messages.map((m) => m.body)).toEqual(["Is there parking?", "Thanks!", "See you there"]);
    expect(chat.messages[1]!.replyTo).toMatchObject({ id: reply.id, removed: true, body: null });
    expect((await post({ body: "Late reply", replyToId: reply.id }, guest.accessToken)).status).toBe(404);

    // Host turns the chat off: messages are hidden and posting is rejected
    const offRes = await req(`/api/v1/events/${event.slug}`, {
      method: "PATCH",
      token: host.accessToken,
      body: { discussionEnabled: false },
    });
    expect(offRes.status).toBe(200);
    const off = (await (await req(`/api/v1/events/${event.slug}`)).json()) as {
      event: { discussionEnabled: boolean; recentMessages: unknown[]; commentCount: number };
    };
    expect(off.event.discussionEnabled).toBe(false);
    expect(off.event.recentMessages).toEqual([]);
    expect(off.event.commentCount).toBe(0);
    expect((await post({ body: "Anyone?" }, guest.accessToken)).status).toBe(403);
    expect((await req(base, { token: guest.accessToken })).status).toBe(403);

    // Turning it back on restores the existing messages
    await req(`/api/v1/events/${event.slug}`, {
      method: "PATCH",
      token: host.accessToken,
      body: { discussionEnabled: true },
    });
    const on = (await (await req(`/api/v1/events/${event.slug}`)).json()) as {
      event: { commentCount: number };
    };
    expect(on.event.commentCount).toBe(3);
  });

  it("supports Better Auth sign-in, sign-out, demo avatars, and user avatar uploads", async () => {
    const user = await registerUser("avatar-user@festita.com", "Avatar Tester");

    // Sign in with Better Auth email/password
    const signInRes = await req("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "avatar-user@festita.com", password: "password123" },
    });
    expect(signInRes.status).toBe(200);
    const signInBody = (await signInRes.json()) as { token: string };
    const bearerToken = signInRes.headers.get("set-auth-token") ?? signInBody.token;
    expect(bearerToken).toBeTruthy();

    // Serve built-in demo avatar
    const demoAvatarRes = await app.request("/avatars/marina.jpg");
    expect(demoAvatarRes.status).toBe(200);
    expect(demoAvatarRes.headers.get("content-type")).toBe("image/jpeg");

    // Upload a custom PNG avatar
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const form = new FormData();
    form.append("file", new File([pngBytes], "me.png", { type: "image/png" }));
    const uploadRes = await app.request("/api/v1/uploads/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${bearerToken}` },
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const uploadBody = (await uploadRes.json()) as { url: string; user: { id: string; avatarUrl: string } };
    expect(uploadBody.url).toMatch(/^\/uploads\/.+\.png$/);
    expect(uploadBody.user.id).toBe(user.user.id);
    expect(uploadBody.user.avatarUrl).toBe(uploadBody.url);

    // Upload a poster via mobile JSON base64 payload (handles iOS JPEG/HEIC seamlessly)
    const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const coverRes = await req("/api/v1/uploads/cover", {
      method: "POST",
      token: bearerToken,
      body: {
        base64: jpgBytes.toString("base64"),
        mimeType: "image/jpg",
        filename: "poster.jpg",
      },
    });
    expect(coverRes.status).toBe(201);
    const coverBody = (await coverRes.json()) as { url: string };
    expect(coverBody.url).toMatch(/^\/uploads\/.+\.jpg$/);
    const fetchedCover = await app.request(coverBody.url);
    expect(fetchedCover.status).toBe(200);
    expect(fetchedCover.headers.get("content-type")).toBe("image/jpeg");

    // Sign out via Better Auth and confirm session is revoked
    const signOutRes = await req("/api/auth/sign-out", {
      method: "POST",
      token: bearerToken,
      body: {},
    });
    expect(signOutRes.status).toBe(200);

    const afterSignOut = await req("/api/v1/auth/me", { token: bearerToken });
    expect(afterSignOut.status).toBe(401);
  });

  it("supports full event admin management: edit details, cohosts, broadcasts, bring list, polls, comments, cancel, and delete", async () => {
    const host = await registerUser("host-admin@festita.test", "Host Admin");
    const cohost = await registerUser("cohost-admin@festita.test", "Co-Host Admin");
    const outsider = await registerUser("outsider-admin@festita.test", "Outsider Guest");

    const start = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
    const createRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Original Rooftop Jam",
        description: "Initial description",
        category: "music",
        coverPreset: "sunset-poster",
        startsAt: start,
        venueName: "Terraço Pinheiros",
        address: "Rua dos Pinheiros, 612",
        neighborhood: "Pinheiros",
        latitude: -23.5665,
        longitude: -46.6918,
        visibility: "public",
      },
    });
    expect(createRes.status).toBe(201);
    const { event: created } = (await createRes.json()) as {
      event: { slug: string; id: string; canManage: boolean };
    };
    expect(created.canManage).toBe(true);

    // Appears in host's calendar/me hosting list
    const myCalRes = await req("/api/v1/calendar/me", { token: host.accessToken });
    expect(myCalRes.status).toBe(200);
    const myCal = (await myCalRes.json()) as { hosting: { slug: string }[] };
    expect(myCal.hosting.some((e) => e.slug === created.slug)).toBe(true);

    // Outsider cannot edit event
    const forbiddenEdit = await req(`/api/v1/events/${created.slug}`, {
      method: "PATCH",
      token: outsider.accessToken,
      body: { title: "Hijacked" },
    });
    expect(forbiddenEdit.status).toBe(403);

    // Host updates title, description, coverPreset, status, and adds co-host
    const newStart = new Date(Date.now() + 96 * 3600 * 1000).toISOString();
    const editRes = await req(`/api/v1/events/${created.slug}`, {
      method: "PATCH",
      token: host.accessToken,
      body: {
        title: "Updated Vinyl & Wine Night",
        description: "Updated full details",
        coverPreset: "midnight-vinyl",
        startsAt: newStart,
        capacity: 25,
        cohostIds: [cohost.user.id],
      },
    });
    expect(editRes.status).toBe(200);
    const edited = (await editRes.json()) as {
      event: {
        title: string;
        description: string;
        coverPreset: string;
        capacity: number;
        cohosts: { id: string }[];
      };
    };
    expect(edited.event.title).toBe("Updated Vinyl & Wine Night");
    expect(edited.event.coverPreset).toBe("midnight-vinyl");
    expect(edited.event.capacity).toBe(25);
    expect(edited.event.cohosts.map((c) => c.id)).toEqual([cohost.user.id]);

    // Co-host now has canManage === true and can manage broadcasts, bring items, polls, comments
    const cohostGet = await req(`/api/v1/events/${created.slug}`, { token: cohost.accessToken });
    const cohostEvent = (await cohostGet.json()) as { event: { canManage: boolean } };
    expect(cohostEvent.event.canManage).toBe(true);

    const bcRes = await req(`/api/v1/events/${created.slug}/broadcasts`, {
      method: "POST",
      token: cohost.accessToken,
      body: { message: "Bring a warm jacket for the terrace!" },
    });
    expect(bcRes.status).toBe(201);
    const { broadcast } = (await bcRes.json()) as { broadcast: { id: string } };

    // Outsider cannot delete broadcast
    const badDelBc = await req(`/api/v1/events/${created.slug}/broadcasts/${broadcast.id}`, {
      method: "DELETE",
      token: outsider.accessToken,
    });
    expect(badDelBc.status).toBe(403);

    // Co-host can delete broadcast
    const delBc = await req(`/api/v1/events/${created.slug}/broadcasts/${broadcast.id}`, {
      method: "DELETE",
      token: cohost.accessToken,
    });
    expect(delBc.status).toBe(204);

    // Add & delete bring item
    const itemRes = await req(`/api/v1/events/${created.slug}/bring-items`, {
      method: "POST",
      token: host.accessToken,
      body: { label: "Sparkling water", quantity: "4" },
    });
    expect(itemRes.status).toBe(201);
    const { item } = (await itemRes.json()) as { item: { id: string } };

    const badDelItem = await req(`/api/v1/events/${created.slug}/bring-items/${item.id}`, {
      method: "DELETE",
      token: outsider.accessToken,
    });
    expect(badDelItem.status).toBe(403);

    const delItem = await req(`/api/v1/events/${created.slug}/bring-items/${item.id}`, {
      method: "DELETE",
      token: cohost.accessToken,
    });
    expect(delItem.status).toBe(204);

    // Create & delete poll
    const pollRes = await req(`/api/v1/events/${created.slug}/polls`, {
      method: "POST",
      token: host.accessToken,
      body: { question: "Pizza or empanadas?", options: ["Pizza", "Empanadas"] },
    });
    expect(pollRes.status).toBe(201);
    const { poll } = (await pollRes.json()) as { poll: { id: string } };

    const badDelPoll = await req(`/api/v1/events/${created.slug}/polls/${poll.id}`, {
      method: "DELETE",
      token: outsider.accessToken,
    });
    expect(badDelPoll.status).toBe(403);

    const delPoll = await req(`/api/v1/events/${created.slug}/polls/${poll.id}`, {
      method: "DELETE",
      token: cohost.accessToken,
    });
    expect(delPoll.status).toBe(204);

    // Add comment as outsider, moderate/delete as co-host
    const cmtRes = await req(`/api/v1/events/${created.slug}/messages`, {
      method: "POST",
      token: outsider.accessToken,
      body: { body: "Is parking nearby?" },
    });
    expect(cmtRes.status).toBe(201);
    const { message: comment } = (await cmtRes.json()) as { message: { id: string } };

    const delCmt = await req(`/api/v1/events/${created.slug}/messages/${comment.id}`, {
      method: "DELETE",
      token: cohost.accessToken,
    });
    expect(delCmt.status).toBe(204);

    // Cancel and restore event
    const cancelRes = await req(`/api/v1/events/${created.slug}`, {
      method: "PATCH",
      token: host.accessToken,
      body: { status: "cancelled" },
    });
    expect(cancelRes.status).toBe(200);
    const cancelledBody = (await cancelRes.json()) as { event: { status: string } };
    expect(cancelledBody.event.status).toBe("cancelled");

    const restoreRes = await req(`/api/v1/events/${created.slug}`, {
      method: "PATCH",
      token: host.accessToken,
      body: { status: "published" },
    });
    expect(restoreRes.status).toBe(200);

    // Co-host cannot delete event (host-only), host can delete event
    const cohostDelEvt = await req(`/api/v1/events/${created.slug}`, {
      method: "DELETE",
      token: cohost.accessToken,
    });
    expect(cohostDelEvt.status).toBe(403);

    const hostDelEvt = await req(`/api/v1/events/${created.slug}`, {
      method: "DELETE",
      token: host.accessToken,
    });
    expect(hostDelEvt.status).toBe(204);
  });

  it("filters events strictly by visible map viewport bounds (e.g. São Paulo vs Curitiba)", async () => {
    const host = await registerUser("host-viewport@festita.com", "Host Viewport");

    const spRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Pinheiros Vinyl Night",
        startsAt: "2026-12-22T22:00:00.000Z",
        venueName: "Bar Pinheiros",
        address: "Rua dos Pinheiros, 100",
        neighborhood: "Pinheiros",
        latitude: -23.565,
        longitude: -46.69,
        visibility: "public",
      },
    });
    expect(spRes.status).toBe(201);
    const { event: spEvt } = (await spRes.json()) as { event: { slug: string } };

    const cwbRes = await req("/api/v1/events", {
      method: "POST",
      token: host.accessToken,
      body: {
        title: "Boqueirão Backyard BBQ",
        startsAt: "2026-12-22T21:00:00.000Z",
        venueName: "Casa Boqueirão",
        address: "Rua Boqueirão, 50",
        neighborhood: "Boqueirão",
        latitude: -25.4973,
        longitude: -49.248,
        visibility: "public",
      },
    });
    expect(cwbRes.status).toBe(201);
    const { event: cwbEvt } = (await cwbRes.json()) as { event: { slug: string } };

    // Viewport around São Paulo MUST return SP event and NEVER return Curitiba event
    const spViewport = await req(
      "/api/v1/events?north=-23.45&south=-23.68&east=-46.55&west=-46.78",
    );
    expect(spViewport.status).toBe(200);
    const spList = (await spViewport.json()) as { events: { slug: string }[] };
    expect(spList.events.some((e) => e.slug === spEvt.slug)).toBe(true);
    expect(spList.events.some((e) => e.slug === cwbEvt.slug)).toBe(false);

    // Viewport around Curitiba MUST return Curitiba event and NEVER return SP event
    const cwbViewport = await req(
      "/api/v1/events?north=-25.35&south=-25.60&east=-49.10&west=-49.40",
    );
    expect(cwbViewport.status).toBe(200);
    const cwbList = (await cwbViewport.json()) as { events: { slug: string }[] };
    expect(cwbList.events.some((e) => e.slug === cwbEvt.slug)).toBe(true);
    expect(cwbList.events.some((e) => e.slug === spEvt.slug)).toBe(false);

    // Viewport over ocean MUST return zero events
    const oceanViewport = await req(
      "/api/v1/events?north=-24.0&south=-24.5&east=-42.0&west=-42.5",
    );
    expect(oceanViewport.status).toBe(200);
    const oceanList = (await oceanViewport.json()) as { events: { slug: string }[] };
    expect(oceanList.events).toHaveLength(0);
  });
});
