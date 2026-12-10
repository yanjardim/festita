import * as React from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ChevronLeft, MessageCircleOff } from "lucide-react-native";
import { isPendingChatMessage, layoutChatTimeline, type ChatMessageDto, type ChatTimelineRow } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { formatShortDate, formatTime24, normalizeLocale, useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { useMobileEventChat } from "@/lib/event-chat";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { KeyboardSheetAvoider } from "@/components/ui/keyboard";
import { ChatRowView } from "@/components/chat/ChatBubbles";
import { MessageActionsSheet, NativeChatComposer } from "@/components/chat/ChatControls";
import { useMobileSafety } from "@/components/safety/MobileSafety";

const C = festitaColors.light;

/** Full-screen event chat: newest at the bottom, message box pinned above the keyboard. */
export default function EventChatScreen() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, loading } = useMobileAuth();

  const { data, isLoading: eventLoading } = useQuery({
    queryKey: ["mobile-event", slug, ""],
    queryFn: () => mobileApi.getEvent(slug),
    enabled: Boolean(slug),
  });
  const event = data?.event;
  const chat = useMobileEventChat(event);
  const safety = useMobileSafety({ onBlocked: () => void chat.refetch() });

  const [replyTo, setReplyTo] = React.useState<ChatMessageDto | null>(null);
  const [actionsFor, setActionsFor] = React.useState<ChatMessageDto | null>(null);
  const [highlightId, setHighlightId] = React.useState<string | null>(null);
  const [awayFromEnd, setAwayFromEnd] = React.useState(false);
  const listRef = React.useRef<FlatList<ChatTimelineRow>>(null);

  // Signed-out visitors only get the preview on the event page; send them to sign in first.
  React.useEffect(() => {
    if (!loading && !user && slug) {
      router.replace({ pathname: "/(tabs)/profile", params: { chat: slug } });
    }
  }, [loading, user, slug, router]);

  React.useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(null), 1400);
    return () => clearTimeout(timer);
  }, [highlightId]);

  // Inverted list: index 0 is the newest row and sits at the bottom of the screen.
  const rows = React.useMemo(() => layoutChatTimeline(chat.messages).reverse(), [chat.messages]);

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: "/event/[slug]", params: { slug } });
  };

  const jumpToQuote = (id: string) => {
    const index = rows.findIndex((r) => r.kind === "message" && r.message.id === id);
    if (index < 0) return;
    listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
    setHighlightId(id);
  };

  return (
    <View style={styles.screen}>
      {/* Same bar the event screen collapses into: cover under a pine tint, so the chat feels like part of the event. */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        {event && (
          <View style={StyleSheet.absoluteFill}>
            <EventPosterArt coverUrl={event.coverUrl} coverPreset={event.coverPreset} height={insets.top + 64} />
            <View style={styles.headerTint} />
          </View>
        )}
        <View style={styles.headerRow}>
          <Pressable onPress={back} style={styles.backCircle} accessibilityRole="button" accessibilityLabel={t("eventDetail.backToEvent")}>
            <ChevronLeft size={22} color="#FFFFFF" />
          </Pressable>
          {event && (
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>
                {event.title}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {t("eventDetail.discussionTitle")}
                {", "}
                {t("common.atTime", { date: formatShortDate(event.startsAt, locale), time: formatTime24(event.startsAt, locale) })}
              </Text>
            </View>
          )}
        </View>
      </View>

      <KeyboardSheetAvoider>
        <View style={{ flex: 1 }}>
          {event && !event.discussionEnabled ? (
            <View style={styles.center}>
              <MessageCircleOff size={24} color={C.graphite} />
              <Text style={styles.centerTitle}>{t("eventDetail.conversationOffTitle")}</Text>
            </View>
          ) : chat.isError ? (
            <View style={styles.center}>
              <Text style={styles.centerText}>{t("eventDetail.chatLoadError")}</Text>
              <Pressable onPress={() => void chat.refetch()} style={styles.retry} accessibilityRole="button">
                <Text style={styles.retryText}>{t("common.tryAgain")}</Text>
              </Pressable>
            </View>
          ) : eventLoading || chat.isLoading || !user ? (
            <View style={styles.center}>
              <ActivityIndicator color={C.fiesta} />
            </View>
          ) : rows.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.centerText}>{t("eventDetail.discussionEmpty")}</Text>
            </View>
          ) : (
            <FlatList
              ref={listRef}
              inverted
              data={rows}
              keyExtractor={(r) => r.key}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={styles.listContent}
              onScroll={(e) => setAwayFromEnd(e.nativeEvent.contentOffset.y > 240)}
              scrollEventThrottle={64}
              onScrollToIndexFailed={({ index }) => {
                listRef.current?.scrollToOffset({ offset: index * 60, animated: true });
              }}
              renderItem={({ item }) => (
                <ChatRowView
                  row={item}
                  viewerId={user.id}
                  pending={item.kind === "message" && isPendingChatMessage(item.message.id)}
                  highlighted={item.kind === "message" && item.message.id === highlightId}
                  onLongPress={setActionsFor}
                  onReact={(m, emoji) => void chat.react(m, emoji)}
                  onJumpToQuote={jumpToQuote}
                />
              )}
            />
          )}

          {awayFromEnd && (
            <Pressable
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
              style={styles.jump}
              accessibilityRole="button"
              accessibilityLabel={t("eventDetail.jumpToLatest")}
            >
              <ArrowDown size={20} color={C.chatMineInk} />
            </Pressable>
          )}
        </View>

        {event?.discussionEnabled && user && (
          <View style={[styles.composerWrap, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <NativeChatComposer
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              onSend={async (body, quoted) => {
                setReplyTo(null);
                listRef.current?.scrollToOffset({ offset: 0, animated: true });
                const ok = await chat.send(body, quoted);
                if (!ok) setReplyTo(quoted);
                return ok;
              }}
            />
          </View>
        )}
      </KeyboardSheetAvoider>

      <MessageActionsSheet
        message={actionsFor}
        canDelete={!!actionsFor && chat.canDelete(actionsFor)}
        onClose={() => setActionsFor(null)}
        onReact={(m, emoji) => void chat.react(m, emoji)}
        onReply={setReplyTo}
        onDelete={(m) => {
          if (replyTo?.id === m.id) setReplyTo(null);
          void chat.remove(m);
        }}
        onReport={
          actionsFor && actionsFor.author?.id !== user?.id
            ? (m) => safety.report({ type: "event_chat_message", id: m.id, person: m.author })
            : undefined
        }
        onBlock={
          actionsFor?.author && actionsFor.author.id !== user?.id
            ? (m) => {
                if (m.author) safety.block(m.author);
              }
            : undefined
        }
      />
      {safety.element}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.canvas },
  header: { backgroundColor: C.stage, overflow: "hidden" },
  headerTint: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(11, 31, 30, 0.8)" },
  headerRow: { height: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(11, 31, 30, 0.68)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 16, fontWeight: "800", letterSpacing: -0.3, color: "#FFFFFF" },
  subtitle: { fontSize: 12, fontWeight: "600", color: C.stageMuted, marginTop: 2 },
  listContent: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 16 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 32 },
  centerTitle: { fontSize: 16, fontWeight: "700", color: C.ink },
  centerText: { fontSize: 15, lineHeight: 22, color: C.graphite, textAlign: "center" },
  retry: { borderWidth: 1, borderColor: C.hairline, borderRadius: festitaRadii.pill, paddingHorizontal: 16, paddingVertical: 9 },
  retryText: { fontSize: 14, fontWeight: "700", color: C.ink },
  jump: {
    position: "absolute",
    right: 16,
    bottom: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.chatMine,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  composerWrap: {
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: C.canvas,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
  },
});
