import * as React from "react";
import { Link } from "@tanstack/react-router";
import { Plus, Sparkle, X } from "lucide-react";
import type { HostCtaSource } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";

/** Records one `host_cta_viewed` per time the prompt is put on screen. */
function useTrackHostCtaView(source: HostCtaSource) {
  const tracked = React.useRef(false);
  React.useEffect(() => {
    if (tracked.current) return;
    tracked.current = true;
    track("host_cta_viewed", { source });
  }, [source]);
}

/**
 * "Host your own plan" invitation shown to guests right after their RSVP is saved.
 * Reads as the next ticket in the stack: a dark stage stub under the RSVP ticket.
 */
export function HostCtaRsvpPrompt({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation();
  useTrackHostCtaView("rsvp_confirmation");
  const titleId = React.useId();

  return (
    <section
      aria-labelledby={titleId}
      className="festita-stage festita-stub-in relative overflow-hidden rounded-[var(--radius-poster)] px-4 pb-4 pt-3.5 shadow-[var(--shadow-ticket)] sm:px-5"
    >
      <div className="flex items-start gap-3">
        <Sparkle
          aria-hidden="true"
          className="mt-0.5 h-5 w-5 shrink-0 fill-[var(--accent)] text-[var(--accent)]"
        />
        <div className="min-w-0 flex-1">
          <h2
            id={titleId}
            className="font-display text-base font-extrabold tracking-[-0.02em] text-[var(--stage-foreground)]"
          >
            {t("hostCta.rsvpTitle")}
          </h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--stage-muted)]">
            {t("hostCta.rsvpBody")}
          </p>
        </div>
      </div>
      <div className="mt-3.5 flex items-center gap-2 pl-8">
        <Link
          to="/create"
          search={{ source: "rsvp_confirmation" }}
          onClick={() => track("host_cta_clicked", { source: "rsvp_confirmation" })}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--primary)] px-4 text-sm font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary)]/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("hostCta.cta")}
        </Link>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("hostCta.dismissLabel")}
          className="h-9 cursor-pointer rounded-full px-3 text-xs font-semibold text-[var(--stage-muted)] transition-colors hover:text-[var(--stage-foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          {t("hostCta.dismiss")}
        </button>
      </div>
    </section>
  );
}

/** The quiet version at the bottom of the event page, for visitors who are not running it. */
export function HostCtaFooterPrompt({
  onDismiss,
  className,
}: {
  onDismiss: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  useTrackHostCtaView("event_footer");

  return (
    <aside
      className={cn(
        "flex items-center gap-3 border-t border-[var(--border)] pt-4 text-sm text-[var(--muted-foreground)]",
        className,
      )}
    >
      <p className="min-w-0 flex-1">
        {t("hostCta.footerText")}{" "}
        <Link
          to="/create"
          search={{ source: "event_footer" }}
          onClick={() => track("host_cta_clicked", { source: "event_footer" })}
          className="whitespace-nowrap font-bold text-[var(--primary)] underline-offset-2 hover:underline focus-visible:underline"
        >
          {t("hostCta.cta")}
        </Link>
      </p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t("hostCta.dismissLabel")}
        title={t("hostCta.dismissLabel")}
        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
