import * as React from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Maximize2, MessageCircle, MessageCircleOff } from "lucide-react-native";
import {
  buildPendingChatMessage,
  isPendingChatMessage,
  layoutChatTimeline,
  type ChatMessageDto,
  type EventDetailDto,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { ChatRowView } from "../chat/ChatBubbles";
import { MessageActionsSheet, NativeChatComposer } from "../chat/ChatControls";
import { useMobileSafety } from "../safety/MobileSafety";

const C = festitaColors.light;

export interface EventConversationProps {
  event: EventDetailDto;
  onRefresh: () => Promise<unknown>;
  onOpenManage: () => void;
  /** Opens the full chat, or sign-in first for signed-out visitors. */
  onOpenChat: () => void;
}

/**
 * Chat preview on the event screen: the latest few messages, a message box for signed-in
 * people, and the way into the full chat. Hidden for guests when the host turned it off;
 * hosts see a short notice instead.
 */
export function EventConversation({ event, onRefresh, onOpenManage, onOpenChat }: EventConversationProps) {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const [pending, setPending] = React.useState<ChatMessageDto[]>([]);
  const [actionsFor, setActionsFor] = React.useState<ChatMessageDto | null>(null);
  const safety = useMobileSafety({ onBlocked: () => void onRefresh() });

  React.useEffect(() => setPending([]), [event.recentMessages]);

  if (!event.discussionEnabled) {
    if (!event.canManage) return null;
    return (
      <View style={styles.offCard}>
        <MessageCircleOff size={18} color={C.graphite} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.offTitle}>{t("eventDetail.conversationOffTitle")}</Text>
          <Text style={styles.sub}>{t("eventDetail.conversationOffSub")}</Text>
        </View>
        <Pressable onPress={onOpenManage} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>{t("manage.button")}</Text>
        </Pressable>
      </View>
    );
  }

  const isHost = !!user && (event.host.id === user.id || event.cohosts.some((c) => c.id === user.id));
  const rows = layoutChatTimeline([...event.recentMessages, ...pending]);

  const send = async (body: string): Promise<boolean> => {
    if (!user) return false;
    const optimistic = buildPendingChatMessage({ body, author: user, fromHost: isHost, replyTo: null });
    setPending((p) => [...p, optimistic]);
    try {
      await mobileApi.sendChatMessage(event.slug, body);
      await onRefresh();
      return true;
    } catch (err) {
      setPending((p) => p.filter((m) => m.id !== optimistic.id));
      Alert.alert(t("eventDetail.discussionTitle"), err instanceof Error ? err.message : t("common.tryAgain"));
      return false;
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.titleRow, { flex: 1 }]}>
          <MessageCircle size={16} color={C.fiesta} />
          <Text style={styles.title}>{t("eventDetail.discussionTitle")}</Text>
          {event.commentCount > 0 && <Text style={styles.count}>{event.commentCount}</Text>}
        </View>
        <Pressable
          onPress={onOpenChat}
          hitSlop={6}
          style={({ pressed }) => [styles.openBtn, pressed && { backgroundColor: C.surfaceMuted }]}
          accessibilityRole="button"
        >
          <Maximize2 size={13} color={C.ink} />
          <Text style={styles.openText}>{t("eventDetail.openChatShort")}</Text>
        </Pressable>
      </View>

      {rows.length === 0 ? (
        <Text style={styles.sub}>{t("eventDetail.discussionEmpty")}</Text>
      ) : (
        <>
          <Text style={styles.sub}>{t("eventDetail.conversationSub")}</Text>
          <View style={styles.messages}>
            {rows.map((row) => (
              <ChatRowView
                key={row.key}
                row={row}
                viewerId={user?.id ?? null}
                readOnly
                onCard
                pending={row.kind === "message" && isPendingChatMessage(row.message.id)}
                onLongPress={
                  user && row.kind === "message" && row.message.author?.id !== user.id ? setActionsFor : undefined
                }
              />
            ))}
          </View>
        </>
      )}

      {user ? (
        <View style={styles.composer}>
          <NativeChatComposer replyTo={null} onCancelReply={() => {}} onSend={(body) => send(body)} />
        </View>
      ) : (
        <Pressable
          onPress={onOpenChat}
          style={({ pressed }) => [styles.signInBtn, pressed && { opacity: 0.9 }]}
          accessibilityRole="button"
          accessibilityHint={t("eventDetail.chatSignInSub")}
        >
          <Text style={styles.signInBtnText}>{t("eventDetail.chatSignInTitle")}</Text>
        </Pressable>
      )}

      <MessageActionsSheet
        message={actionsFor}
        canDelete={false}
        onClose={() => setActionsFor(null)}
        onReport={(m) => safety.report({ type: "event_comment", id: m.id, person: m.author })}
        onBlock={(m) => {
          if (m.author) safety.block(m.author);
        }}
      />
      {safety.element}
    </View>
  );
}

const styles = StyleSheet.create({
  // Same frame as the other event cards (who's going, bring list) so the screen reads as one system.
  card: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 10,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { fontSize: 16, fontWeight: "800", color: C.ink },
  count: { fontSize: 13, fontWeight: "700", color: C.graphite, fontVariant: ["tabular-nums"] },
  sub: { fontSize: 13, lineHeight: 18, color: C.graphite },
  openBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  openText: { fontSize: 13, fontWeight: "700", color: C.ink },
  messages: { marginTop: -6 },
  composer: { marginTop: 2 },
  signInBtn: {
    height: 44,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.fiesta,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  signInBtnText: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },
  link: { fontSize: 13, fontWeight: "700", color: C.fiesta },
  offCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: C.graphite,
  },
  offTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
});
