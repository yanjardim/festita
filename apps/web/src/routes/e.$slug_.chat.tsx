import * as React from "react";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, Calendar, MapPin, MessageCircleOff } from "lucide-react";
import type { ChatMessageDto, EventDetailDto, RsvpStatus } from "@festita/shared";
import { isPendingChatMessage } from "@festita/shared";
import { formatDateRange, formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { buildSeoHead } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { EventPosterArt } from "@/components/EventPosterArt";
import { AvatarStack } from "@/components/UserAvatar";
import { ChatComposer, type ChatComposerHandle } from "@/components/chat/ChatComposer";
import { ChatTimeline } from "@/components/chat/ChatTimeline";
import { useEventChat } from "@/components/chat/useEventChat";
import { useSafetyActions } from "@/components/safety/SafetyDialogs";

export const Route = createFileRoute("/e/$slug_/chat")({
  head: () =>
    buildSeoHead({
      title: "Bate-papo do evento — Festita",
      description: "Converse com quem vai ao evento no Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: EventChatPage,
});

/** Distance from the bottom (px) within which new messages keep the view pinned to the end. */
const STICK_THRESHOLD = 160;

function EventChatPage() {
  const { slug } = Route.useParams();
  const { user, loading } = useAuth();

  if (loading) return <div className="h-[calc(100dvh-3.5rem)] bg-[var(--background)] md:h-[calc(100dvh-4rem)]" aria-hidden="true" />;
  if (!user) return <Navigate to="/auth" search={{ chat: slug }} replace />;
  return <ChatScreen slug={slug} />;
}

function ChatScreen({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const { data, isLoading: eventLoading } = useQuery({
    // Shares the event page's cache entry, so arriving from it is instant.
    queryKey: ["event", slug, ""],
    queryFn: () => getApiClient().getEvent(slug),
    staleTime: 60_000,
  });
  const event = data?.event;
  const viewerId = useAuth().user?.id ?? null;
  const chat = useEventChat(event);
  const safety = useSafetyActions({ onBlocked: () => void chat.refetch() });
  const [replyTo, setReplyTo] = React.useState<ChatMessageDto | null>(null);
  const composerRef = React.useRef<ChatComposerHandle>(null);

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const nearBottomRef = React.useRef(true);
  const seenCountRef = React.useRef<number | null>(null);
  const [unseen, setUnseen] = React.useState(0);

  const scrollToEnd = (smooth: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduce ? "smooth" : "auto" });
    setUnseen(0);
  };

  // First load lands on the newest message; later arrivals follow only if you were already there.
  React.useLayoutEffect(() => {
    const count = chat.messages.length;
    if (count === 0) return;
    const last = chat.messages[count - 1]!;
    if (seenCountRef.current === null) {
      scrollToEnd(false);
    } else if (count > seenCountRef.current) {
      const mine = (!!viewerId && last.author?.id === viewerId) || isPendingChatMessage(last.id);
      if (nearBottomRef.current || mine) scrollToEnd(true);
      else setUnseen((n) => n + (count - (seenCountRef.current ?? count)));
    }
    seenCountRef.current = count;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.messages]);

  if (!eventLoading && !event) {
    return (
      <Shell>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-lg font-bold">{t("eventDetail.notFoundTitle")}</p>
          <Link to="/discover" className="font-bold text-[var(--primary)] hover:underline">
            {t("common.discover")}
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell sidebar={event ? <EventSidebar event={event} /> : null}>
      {event && <ChatHeader event={event} count={chat.count} />}

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;
            if (nearBottomRef.current && unseen) setUnseen(0);
          }}
          className="h-full overflow-y-auto overscroll-contain px-3 pb-6 pt-12 sm:px-6"
          aria-live="polite"
          aria-relevant="additions"
        >
          {event && !event.discussionEnabled ? (
            <div className="mx-auto flex max-w-sm flex-col items-center gap-2 pt-16 text-center">
              <MessageCircleOff className="h-6 w-6 text-[var(--muted-foreground)]" />
              <p className="font-bold">{t("eventDetail.conversationOffTitle")}</p>
            </div>
          ) : chat.isError ? (
            <div className="mx-auto flex max-w-sm flex-col items-center gap-3 pt-16 text-center">
              <p className="text-[15px] text-[var(--muted-foreground)]">{t("eventDetail.chatLoadError")}</p>
              <button
                type="button"
                onClick={() => void chat.refetch()}
                className="rounded-full border border-[var(--border-strong)] px-4 py-2 text-sm font-bold hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] cursor-pointer"
              >
                {t("common.tryAgain")}
              </button>
            </div>
          ) : chat.isLoading || !event ? (
            <TimelineSkeleton />
          ) : chat.messages.length === 0 ? (
            <p className="mx-auto max-w-sm pt-16 text-center text-[15px] text-[var(--muted-foreground)]">
              {t("eventDetail.discussionEmpty")}
            </p>
          ) : (
            <div className="mx-auto max-w-[760px]">
              <ChatTimeline
                messages={chat.messages}
                viewerId={viewerId}
                pendingIds={new Set(chat.messages.filter((m) => isPendingChatMessage(m.id)).map((m) => m.id))}
                canDelete={chat.canDelete}
                onReply={(m) => {
                  setReplyTo(m);
                  composerRef.current?.focus();
                }}
                onReact={(m, emoji) => void chat.react(m, emoji)}
                onDelete={(m) => {
                  if (replyTo?.id === m.id) setReplyTo(null);
                  void chat.remove(m);
                }}
                onReport={
                  viewerId
                    ? (m) => safety.report({ type: "event_chat_message", id: m.id, person: m.author })
                    : undefined
                }
                onBlock={viewerId ? (m) => m.author && safety.block(m.author) : undefined}
              />
              {safety.dialogs}
            </div>
          )}
        </div>

        {unseen > 0 && (
          <button
            type="button"
            onClick={() => scrollToEnd(true)}
            className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-[var(--chat-mine)] px-4 py-2 text-sm font-bold text-[var(--chat-mine-foreground)] shadow-[var(--shadow-ticket)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 cursor-pointer"
          >
            <ArrowDown className="h-4 w-4" />
            {t("eventDetail.jumpToLatest")}
          </button>
        )}
      </div>

      {event?.discussionEnabled && (
        <div className="border-t border-[var(--border)] bg-[var(--background)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          <div className="mx-auto max-w-[760px]">
            <ChatComposer
              ref={composerRef}
              autoFocus
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              onSend={async (body, quoted) => {
                setReplyTo(null);
                nearBottomRef.current = true;
                const ok = await chat.send(body, quoted);
                if (!ok) setReplyTo(quoted);
                return ok;
              }}
            />
          </div>
        </div>
      )}
    </Shell>
  );
}

/** Full-height frame under the site header: sidebar on large screens, the chat column beside it. */
function Shell({ children, sidebar }: { children: React.ReactNode; sidebar?: React.ReactNode }) {
  return (
    <div className="mx-auto flex h-[calc(100dvh-3.5rem)] max-w-[1280px] gap-6 md:h-[calc(100dvh-4rem)] lg:px-6 lg:py-6">
      {sidebar && <aside className="hidden w-[300px] shrink-0 overflow-y-auto lg:block">{sidebar}</aside>}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--background)] lg:rounded-[var(--radius-ticket)] lg:border lg:border-[var(--border)]">
        {children}
      </section>
    </div>
  );
}

