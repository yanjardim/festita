import * as React from "react";
import { CornerUpLeft, Flag, MoreHorizontal, Trash2, UserX } from "lucide-react";
import { CHAT_REACTIONS, layoutChatTimeline, type ChatMessageDto, type ChatReaction } from "@festita/shared";
import {
  chatRelativeDay,
  formatShortDate,
  formatTime24,
  useFestitaLocale,
  useTranslation,
} from "@festita/i18n";
import { cn } from "@/lib/utils";
import { UserAvatar } from "../UserAvatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";

export interface ChatTimelineProps {
  messages: ChatMessageDto[];
  viewerId: string | null;
  /** Preview mode: no actions, no reaction toggles. */
  readOnly?: boolean;
  /** Sitting on a white card (event page preview) rather than the paper canvas. */
  onCard?: boolean;
  /** Messages still on their way to the server. */
  pendingIds?: ReadonlySet<string>;
  canDelete?: (message: ChatMessageDto) => boolean;
  onReply?: (message: ChatMessageDto) => void;
  onReact?: (message: ChatMessageDto, emoji: ChatReaction) => void;
  onDelete?: (message: ChatMessageDto) => void;
  /** Report someone else's message (signed-in viewers). Shown in read-only previews too. */
  onReport?: (message: ChatMessageDto) => void;
  /** Block the author of someone else's message. */
  onBlock?: (message: ChatMessageDto) => void;
}

export const chatMessageDomId = (id: string) => `chat-msg-${id}`;

export function chatAuthorName(message: Pick<ChatMessageDto, "author" | "guestName">, fallback: string) {
  return message.author?.displayName ?? message.guestName ?? fallback;
}

/**
 * The event chat as a messenger timeline: day separators, your own bubbles on the right in deep
 * pine, everyone else on paper-white bubbles with their avatar on the last bubble of a group.
 */
export function ChatTimeline({
  messages,
  viewerId,
  readOnly = false,
  onCard = false,
  pendingIds,
  canDelete,
  onReply,
  onReact,
  onDelete,
  onReport,
  onBlock,
}: ChatTimelineProps) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [flashId, setFlashId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!flashId) return;
    const timer = window.setTimeout(() => setFlashId(null), 1400);
    return () => window.clearTimeout(timer);
  }, [flashId]);

  const jumpTo = (id: string) => {
    const el = document.getElementById(chatMessageDomId(id));
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    setFlashId(id);
  };

  const dayLabel = (iso: string) => {
    const rel = chatRelativeDay(iso);
    if (rel === "today") return t("eventDetail.today");
    if (rel === "yesterday") return t("eventDetail.yesterday");
    return formatShortDate(iso, locale);
  };

  return (
    <ol className="flex flex-col" onKeyDown={(e) => e.key === "Escape" && setActiveId(null)}>
      {layoutChatTimeline(messages).map((row) => {
        if (row.kind === "day") {
          return (
            <li key={row.key} className="flex justify-center py-3">
              <span className="rounded-full bg-[var(--secondary)] px-3 py-1 text-xs font-semibold text-[var(--muted-foreground)]">
                {dayLabel(row.date)}
              </span>
            </li>
          );
        }
        const m = row.message;
        return (
          <MessageRow
            key={row.key}
            message={m}
            mine={!!viewerId && m.author?.id === viewerId}
            firstInGroup={row.firstInGroup}
            lastInGroup={row.lastInGroup}
            pending={pendingIds?.has(m.id) ?? false}
            readOnly={readOnly}
            onCard={onCard}
            active={activeId === m.id}
            flash={flashId === m.id}
            timeLabel={formatTime24(m.createdAt, locale)}
            deletable={canDelete?.(m) ?? false}
            onToggleActive={() => setActiveId((cur) => (cur === m.id ? null : m.id))}
            onJumpToQuote={jumpTo}
            onReply={() => {
              setActiveId(null);
              onReply?.(m);
            }}
            onReact={(emoji) => {
              setActiveId(null);
              onReact?.(m, emoji);
            }}
            onDelete={() => {
              setActiveId(null);
              onDelete?.(m);
            }}
            onReport={
              onReport
                ? () => {
                    setActiveId(null);
                    onReport(m);
                  }
                : undefined
            }
            onBlock={
              onBlock && m.author
                ? () => {
                    setActiveId(null);
                    onBlock(m);
                  }
                : undefined
            }
          />
        );
      })}
    </ol>
  );
}

