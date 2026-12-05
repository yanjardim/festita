import {
  FESTITA_LOGO_ARCH_PATH,
  FESTITA_LOGO_COLORS,
  FESTITA_LOGO_CROSS_LEFT_PATH,
  FESTITA_LOGO_CROSS_RIGHT_PATH,
  FESTITA_LOGO_SPARK_PATH,
  FESTITA_LOGO_STEM_PATH,
  FESTITA_MARK_VIEWBOX,
} from "@festita/design-tokens";
import { cn } from "@/lib/utils";

export function FestitaPinMark({
  className = "h-8 w-8",
  monoColor,
  showSpark = true,
}: {
  className?: string;
  monoColor?: string;
  showSpark?: boolean;
}) {
  const mainFill = monoColor ?? FESTITA_LOGO_COLORS.hibiscus;
  const crossFill = monoColor ?? FESTITA_LOGO_COLORS.marigold;

  return (
    <svg viewBox={FESTITA_MARK_VIEWBOX} fill="none" className={className} aria-hidden="true">
      <path d={FESTITA_LOGO_ARCH_PATH} fill={mainFill} />
      <path d={FESTITA_LOGO_STEM_PATH} fill={mainFill} />
      <path d={FESTITA_LOGO_CROSS_LEFT_PATH} fill={crossFill} />
      <path d={FESTITA_LOGO_CROSS_RIGHT_PATH} fill={crossFill} />
      {showSpark && <path d={FESTITA_LOGO_SPARK_PATH} fill={crossFill} />}
    </svg>
  );
}

export function FestitaLogo({
  className,
  showWordmark = true,
  onDark = false,
}: {
  className?: string;
  showWordmark?: boolean;
  onDark?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2 select-none", className)}>
      <FestitaPinMark className="h-8 w-8 shrink-0" />
      {showWordmark && (
        <span
          className={cn(
            "font-sans text-[23px] font-extrabold leading-none",
            onDark ? "text-[var(--stage-foreground)]" : "text-[var(--foreground)]",
          )}
          style={{ letterSpacing: "-0.045em" }}
        >
          festita
        </span>
      )}
    </span>
  );
}
