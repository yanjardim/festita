import * as React from "react";
import { ArrowUp, X } from "lucide-react";
import type { ChatMessageDto } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { cn } from "@/lib/utils";
import { chatAuthorName } from "./ChatTimeline";

export interface ChatComposerHandle {
  focus: () => void;
}

/**
 * Message box for the event chat. Enter sends, Shift+Enter adds a line, Escape drops the reply.
 * When replying, a strip above the field quotes the message being answered.
 */
export const ChatComposer = React.forwardRef<
  ChatComposerHandle,
  {
    replyTo: ChatMessageDto | null;
    onCancelReply: () => void;
    onSend: (body: string, replyTo: ChatMessageDto | null) => Promise<boolean> | boolean;
    disabled?: boolean;
    autoFocus?: boolean;
    className?: string;
  }
>(function ChatComposer({ replyTo, onCancelReply, onSend, disabled, autoFocus, className }, ref) {
  const { t } = useTranslation();
  const [value, setValue] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const fieldRef = React.useRef<HTMLTextAreaElement>(null);

  React.useImperativeHandle(ref, () => ({ focus: () => fieldRef.current?.focus() }), []);

  React.useEffect(() => {
    if (replyTo) fieldRef.current?.focus();
  }, [replyTo]);

  const submit = async () => {
    const body = value.trim();
    if (!body || sending || disabled) return;
    setSending(true);
    // Clear right away so the message feels sent; restore it if the server refuses.
    setValue("");
    const ok = await onSend(body, replyTo);
    if (!ok) setValue(body);
    setSending(false);
    fieldRef.current?.focus();
  };

  return (
    <form
      className={cn("w-full", className)}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {replyTo && (
        <div className="mb-2 flex items-start gap-2 rounded-xl border-l-[3px] border-[var(--primary)] bg-[var(--secondary)] py-1.5 pl-3 pr-1.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[var(--fiesta-deep)]">
              {t("eventDetail.replyingTo", { name: chatAuthorName(replyTo, t("common.guest")) })}
            </p>
            <p className="truncate text-[13px] text-[var(--muted-foreground)]">{replyTo.body}</p>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label={t("eventDetail.cancelReply")}
            className="rounded-full p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--background)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* Same shape as the event page's other add rows: a plain field with a round action beside it. */}
      <div className="flex items-end gap-2">
        <textarea
          ref={fieldRef}
          aria-label={t("eventDetail.conversationPlaceholder")}
          placeholder={t("eventDetail.conversationPlaceholder")}
          value={value}
          rows={1}
          autoFocus={autoFocus}
          maxLength={1000}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && replyTo) {
              e.preventDefault();
              onCancelReply();
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-[22px] border border-[var(--input)] bg-[var(--card)] px-4 py-2.5 text-base leading-6 text-[var(--foreground)] transition-colors placeholder:text-[var(--muted-foreground)] focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/20 [field-sizing:content] sm:text-[15px]"
        />
        <button
          type="submit"
          disabled={disabled || sending || !value.trim()}
          aria-label={t("eventDetail.send")}
          title={t("eventDetail.send")}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)] disabled:bg-[var(--secondary)] disabled:text-[var(--muted-foreground)] cursor-pointer disabled:cursor-default"
        >
          <ArrowUp className="h-5 w-5" strokeWidth={2.5} />
        </button>
      </div>
    </form>
  );
});
