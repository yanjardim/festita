import { FESTITA_MARK_VIEWBOX, FESTITA_PIN_PATH, FESTITA_SPARK_PATH } from "@festita/design-tokens";
import { cn } from "@/lib/utils";

export function FestitaPinMark({ className = "h-7 w-6" }: { className?: string }) {
  return (
    <svg viewBox={FESTITA_MARK_VIEWBOX} fill="none" className={className} aria-hidden="true">
      <path d={FESTITA_PIN_PATH} fill="var(--primary)" stroke="var(--border-strong)" strokeWidth="2" />
      <path d={FESTITA_SPARK_PATH} fill="var(--accent)" />
    </svg>
  );
}

export function FestitaLogo({
  className,
  showWordmark = true,
}: {
  className?: string;
  showWordmark?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2 select-none", className)}>
      <FestitaPinMark className="h-7 w-6 shrink-0" />
      {showWordmark && (
        <span
          className="font-display text-[22px] font-extrabold leading-none text-[var(--foreground)]"
          style={{ letterSpacing: "-0.04em" }}
        >
          festita
        </span>
      )}
    </span>
  );
}
