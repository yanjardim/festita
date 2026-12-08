import type { Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { and, desc, inArray, isNull } from "drizzle-orm";
import {
  banCommunityMemberSchema,
  communityDirectoryQuerySchema,
  createCommunityInviteLinkSchema,
  createCommunityPostSchema,
  createCommunityReplySchema,
  createCommunitySchema,
  reportCommunityPostSchema,
  resolveCommunityReportSchema,
  respondCommunityInviteSchema,
  respondJoinRequestSchema,
  sendCommunityDirectInviteSchema,
  startPayoutOnboardingSchema,
  toggleCommunityReactionSchema,
  transferOwnershipSchema,
  updateCommunityMembershipPrefsSchema,
  updateCommunityPostModerationSchema,
  updateCommunitySchema,
  updateMemberRoleSchema,
  voteCommunityPollSchema,
  type CommunityRole,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import { communities } from "../db/schema.js";
import { notifyIndexNow } from "../lib/indexnow.js";
import type { EventRealtimeHub } from "../lib/sse.js";
import { paymentErrorResponse } from "../payments/routes.js";
import { toPayoutAccountDto, type PaymentsService } from "../payments/service.js";
import type { TicketingService } from "../services/ticketing.js";
import {
  CommunityError,
  archiveCommunity,
  banCommunityMember,
  createCommunity,
  createCommunityInviteLink,
  createCommunityPost,
  createCommunityReply,
  deleteCommunityPost,
  deleteCommunityReply,
  getCommunityDetailBySlug,
  getCommunityMembership,
  getCommunityPostDetail,
  joinCommunity,
  leaveCommunity,
  listCommunitiesDirectory,
  listCommunityInviteLinks,
  listCommunityMembersData,
  listCommunityPosts,
  listCommunityReports,
  listMyCommunities,
  markCommunitySeen,
  moderateCommunityPost,
  previewCommunityInviteLink,
  redeemCommunityInviteLink,
  removeCommunityMember,
  reportCommunityPost,
  resolveCommunityBySlug,
  resolveCommunityReport,
  respondToCommunityDirectInvite,
  respondToJoinRequest,
  revokeCommunityInviteLink,
  sendCommunityDirectInvites,
  toggleCommunityPostReaction,
  transferCommunityOwnership,
  unbanCommunityMember,
  updateCommunity,
  updateMemberRole,
  updateMembershipPreferences,
  voteCommunityPoll,
} from "../services/communities.js";
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/notifications.js";

interface SessionInfo {
  userId: string;
  email: string;
  handle: string;
}

export interface CommunityRouteDeps {
  db: AppDb;
  sseHub: EventRealtimeHub;
  payments: PaymentsService;
  ticketing: TicketingService;
  publicWebUrl: string;
  resolveSession: (c: Context) => Promise<SessionInfo | null>;
  requireSession: (c: Context) => Promise<SessionInfo | null>;
  isAllowedReturnUrl: (url: string) => boolean;
  /**
   * Records a server-owned analytics event. Pass the request of the person it is about, or
   * null when someone else's request caused it (a moderator approving a join request).
   */
  recordAnalytics?: (c: Context | null, name: "community_created" | "community_joined") => Promise<void>;
}

function communityErrorResponse(c: Context, err: unknown) {
  if (err instanceof CommunityError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  console.error("[communities] unexpected error", err);
  return c.json({ error: "Something went wrong. Try again.", code: "internal_error" }, 500);
}

export function registerCommunityRoutes(app: Hono, deps: CommunityRouteDeps) {
  const { db, sseHub, payments, ticketing, publicWebUrl, resolveSession, requireSession, isAllowedReturnUrl } =
    deps;
  const record = (c: Context | null, name: "community_created" | "community_joined") =>
    deps.recordAnalytics?.(c, name) ?? Promise.resolve();

  const communityPublicUrl = (slug: string) => `${publicWebUrl.replace(/\/+$/, "")}/c/${slug}`;

  // --- SEO sitemap feed for communities (public + approval, non-archived) ---
  app.get("/api/v1/sitemap/communities", async (c) => {
    const rows = await db
      .select({
        slug: communities.slug,
        updatedAt: communities.updatedAt,
        category: communities.category,
        homeCity: communities.homeCity,
      })
      .from(communities)
      .where(and(isNull(communities.archivedAt), inArray(communities.visibility, ["public", "approval"])))
      .orderBy(desc(communities.updatedAt))
      .limit(5000);
    c.header("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    return c.json({
      communities: rows.map((r) => ({
        slug: r.slug,
        updatedAt: r.updatedAt.toISOString(),
        category: r.category,
        homeCity: r.homeCity,
      })),
    });
  });

  // --- Directory & My Communities ---
  app.get("/api/v1/communities", async (c) => {
    const session = await resolveSession(c);
    const parsed = communityDirectoryQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: "Invalid community search parameters." }, 400);
    }
    const result = await listCommunitiesDirectory(db, parsed.data, session?.userId ?? null);
    c.header("Cache-Control", session ? "private, no-cache" : "public, max-age=15, stale-while-revalidate=60");
    return c.json(result);
  });

  app.get("/api/v1/communities/me", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to view your communities." }, 401);
    c.header("Cache-Control", "private, no-cache");
    return c.json(await listMyCommunities(db, session.userId));
  });

  app.post("/api/v1/communities", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to create a community." }, 401);
    const parsed = createCommunitySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Check your community details." }, 400);
    }
    try {
      const community = await createCommunity(db, session.userId, parsed.data);
      await record(c, "community_created");
      if (community.visibility === "public" || community.visibility === "approval") {
        void notifyIndexNow([communityPublicUrl(community.slug)], publicWebUrl);
      }
      return c.json({ community }, 201);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  // --- Invite Links & Direct Invites (mounted before /:slug) ---
  app.get("/api/v1/communities/invites/link/:token", async (c) => {
    const result = await previewCommunityInviteLink(db, c.req.param("token"));
    return c.json(result);
  });

  app.post("/api/v1/communities/invites/link/:token/redeem", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to accept this invite." }, 401);
    try {
      const community = await redeemCommunityInviteLink(db, c.req.param("token"), session.userId, sseHub, () =>
        record(c, "community_joined"),
      );
      return c.json({ community });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/invites/:inviteId/respond", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to respond to this invite." }, 401);
    const parsed = respondCommunityInviteSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Choose accept or decline." }, 400);
    try {
      const res = await respondToCommunityDirectInvite(
        db,
        c.req.param("inviteId"),
        session.userId,
        parsed.data.action,
        sseHub,
        () => record(c, "community_joined"),
      );
      return c.json(res);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  // --- Single Community ---
  app.get("/api/v1/communities/:slug", async (c) => {
    const session = await resolveSession(c);
    const detail = await getCommunityDetailBySlug(db, c.req.param("slug"), session?.userId ?? null);
    if (!detail) return c.json({ error: "Community not found." }, 404);
    c.header(
      "Cache-Control",
      session || detail.visibility === "invite_only"
        ? "private, no-cache"
        : "public, max-age=15, stale-while-revalidate=60",
    );
    return c.json({ community: detail });
  });

  app.patch("/api/v1/communities/:slug", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to edit this community." }, 401);
    const parsed = updateCommunitySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid community update." }, 400);
    }
    try {
      const community = await updateCommunity(db, c.req.param("slug"), session.userId, parsed.data, sseHub);
      if (community.visibility === "public" || community.visibility === "approval") {
        void notifyIndexNow([communityPublicUrl(community.slug)], publicWebUrl);
      }
      return c.json({ community });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.delete("/api/v1/communities/:slug", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to archive this community." }, 401);
    try {
      const result = await archiveCommunity(db, c.req.param("slug"), session.userId, ticketing, sseHub);
      return c.json(result);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  // --- Community SSE Stream ---
  app.get("/api/v1/communities/:slug/stream", async (c) => {
    const session = await resolveSession(c);
    const resolved = await resolveCommunityBySlug(db, c.req.param("slug"));
    if (!resolved) return c.json({ error: "Community not found." }, 404);
    const { community } = resolved;
    if (community.visibility !== "public") {
      const membership = await getCommunityMembership(db, community.id, session?.userId ?? null);
      if (!membership) return c.json({ error: "Members only." }, 403);
    }

    const canonicalSlug = community.slug;
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: "connected", data: JSON.stringify({ slug: canonicalSlug }) });
      const unsubscribe = sseHub.subscribeCommunity(canonicalSlug, (packet) => {
        void stream.writeSSE({ event: "update", data: JSON.stringify(packet) });
      });
      const heartbeat = setInterval(() => {
        void stream.writeSSE({ event: "ping", data: "ok" });
      }, 25000);
      stream.onAbort(() => {
        clearInterval(heartbeat);
        unsubscribe();
      });
      await new Promise<void>(() => {
        // Keep stream open until client disconnects
      });
    });
  });

  // --- Membership Actions ---
  app.post("/api/v1/communities/:slug/seen", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    await markCommunitySeen(db, c.req.param("slug"), session.userId);
    return c.json({ ok: true });
  });

  app.post("/api/v1/communities/:slug/join", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to join this community." }, 401);
    try {
      const result = await joinCommunity(db, c.req.param("slug"), session.userId, sseHub, () =>
        record(c, "community_joined"),
      );
      return c.json(result);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/leave", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      await leaveCommunity(db, c.req.param("slug"), session.userId, sseHub);
      return c.body(null, 204);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.patch("/api/v1/communities/:slug/preferences", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = updateCommunityMembershipPrefsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid preferences." }, 400);
    try {
      return c.json(await updateMembershipPreferences(db, c.req.param("slug"), session.userId, parsed.data.muted));
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/transfer-ownership", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = transferOwnershipSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Pick a member to transfer ownership to." }, 400);
    try {
      const community = await transferCommunityOwnership(
        db,
        c.req.param("slug"),
        parsed.data.targetUserId,
        session.userId,
        sseHub,
      );
      return c.json({ community });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  // --- Feed, Posts, Polls, Replies, Reactions, Reports ---
  app.get("/api/v1/communities/:slug/posts", async (c) => {
    const session = await resolveSession(c);
    const limit = Number(c.req.query("limit") ?? 40) || 40;
    try {
      const posts = await listCommunityPosts(db, c.req.param("slug"), session?.userId ?? null, limit);
      c.header("Cache-Control", "private, no-cache");
      return c.json({ posts });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/posts", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to post." }, 401);
    const parsed = createCommunityPostSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Check your post." }, 400);
    }
    try {
      const post = await createCommunityPost(db, c.req.param("slug"), session.userId, parsed.data, sseHub);
      return c.json({ post }, 201);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.get("/api/v1/communities/:slug/posts/:postId", async (c) => {
    const session = await resolveSession(c);
    try {
      const detail = await getCommunityPostDetail(
        db,
        c.req.param("slug"),
        c.req.param("postId"),
        session?.userId ?? null,
      );
      c.header("Cache-Control", "private, no-cache");
      return c.json(detail);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.patch("/api/v1/communities/:slug/posts/:postId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = updateCommunityPostModerationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid post update." }, 400);
    try {
      const post = await moderateCommunityPost(
        db,
        c.req.param("slug"),
        c.req.param("postId"),
        session.userId,
        parsed.data,
        sseHub,
      );
      return c.json({ post });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.delete("/api/v1/communities/:slug/posts/:postId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      await deleteCommunityPost(db, c.req.param("slug"), c.req.param("postId"), session.userId, sseHub);
      return c.body(null, 204);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/posts/:postId/replies", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to reply." }, 401);
    const parsed = createCommunityReplySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Write a reply." }, 400);
    }
    try {
      const reply = await createCommunityReply(
        db,
        c.req.param("slug"),
        c.req.param("postId"),
        session.userId,
        parsed.data,
        sseHub,
      );
      return c.json({ reply }, 201);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.delete("/api/v1/communities/:slug/posts/:postId/replies/:replyId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      await deleteCommunityReply(
        db,
        c.req.param("slug"),
        c.req.param("postId"),
        c.req.param("replyId"),
        session.userId,
        sseHub,
      );
      return c.body(null, 204);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/posts/:postId/reactions", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to react." }, 401);
    const parsed = toggleCommunityReactionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Pick a valid reaction." }, 400);
    try {
      const reactions = await toggleCommunityPostReaction(
        db,
        c.req.param("slug"),
        c.req.param("postId"),
        session.userId,
        parsed.data.emoji,
        sseHub,
      );
      return c.json({ reactions });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/posts/:postId/vote", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to vote." }, 401);
    const parsed = voteCommunityPollSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Select an option." }, 400);
    try {
      const post = await voteCommunityPoll(
        db,
        c.req.param("slug"),
        c.req.param("postId"),
        parsed.data.optionId,
        session.userId,
        sseHub,
      );
      return c.json({ post });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/posts/:postId/report", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to report posts." }, 401);
    const parsed = reportCommunityPostSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Describe the reason." }, 400);
    }
    try {
      const res = await reportCommunityPost(
        db,
        c.req.param("slug"),
        c.req.param("postId"),
        session.userId,
        parsed.data,
      );
      return c.json(res, 201);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  // --- Members, Roles, Requests, Bans, Invite Links, Direct Invites, Reports ---
  app.get("/api/v1/communities/:slug/members", async (c) => {
    const session = await resolveSession(c);
    try {
      const data = await listCommunityMembersData(db, c.req.param("slug"), session?.userId ?? null);
      c.header("Cache-Control", "private, no-cache");
      return c.json(data);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.patch("/api/v1/communities/:slug/members/:userId/role", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = updateMemberRoleSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Invalid role." }, 400);
    try {
      await updateMemberRole(
        db,
        c.req.param("slug"),
        c.req.param("userId"),
        parsed.data.role,
        session.userId,
        sseHub,
      );
      return c.json({ ok: true });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.delete("/api/v1/communities/:slug/members/:userId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      await removeCommunityMember(db, c.req.param("slug"), c.req.param("userId"), session.userId, sseHub);
      return c.body(null, 204);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/bans/:userId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = banCommunityMemberSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid ban reason." }, 400);
    try {
      await banCommunityMember(
        db,
        c.req.param("slug"),
        c.req.param("userId"),
        parsed.data.reason,
        session.userId,
        sseHub,
      );
      return c.json({ ok: true });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.delete("/api/v1/communities/:slug/bans/:userId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      await unbanCommunityMember(db, c.req.param("slug"), c.req.param("userId"), session.userId, sseHub);
      return c.body(null, 204);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/requests/:requestId/respond", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = respondJoinRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Choose approve or decline." }, 400);
    try {
      await respondToJoinRequest(
        db,
        c.req.param("slug"),
        c.req.param("requestId"),
        session.userId,
        parsed.data.action,
        sseHub,
        () => record(null, "community_joined"),
      );
      return c.json({ ok: true });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.get("/api/v1/communities/:slug/invite-links", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      return c.json({ links: await listCommunityInviteLinks(db, c.req.param("slug"), session.userId) });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/invite-links", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = createCommunityInviteLinkSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid invite link settings." }, 400);
    try {
      const link = await createCommunityInviteLink(db, c.req.param("slug"), session.userId, parsed.data);
      return c.json({ link }, 201);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.delete("/api/v1/communities/:slug/invite-links/:linkId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      await revokeCommunityInviteLink(db, c.req.param("slug"), c.req.param("linkId"), session.userId);
      return c.body(null, 204);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.post("/api/v1/communities/:slug/invites", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = sendCommunityDirectInviteSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Specify who to invite." }, 400);
    try {
      return c.json(await sendCommunityDirectInvites(db, c.req.param("slug"), session.userId, parsed.data), 201);
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.get("/api/v1/communities/:slug/reports", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    try {
      return c.json({ reports: await listCommunityReports(db, c.req.param("slug"), session.userId) });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  app.patch("/api/v1/communities/:slug/reports/:reportId", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const parsed = resolveCommunityReportSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Choose resolved or dismissed." }, 400);
    try {
      await resolveCommunityReport(
        db,
        c.req.param("slug"),
        c.req.param("reportId"),
        session.userId,
        parsed.data.status,
      );
      return c.json({ ok: true });
    } catch (err) {
      return communityErrorResponse(c, err);
    }
  });

  // --- Community Payout Account (Owner connects/changes, Admin can inspect status) ---
  app.get("/api/v1/communities/:slug/payouts/account", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to view community payouts." }, 401);
    const resolved = await resolveCommunityBySlug(db, c.req.param("slug"));
    if (!resolved) return c.json({ error: "Community not found." }, 404);
    const membership = await getCommunityMembership(db, resolved.community.id, session.userId);
    const role = membership?.role as CommunityRole | undefined;
    if (role !== "owner" && role !== "admin") {
      return c.json({ error: "Only owners and admins can view community payout status." }, 403);
    }
    let account = await payments.getCommunityPayoutAccount(resolved.community.id);
    if (account && !account.chargesEnabled) account = await payments.refreshPayoutAccount(account);
    return c.json({ account: account ? toPayoutAccountDto(account) : null });
  });

  app.post("/api/v1/communities/:slug/payouts/onboarding", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to set up community payouts." }, 401);
    const resolved = await resolveCommunityBySlug(db, c.req.param("slug"));
    if (!resolved) return c.json({ error: "Community not found." }, 404);
    const membership = await getCommunityMembership(db, resolved.community.id, session.userId);
    if (membership?.role !== "owner") {
      return c.json({ error: "Only the community owner can connect or change the payout account." }, 403);
    }
    const parsed = startPayoutOnboardingSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Invalid return address." }, 400);
    const returnUrl = parsed.data.returnUrl ?? publicWebUrl;
    if (!isAllowedReturnUrl(returnUrl)) return c.json({ error: "Invalid return address." }, 400);
    try {
      const account = await payments.startCommunityPayoutOnboarding(
        resolved.community.id,
        session.userId,
        resolved.community.name,
        returnUrl,
      );
      return c.json({ account });
    } catch (err) {
      return paymentErrorResponse(c, err);
    }
  });

  // --- Notifications Inbox ---
  app.get("/api/v1/notifications", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in to view notifications." }, 401);
    const limit = Number(c.req.query("limit") ?? 40) || 40;
    c.header("Cache-Control", "private, no-cache");
    return c.json(await listUserNotifications(db, session.userId, limit));
  });

  app.post("/api/v1/notifications/:id/read", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const unreadCount = await markNotificationRead(db, session.userId, c.req.param("id"));
    return c.json({ unreadCount });
  });

  app.post("/api/v1/notifications/read-all", async (c) => {
    const session = await requireSession(c);
    if (!session) return c.json({ error: "Sign in first." }, 401);
    const unreadCount = await markAllNotificationsRead(db, session.userId);
    return c.json({ unreadCount });
  });
}
