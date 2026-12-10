import { Flag, MoreHorizontal, UserX } from "lucide-react";
import type { UserSummary } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { useSafetyActions, type ReportTarget } from "./SafetyDialogs";

/**
 * "More" overflow for a whole page (event, community, person): report it and, when a person is
 * behind it, block them. Renders nothing for signed-out visitors or on your own content.
 */
export function SafetyMenuButton({
  target,
  blockPerson,
  tone = "plain",
  className,
  onBlocked,
}: {
  target: ReportTarget;
  /** Offer "Block {name}" for this person. */
  blockPerson?: UserSummary | null;
  /** `stage` sits on the dark hospitality band; `plain` on the paper canvas. */
  tone?: "stage" | "plain";
  className?: string;
  onBlocked?: (person: UserSummary) => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const safety = useSafetyActions({ onBlocked });
  if (!user || target.person?.id === user.id) return null;
  const canBlock = blockPerson && blockPerson.id !== user.id;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("safety.moreActions")}
            title={t("safety.moreActions")}
            className={cn(
              "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
              tone === "stage"
                ? "h-11 w-11 border border-white/28 text-[var(--stage-foreground)] hover:bg-white/10"
                : "h-8 w-8 border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]",
              className,
            )}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[200px]">
          <DropdownMenuItem onSelect={() => safety.report(target)}>
            <Flag className="h-4 w-4" />
            {target.type === "user" && target.person
              ? t("safety.reportPerson", { name: target.person.displayName })
              : t("safety.report")}
          </DropdownMenuItem>
          {canBlock && (
            <DropdownMenuItem onSelect={() => safety.block(blockPerson)} className="text-[var(--destructive)]">
              <UserX className="h-4 w-4" />
              {t("safety.blockPerson", { name: blockPerson.displayName })}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {safety.dialogs}
    </>
  );
}
