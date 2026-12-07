import type { ChatMessageDto, ChatReaction, UserSummary } from "./schemas";

/** Optimistic messages carry this id prefix until the server confirms them. */
export const PENDING_CHAT_ID_PREFIX = "pending-";

export function isPendingChatMessage(id: string): boolean {
  return id.startsWith(PENDING_CHAT_ID_PREFIX);
}

/** A local stand-in for a message that is still being sent. */
export function buildPendingChatMessage(input: {
  body: string;
  author: UserSummary;
  fromHost: boolean;
  replyTo: ChatMessageDto | null;
  now?: Date;
}): ChatMessageDto {
  const now = input.now ?? new Date();
  return {
    id: `${PENDING_CHAT_ID_PREFIX}${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    author: input.author,
    guestName: null,
    body: input.body,
    createdAt: now.toISOString(),
    fromHost: input.fromHost,
    replyTo: input.replyTo
      ? {
          id: input.replyTo.id,
          authorName: input.replyTo.author?.displayName ?? input.replyTo.guestName ?? "",
          body: input.replyTo.body,
          removed: false,
        }
      : null,
    reactions: [],
  };
}

/** Flips the viewer's reaction on one message, keeping reaction order stable. */
export function toggleChatReactionLocally(
  messages: ChatMessageDto[],
  messageId: string,
  emoji: ChatReaction,
): ChatMessageDto[] {
  return messages.map((m) => {
    if (m.id !== messageId) return m;
    const existing = m.reactions.find((r) => r.emoji === emoji);
    if (!existing) {
      return { ...m, reactions: [...m.reactions, { emoji, count: 1, reactedByMe: true }] };
    }
    const reactions = m.reactions
      .map((r) =>
        r.emoji !== emoji
          ? r
          : { ...r, count: r.count + (r.reactedByMe ? -1 : 1), reactedByMe: !r.reactedByMe },
      )
      .filter((r) => r.count > 0);
    return { ...m, reactions };
  });
}

/** Consecutive messages from one person within this window share a bubble group. */
export const CHAT_GROUP_WINDOW_MS = 5 * 60_000;

export type ChatTimelineRow =
  | { kind: "day"; key: string; date: string }
  | { kind: "message"; key: string; message: ChatMessageDto; firstInGroup: boolean; lastInGroup: boolean };

function localDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function chatAuthorKey(m: ChatMessageDto): string {
  return m.author?.id ?? `guest:${m.guestName ?? ""}`;
}

/**
 * Lays a chronological timeline out as rows: a day separator before each new local day, and
 * group edges so consecutive messages from one person read as one block.
 */
export function layoutChatTimeline(messages: ChatMessageDto[]): ChatTimelineRow[] {
  const rows: ChatTimelineRow[] = [];
  const joins = (a: ChatMessageDto | undefined, b: ChatMessageDto | undefined) =>
    !!a &&
    !!b &&
    localDayKey(a.createdAt) === localDayKey(b.createdAt) &&
    chatAuthorKey(a) === chatAuthorKey(b) &&
    Date.parse(b.createdAt) - Date.parse(a.createdAt) < CHAT_GROUP_WINDOW_MS;

  messages.forEach((m, i) => {
    const prev = messages[i - 1];
    if (!prev || localDayKey(prev.createdAt) !== localDayKey(m.createdAt)) {
      rows.push({ kind: "day", key: `day-${localDayKey(m.createdAt)}`, date: m.createdAt });
    }
    rows.push({
      kind: "message",
      key: m.id,
      message: m,
      firstInGroup: !joins(prev, m),
      lastInGroup: !joins(m, messages[i + 1]),
    });
  });
  return rows;
}
