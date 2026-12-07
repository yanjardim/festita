import { useTranslation } from "@festita/i18n";
import { useMoney } from "@/lib/payments";

/**
 * The ticket stub's marigold "selo", stamped onto the create form's poster preview once the
 * event has a valid price. It stamps in once on mount; price edits update it in place.
 */
export function PosterPriceSeal({ priceCents }: { priceCents: number }) {
  const { t } = useTranslation();
  const money = useMoney();
  return (
    <div
      role="img"
      aria-label={`${t("tickets.ticketLabel")} ${money(priceCents)}`}
      className="festita-seal-stamp pointer-events-none absolute right-3 top-3 flex h-[88px] w-[88px] flex-col items-center justify-center rounded-full border-[3px] border-[var(--accent)] bg-[var(--stage)]/85 text-[var(--accent)] shadow-[0_6px_18px_rgba(11,31,30,0.35)] backdrop-blur-[2px] sm:right-4 sm:top-4 sm:h-[96px] sm:w-[96px]"
    >
      <span className="absolute inset-[5px] rounded-full border border-dashed border-[var(--accent)]/70" />
      <span className="text-[11px] font-bold">{t("tickets.ticketLabel")}</span>
      <span className="tabular-nums font-display text-[17px] font-extrabold leading-none">{money(priceCents)}</span>
    </div>
  );
}