function MessageRow({
  message: m,
  mine,
  firstInGroup,
  lastInGroup,
  pending,
  readOnly,
  onCard,
  active,
  flash,
  timeLabel,
  deletable,
  onToggleActive,
  onJumpToQuote,
  onReply,
  onReact,
  onDelete,
  onReport,
  onBlock,
}: {
  message: ChatMessageDto;
  mine: boolean;
  firstInGroup: boolean;
  lastInGroup: boolean;
  pending: boolean;
  readOnly: boolean;
  onCard: boolean;
  active: boolean;
  flash: boolean;
  timeLabel: string;
  deletable: boolean;
  onToggleActive: () => void;
  onJumpToQuote: (id: string) => void;
  onReply: () => void;
  onReact: (emoji: ChatReaction) => void;
  onDelete: () => void;
  onReport?: () => void;
  onBlock?: () => void;
}) {
  const { t } = useTranslation();
  const name = chatAuthorName(m, t("common.guest"));
  const canAct = !readOnly && !pending;
  // Report/block stay reachable in the read-only preview, so the bubble opens the bar there too.
  const safety = !mine && !pending && onReport ? { onReport, onBlock, name } : null;
  const interactive = canAct || safety !== null;
  const avatar = (
    <div className="w-8 shrink-0 self-end">
      {lastInGroup && (
        <UserAvatar
          name={name}
          avatarUrl={m.author?.avatarUrl}
          size="lg"
          tone={m.fromHost ? "marigold" : "neutral"}
          className="!h-8 !w-8"
        />
      )}
    </div>
  );

  return (
    <li
      id={chatMessageDomId(m.id)}
      className={cn(
        "group/row relative flex items-end gap-2",
        mine ? "justify-end pl-8 sm:pl-16" : "pr-8 sm:pr-16",
        firstInGroup ? "mt-3" : "mt-1",
      )}
    >
      {!mine && avatar}

      <div className={cn("flex min-w-0 max-w-[min(34rem,100%)] flex-col", mine ? "items-end" : "items-start")}>
        {!mine && firstInGroup && (
          <div className="mb-1 flex items-center gap-2 px-1">
            <span className="text-[13px] font-bold text-[var(--foreground)]">{name}</span>
            {m.fromHost && (
              <span className="rounded-full bg-[var(--marigold-tint)] px-2 py-px text-[11px] font-bold text-[var(--marigold-ink)]">
                {t("eventDetail.hostTag")}
              </span>
            )}
          </div>
        )}

        <div className="relative max-w-full">
          {interactive && (
            <ActionBar
              mine={mine}
              visible={active}
              full={canAct}
              deletable={deletable}
              reactions={m.reactions}
              onReply={onReply}
              onReact={onReact}
              onDelete={onDelete}
              safety={safety}
            />
          )}

          <div
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-expanded={interactive ? active : undefined}
            aria-label={interactive ? `${name}: ${m.body}` : undefined}
            onClick={interactive ? onToggleActive : undefined}
            onKeyDown={
              interactive
                ? (e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onToggleActive();
                    }
                  }
                : undefined
            }
            className={cn(
              "max-w-full rounded-[20px] px-3.5 py-2 text-left transition-[box-shadow,opacity] duration-300",
              mine
                ? "bg-[var(--chat-mine)] text-[var(--chat-mine-foreground)]"
                : m.fromHost
                  ? "border border-[var(--accent)]/45 bg-[var(--marigold-tint)] text-[var(--foreground)]"
                  : onCard
                    ? "bg-[var(--secondary)] text-[var(--foreground)]"
                    : "border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] shadow-[0_1px_1px_rgba(11,31,30,0.04)]",
              mine ? !firstInGroup && "rounded-tr-md" : !firstInGroup && "rounded-tl-md",
              mine ? !lastInGroup && "rounded-br-md" : !lastInGroup && "rounded-bl-md",
              interactive && "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]",
              pending && "opacity-60",
              flash && "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--background)]",
            )}
          >
            {m.replyTo && (
              <Quote
                quote={m.replyTo}
                mine={mine}
                onJump={() => {
                  if (!m.replyTo!.removed) onJumpToQuote(m.replyTo!.id);
                }}
              />
            )}
            <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.45]">
              {m.body}
              {/* Reserves room so the timestamp tucks into the last line like a messenger. */}
              <span className="inline-block w-12" aria-hidden="true" />
            </p>
            <time
              dateTime={m.createdAt}
              className={cn(
                "-mt-4 block text-right text-[11px] font-medium tabular-nums leading-4",
                mine ? "text-[var(--chat-mine-muted)]" : "text-[var(--muted-foreground)]",
              )}
            >
              {timeLabel}
            </time>
          </div>
        </div>

        {m.reactions.length > 0 && (
          <div className={cn("-mt-1.5 flex flex-wrap gap-1 px-2", mine ? "justify-end" : "justify-start")}>
            {m.reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                disabled={!canAct}
                onClick={() => onReact(r.emoji)}
                aria-pressed={r.reactedByMe}
                aria-label={`${r.emoji} ${r.count}`}
                className={cn(
                  "relative inline-flex h-6 items-center gap-1 rounded-full border px-1.5 text-xs font-bold tabular-nums shadow-[0_1px_2px_rgba(11,31,30,0.08)] transition-colors disabled:cursor-default",
                  r.reactedByMe
                    ? "border-[var(--primary)]/50 bg-[var(--fiesta-tint)] text-[var(--fiesta-deep)]"
                    : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]",
                  canAct && "cursor-pointer hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
                )}
              >
                <span className="text-[13px] leading-none">{r.emoji}</span>
                {r.count > 1 && <span>{r.count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {mine && avatar}
    </li>
  );
}

function Quote({
  quote,
  mine,
  onJump,
}: {
  quote: NonNullable<ChatMessageDto["replyTo"]>;
  mine: boolean;
  onJump: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onJump();
      }}
      disabled={quote.removed}
      className={cn(
        "mb-1.5 block w-full min-w-[10rem] rounded-xl border-l-[3px] px-2.5 py-1.5 text-left disabled:cursor-default",
        mine
          ? "border-[var(--accent)] bg-white/10"
          : "border-[var(--primary)] bg-[var(--foreground)]/5",
        !quote.removed && "cursor-pointer hover:brightness-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
      )}
    >
      {quote.removed ? (
        <span className={cn("text-[13px] italic", mine ? "text-[var(--chat-mine-muted)]" : "text-[var(--muted-foreground)]")}>
          {t("eventDetail.messageRemoved")}
        </span>
      ) : (
        <>
          <span className={cn("block text-xs font-bold", mine ? "text-[var(--accent)]" : "text-[var(--fiesta-deep)]")}>
            {quote.authorName}
          </span>
          <span
            className={cn(
              "line-clamp-2 text-[13px] leading-snug",
              mine ? "text-[var(--chat-mine-foreground)]/80" : "text-[var(--muted-foreground)]",
            )}
          >
            {quote.body}
          </span>
        </>
      )}
    </button>
  );
}

