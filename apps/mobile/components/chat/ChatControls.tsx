import * as React from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ArrowUp, CornerUpLeft, Flag, Trash2, UserX, X } from "lucide-react-native";
import { CHAT_REACTIONS, type ChatMessageDto, type ChatReaction } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { chatAuthorName } from "./ChatBubbles";

const C = festitaColors.light;

/** Long-press menu for a message: the reaction tray, then reply and delete. */
export function MessageActionsSheet({
  message,
  canDelete,
  onClose,
  onReact,
  onReply,
  onDelete,
  onReport,
  onBlock,
}: {
  message: ChatMessageDto | null;
  canDelete: boolean;
  onClose: () => void;
  /** Left out in read-only previews: only the safety actions are offered. */
  onReact?: (m: ChatMessageDto, emoji: ChatReaction) => void;
  onReply?: (m: ChatMessageDto) => void;
  onDelete?: (m: ChatMessageDto) => void;
  /** Report this message to Festita; hidden for your own messages by the caller. */
  onReport?: (m: ChatMessageDto) => void;
  /** Block the author; only for messages someone else wrote. */
  onBlock?: (m: ChatMessageDto) => void;
}) {
  const { t } = useTranslation();
  const mine = new Set(message?.reactions.filter((r) => r.reactedByMe).map((r) => r.emoji));

  return (
    <Modal visible={!!message} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t("common.cancel")}>
        {message && (
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.preview} numberOfLines={3}>
              <Text style={{ fontWeight: "700" }}>{chatAuthorName(message, t("common.guest"))}: </Text>
              {message.body}
            </Text>
            {onReact ? (
            <View style={styles.tray}>
              {CHAT_REACTIONS.map((emoji) => (
                <Pressable
                  key={emoji}
                  onPress={() => {
                    onReact(message, emoji);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: mine.has(emoji) }}
                  accessibilityLabel={`${t("eventDetail.react")} ${emoji}`}
                  style={({ pressed }) => [styles.emojiBtn, mine.has(emoji) && styles.emojiBtnMine, pressed && { transform: [{ scale: 1.15 }] }]}
                >
                  <Text style={styles.emoji}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
            ) : null}
            {onReply ? (
              <Pressable
                onPress={() => {
                  onReply(message);
                  onClose();
                }}
                style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
                accessibilityRole="button"
              >
                <CornerUpLeft size={20} color={C.ink} />
                <Text style={styles.actionText}>{t("eventDetail.reply")}</Text>
              </Pressable>
            ) : null}
            {onReport ? (
              <Pressable
                onPress={() => {
                  onClose();
                  onReport(message);
                }}
                style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
                accessibilityRole="button"
              >
                <Flag size={20} color={C.ink} />
                <Text style={styles.actionText}>{t("safety.report")}</Text>
              </Pressable>
            ) : null}
            {onBlock && message.author ? (
              <Pressable
                onPress={() => {
                  onClose();
                  onBlock(message);
                }}
                style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
                accessibilityRole="button"
              >
                <UserX size={20} color={C.crimson} />
                <Text style={[styles.actionText, { color: C.crimson }]}>
                  {t("safety.blockPerson", { name: message.author.displayName })}
                </Text>
              </Pressable>
            ) : null}
            {canDelete && onDelete ? (
              <Pressable
                onPress={() => {
                  onDelete(message);
                  onClose();
                }}
                style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
                accessibilityRole="button"
              >
                <Trash2 size={20} color={C.crimson} />
                <Text style={[styles.actionText, { color: C.crimson }]}>{t("eventDetail.deleteMessage")}</Text>
              </Pressable>
            ) : null}
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

/** Message box: grows with the text, quotes the message being answered, round send button. */
export function NativeChatComposer({
  replyTo,
  onCancelReply,
  onSend,
  autoFocus,
}: {
  replyTo: ChatMessageDto | null;
  onCancelReply: () => void;
  onSend: (body: string, replyTo: ChatMessageDto | null) => Promise<boolean>;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const [value, setValue] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const inputRef = React.useRef<React.ComponentRef<typeof TextInput>>(null);

  React.useEffect(() => {
    if (replyTo) inputRef.current?.focus();
  }, [replyTo]);

  const submit = async () => {
    const body = value.trim();
    if (!body || sending) return;
    setSending(true);
    setValue("");
    const ok = await onSend(body, replyTo);
    if (!ok) setValue(body);
    setSending(false);
  };

  const disabled = sending || !value.trim();

  return (
    <View>
      {replyTo && (
        <View style={styles.replyStrip}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.replyLabel} numberOfLines={1}>
              {t("eventDetail.replyingTo", { name: chatAuthorName(replyTo, t("common.guest")) })}
            </Text>
            <Text style={styles.replyBody} numberOfLines={1}>
              {replyTo.body}
            </Text>
          </View>
          <Pressable onPress={onCancelReply} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("eventDetail.cancelReply")}>
            <X size={18} color={C.graphite} />
          </Pressable>
        </View>
      )}
      <View style={styles.field}>
        <TextInput
          ref={inputRef}
          autoFocus={autoFocus}
          value={value}
          onChangeText={setValue}
          placeholder={t("eventDetail.conversationPlaceholder")}
          placeholderTextColor={C.graphite}
          multiline
          maxLength={1000}
          style={styles.input}
          accessibilityLabel={t("eventDetail.conversationPlaceholder")}
        />
        <Pressable
          disabled={disabled}
          onPress={() => void submit()}
          style={[styles.send, disabled && styles.sendIdle]}
          accessibilityRole="button"
          accessibilityLabel={t("eventDetail.send")}
          accessibilityState={{ disabled }}
        >
          <ArrowUp size={20} color={disabled ? C.graphite : "#FFFFFF"} strokeWidth={2.6} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(11,31,30,0.45)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 34,
    gap: 6,
  },
  preview: { fontSize: 14, lineHeight: 20, color: C.graphite, paddingHorizontal: 4, marginBottom: 8 },
  tray: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.pill,
    padding: 6,
    marginBottom: 8,
  },
  emojiBtn: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  emojiBtnMine: { backgroundColor: C.fiestaTint },
  emoji: { fontSize: 26 },
  action: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 8, paddingVertical: 14, borderRadius: 14 },
  actionPressed: { backgroundColor: C.canvas },
  actionText: { fontSize: 16, fontWeight: "600", color: C.ink },
  replyStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderLeftWidth: 3,
    borderLeftColor: C.fiesta,
    backgroundColor: C.surfaceMuted,
    borderRadius: 12,
    paddingVertical: 7,
    paddingLeft: 12,
    paddingRight: 10,
    marginBottom: 8,
  },
  replyLabel: { fontSize: 12, fontWeight: "700", color: C.fiestaDeep },
  replyBody: { fontSize: 13, color: C.graphite },
  // Same shape as the bring-list row: a plain field with the round action button beside it.
  field: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    backgroundColor: C.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 15,
    lineHeight: 20,
    color: C.ink,
  },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.fiesta, alignItems: "center", justifyContent: "center" },
  sendIdle: { backgroundColor: C.surfaceMuted },
});
