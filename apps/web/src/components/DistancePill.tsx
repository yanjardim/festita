import { Navigation } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { cn } from "@/lib/utils";
import { useUserLocation } from "@/lib/location";

export interface DistancePillProps {
  label: string;
  title?: string;
  tone?: "surface" | "poster";
  className?: string;
}

export function DistancePill({ label, title, tone = "surface", className }: DistancePillProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 tabular-nums text-xs font-semibold transition-colors",
        tone === "poster"
          ? "border border-white/18 bg-[#0B1F1E]/72 text-[#F8F6F1] backdrop-blur-xs"
          : "border border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)]",
        className,
      )}
    >
      <Navigation
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          tone === "poster" ? "text-[#FFB800]" : "text-[var(--primary)]",
        )}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}

export function DistanceUnitToggle({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { unit, setUnit } = useUserLocation();

  return (
    <div
      role="group"
      aria-label={t("common.distanceUnit")}
      className={cn(
        "inline-flex shrink-0 rounded-full border border-[var(--border)] bg-[var(--secondary)] p-0.5 text-xs font-bold",
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={unit === "km"}
        onClick={() => setUnit("km")}
        className={cn(
          "min-w-[38px] rounded-full px-2.5 py-1 text-center transition-colors cursor-pointer",
          unit === "km"
            ? "bg-[var(--stage)] text-[var(--stage-foreground)] shadow-xs"
            : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
        )}
      >
        {t("common.unitKm")}
      </button>
      <button
        type="button"
        aria-pressed={unit === "mi"}
        onClick={() => setUnit("mi")}
        className={cn(
          "min-w-[38px] rounded-full px-2.5 py-1 text-center transition-colors cursor-pointer",
          unit === "mi"
            ? "bg-[var(--stage)] text-[var(--stage-foreground)] shadow-xs"
            : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
        )}
      >
        {t("common.unitMi")}
      </button>
    </div>
  );
}
