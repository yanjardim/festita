import { Alert } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  buildPendingChatMessage,
  isPendingChatMessage,
  toggleChatReactionLocally,
  type ChatMessageDto,
  type ChatReaction,
  type EventDetailDto,
} from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { mobileApi, useMobileAuth } from "./auth";
import { useEventStream } from "./event-stream";

type ChatData = { messages: ChatMessageDto[]; count: number };

export const mobileChatKey = (slug: string) => ["mobile-chat", slug] as const;

/**
 * The full chat timeline for one event, kept live over the event's SSE stream. Sends, reactions
 * and deletes update the cache first so the chat answers immediately, then reconcile.
 */
export function useMobileEventChat(event: EventDetailDto | undefined) {
  const { t } = useTranslation();
  const { user } = useMobileAuth();
  const queryClient = useQueryClient();
  const slug = event?.slug ?? "";
  const key = mobileChatKey(slug);
  const enabled = !!event && !!user && event.discussionEnabled;

  const query = useQuery({
    queryKey: key,
    queryFn: () => mobileApi.listChatMessages(slug),
    enabled,
    staleTime: 5_000,
  });

  useEventStream(enabled ? slug : undefined, (type) => {
    if (!type || type === "comment_added") void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: ["mobile-event", slug] });
  });

  const update = (fn: (messages: ChatMessageDto[]) => ChatMessageDto[]) =>
    queryClient.setQueryData<ChatData>(key, (prev) => (prev ? { ...prev, messages: fn(prev.messages) } : prev));

  const fail = (err: unknown) =>
    Alert.alert(t("eventDetail.discussionTitle"), err instanceof Error ? err.message : t("common.tryAgain"));

  const isHost = !!user && !!event && (event.host.id === user.id || event.cohosts.some((c) => c.id === user.id));

  const send = async (body: string, replyTo: ChatMessageDto | null): Promise<boolean> => {
    if (!user || !event) return false;
    const pending = buildPendingChatMessage({ body, author: user, fromHost: isHost, replyTo });
    await queryClient.cancelQueries({ queryKey: key });
    update((messages) => [...messages, pending]);
    try {
      await mobileApi.sendChatMessage(slug, body, replyTo?.id);
      await queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ["mobile-event", slug] });
      return true;
    } catch (err) {
      update((messages) => messages.filter((m) => m.id !== pending.id));
      fail(err);
      return false;
    }
  };

  const react = async (message: ChatMessageDto, emoji: ChatReaction) => {
    if (isPendingChatMessage(message.id)) return;
    update((messages) => toggleChatReactionLocally(messages, message.id, emoji));
    try {
      const { reactions } = await mobileApi.toggleChatReaction(slug, message.id, emoji);
      update((messages) => messages.map((m) => (m.id === message.id ? { ...m, reactions } : m)));
    } catch (err) {
      update((messages) => toggleChatReactionLocally(messages, message.id, emoji));
      fail(err);
    }
  };

  const remove = async (message: ChatMessageDto) => {
    const snapshot = queryClient.getQueryData<ChatData>(key);
    update((messages) =>
      messages
        .filter((m) => m.id !== message.id)
        .map((m) => (m.replyTo?.id === message.id ? { ...m, replyTo: { ...m.replyTo, body: null, removed: true } } : m)),
    );
    try {
      await mobileApi.deleteChatMessage(slug, message.id);
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ["mobile-event", slug] });
    } catch (err) {
      if (snapshot) queryClient.setQueryData(key, snapshot);
      fail(err);
    }
  };

  const canDelete = (m: ChatMessageDto) => !!user && (!!event?.canManage || m.author?.id === user.id);

  return {
    messages: query.data?.messages ?? [],
    count: query.data?.count ?? event?.commentCount ?? 0,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    send,
    react,
    remove,
    canDelete,
  };
}