/** Slim bar above the timeline. Below `lg` it carries the event identity the sidebar shows on desktop. */
function ChatHeader({ event, count }: { event: EventDetailDto; count: number }) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  return (
    <header className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--card)] px-3 py-2.5 sm:px-5">
      <Link
        to="/e/$slug"
        params={{ slug: event.slug }}
        aria-label={t("eventDetail.backToEvent")}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] lg:hidden"
      >
        <ArrowLeft className="h-5 w-5" />
      </Link>
      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-[var(--radius-control)] lg:hidden">
        <EventPosterArt coverUrl={event.coverUrl} coverPreset={event.coverPreset} title={event.title} width={80} height={80} className="h-full w-full object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-[17px] font-extrabold leading-tight lg:text-xl">
          <span className="lg:hidden">{event.title}</span>
          <span className="hidden lg:inline">{t("eventDetail.discussionTitle")}</span>
        </h1>
        <p className="truncate text-[13px] text-[var(--muted-foreground)]">
          <span className="lg:hidden">
            {formatShortDate(event.startsAt, locale)} {formatTime24(event.startsAt, locale)}
            {", "}
          </span>
          {t("eventDetail.conversationCount", { count })}
        </p>
      </div>
    </header>
  );
}

const RSVP_KEYS: Record<RsvpStatus, string> = {
  going: "eventDetail.rsvpGoing",
  maybe: "eventDetail.rsvpMaybe",
  cant_go: "eventDetail.rsvpCantGo",
  waitlisted: "eventDetail.rsvpWaitlisted",
};

