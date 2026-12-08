import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  CommunityDetailDto,
  CommunityInviteLinkDto,
  CommunityPostDto,
  EventDetailDto,
  NotificationDto,
  PayoutAccountDto,
  TicketOrderDto,
} from "@festita/shared";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { migrate } from "../src/db/migrations/runner.js";
import { createApp } from "../src/app.js";

const FUTURE_START = "2027-06-15T12:00:00.000Z";

describe("Communities, feed, polls, moderation, payouts & notifications", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-communities-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-communities-test-uploads"),
      payments: { sandboxConfirmDelayMs: 0, platformFeeBps: 500 },
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  const settle = () => app.services.sandbox.settle();

  async function req(
    url: string,
    options: { method?: string; token?: string; body?: unknown; form?: Record<string, string> } = {},
  ) {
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

  async function registerUser(email: string, displayName: string, handle: string) {
    const res = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password: "password123", name: displayName, displayName, handle },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    const token = res.headers.get("set-auth-token") ?? body.token;
    const me = await json<{ user: { id: string; handle: string } }>(
      await req("/api/v1/auth/me", { token }),
      200,
    );
    return { token, id: me.user.id, handle: me.user.handle };
  }

  async function createCommunity(token: string, overrides: Record<string, unknown>) {
    const res = await req("/api/v1/communities", {
      method: "POST",
      token,
      body: {
        name: "Corre Minhocão",
        slug: "corre-minhocao",
        tagline: "Clube de corrida no centro",
        description: "Treinos abertos toda semana.",
        category: "sports",
        homeCity: "São Paulo",
        visibility: "public",
        accent: "anil",
        ...overrides,
      },
    });
    return json<{ community: CommunityDetailDto }>(res, 201);
  }

  it("handles public, approval, and invite-only visibility, directory, sitemap, and slug redirects", async () => {
    const owner = await registerUser("owner1@test.com", "Luana Alves", "luana_owner");
    const visitor = await registerUser("visitor1@test.com", "Rafa Costa", "rafa_vis");

    await createCommunity(owner.token, {
      name: "Corre Minhocão",
      slug: "corre-minhocao",
      visibility: "public",
      accent: "anil",
    });
    await createCommunity(owner.token, {
      name: "Clube do Livro da Vila",
      slug: "clube-livro-vila",
      visibility: "approval",
      accent: "acai",
      category: "culture",
    });
    await createCommunity(owner.token, {
      name: "Pedal Noturno SP",
      slug: "pedal-noturno-sp",
      visibility: "invite_only",
      accent: "jade",
    });

    // Directory lists public + approval, never invite-only
    const dir = await json<{ communities: Array<{ slug: string }> }>(
      await req("/api/v1/communities"),
      200,
    );
    const slugs = dir.communities.map((c) => c.slug);
    expect(slugs).toContain("corre-minhocao");
    expect(slugs).toContain("clube-livro-vila");
    expect(slugs).not.toContain("pedal-noturno-sp");

    // Sitemap includes public + approval, never invite-only
    const sitemap = await json<{ communities: Array<{ slug: string }> }>(
      await req("/api/v1/sitemap/communities"),
      200,
    );
    expect(sitemap.communities.map((c) => c.slug)).toEqual(
      expect.arrayContaining(["corre-minhocao", "clube-livro-vila"]),
    );
    expect(sitemap.communities.map((c) => c.slug)).not.toContain("pedal-noturno-sp");

    // Invite-only gate hides details for non-members
    const gateRes = await json<{ community: CommunityDetailDto }>(
      await req("/api/v1/communities/pedal-noturno-sp", { token: visitor.token }),
      200,
    );
    expect(gateRes.community.inviteOnlyGate).toBe(true);
    expect(gateRes.community.description).toBe("");
    expect(gateRes.community.memberCount).toBe(0);
    expect((await req("/api/v1/communities/pedal-noturno-sp/posts", { token: visitor.token })).status).toBe(403);
    expect((await req("/api/v1/communities/pedal-noturno-sp/join", { method: "POST", token: visitor.token })).status).toBe(403);

    // Approval community: visitor sees profile, cannot read feed, join creates request -> owner approves
    expect((await req("/api/v1/communities/clube-livro-vila/posts", { token: visitor.token })).status).toBe(403);
    const reqJoin = await json<{ status: string }>(
      await req("/api/v1/communities/clube-livro-vila/join", { method: "POST", token: visitor.token }),
      200,
    );
    expect(reqJoin.status).toBe("requested");

    // Owner received notification of join request
    const ownerNotifs = await json<{ notifications: NotificationDto[]; unreadCount: number }>(
      await req("/api/v1/notifications", { token: owner.token }),
      200,
    );
    expect(ownerNotifs.notifications.some((n) => n.type === "community_join_request")).toBe(true);

    // Owner approves request
    const membersData = await json<{ pendingRequests: Array<{ id: string; user: { id: string } }> }>(
      await req("/api/v1/communities/clube-livro-vila/members", { token: owner.token }),
      200,
    );
    expect(membersData.pendingRequests).toHaveLength(1);
    const approveRes = await req(
      `/api/v1/communities/clube-livro-vila/requests/${membersData.pendingRequests[0]!.id}/respond`,
      { method: "POST", token: owner.token, body: { action: "approve" } },
    );
    expect(approveRes.status).toBe(200);

    // Visitor now gets approval notification and can read feed
    const visitorNotifs = await json<{ notifications: NotificationDto[] }>(
      await req("/api/v1/notifications", { token: visitor.token }),
      200,
    );
    expect(visitorNotifs.notifications.some((n) => n.type === "community_join_approved")).toBe(true);
    expect((await req("/api/v1/communities/clube-livro-vila/posts", { token: visitor.token })).status).toBe(200);

    // Slug rename & redirect
    const renamed = await json<{ community: CommunityDetailDto }>(
      await req("/api/v1/communities/corre-minhocao", {
        method: "PATCH",
        token: owner.token,
        body: { slug: "corre-centro-sp" },
      }),
      200,
    );
    expect(renamed.community.slug).toBe("corre-centro-sp");
    const viaOld = await json<{ community: CommunityDetailDto }>(
      await req("/api/v1/communities/corre-minhocao"),
      200,
    );
    expect(viaOld.community.slug).toBe("corre-centro-sp");
    expect(viaOld.community.redirectedFromSlug).toBe("corre-minhocao");
  });

  it("supports feed threads, polls with hidden results, announcements, replies, mentions, mute, reactions, and reports", async () => {
    const owner = await registerUser("feed_owner@test.com", "Ana Líder", "ana_lider");
    const member = await registerUser("feed_member@test.com", "Bia Corredora", "bia_run");
    const mutedMember = await registerUser("feed_muted@test.com", "Carlos Silencioso", "carlos_mute");

    await createCommunity(owner.token, { name: "Turma do Parque", slug: "turma-parque" });
    await req("/api/v1/communities/turma-parque/join", { method: "POST", token: member.token });
    await req("/api/v1/communities/turma-parque/join", { method: "POST", token: mutedMember.token });

    // Mute notifications for mutedMember
    await json(
      await req("/api/v1/communities/turma-parque/preferences", {
        method: "PATCH",
        token: mutedMember.token,
        body: { muted: true },
      }),
      200,
    );

    // Regular member cannot post an announcement
    expect(
      (
        await req("/api/v1/communities/turma-parque/posts", {
          method: "POST",
          token: member.token,
          body: { type: "announcement", title: "Tentativa", body: "Não pode" },
        })
      ).status,
    ).toBe(403);

    // Owner publishes announcement -> pinned, notifies non-muted member, skips muted member
    const { post: notice } = await json<{ post: CommunityPostDto }>(
      await req("/api/v1/communities/turma-parque/posts", {
        method: "POST",
        token: owner.token,
        body: { type: "announcement", title: "Mudança de horário", body: "Agora às 7h!" },
      }),
      201,
    );
    expect(notice.pinned).toBe(true);

    const memberNotifs = await json<{ notifications: NotificationDto[] }>(
      await req("/api/v1/notifications", { token: member.token }),
      200,
    );
    expect(memberNotifs.notifications.some((n) => n.type === "community_announcement")).toBe(true);
    const mutedNotifs = await json<{ notifications: NotificationDto[] }>(
      await req("/api/v1/notifications", { token: mutedMember.token }),
      200,
    );
    expect(mutedNotifs.notifications).toHaveLength(0);

    // Poll with hideResultsUntilVote: counts hidden before voting, shown after voting
    const { post: poll } = await json<{ post: CommunityPostDto }>(
      await req("/api/v1/communities/turma-parque/posts", {
        method: "POST",
        token: owner.token,
        body: {
          type: "poll",
          title: "Qual percurso?",
          poll: { options: ["5 km", "10 km"], allowMultiple: false, hideResultsUntilVote: true },
        },
      }),
      201,
    );
    // Owner votes for 10 km
    const opt10k = poll.poll!.options[1]!.id;
    const opt5k = poll.poll!.options[0]!.id;
    await json(
      await req(`/api/v1/communities/turma-parque/posts/${poll.id}/vote`, {
        method: "POST",
        token: owner.token,
        body: { optionId: opt10k },
      }),
      200,
    );
    // Member views feed BEFORE voting -> results hidden!
    const memberFeedBefore = await json<{ posts: CommunityPostDto[] }>(
      await req("/api/v1/communities/turma-parque/posts", { token: member.token }),
      200,
    );
    const hiddenPoll = memberFeedBefore.posts.find((p) => p.id === poll.id)!;
    expect(hiddenPoll.poll!.resultsHidden).toBe(true);
    expect(hiddenPoll.poll!.options.every((o) => o.voteCount === 0)).toBe(true);

    // Member votes -> results revealed!
    const { post: revealedPoll } = await json<{ post: CommunityPostDto }>(
      await req(`/api/v1/communities/turma-parque/posts/${poll.id}/vote`, {
        method: "POST",
        token: member.token,
        body: { optionId: opt5k },
      }),
      200,
    );
    expect(revealedPoll.poll!.resultsHidden).toBe(false);
    expect(revealedPoll.poll!.totalVotes).toBe(2);

    // Thread with @mention, reply, reaction, and report
    const { post: thread } = await json<{ post: CommunityPostDto }>(
      await req("/api/v1/communities/turma-parque/posts", {
        method: "POST",
        token: member.token,
        body: {
          type: "thread",
          title: "Carona no domingo",
          body: "Alguém sai da Paulista? @ana_lider consegue levar água?",
          images: ["/uploads/sample-1.webp"],
        },
      }),
      201,
    );
    expect(thread.images).toEqual(["/uploads/sample-1.webp"]);

    // Owner was mentioned
    const ownerNotifs = await json<{ notifications: NotificationDto[] }>(
      await req("/api/v1/notifications", { token: owner.token }),
      200,
    );
    expect(ownerNotifs.notifications.some((n) => n.type === "community_mention")).toBe(true);

    // Reply + reaction
    await json(
      await req(`/api/v1/communities/turma-parque/posts/${thread.id}/replies`, {
        method: "POST",
        token: owner.token,
        body: { body: "Levo sim!", imageUrl: "/uploads/reply-1.webp" },
      }),
      201,
    );
    const { reactions } = await json<{ reactions: Array<{ emoji: string; count: number }> }>(
      await req(`/api/v1/communities/turma-parque/posts/${thread.id}/reactions`, {
        method: "POST",
        token: owner.token,
        body: { emoji: "🔥" },
      }),
      200,
    );
    expect(reactions[0]).toMatchObject({ emoji: "🔥", count: 1 });

    // Report post -> owner sees open report and resolves it
    const { reportId } = await json<{ reportId: string }>(
      await req(`/api/v1/communities/turma-parque/posts/${thread.id}/report`, {
        method: "POST",
        token: mutedMember.token,
        body: { reason: "Fora do tema do grupo" },
      }),
      201,
    );
    const { reports } = await json<{ reports: Array<{ id: string; status: string }> }>(
      await req("/api/v1/communities/turma-parque/reports", { token: owner.token }),
      200,
    );
    expect(reports.some((r) => r.id === reportId && r.status === "open")).toBe(true);
    await json(
      await req(`/api/v1/communities/turma-parque/reports/${reportId}`, {
        method: "PATCH",
        token: owner.token,
        body: { status: "resolved" },
      }),
      200,
    );

    // Staff-only posting mode blocks regular member from starting threads
    await json(
      await req("/api/v1/communities/turma-parque", {
        method: "PATCH",
        token: owner.token,
        body: { postingMode: "staff_only" },
      }),
      200,
    );
    expect(
      (
        await req("/api/v1/communities/turma-parque/posts", {
          method: "POST",
          token: member.token,
          body: { type: "thread", title: "Bloqueado", body: "Ops" },
        })
      ).status,
    ).toBe(403);
  });

  it("enforces invite links, direct invites, bans, and ownership transfer", async () => {
    const owner = await registerUser("inv_owner@test.com", "Diego Dono", "diego_dono");
    const friend = await registerUser("inv_friend@test.com", "Eva Amiga", "eva_amiga");
    const friend2 = await registerUser("inv_friend2@test.com", "Fábio Ciclista", "fabio_bike");

    await createCommunity(owner.token, {
      name: "Clube Fechado",
      slug: "clube-fechado",
      visibility: "invite_only",
    });

    // Create single-use invite link
    const { link } = await json<{ link: CommunityInviteLinkDto }>(
      await req("/api/v1/communities/clube-fechado/invite-links", {
        method: "POST",
        token: owner.token,
        body: { maxUses: 1 },
      }),
      201,
    );

    // Friend 1 redeems link -> joins
    const redeemed = await json<{ community: CommunityDetailDto }>(
      await req(`/api/v1/communities/invites/link/${link.token}/redeem`, {
        method: "POST",
        token: friend.token,
      }),
      200,
    );
    expect(redeemed.community.myRole).toBe("member");

    // Link now exhausted for Friend 2
    expect(
      (
        await req(`/api/v1/communities/invites/link/${link.token}/redeem`, {
          method: "POST",
          token: friend2.token,
        })
      ).status,
    ).toBe(409);

    // Direct invite to Friend 2 by handle -> notification -> accept
    const direct = await json<{ sentCount: number }>(
      await req("/api/v1/communities/clube-fechado/invites", {
        method: "POST",
        token: owner.token,
        body: { handles: ["fabio_bike"] },
      }),
      201,
    );
    expect(direct.sentCount).toBe(1);

    const myComms = await json<{ pendingInvites: Array<{ id: string }> }>(
      await req("/api/v1/communities/me", { token: friend2.token }),
      200,
    );
    expect(myComms.pendingInvites).toHaveLength(1);
    await json(
      await req(`/api/v1/communities/invites/${myComms.pendingInvites[0]!.id}/respond`, {
        method: "POST",
        token: friend2.token,
        body: { action: "accept" },
      }),
      200,
    );

    // Ban Friend 2 -> removed and cannot rejoin via fresh invite link
    await json(
      await req(`/api/v1/communities/clube-fechado/bans/${friend2.id}`, {
        method: "POST",
        token: owner.token,
        body: { reason: "Spam" },
      }),
      200,
    );
    const { link: link2 } = await json<{ link: CommunityInviteLinkDto }>(
      await req("/api/v1/communities/clube-fechado/invite-links", {
        method: "POST",
        token: owner.token,
        body: {},
      }),
      201,
    );
    expect(
      (
        await req(`/api/v1/communities/invites/link/${link2.token}/redeem`, {
          method: "POST",
          token: friend2.token,
        })
      ).status,
    ).toBe(403);

    // Owner cannot leave before transferring ownership
    expect((await req("/api/v1/communities/clube-fechado/leave", { method: "POST", token: owner.token })).status).toBe(409);

    // Transfer ownership to Friend 1, then old owner can leave
    const transferred = await json<{ community: CommunityDetailDto }>(
      await req("/api/v1/communities/clube-fechado/transfer-ownership", {
        method: "POST",
        token: owner.token,
        body: { targetUserId: friend.id },
      }),
      200,
    );
    expect(transferred.community.myRole).toBe("admin");
    expect((await req("/api/v1/communities/clube-fechado/leave", { method: "POST", token: owner.token })).status).toBe(204);
  });

  it("enforces community event permissions, members_only visibility, community payouts, and archiving rules", async () => {
    const owner = await registerUser("ev_owner@test.com", "Gabi Dona", "gabi_dona");
    const admin = await registerUser("ev_admin@test.com", "Hélio Admin", "helio_adm");
    const mod = await registerUser("ev_mod@test.com", "Íris Mod", "iris_mod");
    const buyer = await registerUser("ev_buyer@test.com", "João Comprador", "joao_buy");

    const { community } = await createCommunity(owner.token, {
      name: "Coletivo Vinil",
      slug: "coletivo-vinil",
      visibility: "public",
      category: "music",
    });

    await req("/api/v1/communities/coletivo-vinil/join", { method: "POST", token: admin.token });
    await req("/api/v1/communities/coletivo-vinil/join", { method: "POST", token: mod.token });
    await req(`/api/v1/communities/coletivo-vinil/members/${admin.id}/role`, {
      method: "PATCH",
      token: owner.token,
      body: { role: "admin" },
    });
    await req(`/api/v1/communities/coletivo-vinil/members/${mod.id}/role`, {
      method: "PATCH",
      token: owner.token,
      body: { role: "moderator" },
    });

    // Moderator CANNOT create a community event
    expect(
      (
        await req("/api/v1/events", {
          method: "POST",
          token: mod.token,
          body: {
            title: "Tentativa do mod",
            communityId: community.id,
            startsAt: FUTURE_START,
            venueName: "Bar",
            neighborhood: "Pinheiros",
            latitude: -23.56,
            longitude: -46.68,
          },
        })
      ).status,
    ).toBe(403);

    // Admin CANNOT connect the community payout account (owner only!)
    expect(
      (
        await req("/api/v1/communities/coletivo-vinil/payouts/onboarding", {
          method: "POST",
          token: admin.token,
          body: { returnUrl: "http://localhost:3000/payouts/return" },
        })
      ).status,
    ).toBe(403);

    // Owner connects community payout account via sandbox onboarding
    const { account: onb } = await json<{ account: PayoutAccountDto }>(
      await req("/api/v1/communities/coletivo-vinil/payouts/onboarding", {
        method: "POST",
        token: owner.token,
        body: { returnUrl: "http://localhost:3000/payouts/return" },
      }),
      200,
    );
    const onboardingUrl = new URL(onb.onboardingUrl!);
    const sub = await req(`${onboardingUrl.pathname}${onboardingUrl.search}`, {
      method: "POST",
      form: { legalName: "Coletivo Vinil LTDA", document: "123.456.789-00", pixKey: "vinil@festita.com" },
    });
    expect(sub.status).toBe(303);

    // Owner also connects a personal payout account; re-running migrations on restart must be a no-op!
    const { account: personalOnb } = await json<{ account: PayoutAccountDto }>(
      await req("/api/v1/payouts/account/onboarding", {
        method: "POST",
        token: owner.token,
        body: { returnUrl: "http://localhost:3000/payouts/return" },
      }),
      200,
    );
    expect(personalOnb.id).not.toBe(onb.id);
    await expect(migrate(bundle.db, { log: () => {} })).resolves.toEqual({ applied: [] });

    // Admin CAN view payout account status & create a paid community event!
    const { account: activeAcct } = await json<{ account: PayoutAccountDto }>(
      await req("/api/v1/communities/coletivo-vinil/payouts/account", { token: admin.token }),
      200,
    );
    expect(activeAcct.chargesEnabled).toBe(true);

    const { event: paidEvt } = await json<{ event: EventDetailDto }>(
      await req("/api/v1/events", {
        method: "POST",
        token: admin.token,
        body: {
          title: "Baile de Vinil Pago",
          communityId: community.id,
          visibility: "public",
          startsAt: FUTURE_START,
          venueName: "Casa do Vinil",
          neighborhood: "Pinheiros",
          latitude: -23.56,
          longitude: -46.68,
          ticketing: { priceCents: 4000, currency: "BRL", refundPolicy: "until_48h" },
        },
      }),
      201,
    );
    expect(paidEvt.community?.slug).toBe("coletivo-vinil");
    expect(paidEvt.canManage).toBe(true);
    expect(paidEvt.canManagePayouts).toBe(false); // admin, not owner

    // Admin can view sales, moderator cannot
    expect((await req(`/api/v1/events/${paidEvt.slug}/sales`, { token: admin.token })).status).toBe(200);
    expect((await req(`/api/v1/events/${paidEvt.slug}/sales`, { token: mod.token })).status).toBe(403);

    // Members-only event hidden from non-member buyer, visible after joining
    const { event: membersEvt } = await json<{ event: EventDetailDto }>(
      await req("/api/v1/events", {
        method: "POST",
        token: owner.token,
        body: {
          title: "Sessão Secreta dos Membros",
          communityId: community.id,
          visibility: "members_only",
          startsAt: FUTURE_START,
          venueName: "Estúdio",
          neighborhood: "Vila Madalena",
          latitude: -23.55,
          longitude: -46.69,
        },
      }),
      201,
    );
    expect((await req(`/api/v1/events/${membersEvt.slug}`, { token: buyer.token })).status).toBe(403);

    // Buyer buys a ticket to paidEvt -> archiving the community MUST be blocked!
    const { order } = await json<{ order: TicketOrderDto }>(
      await req(`/api/v1/events/${paidEvt.slug}/tickets/checkout`, {
        method: "POST",
        token: buyer.token,
        body: {},
      }),
      201,
    );
    const { token: cardToken } = await json<{ token: string }>(
      await req("/api/v1/payments/sandbox/tokenize", {
        method: "POST",
        body: {
          number: "4242 4242 4242 4242",
          expMonth: 12,
          expYear: 2029,
          cvc: "123",
          holderName: "João",
        },
      }),
      200,
    );
    await json(
      await req(`/api/v1/ticket-orders/${order.id}/pay`, {
        method: "POST",
        token: buyer.token,
        body: { method: "card", cardToken, installments: 1 },
      }),
      200,
    );
    await settle();

    // Check-in: moderator blocked (403), admin allowed (200)
    const buyerDetail = await json<{ event: EventDetailDto }>(
      await req(`/api/v1/events/${paidEvt.slug}`, { token: buyer.token }),
      200,
    );
    const checkInToken = buyerDetail.event.myRsvp!.checkInToken;
    expect(
      (
        await req(`/api/v1/events/${paidEvt.slug}/check-in`, {
          method: "POST",
          token: mod.token,
          body: { token: checkInToken },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req(`/api/v1/events/${paidEvt.slug}/check-in`, {
          method: "POST",
          token: admin.token,
          body: { token: checkInToken },
        })
      ).status,
    ).toBe(200);

    // Archiving blocked while paidEvt has a paid ticket!
    const blockedArchive = await req("/api/v1/communities/coletivo-vinil", {
      method: "DELETE",
      token: owner.token,
    });
    expect(blockedArchive.status).toBe(409);

    // Cancel paidEvt first (refunds buyer), then archiving succeeds and cancels remaining free upcoming event
    await json(
      await req(`/api/v1/events/${paidEvt.slug}`, {
        method: "PATCH",
        token: owner.token,
        body: { status: "cancelled" },
      }),
      200,
    );
    await settle();

    // Admin RSVPs to membersEvt so we verify cancellation notification
    await json(
      await req(`/api/v1/events/${membersEvt.slug}/rsvp`, {
        method: "POST",
        token: admin.token,
        body: { status: "going" },
      }),
      200,
    );

    const archived = await json<{ archived: boolean; cancelledEvents: number }>(
      await req("/api/v1/communities/coletivo-vinil", {
        method: "DELETE",
        token: owner.token,
      }),
      200,
    );
    expect(archived).toEqual({ archived: true, cancelledEvents: 1 });

    // Admin got notified about cancelled event
    const adminNotifs = await json<{ notifications: NotificationDto[] }>(
      await req("/api/v1/notifications", { token: admin.token }),
      200,
    );
    expect(adminNotifs.notifications.some((n) => n.type === "community_event_cancelled")).toBe(true);

    // Archived community is read-only & hidden from directory
    expect(
      (
        await req("/api/v1/communities/coletivo-vinil/posts", {
          method: "POST",
          token: owner.token,
          body: { type: "thread", title: "Depois", body: "Não pode" },
        })
      ).status,
    ).toBe(409);
  });
});
