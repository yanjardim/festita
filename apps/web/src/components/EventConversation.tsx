import * as React from "react";
import { Link } from "@tanstack/react-router";
import { Maximize2, MessageCircle, MessageCircleOff } from "lucide-react";
import { buildPendingChatMessage, type ChatMessageDto, type EventDetailDto } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Card } from "./ui/card";
import { ChatComposer } from "./chat/ChatComposer";
import { ChatTimeline } from "./chat/ChatTimeline";
import { useSafetyActions } from "./safety/SafetyDialogs";

export const CONVERSATION_ANCHOR_ID = "conversa";

interface EventConversationProps {
  event: EventDetailDto;
  onRefresh: () => void;
}

/** Link props for the expanded chat: straight in when signed in, through sign-in otherwise. */
function useChatLink(slug: string) {
  const { user } = useAuth();
  return user
    ? ({ to: "/e/$slug/chat", params: { slug } } as const)
    : ({ to: "/auth", search: { chat: slug } } as const);
}

/**
 * The chat preview on the event page: the latest few messages, a message box for signed-in
 * people, and the way into the full chat. Signed-out visitors read the preview and get a
 * sign-in prompt. Hosts see a short notice when they turned the chat off; guests see nothing.
 */
export function EventConversation({ event, onRefresh }: EventConversationProps) {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const chatLink = useChatLink(event.slug);
  const [pending, setPending] = React.useState<ChatMessageDto[]>([]);
  const safety = useSafetyActions({ onBlocked: onRefresh });

  // Drop optimistic messages once the refreshed preview arrives.
  React.useEffect(() => setPending([]), [event.recentMessages]);

  if (!event.discussionEnabled) {
    if (!event.canManage) return null;
    return (
      <section
        id={CONVERSATION_ANCHOR_ID}
        className="flex scroll-mt-28 items-start gap-3 rounded-[var(--radius-poster)] border border-dashed border-[var(--border-strong)] p-4"
      >
        <MessageCircleOff className="mt-0.5 h-5 w-5 shrink-0 text-[var(--muted-foreground)]" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[var(--foreground)]">{t("eventDetail.conversationOffTitle")}</p>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">{t("eventDetail.conversationOffSub")}</p>
        </div>
        <Link
          to="/e/$slug/manage"
          params={{ slug: event.slug }}
          className="shrink-0 rounded-full px-2 py-1 text-sm font-bold text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          {t("manage.button")}
        </Link>
      </section>
    );
  }

  const isHost = !!user && (event.host.id === user.id || event.cohosts.some((c) => c.id === user.id));
  const messages = [...event.recentMessages, ...pending];

  const send = async (body: string): Promise<boolean> => {
    if (!user) return false;
    const optimistic = buildPendingChatMessage({ body, author: user, fromHost: isHost, replyTo: null });
    setPending((p) => [...p, optimistic]);
    try {
      await getApiClient().sendChatMessage(event.slug, body);
      onRefresh();
      return true;
    } catch (err) {
      setPending((p) => p.filter((m) => m.id !== optimistic.id));
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
      return false;
    }
  };

  return (
    <Card id={CONVERSATION_ANCHOR_ID} aria-labelledby="conversation-heading" className="scroll-mt-28 space-y-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <MessageCircle className="h-4 w-4 shrink-0 text-[var(--primary)]" />
          <h2 id="conversation-heading" className="font-display text-base font-bold text-[var(--foreground)]">
            {t("eventDetail.discussionTitle")}
          </h2>
          {event.commentCount > 0 && (
            <span className="text-sm font-bold tabular-nums text-[var(--muted-foreground)]">{event.commentCount}</span>
          )}
        </div>
        <Link
          {...chatLink}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-[13px] font-bold text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          {t("eventDetail.openChatShort")}
          <span className="sr-only">{t("eventDetail.discussionTitle")}</span>
        </Link>
      </div>

      {messages.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">{t("eventDetail.discussionEmpty")}</p>
      ) : (
        <>
          <p className="text-xs text-[var(--muted-foreground)]">{t("eventDetail.conversationSub")}</p>
          <div className="-mt-1">
            <ChatTimeline
              messages={messages}
              viewerId={user?.id ?? null}
              readOnly
              onCard
              pendingIds={new Set(pending.map((m) => m.id))}
              onReport={
                user ? (m) => safety.report({ type: "event_comment", id: m.id, person: m.author }) : undefined
              }
              onBlock={user ? (m) => m.author && safety.block(m.author) : undefined}
            />
            {safety.dialogs}
          </div>
        </>
      )}

      {user ? (
        <ChatComposer replyTo={null} onCancelReply={() => {}} onSend={(body) => send(body)} />
      ) : (
        <Link
          to="/auth"
          search={{ chat: event.slug }}
          title={t("eventDetail.chatSignInSub")}
          className="festita-press flex h-11 w-full items-center justify-center rounded-full bg-[var(--primary)] px-5 text-sm font-bold text-[var(--primary-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2"
        >
          {t("eventDetail.chatSignInTitle")}
        </Link>
      )}
    </Card>
  );
}

/** Chip near the event title that opens the chat in one tap. */
export function ConversationJumpChip({ event }: { event: EventDetailDto }) {
  const { t } = useTranslation();
  const chatLink = useChatLink(event.slug);
  if (!event.discussionEnabled) return null;
  return (
    <Link
      {...chatLink}
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--card)] px-3 py-1 text-xs font-bold text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
    >
      <MessageCircle className="h-3.5 w-3.5 text-[var(--primary)]" />
      {event.commentCount > 0
        ? t("eventDetail.conversationCount", { count: event.commentCount })
        : t("eventDetail.conversationJumpEmpty")}
    </Link>
  );
}
