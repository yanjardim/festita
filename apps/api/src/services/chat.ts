import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  CHAT_REACTIONS,
  type ChatMessageDto,
  type ChatQuoteDto,
  type ChatReaction,
  type ChatReactionDto,
  type UserSummary,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  communityMembers,
  eventCohosts,
  eventCommentReactions,
  eventComments,
  events,
  users,
} from "../db/schema.js";
import { toUserSummary } from "./events.js";
import { notBlockedByViewer } from "./safety.js";

type EventRow = typeof events.$inferSelect;

/** The full timeline is capped so a runaway chat can't balloon a single response. */
export const CHAT_TIMELINE_LIMIT = 500;
const QUOTE_EXCERPT = 140;

function authorName(author: UserSummary | null, guestName: string | null): string {
  return author?.displayName ?? guestName ?? "Guest";
}

/**
 * The event chat as a messenger timeline, oldest first. Removed messages are left out, but a reply
 * that quoted one keeps a `removed` quote. `limit` returns only the newest N messages.
 */
export async function listChatMessages(
  db: AppDb,
  evt: EventRow,
  viewerUserId: string | null,
  limit = CHAT_TIMELINE_LIMIT,
): Promise<{ messages: ChatMessageDto[]; count: number }> {
  if (!evt.discussionEnabled) return { messages: [], count: 0 };

  // People the viewer blocked are left out, so their quotes read as removed too.
  const hiddenAuthors = notBlockedByViewer(viewerUserId, eventComments.authorId);
  const live = and(eq(eventComments.eventId, evt.id), isNull(eventComments.deletedAt), hiddenAuthors);
  const [countRow] = await db.select({ n: sql<number>`count(*)::int` }).from(eventComments).where(live);
  const count = Number(countRow?.n ?? 0);
  if (count === 0) return { messages: [], count };

  const rows = (
    await db.select().from(eventComments).where(live).orderBy(desc(eventComments.createdAt)).limit(limit)
  ).reverse();

  // Quoted messages may be older than the window or removed, so they're loaded separately.
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missingQuoteIds = [...new Set(rows.map((r) => r.parentId).filter((id): id is string => !!id && !byId.has(id)))];
  const quotedRows =
    missingQuoteIds.length > 0
      ? await db.select().from(eventComments).where(and(inArray(eventComments.id, missingQuoteIds), hiddenAuthors))
      : [];
  for (const q of quotedRows) byId.set(q.id, q);

  const messageIds = rows.map((r) => r.id);
  const [cohostRows, communityStaffRows, reactionRows] = await Promise.all([
    db.select({ userId: eventCohosts.userId }).from(eventCohosts).where(eq(eventCohosts.eventId, evt.id)),
    evt.communityId
      ? db
          .select({ userId: communityMembers.userId, role: communityMembers.role })
          .from(communityMembers)
          .where(eq(communityMembers.communityId, evt.communityId))
      : Promise.resolve([]),
    db
      .select()
      .from(eventCommentReactions)
      .where(inArray(eventCommentReactions.commentId, messageIds))
      .orderBy(asc(eventCommentReactions.createdAt)),
  ]);
  const hostIds = evt.communityId
    ? new Set(
        communityStaffRows
          .filter((r) => r.role === "owner" || r.role === "admin")
          .map((r) => r.userId),
      )
    : new Set([evt.hostId, ...cohostRows.map((c) => c.userId)]);

  const authorIds = [...new Set([...byId.values()].map((r) => r.authorId).filter((id): id is string => !!id))];
  const userRows = authorIds.length > 0 ? await db.select().from(users).where(inArray(users.id, authorIds)) : [];
  const userMap = new Map(userRows.map((u) => [u.id, toUserSummary(u)]));
  const authorOf = (id: string | null) => (id ? (userMap.get(id) ?? null) : null);

  const reactionsByMessage = new Map<string, Map<ChatReaction, ChatReactionDto>>();
  for (const r of reactionRows) {
    const emoji = r.emoji as ChatReaction;
    if (!CHAT_REACTIONS.includes(emoji)) continue;
    const forMessage = reactionsByMessage.get(r.commentId) ?? new Map<ChatReaction, ChatReactionDto>();
    const entry = forMessage.get(emoji) ?? { emoji, count: 0, reactedByMe: false };
    entry.count += 1;
    if (viewerUserId && r.userId === viewerUserId) entry.reactedByMe = true;
    forMessage.set(emoji, entry);
    reactionsByMessage.set(r.commentId, forMessage);
  }

  const quoteOf = (parentId: string | null): ChatQuoteDto | null => {
    if (!parentId) return null;
    const q = byId.get(parentId);
    if (!q || q.deletedAt) {
      return { id: parentId, authorName: q ? authorName(authorOf(q.authorId), q.guestName) : "", body: null, removed: true };
    }
    const body = q.body.length > QUOTE_EXCERPT ? `${q.body.slice(0, QUOTE_EXCERPT).trimEnd()}…` : q.body;
    return { id: q.id, authorName: authorName(authorOf(q.authorId), q.guestName), body, removed: false };
  };

  const messages = rows.map((r) => ({
    id: r.id,
    author: authorOf(r.authorId),
    guestName: r.guestName,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    fromHost: !!r.authorId && hostIds.has(r.authorId),
    replyTo: quoteOf(r.parentId),
    reactions: [...(reactionsByMessage.get(r.id)?.values() ?? [])],
  }));

  return { messages, count };
}

/** Reactions on one message, for the toggle response. */
export async function listMessageReactions(
  db: AppDb,
  messageId: string,
  viewerUserId: string,
): Promise<ChatReactionDto[]> {
  const rows = await db
    .select()
    .from(eventCommentReactions)
    .where(eq(eventCommentReactions.commentId, messageId))
    .orderBy(asc(eventCommentReactions.createdAt));
  const map = new Map<ChatReaction, ChatReactionDto>();
  for (const r of rows) {
    const emoji = r.emoji as ChatReaction;
    const entry = map.get(emoji) ?? { emoji, count: 0, reactedByMe: false };
    entry.count += 1;
    if (r.userId === viewerUserId) entry.reactedByMe = true;
    map.set(emoji, entry);
  }
  return [...map.values()];
}
