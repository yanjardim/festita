import { describe, expect, it } from "vitest";
import {
  buildPendingChatMessage,
  isPendingChatMessage,
  layoutChatTimeline,
  toggleChatReactionLocally,
  type ChatMessageDto,
} from "../src";

const author = { id: "u1", handle: "ana", displayName: "Ana", avatarUrl: null, bio: null, homeCity: null };

const base: ChatMessageDto = {
  id: "m1",
  author,
  guestName: null,
  body: "Oi",
  createdAt: "2026-12-07T20:00:00.000Z",
  fromHost: false,
  replyTo: null,
  reactions: [{ emoji: "🎉", count: 2, reactedByMe: false }],
};

describe("chat helpers", () => {
  it("builds a pending message that quotes the reply target", () => {
    const pending = buildPendingChatMessage({ body: "Sim!", author, fromHost: true, replyTo: base });
    expect(isPendingChatMessage(pending.id)).toBe(true);
    expect(pending.replyTo).toEqual({ id: "m1", authorName: "Ana", body: "Oi", removed: false });
    expect(pending.fromHost).toBe(true);
  });

  it("toggles the viewer's reaction locally", () => {
    const added = toggleChatReactionLocally([base], "m1", "🎉");
    expect(added[0]!.reactions).toEqual([{ emoji: "🎉", count: 3, reactedByMe: true }]);
    const removed = toggleChatReactionLocally(added, "m1", "🎉");
    expect(removed[0]!.reactions).toEqual([{ emoji: "🎉", count: 2, reactedByMe: false }]);
    const fresh = toggleChatReactionLocally([{ ...base, reactions: [] }], "m1", "🔥");
    expect(fresh[0]!.reactions).toEqual([{ emoji: "🔥", count: 1, reactedByMe: true }]);
    expect(toggleChatReactionLocally(fresh, "m1", "🔥")[0]!.reactions).toEqual([]);
  });

  it("groups consecutive messages by author and splits days", () => {
    const at = (d: number, h: number, min: number) => new Date(2026, 11, d, h, min).toISOString();
    const other = { ...author, id: "u2", displayName: "Bia" };
    const rows = layoutChatTimeline([
      { ...base, id: "a", createdAt: at(6, 22, 0) },
      { ...base, id: "b", createdAt: at(7, 9, 0) },
      { ...base, id: "c", createdAt: at(7, 9, 2) },
      { ...base, id: "d", author: other, createdAt: at(7, 9, 3) },
      { ...base, id: "e", author: other, createdAt: at(7, 9, 30) },
    ]);
    expect(rows.map((r) => (r.kind === "day" ? "|" : `${r.key}${r.firstInGroup ? "<" : ""}${r.lastInGroup ? ">" : ""}`))).toEqual([
      "|",
      "a<>",
      "|",
      "b<",
      "c>",
      "d<>",
      "e<>",
    ]);
  });
});
