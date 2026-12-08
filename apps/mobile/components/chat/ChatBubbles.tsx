import * as React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ChatMessageDto, ChatReaction, ChatTimelineRow } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { chatRelativeDay, formatShortDate, formatTime24, normalizeLocale, useTranslation } from "@festita/i18n";
import { UserAvatar } from "../ui/UserAvatar";

const C = festitaColors.light;
const AVATAR = 30;

export function chatAuthorName(m: Pick<ChatMessageDto, "author" | "guestName">, fallback: string) {
  return m.author?.displayName ?? m.guestName ?? fallback;
}

/** One row of the chat timeline: a day separator or a message bubble. */
export function ChatRowView({
  row,
  viewerId,
  pending,
  highlighted,
  readOnly,
  onCard,
  onLongPress,
  onReact,
  onJumpToQuote,
}: {
  row: ChatTimelineRow;
  /** Sitting on a white card (event screen preview) rather than the paper canvas. */
  onCard?: boolean;
  viewerId: string | null;
  pending?: boolean;
  highlighted?: boolean;
  readOnly?: boolean;
  onLongPress?: (m: ChatMessageDto) => void;
  onReact?: (m: ChatMessageDto, emoji: ChatReaction) => void;
  onJumpToQuote?: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);

  if (row.kind === "day") {
    const rel = chatRelativeDay(row.date);
    const label =
      rel === "today" ? t("eventDetail.today") : rel === "yesterday" ? t("eventDetail.yesterday") : formatShortDate(row.date, locale);
    return (
      <View style={styles.dayRow}>
        <Text style={styles.dayText}>{label}</Text>
      </View>
    );
  }

  const m = row.message;
  const mine = !!viewerId && m.author?.id === viewerId;
  const name = chatAuthorName(m, t("common.guest"));
  const interactive = !readOnly && !pending;
  // Read-only previews still long-press into the report/block sheet when a handler is given.
  const longPressable = !pending && !!onLongPress;
  const corner = 5;

  return (
    <View
      style={[
        styles.row,
        mine ? styles.rowMine : styles.rowOther,
        { marginTop: row.firstInGroup ? 12 : 3 },
      ]}
    >
      {!mine && (
        <View style={{ width: AVATAR }}>
          {row.lastInGroup && (
            <UserAvatar name={name} avatarUrl={m.author?.avatarUrl} size={AVATAR} tone={m.fromHost ? "marigold" : "neutral"} />
          )}
        </View>
      )}

      <View style={[styles.column, mine ? { alignItems: "flex-end" } : { alignItems: "flex-start" }]}>
        {!mine && row.firstInGroup && (
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {m.fromHost && (
              <View style={styles.hostTag}>
                <Text style={styles.hostTagText}>{t("eventDetail.hostTag")}</Text>
              </View>
            )}
          </View>
        )}

        <Pressable
          disabled={!longPressable}
          onLongPress={() => onLongPress?.(m)}
          delayLongPress={280}
          accessibilityRole={longPressable ? "button" : undefined}
          accessibilityLabel={`${name}: ${m.body}`}
          accessibilityHint={interactive ? t("eventDetail.react") : longPressable ? t("safety.moreActions") : undefined}
          style={({ pressed }) => [
            styles.bubble,
            mine ? styles.bubbleMine : m.fromHost ? styles.bubbleHost : onCard ? styles.bubbleOnCard : styles.bubbleOther,
            mine
              ? { borderTopRightRadius: row.firstInGroup ? 20 : corner, borderBottomRightRadius: row.lastInGroup ? 20 : corner }
              : { borderTopLeftRadius: row.firstInGroup ? 20 : corner, borderBottomLeftRadius: row.lastInGroup ? 20 : corner },
            pending && { opacity: 0.6 },
            pressed && longPressable && { opacity: 0.85 },
            highlighted && styles.highlight,
          ]}
        >
          {m.replyTo && (
            <Pressable
              disabled={m.replyTo.removed || !onJumpToQuote}
              onPress={() => onJumpToQuote?.(m.replyTo!.id)}
              style={[styles.quote, mine ? styles.quoteMine : styles.quoteOther]}
            >
              {m.replyTo.removed ? (
                <Text style={[styles.quoteRemoved, mine && { color: C.chatMineMuted }]}>{t("eventDetail.messageRemoved")}</Text>
              ) : (
                <>
                  <Text style={[styles.quoteName, { color: mine ? C.marigold : C.fiestaDeep }]} numberOfLines={1}>
                    {m.replyTo.authorName}
                  </Text>
                  <Text style={[styles.quoteBody, { color: mine ? "rgba(248,246,241,0.82)" : C.graphite }]} numberOfLines={2}>
                    {m.replyTo.body}
                  </Text>
                </>
              )}
            </Pressable>
          )}
          {/* Short messages keep the time on the same line; long ones push it to the bottom right. */}
          <View style={styles.bodyRow}>
            <Text style={[styles.body, { color: mine ? C.chatMineInk : C.ink }]}>{m.body}</Text>
            <Text style={[styles.time, { color: mine ? C.chatMineMuted : C.graphite }]}>{formatTime24(m.createdAt, locale)}</Text>
          </View>
        </Pressable>

        {m.reactions.length > 0 && (
          <View style={[styles.reactions, mine ? { justifyContent: "flex-end" } : null]}>
            {m.reactions.map((r) => (
              <Pressable
                key={r.emoji}
                disabled={!interactive}
                onPress={() => onReact?.(m, r.emoji)}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityState={{ selected: r.reactedByMe }}
                accessibilityLabel={`${r.emoji} ${r.count}`}
                style={[styles.reaction, r.reactedByMe && styles.reactionMine]}
              >
                <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                {r.count > 1 && (
                  <Text style={[styles.reactionCount, r.reactedByMe && { color: C.fiestaDeep }]}>{r.count}</Text>
                )}
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {mine && (
        <View style={{ width: AVATAR }}>
          {row.lastInGroup && (
            <UserAvatar name={name} avatarUrl={m.author?.avatarUrl} size={AVATAR} tone={m.fromHost ? "marigold" : "neutral"} />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dayRow: { alignItems: "center", paddingVertical: 10 },
  dayText: {
    fontSize: 12,
    fontWeight: "600",
    color: C.graphite,
    backgroundColor: C.surfaceMuted,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
    overflow: "hidden",
  },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  rowMine: { justifyContent: "flex-end", paddingLeft: 40 },
  rowOther: { paddingRight: 40 },
  column: { flexShrink: 1, maxWidth: "100%" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4, paddingHorizontal: 4 },
  name: { fontSize: 13, fontWeight: "700", color: C.ink, flexShrink: 1 },
  hostTag: { backgroundColor: C.marigoldTint, borderRadius: festitaRadii.pill, paddingHorizontal: 7, paddingVertical: 1 },
  hostTagText: { fontSize: 11, fontWeight: "700", color: C.marigoldInk },
  bubble: { borderRadius: 20, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 8, maxWidth: "100%" },
  bubbleMine: { backgroundColor: C.chatMine },
  bubbleOther: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.hairline },
  bubbleOnCard: { backgroundColor: C.surfaceMuted },
  bubbleHost: { backgroundColor: C.marigoldTint, borderWidth: 1, borderColor: "rgba(255,184,0,0.45)" },
  highlight: { borderWidth: 2, borderColor: C.marigold },
  quote: { borderLeftWidth: 3, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 6, minWidth: 150 },
  quoteMine: { borderLeftColor: C.marigold, backgroundColor: "rgba(255,255,255,0.10)" },
  quoteOther: { borderLeftColor: C.fiesta, backgroundColor: "rgba(11,31,30,0.05)" },
  quoteName: { fontSize: 12, fontWeight: "700" },
  quoteBody: { fontSize: 13, lineHeight: 18 },
  quoteRemoved: { fontSize: 13, fontStyle: "italic", color: C.graphite },
  bodyRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "flex-end", columnGap: 8 },
  body: { fontSize: 16, lineHeight: 22, flexShrink: 1 },
  time: { fontSize: 11, lineHeight: 16, fontWeight: "500", marginBottom: 1, fontVariant: ["tabular-nums"] },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: -6, paddingHorizontal: 8 },
  reaction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    height: 26,
    paddingHorizontal: 7,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  reactionMine: { borderColor: "rgba(242,46,91,0.5)", backgroundColor: C.fiestaTint },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { fontSize: 12, fontWeight: "700", color: C.ink, fontVariant: ["tabular-nums"] },
});