/** Reaction tray plus reply/delete; floats above the bubble on hover, focus, or tap. */
function ActionBar({
  mine,
  visible,
  full,
  deletable,
  reactions,
  onReply,
  onReact,
  onDelete,
  safety,
}: {
  mine: boolean;
  visible: boolean;
  /** Reactions, reply and delete; off in read-only previews, where only report/block show. */
  full: boolean;
  deletable: boolean;
  reactions: ChatMessageDto["reactions"];
  onReply: () => void;
  onReact: (emoji: ChatReaction) => void;
  onDelete: () => void;
  safety: { onReport: () => void; onBlock?: () => void; name: string } | null;
}) {
  const { t } = useTranslation();
  const mineSet = new Set(reactions.filter((r) => r.reactedByMe).map((r) => r.emoji));
  const btn =
    "inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] cursor-pointer";

  return (
    <div
      role="toolbar"
      aria-label={t("eventDetail.react")}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "absolute bottom-full z-20 mb-1.5 flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--card)] p-1 shadow-[var(--shadow-ticket)] transition-opacity duration-150",
        mine ? "right-0" : "left-0",
        visible
          ? "opacity-100"
          : "pointer-events-none opacity-0 [@media(hover:hover)]:group-hover/row:pointer-events-auto [@media(hover:hover)]:group-hover/row:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100",
      )}
    >
      {full && CHAT_REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onReact(emoji)}
          aria-pressed={mineSet.has(emoji)}
          aria-label={`${t("eventDetail.react")} ${emoji}`}
          className={cn(btn, "text-[17px]", mineSet.has(emoji) && "bg-[var(--fiesta-tint)]")}
        >
          {emoji}
        </button>
      ))}
      {full && (
        <>
          <span className="mx-0.5 h-5 w-px bg-[var(--border)]" aria-hidden="true" />
          <button type="button" onClick={onReply} aria-label={t("eventDetail.reply")} title={t("eventDetail.reply")} className={btn}>
            <CornerUpLeft className="h-4 w-4 text-[var(--foreground)]" />
          </button>
        </>
      )}
      {safety && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t("safety.moreActions")} title={t("safety.moreActions")} className={btn}>
              <MoreHorizontal className="h-4 w-4 text-[var(--foreground)]" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={mine ? "end" : "start"} className="min-w-[200px]">
            <DropdownMenuItem onSelect={safety.onReport}>
              <Flag className="h-4 w-4" />
              {t("safety.report")}
            </DropdownMenuItem>
            {safety.onBlock && (
              <DropdownMenuItem onSelect={safety.onBlock} className="text-[var(--destructive)]">
                <UserX className="h-4 w-4" />
                {t("safety.blockPerson", { name: safety.name })}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {full && deletable && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={t("eventDetail.deleteMessage")}
          title={t("eventDetail.deleteMessage")}
          className={cn(btn, "text-[var(--muted-foreground)] hover:text-[var(--destructive)]")}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