function EventSidebar({ event }: { event: EventDetailDto }) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const rsvp = event.myRsvpStatus;
  const row = "flex items-start gap-2.5 text-sm text-[var(--foreground)]";

  return (
    <div className="overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] bg-[var(--card)]">
      <EventPosterArt
        coverUrl={event.coverUrl}
        coverPreset={event.coverPreset}
        title={event.title}
        width={600}
        height={338}
        className="aspect-video w-full object-cover"
      />
      <div className="space-y-4 p-5">
        <h2 className="font-display text-xl font-extrabold leading-tight">{event.title}</h2>
        <div className="space-y-2.5">
          <p className={row}>
            <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
            <span>{formatDateRange(event.startsAt, event.endsAt, locale)}</span>
          </p>
          <p className={row}>
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
            <span>{event.venueName || event.neighborhood}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <AvatarStack users={event.goingPreview} totalCount={event.goingCount} size="sm" />
          <span className="text-sm font-semibold text-[var(--muted-foreground)]">
            {t("common.goingCount", { count: event.goingCount })}
          </span>
        </div>

        <div className="rounded-[var(--radius-poster)] bg-[var(--background)] p-3.5">
          <p className="text-xs font-semibold text-[var(--muted-foreground)]">{t("eventDetail.yourRsvp")}</p>
          <p className={cn("mt-0.5 text-[15px] font-bold", rsvp === "going" && "text-[var(--going)]")}>
            {rsvp ? t(RSVP_KEYS[rsvp]) : t("eventDetail.rsvpNone")}
          </p>
          <Link
            to="/e/$slug"
            params={{ slug: event.slug }}
            className="mt-1.5 inline-block text-sm font-bold text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          >
            {t("eventDetail.changeRsvp")}
          </Link>
        </div>

        <Link
          to="/e/$slug"
          params={{ slug: event.slug }}
          className="inline-flex items-center gap-2 text-sm font-bold text-[var(--foreground)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("eventDetail.backToEvent")}
        </Link>
      </div>
    </div>
  );
}

function TimelineSkeleton() {
  const rows = [
    { mine: false, w: "w-56" },
    { mine: false, w: "w-40" },
    { mine: true, w: "w-48" },
    { mine: false, w: "w-64" },
    { mine: true, w: "w-36" },
  ];
  return (
    <div className="mx-auto max-w-[760px] space-y-3" aria-hidden="true">
      {rows.map((r, i) => (
        <div key={i} className={cn("flex", r.mine ? "justify-end" : "justify-start pl-10")}>
          <div
            className={cn(
              "h-10 animate-pulse rounded-[20px] motion-reduce:animate-none",
              r.w,
              r.mine ? "bg-[var(--chat-mine)]/25" : "bg-[var(--secondary)]",
            )}
          />
        </div>
      ))}
    </div>
  );
}
