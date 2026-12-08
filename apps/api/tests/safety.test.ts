import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AdminReportsResponse,
  BlockedUserDto,
  ChatMessageDto,
  CommunityPostDto,
  CommunityReplyDto,
  CreateReportResponse,
  EventDetailDto,
  FriendshipDto,
  NotificationDto,
  UserSummary,
} from "@festita/shared";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { createApp } from "../src/app.js";

const FUTURE_START = "2027-03-20T21:00:00.000Z";
const ADMIN_EMAIL = "safety-admin@test.com";

describe("Trust & safety: reports, blocking, admin moderation, suspension", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-safety-tests-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-safety-test-uploads"),
      payments: { sandboxConfirmDelayMs: 0 },
      platformAdminEmails: [` ${ADMIN_EMAIL.toUpperCase()} `],
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  async function req(url: string, options: { method?: string; token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = {};
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    return app.request(url, { method: options.method ?? "GET", headers, body });
  }

  async function json<T>(res: Response, status: number): Promise<T> {
    const text = await res.text();
    if (res.status !== status) throw new Error(`Expected ${status}, got ${res.status}: ${text}`);
    return (text ? JSON.parse(text) : null) as T;
  }

  type TestUser = { token: string; id: string; handle: string; email: string };

  async function registerUser(email: string, displayName: string, handle: string): Promise<TestUser> {
    const res = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password: "password123", name: displayName, displayName, handle },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    const token = res.headers.get("set-auth-token") ?? body.token;
    const me = await json<{ user: { id: string; handle: string } }>(await req("/api/v1/auth/me", { token }), 200);
    return { token, id: me.user.id, handle: me.user.handle, email };
  }

  async function createEvent(token: string, title: string) {
    const res = await req("/api/v1/events", {
      method: "POST",
      token,
      body: {
        title,
        startsAt: FUTURE_START,
        venueName: "Bar do Zé",
        neighborhood: "Pinheiros",
        latitude: -23.56,
        longitude: -46.69,
      },
    });
    return (await json<{ event: EventDetailDto }>(res, 201)).event;
  }

  async function postMessage(token: string, slug: string, body: string) {
    const res = await req(`/api/v1/events/${slug}/messages`, { method: "POST", token, body: { body } });
    return (await json<{ message: { id: string } }>(res, 201)).message;
  }

  async function chatBodies(token: string, slug: string) {
    const res = await req(`/api/v1/events/${slug}/messages`, { token });
    return (await json<{ messages: ChatMessageDto[] }>(res, 200)).messages.map((m) => m.body);
  }

  async function createCommunity(token: string, slug: string, visibility = "public") {
    const res = await req("/api/v1/communities", {
      method: "POST",
      token,
      body: {
        name: `Comunidade ${slug}`,
        slug,
        tagline: "Gente boa",
        description: "Encontros toda semana.",
        category: "community",
        homeCity: "São Paulo",
        visibility,
        accent: "anil",
      },
    });
    return json(res, 201);
  }

  async function createPost(token: string, slug: string, title: string) {
    const res = await req(`/api/v1/communities/${slug}/posts`, {
      method: "POST",
      token,
      body: { type: "thread", title, body: `${title} — corpo` },
    });
    return (await json<{ post: CommunityPostDto }>(res, 201)).post;
  }

  async function report(token: string, body: Record<string, unknown>) {
    return req("/api/v1/reports", { method: "POST", token, body });
  }

  async function signIn(email: string) {
    return req("/api/auth/sign-in/email", { method: "POST", body: { email, password: "password123" } });
  }

  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerUser(ADMIN_EMAIL, "Admin Festita", "admin_festita");
  });

  it("creates platform reports, dedupes repeats from the same reporter, and notifies admins", async () => {
    const host = await registerUser("rep_host@test.com", "Hana Host", "hana_host");
    const reporter = await registerUser("rep_reporter@test.com", "Rui Reporter", "rui_reporter");
    const other = await registerUser("rep_other@test.com", "Olga Other", "olga_other");
    const event = await createEvent(host.token, "Festa Suspeita");

    expect((await report("", { targetType: "event", targetId: event.id, reason: "spam" })).status).toBe(401);
    expect((await report(reporter.token, { targetType: "event", targetId: event.id, reason: "rude" })).status).toBe(400);
    expect((await report(reporter.token, { targetType: "event", targetId: "evt_missing", reason: "spam" })).status).toBe(404);
    // Nobody reports their own content or themselves
    expect((await report(host.token, { targetType: "event", targetId: event.id, reason: "spam" })).status).toBe(400);
    expect((await report(host.token, { targetType: "user", targetId: host.id, reason: "spam" })).status).toBe(400);

    const first = await json<CreateReportResponse>(
      await report(reporter.token, { targetType: "event", targetId: event.id, reason: "spam", details: "Golpe de ingresso" }),
      201,
    );
    expect(first.deduped).toBe(false);
    expect(first.report.status).toBe("open");

    // Same reporter, same content, different reason: still one open report
    const repeat = await json<CreateReportResponse>(
      await report(reporter.token, { targetType: "event", targetId: event.id, reason: "illegal" }),
      200,
    );
    expect(repeat.deduped).toBe(true);
    expect(repeat.report.id).toBe(first.report.id);

    // A different reporter opens their own report
    const second = await json<CreateReportResponse>(
      await report(other.token, { targetType: "event", targetId: event.id, reason: "spam" }),
      201,
    );
    expect(second.report.id).not.toBe(first.report.id);

    // A double tap sends two reports at once: still one report
    const [tapA, tapB] = await Promise.all([
      report(other.token, { targetType: "user", targetId: host.id, reason: "spam" }),
      report(other.token, { targetType: "user", targetId: host.id, reason: "spam" }),
    ]);
    expect([tapA.status, tapB.status].sort()).toEqual([200, 201]);
    const [bodyA, bodyB] = (await Promise.all([tapA.json(), tapB.json()])) as CreateReportResponse[];
    expect(bodyA!.report.id).toBe(bodyB!.report.id);

    // Reporting a person works too
    await json(await report(reporter.token, { targetType: "user", targetId: host.id, reason: "impersonation" }), 201);

    const adminInbox = await json<{ notifications: NotificationDto[] }>(
      await req("/api/v1/notifications", { token: admin.token }),
      200,
    );
    const reportNotifications = adminInbox.notifications.filter((n) => n.type === "platform_report");
    expect(reportNotifications).toHaveLength(4);
    expect(reportNotifications[0]!.linkPath).toBe("/admin/denuncias");

    // The reported host is not told who reported them
    const hostInbox = await json<{ notifications: NotificationDto[] }>(
      await req("/api/v1/notifications", { token: host.token }),
      200,
    );
    expect(hostInbox.notifications.some((n) => n.type === "platform_report")).toBe(false);
  });

  it("only accepts reports on content the reporter can see", async () => {
    const owner = await registerUser("vis_owner@test.com", "Vera Owner", "vera_owner");
    const outsider = await registerUser("vis_out@test.com", "Otto Outsider", "otto_out");

    await createCommunity(owner.token, "clube-fechado", "invite_only");
    const secretPost = await createPost(owner.token, "clube-fechado", "Só para membros");
    const { community: secret } = await json<{ community: { id: string } }>(
      await req("/api/v1/communities/clube-fechado", { token: owner.token }),
      200,
    );

    expect((await report(outsider.token, { targetType: "community_post", targetId: secretPost.id, reason: "spam" })).status).toBe(404);
    expect((await report(outsider.token, { targetType: "community", targetId: secret.id, reason: "spam" })).status).toBe(404);

    await createCommunity(owner.token, "praca-aberta", "public");
    const openPost = await createPost(owner.token, "praca-aberta", "Aberto a todos");
    await json(await report(outsider.token, { targetType: "community_post", targetId: openPost.id, reason: "hate" }), 201);

    // A reply has to exist and be live
    const { reply } = await json<{ reply: CommunityReplyDto }>(
      await req(`/api/v1/communities/praca-aberta/posts/${openPost.id}/replies`, {
        method: "POST",
        token: owner.token,
        body: { body: "Resposta do dono" },
      }),
      201,
    );
    await json(await report(outsider.token, { targetType: "community_reply", targetId: reply.id, reason: "harassment" }), 201);

    // Removed chat messages can't be reported
    const event = await createEvent(owner.token, "Sarau na Praça");
    const message = await postMessage(owner.token, event.slug, "Mensagem apagada");
    await req(`/api/v1/events/${event.slug}/messages/${message.id}`, { method: "DELETE", token: owner.token });
    expect((await report(outsider.token, { targetType: "event_chat_message", targetId: message.id, reason: "spam" })).status).toBe(404);

    // event_comment is the same row as a chat message, so it dedupes against it
    const live = await postMessage(owner.token, event.slug, "Mensagem no mural");
    const asComment = await json<CreateReportResponse>(
      await report(outsider.token, { targetType: "event_comment", targetId: live.id, reason: "spam" }),
      201,
    );
    const asChat = await json<CreateReportResponse>(
      await report(outsider.token, { targetType: "event_chat_message", targetId: live.id, reason: "spam" }),
      200,
    );
    expect(asChat.report.id).toBe(asComment.report.id);
  });

  it("blocking removes friendships, hides content, and stops requests, invites and search between the two", async () => {
    const alice = await registerUser("blk_alice@test.com", "Alice Bloqueadora", "alice_blk");
    const bob = await registerUser("blk_bob@test.com", "Bob Bloqueado", "bob_blk");
    const carol = await registerUser("blk_carol@test.com", "Carol Anfitriã", "carol_blk");

    // Alice and Bob are friends
    const { friendship } = await json<{ friendship: FriendshipDto }>(
      await req("/api/v1/friends/request", { method: "POST", token: bob.token, body: { targetUserId: alice.id } }),
      201,
    );
    await json(await req(`/api/v1/friends/${friendship.id}/respond`, { method: "POST", token: alice.token, body: { action: "accept" } }), 200);

    // Bob replies to Alice's thread before the block, which notifies Alice
    await createCommunity(alice.token, "roda-da-alice");
    await req("/api/v1/communities/roda-da-alice/join", { method: "POST", token: bob.token });
    const aliceThread = await createPost(alice.token, "roda-da-alice", "Quem vem sábado?");
    await json(
      await req(`/api/v1/communities/roda-da-alice/posts/${aliceThread.id}/replies`, {
        method: "POST",
        token: bob.token,
        body: { body: "Eu vou!" },
      }),
      201,
    );
    const bobThread = await createPost(bob.token, "roda-da-alice", "Post do Bob");
    const beforeBlock = await json<{ notifications: NotificationDto[] }>(await req("/api/v1/notifications", { token: alice.token }), 200);
    expect(beforeBlock.notifications.some((n) => n.actor?.id === bob.id)).toBe(true);

    // Chat on Carol's event
    const event = await createEvent(carol.token, "Churrasco da Carol");
    await postMessage(bob.token, event.slug, "Oi do Bob");
    await postMessage(carol.token, event.slug, "Oi da Carol");

    // --- Block ---
    expect((await req(`/api/v1/blocks/${alice.id}`, { method: "POST", token: alice.token })).status).toBe(400);
    expect((await req("/api/v1/blocks/usr_missing", { method: "POST", token: alice.token })).status).toBe(404);
    expect((await req(`/api/v1/blocks/${bob.id}`, { method: "POST" })).status).toBe(401);
    await json(await req(`/api/v1/blocks/${bob.id}`, { method: "POST", token: alice.token }), 201);
    // Blocking again is a no-op
    await json(await req(`/api/v1/blocks/${bob.id}`, { method: "POST", token: alice.token }), 200);

    const { blocks } = await json<{ blocks: BlockedUserDto[] }>(await req("/api/v1/blocks", { token: alice.token }), 200);
    expect(blocks.map((b) => b.user.id)).toEqual([bob.id]);

    // Friendship is gone on both sides
    for (const who of [alice, bob]) {
      const { friends } = await json<{ friends: FriendshipDto[] }>(await req("/api/v1/friends", { token: who.token }), 200);
      expect(friends).toHaveLength(0);
    }

    // No friend requests either way
    expect((await req("/api/v1/friends/request", { method: "POST", token: bob.token, body: { targetUserId: alice.id } })).status).toBe(403);
    expect((await req("/api/v1/friends/request", { method: "POST", token: alice.token, body: { handle: bob.handle } })).status).toBe(403);

    // Neither finds the other in search or suggestions
    const aliceSearch = await json<{ users: UserSummary[] }>(await req("/api/v1/friends/search?q=blk", { token: alice.token }), 200);
    expect(aliceSearch.users.map((u) => u.id)).not.toContain(bob.id);
    expect(aliceSearch.users.map((u) => u.id)).toContain(carol.id);
    const bobSearch = await json<{ users: UserSummary[] }>(await req("/api/v1/friends/search?q=blk", { token: bob.token }), 200);
    expect(bobSearch.users.map((u) => u.id)).not.toContain(alice.id);
    for (const [who, hidden] of [[alice, bob], [bob, alice]] as const) {
      const { suggestions } = await json<{ suggestions: UserSummary[] }>(await req("/api/v1/friends", { token: who.token }), 200);
      expect(suggestions.map((u) => u.id)).not.toContain(hidden.id);
    }

    // Alice no longer sees Bob's chat messages (timeline and event page preview); Carol still does
    expect(await chatBodies(alice.token, event.slug)).toEqual(["Oi da Carol"]);
    expect(await chatBodies(carol.token, event.slug)).toEqual(["Oi do Bob", "Oi da Carol"]);
    const aliceEventView = await json<{ event: EventDetailDto }>(await req(`/api/v1/events/${event.slug}`, { token: alice.token }), 200);
    expect(aliceEventView.event.recentMessages.map((m) => m.body)).toEqual(["Oi da Carol"]);

    // ...nor Bob's community posts and replies
    const { posts } = await json<{ posts: CommunityPostDto[] }>(await req("/api/v1/communities/roda-da-alice/posts", { token: alice.token }), 200);
    expect(posts.map((p) => p.id)).not.toContain(bobThread.id);
    expect(posts.find((p) => p.id === aliceThread.id)?.replyCount).toBe(0);
    const detail = await json<{ replies: CommunityReplyDto[] }>(
      await req(`/api/v1/communities/roda-da-alice/posts/${aliceThread.id}`, { token: alice.token }),
      200,
    );
    expect(detail.replies).toHaveLength(0);
    expect((await req(`/api/v1/communities/roda-da-alice/posts/${bobThread.id}`, { token: alice.token })).status).toBe(404);

    // ...nor notifications from Bob
    const afterBlock = await json<{ notifications: NotificationDto[]; unreadCount: number }>(
      await req("/api/v1/notifications", { token: alice.token }),
      200,
    );
    expect(afterBlock.notifications.some((n) => n.actor?.id === bob.id)).toBe(false);
    expect(afterBlock.unreadCount).toBe(afterBlock.notifications.filter((n) => !n.readAt).length);

    // Direct invites skip blocked people in both directions
    const aliceEvent = await createEvent(alice.token, "Aniversário da Alice");
    const sent = await json<{ sentCount: number }>(
      await req(`/api/v1/events/${aliceEvent.slug}/invites`, {
        method: "POST",
        token: alice.token,
        body: { userIds: [bob.id, carol.id] },
      }),
      200,
    );
    expect(sent.sentCount).toBe(1);
    const bobEvent = await createEvent(bob.token, "Festa do Bob");
    const bobSent = await json<{ sentCount: number }>(
      await req(`/api/v1/events/${bobEvent.slug}/invites`, {
        method: "POST",
        token: bob.token,
        body: { emails: ["blk_alice@test.com"] },
      }),
      200,
    );
    expect(bobSent.sentCount).toBe(0);
    await createCommunity(alice.token, "segunda-roda");
    const communityInvite = await json<{ sentCount: number }>(
      await req("/api/v1/communities/segunda-roda/invites", {
        method: "POST",
        token: alice.token,
        body: { userIds: [bob.id], handles: [] },
      }),
      201,
    );
    expect(communityInvite.sentCount).toBe(0);

    // Unblock restores visibility (but not the friendship)
    expect((await req(`/api/v1/blocks/${bob.id}`, { method: "DELETE", token: alice.token })).status).toBe(204);
    expect(await chatBodies(alice.token, event.slug)).toEqual(["Oi do Bob", "Oi da Carol"]);
    const { blocks: none } = await json<{ blocks: BlockedUserDto[] }>(await req("/api/v1/blocks", { token: alice.token }), 200);
    expect(none).toHaveLength(0);
    await json(await req("/api/v1/friends/request", { method: "POST", token: bob.token, body: { targetUserId: alice.id } }), 201);
  });

  it("restricts the moderation API to platform admins and shows reported content inline", async () => {
    const host = await registerUser("adm_host@test.com", "Heitor Host", "heitor_host");
    const member = await registerUser("adm_member@test.com", "Mel Member", "mel_member");
    const event = await createEvent(host.token, "Show no Galpão");
    const message = await postMessage(host.token, event.slug, "Mensagem ofensiva");
    await json(
      await report(member.token, { targetType: "event_chat_message", targetId: message.id, reason: "harassment", details: "Xingou geral" }),
      201,
    );

    expect((await req("/api/v1/admin/reports")).status).toBe(401);
    expect((await req("/api/v1/admin/reports", { token: member.token })).status).toBe(403);
    expect((await req("/api/v1/admin/users/x/suspend", { method: "POST", token: member.token, body: {} })).status).toBe(403);
    expect(
      (await req("/api/v1/admin/content/remove", { method: "POST", token: member.token, body: { targetType: "event", targetId: event.id } })).status,
    ).toBe(403);
    expect(await json(await req("/api/v1/admin/me", { token: member.token }), 200)).toEqual({ isAdmin: false });
    expect(await json(await req("/api/v1/admin/me", { token: admin.token }), 200)).toEqual({ isAdmin: true });

    const queue = await json<AdminReportsResponse>(
      await req("/api/v1/admin/reports?status=open&targetType=event_chat_message", { token: admin.token }),
      200,
    );
    const entry = queue.reports.find((r) => r.targetId === message.id);
    expect(entry).toBeDefined();
    expect(entry!.reason).toBe("harassment");
    expect(entry!.details).toBe("Xingou geral");
    expect(entry!.reporter?.id).toBe(member.id);
    expect(entry!.target).toMatchObject({
      type: "event_chat_message",
      exists: true,
      removed: false,
      excerpt: "Mensagem ofensiva",
      context: "Show no Galpão",
      linkPath: `/e/${event.slug}/chat`,
    });
    expect(entry!.target.author?.id).toBe(host.id);
    expect(queue.counts.open).toBeGreaterThanOrEqual(1);
  });

  it("lets admins remove reported content and resolve or dismiss reports", async () => {
    const host = await registerUser("rm_host@test.com", "Rita Host", "rita_host");
    const member = await registerUser("rm_member@test.com", "Mário Member", "mario_member");

    // Chat message: removed and its report resolved
    const event = await createEvent(host.token, "Bloquinho da Rita");
    const message = await postMessage(host.token, event.slug, "Conteúdo proibido");
    const { report: chatReport } = await json<CreateReportResponse>(
      await report(member.token, { targetType: "event_chat_message", targetId: message.id, reason: "hate" }),
      201,
    );
    expect(
      (await req("/api/v1/admin/content/remove", { method: "POST", token: admin.token, body: { targetType: "user", targetId: host.id } })).status,
    ).toBe(400);
    await json(
      await req("/api/v1/admin/content/remove", {
        method: "POST",
        token: admin.token,
        body: { targetType: "event_chat_message", targetId: message.id, reportId: chatReport.id, moderatorNote: "Discurso de ódio" },
      }),
      200,
    );
    expect(await chatBodies(member.token, event.slug)).toEqual([]);
    const resolved = await json<AdminReportsResponse>(await req("/api/v1/admin/reports?status=resolved", { token: admin.token }), 200);
    const resolvedEntry = resolved.reports.find((r) => r.id === chatReport.id);
    expect(resolvedEntry).toMatchObject({ status: "resolved", resolution: "content_removed", moderatorNote: "Discurso de ódio" });
    expect(resolvedEntry!.resolvedBy?.id).toBe(admin.id);
    expect(resolvedEntry!.target.removed).toBe(true);

    // Community post: removed from the feed
    await createCommunity(host.token, "bloco-da-rita");
    const post = await createPost(host.token, "bloco-da-rita", "Post problemático");
    await json(
      await req("/api/v1/admin/content/remove", { method: "POST", token: admin.token, body: { targetType: "community_post", targetId: post.id } }),
      200,
    );
    const { posts } = await json<{ posts: CommunityPostDto[] }>(await req("/api/v1/communities/bloco-da-rita/posts", { token: member.token }), 200);
    expect(posts.map((p) => p.id)).not.toContain(post.id);

    // Event: taken down, so its page is gone
    const badEvent = await createEvent(host.token, "Evento Golpe");
    await json(
      await req("/api/v1/admin/content/remove", { method: "POST", token: admin.token, body: { targetType: "event", targetId: badEvent.id } }),
      200,
    );
    expect((await req(`/api/v1/events/${badEvent.slug}`, { token: member.token })).status).toBe(404);
    const discover = await json<{ events: Array<{ id: string }> }>(await req("/api/v1/events"), 200);
    expect(discover.events.map((e) => e.id)).not.toContain(badEvent.id);

    // Community: taken down, so it no longer resolves
    const { community } = await json<{ community: { id: string } }>(await req("/api/v1/communities/bloco-da-rita"), 200);
    await json(
      await req("/api/v1/admin/content/remove", { method: "POST", token: admin.token, body: { targetType: "community", targetId: community.id } }),
      200,
    );
    expect((await req("/api/v1/communities/bloco-da-rita", { token: host.token })).status).toBe(404);

    // Dismiss with a note
    const { report: userReport } = await json<CreateReportResponse>(
      await report(member.token, { targetType: "user", targetId: host.id, reason: "other", details: "Não gostei" }),
      201,
    );
    expect(
      (await req(`/api/v1/admin/reports/${userReport.id}`, { method: "PATCH", token: member.token, body: { status: "dismissed" } })).status,
    ).toBe(403);
    expect((await req("/api/v1/admin/reports/rpt_missing", { method: "PATCH", token: admin.token, body: { status: "dismissed" } })).status).toBe(404);
    await json(
      await req(`/api/v1/admin/reports/${userReport.id}`, {
        method: "PATCH",
        token: admin.token,
        body: { status: "dismissed", resolution: "no_violation", moderatorNote: "Sem violação" },
      }),
      200,
    );
    const dismissed = await json<AdminReportsResponse>(await req("/api/v1/admin/reports?status=dismissed", { token: admin.token }), 200);
    expect(dismissed.reports.find((r) => r.id === userReport.id)).toMatchObject({ status: "dismissed", resolution: "no_violation" });
    const open = await json<AdminReportsResponse>(await req("/api/v1/admin/reports?status=open", { token: admin.token }), 200);
    expect(open.reports.some((r) => r.id === userReport.id)).toBe(false);

    // Once dismissed, the same person can report again
    await json(await report(member.token, { targetType: "user", targetId: host.id, reason: "harassment" }), 201);
  });

  it("takes a community's events down with it and won't re-action a closed report", async () => {
    const host = await registerUser("cd_host@test.com", "Clara Host", "clara_host");
    const member = await registerUser("cd_member@test.com", "Caio Member", "caio_member");
    await createCommunity(host.token, "bloco-da-clara");
    const { community } = await json<{ community: { id: string } }>(await req("/api/v1/communities/bloco-da-clara"), 200);
    const res = await req("/api/v1/events", {
      method: "POST",
      token: host.token,
      body: {
        communityId: community.id,
        title: "Ensaio da Clara",
        startsAt: FUTURE_START,
        venueName: "Praça Roosevelt",
        neighborhood: "Consolação",
        latitude: -23.55,
        longitude: -46.65,
      },
    });
    const { event } = await json<{ event: EventDetailDto }>(res, 201);
    await json(await req(`/api/v1/events/${event.slug}/rsvp`, { method: "POST", token: member.token, body: { status: "going" } }), 200);

    const { report: communityReport } = await json<CreateReportResponse>(
      await report(member.token, { targetType: "community", targetId: community.id, reason: "hate" }),
      201,
    );
    await json(
      await req("/api/v1/admin/content/remove", {
        method: "POST",
        token: admin.token,
        body: { targetType: "community", targetId: community.id, reportId: communityReport.id },
      }),
      200,
    );

    expect((await req(`/api/v1/events/${event.slug}`, { token: member.token })).status).toBe(404);
    const discover = await json<{ events: Array<{ id: string }> }>(await req("/api/v1/events"), 200);
    expect(discover.events.map((e) => e.id)).not.toContain(event.id);
    expect((await req(`/api/v1/events/${event.slug}/rsvp`, { method: "POST", token: member.token, body: { status: "maybe" } })).status).toBe(404);
    const calendar = await json<{ upcoming?: Array<{ id: string }>; going?: Array<{ id: string }> }>(
      await req("/api/v1/calendar/me", { token: member.token }),
      200,
    );
    expect(JSON.stringify(calendar)).not.toContain(event.id);
    const { notifications } = await json<{ notifications: NotificationDto[] }>(await req("/api/v1/notifications", { token: member.token }), 200);
    expect(notifications.some((n) => n.type === "event_cancelled" && n.title.includes("Ensaio da Clara"))).toBe(true);

    // A stale second action can't overwrite the takedown outcome.
    const late = await req(`/api/v1/admin/reports/${communityReport.id}`, { method: "PATCH", token: admin.token, body: { status: "dismissed" } });
    expect(late.status).toBe(409);
    const resolved = await json<AdminReportsResponse>(await req("/api/v1/admin/reports?status=resolved", { token: admin.token }), 200);
    expect(resolved.reports.find((r) => r.id === communityReport.id)).toMatchObject({ status: "resolved", resolution: "content_removed" });
  });

  it("never suggests or accepts friend requests to deleted or suspended accounts", async () => {
    const viewer = await registerUser("fs_viewer@test.com", "Vera Viewer", "vera_viewer");
    const gone = await registerUser("fs_gone@test.com", "Gil Gone", "gil_gone");
    const banned = await registerUser("fs_banned@test.com", "Bia Banned", "bia_banned");
    expect((await req("/api/v1/me", { method: "DELETE", token: gone.token, body: { password: "password123" } })).status).toBe(204);
    await json(await req(`/api/v1/admin/users/${banned.id}/suspend`, { method: "POST", token: admin.token, body: { reason: "spam" } }), 200);

    const { suggestions } = await json<{ suggestions: UserSummary[] }>(await req("/api/v1/friends", { token: viewer.token }), 200);
    const suggestedIds = suggestions.map((u) => u.id);
    expect(suggestedIds).not.toContain(banned.id);
    expect(suggestedIds).not.toContain(gone.id);
    expect(suggestedIds).not.toContain(viewer.id);
    for (const target of [gone, banned]) {
      const res = await req("/api/v1/friends/request", { method: "POST", token: viewer.token, body: { targetUserId: target.id } });
      expect(res.status).toBe(404);
    }
  });

  it("suspends users so they can't sign in or post, and unsuspends them", async () => {
    const troll = await registerUser("sus_troll@test.com", "Tito Troll", "tito_troll");
    const host = await registerUser("sus_host@test.com", "Sara Host", "sara_host");
    const event = await createEvent(host.token, "Roda de Samba");
    await postMessage(troll.token, event.slug, "Antes da suspensão");
    const { report: trollReport } = await json<CreateReportResponse>(
      await report(host.token, { targetType: "user", targetId: troll.id, reason: "harassment" }),
      201,
    );

    expect((await req(`/api/v1/admin/users/${admin.id}/suspend`, { method: "POST", token: admin.token, body: {} })).status).toBe(400);
    expect((await req("/api/v1/admin/users/usr_missing/suspend", { method: "POST", token: admin.token, body: {} })).status).toBe(404);
    await json(
      await req(`/api/v1/admin/users/${troll.id}/suspend`, {
        method: "POST",
        token: admin.token,
        body: { reason: "Assédio repetido", reportId: trollReport.id },
      }),
      200,
    );

    // The existing session no longer works, posting is refused, and signing in is refused
    expect((await req("/api/v1/auth/me", { token: troll.token })).status).toBe(401);
    expect((await req(`/api/v1/events/${event.slug}/messages`, { method: "POST", token: troll.token, body: { body: "Voltei" } })).status).toBe(401);
    const blockedSignIn = await signIn(troll.email);
    expect(blockedSignIn.status).toBe(403);
    expect(blockedSignIn.headers.get("set-auth-token")).toBeNull();

    const queue = await json<AdminReportsResponse>(await req("/api/v1/admin/reports?status=resolved&targetType=user", { token: admin.token }), 200);
    const entry = queue.reports.find((r) => r.id === trollReport.id);
    expect(entry).toMatchObject({ status: "resolved", resolution: "user_suspended" });
    expect(entry!.target.author).toMatchObject({ id: troll.id, suspended: true });

    // Unsuspend: signing in works again
    await json(await req(`/api/v1/admin/users/${troll.id}/unsuspend`, { method: "POST", token: admin.token }), 200);
    const signInAgain = await signIn(troll.email);
    expect(signInAgain.status).toBe(200);
    const freshToken = signInAgain.headers.get("set-auth-token") ?? ((await signInAgain.json()) as { token: string }).token;
    await postMessage(freshToken, event.slug, "De volta, com educação");
  });
});
