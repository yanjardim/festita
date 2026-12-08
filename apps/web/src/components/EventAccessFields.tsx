import * as React from "react";
import { Check, Globe, Mail, Ticket, Users } from "lucide-react";
import type { EventVisibility } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const PERSONAL_VISIBILITY_OPTIONS: ReadonlyArray<{
  value: EventVisibility;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "public", icon: Globe },
  { value: "friends", icon: Users },
  { value: "invite_only", icon: Mail },
];

const COMMUNITY_VISIBILITY_OPTIONS: ReadonlyArray<{
  value: EventVisibility;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "public", icon: Globe },
  { value: "members_only", icon: Users },
  { value: "invite_only", icon: Mail },
];

interface EventAccessFieldsProps {
  visibility: EventVisibility;
  onVisibilityChange: (value: EventVisibility) => void;
  capacity: string;
  onCapacityChange: (value: string) => void;
  isCommunityEvent?: boolean;
}

export function EventAccessFields({
  visibility,
  onVisibilityChange,
  capacity,
  onCapacityChange,
  isCommunityEvent = false,
}: EventAccessFieldsProps) {
  const { t } = useTranslation();
  const visibilityOptions = isCommunityEvent ? COMMUNITY_VISIBILITY_OPTIONS : PERSONAL_VISIBILITY_OPTIONS;
  const visibilityLabelId = React.useId();
  const capacityInputId = React.useId();
  const hasCapacity = capacity.trim().length > 0;

  return (
    <div className="space-y-4">
      <div>
        <label
          id={visibilityLabelId}
          className="mb-2 block text-xs font-bold text-[var(--foreground)]"
        >
          {t("create.visibilityLabel")}
        </label>

        <div
          role="radiogroup"
          aria-labelledby={visibilityLabelId}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          {visibilityOptions.map(({ value, icon: Icon }) => {
            const selected = visibility === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onVisibilityChange(value)}
                className={cn(
                  "group relative flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)] sm:flex-col sm:items-start sm:gap-2 sm:p-3",
                  selected
                    ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)] shadow-[var(--shadow-card)] dark:border-[var(--primary)]/70 dark:bg-[var(--secondary)] dark:text-[var(--foreground)]"
                    : "border-[var(--border)] bg-[var(--background)]/75 text-[var(--foreground)] hover:border-[var(--border-strong)] hover:bg-[var(--secondary)]/65",
                )}
              >
                <div className="flex shrink-0 items-center justify-between sm:w-full">
                  <span
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-lg transition-colors",
                      selected
                        ? "bg-[var(--stage-foreground)]/12 text-[var(--accent)] dark:bg-[var(--primary)]/15 dark:text-[var(--primary)]"
                        : "bg-[var(--secondary)] text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>

                  <span
                    aria-hidden="true"
                    className={cn(
                      "hidden h-4 w-4 items-center justify-center rounded-full transition-colors sm:flex",
                      selected
                        ? "bg-[var(--accent)] text-[var(--stage)] dark:bg-[var(--primary)] dark:text-[var(--primary-foreground)]"
                        : "border border-[var(--border-strong)] bg-transparent",
                    )}
                  >
                    {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </span>
                </div>

                <div className="min-w-0 flex-1 sm:w-full">
                  <p className="whitespace-nowrap text-[13px] font-bold leading-tight">
                    {t(`visibility.${value}`)}
                  </p>
                  <p
                    className={cn(
                      "mt-0.5 text-[11px] leading-snug",
                      selected
                        ? "text-[var(--stage-muted)] dark:text-[var(--muted-foreground)]"
                        : "text-[var(--muted-foreground)]",
                    )}
                  >
                    {t(`create.visibilityHints.${value}`)}
                  </p>
                </div>

                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors sm:hidden",
                    selected
                      ? "bg-[var(--accent)] text-[var(--stage)] dark:bg-[var(--primary)] dark:text-[var(--primary-foreground)]"
                      : "border border-[var(--border-strong)] bg-transparent",
                  )}
                >
                  {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2.5">
          <Ticket className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
          <div className="min-w-0">
            <label
              htmlFor={capacityInputId}
              className="block cursor-pointer text-sm font-bold text-[var(--foreground)]"
            >
              {t("create.capacityTitle")}
            </label>
            <p className="text-xs text-[var(--muted-foreground)]">{t("create.capacitySub")}</p>
          </div>
        </div>

        <div className="relative w-full shrink-0 sm:w-36">
          <Input
            id={capacityInputId}
            type="number"
            min={1}
            inputMode="numeric"
            placeholder={t("create.capacityPlaceholder")}
            value={capacity}
            onChange={(e) => onCapacityChange(e.target.value)}
            className={cn(
              "h-10 bg-[var(--card)] font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
              hasCapacity && "pr-14",
            )}
          />
          {hasCapacity && (
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-medium text-[var(--muted-foreground)]">
              {t("create.capacityUnit")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
