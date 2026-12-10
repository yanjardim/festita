import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { BellOff, Check, EyeOff, ShieldCheck, UserX } from "lucide-react";
import {
  REPORT_REASONS,
  type CreateReportResponse,
  type ReportReason,
  type ReportTargetType,
  type UserSummary,
} from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Textarea } from "../ui/input";

export interface ReportTarget {
  type: ReportTargetType;
  id: string;
  /** Whose content it is: named in the title for profiles, offered for blocking afterwards. */
  person?: UserSummary | null;
  /**
   * Community posts and replies can also go to that community's moderators (their own queue),
   * on top of the Festita team.
   */
  moderators?: { communityName: string; send: (reasonText: string) => Promise<unknown> } | null;
}

function errorMessage(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Report sheet: pick a reason, add optional details, send; then offer to block the person. */
export function ReportDialog({
  target,
  onOpenChange,
  onBlock,
}: {
  target: ReportTarget | null;
  onOpenChange: (open: boolean) => void;
  onBlock?: (person: UserSummary) => void;
}) {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const [reason, setReason] = React.useState<ReportReason | null>(null);
  const [details, setDetails] = React.useState("");
  const [alsoModerators, setAlsoModerators] = React.useState(true);
  const [result, setResult] = React.useState<CreateReportResponse | null>(null);
  const reasonGroupId = React.useId();

  React.useEffect(() => {
    if (!target) return;
    setReason(null);
    setDetails("");
    setAlsoModerators(true);
    setResult(null);
  }, [target]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!target || !reason) throw new Error(t("safety.errorGeneric"));
      const trimmed = details.trim();
      const res = await getApiClient().createReport({
        targetType: target.type,
        targetId: target.id,
        reason,
        details: trimmed || undefined,
      });
      if (target.moderators && alsoModerators && !res.deduped) {
        const label = t(`safety.reasons.${reason}.label`);
        // The community queue is best effort: the platform report already landed.
        await target.moderators.send(trimmed ? `${label}: ${trimmed}` : label).catch(() => undefined);
      }
      return res;
    },
    onSuccess: setResult,
    onError: (err) => toast(errorMessage(err, t("safety.errorGeneric")), "error"),
  });

  const person = target?.person ?? null;
  const canOfferBlock = Boolean(person && onBlock && user && person.id !== user.id);
  const title = target ? t(`safety.reportTitle.${target.type}`, { name: person?.displayName ?? "" }) : "";

  return (
    <Dialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {result ? (
          <div className="flex flex-col items-center gap-3 py-2 text-center" role="status">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--going)] text-[var(--going-foreground)] shadow-[var(--shadow-card)]">
              <Check className="h-7 w-7" strokeWidth={3} aria-hidden="true" />
            </span>
            <DialogTitle>{t("safety.reportDialog.sentTitle")}</DialogTitle>
            <DialogDescription className="max-w-sm text-[15px] leading-relaxed">
              {result.deduped ? t("safety.reportDialog.duplicateBody") : t("safety.reportDialog.sentBody")}
            </DialogDescription>
            <div className="mt-2 flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-center">
              {canOfferBlock && person && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onBlock?.(person);
                  }}
                >
                  <UserX className="h-4 w-4" />
                  {t("safety.reportDialog.blockToo", { name: person.displayName })}
                </Button>
              )}
              <Button type="button" variant="ink" onClick={() => onOpenChange(false)}>
                {t("common.done")}
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (reason && !mutation.isPending) mutation.mutate();
            }}
          >
            <DialogHeader className="pr-8">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{t("safety.reportDialog.description")}</DialogDescription>
            </DialogHeader>

            <fieldset>
              <legend id={reasonGroupId} className="mb-2 text-sm font-bold text-[var(--foreground)]">
                {t("safety.reportDialog.reasonLegend")}
              </legend>
              <div role="radiogroup" aria-labelledby={reasonGroupId} className="flex flex-col gap-1.5">
                {REPORT_REASONS.map((value) => {
                  const selected = reason === value;
                  return (
                    <label
                      key={value}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors",
                        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)]",
                        selected
                          ? "border-[var(--primary)] bg-[var(--fiesta-tint)]"
                          : "border-[var(--border)] hover:bg-[var(--secondary)]",
                      )}
                    >
                      <input
                        type="radio"
                        name="report-reason"
                        value={value}
                        checked={selected}
                        onChange={() => setReason(value)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                          selected ? "border-[var(--primary)]" : "border-[var(--border-strong)]",
                        )}
                      >
                        {selected && <span className="h-2 w-2 rounded-full bg-[var(--primary)]" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-[var(--foreground)]">
                          {t(`safety.reasons.${value}.label`)}
                        </span>
                        <span className="block text-xs leading-snug text-[var(--muted-foreground)]">
                          {t(`safety.reasons.${value}.hint`)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <label className="mt-4 block">
              <span className="mb-1.5 block text-sm font-bold text-[var(--foreground)]">
                {t("safety.reportDialog.detailsLabel")}
              </span>
              <Textarea
                value={details}
                maxLength={1000}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={t("safety.reportDialog.detailsPlaceholder")}
                className="min-h-[80px]"
              />
            </label>

            {target?.moderators && (
              <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-sm text-[var(--foreground)]">
                <input
                  type="checkbox"
                  checked={alsoModerators}
                  onChange={(e) => setAlsoModerators(e.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                {t("safety.reportDialog.alsoModerators", { community: target.moderators.communityName })}
              </label>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!reason || mutation.isPending}>
                {mutation.isPending ? t("safety.reportDialog.sending") : t("safety.reportDialog.submit")}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Confirmation that spells out what blocking does before it happens. */
export function BlockDialog({
  person,
  onOpenChange,
  onBlocked,
}: {
  person: UserSummary | null;
  onOpenChange: (open: boolean) => void;
  onBlocked?: (person: UserSummary) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useAuth();
  const mutation = useMutation({
    mutationFn: (target: UserSummary) => getApiClient().blockUser(target.id),
    onSuccess: (_res, target) => {
      toast(t("safety.blockDialog.blockedToast", { name: target.displayName }), "success");
      onOpenChange(false);
      onBlocked?.(target);
    },
    onError: (err) => toast(errorMessage(err, t("safety.errorGeneric")), "error"),
  });

  const effects = [
    { icon: EyeOff, text: t("safety.blockDialog.hideContent") },
    { icon: BellOff, text: t("safety.blockDialog.noNotifications") },
    { icon: UserX, text: t("safety.blockDialog.endFriendship") },
    { icon: ShieldCheck, text: t("safety.blockDialog.notNotified") },
  ];

  return (
    <Dialog open={Boolean(person)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader className="pr-8">
          <DialogTitle>{t("safety.blockDialog.title", { name: person?.displayName ?? "" })}</DialogTitle>
          <DialogDescription>{t("safety.blockDialog.intro")}</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-3">
          {effects.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3 text-sm leading-snug text-[var(--foreground)]">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-foreground)]" aria-hidden="true" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!person || mutation.isPending}
            onClick={() => person && mutation.mutate(person)}
          >
            {mutation.isPending ? t("safety.blockDialog.blocking") : t("safety.blockDialog.confirm")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Report and block from anywhere: call `report(target)` or `block(person)` from a menu item and
 * render `dialogs` once in the component.
 */
export function useSafetyActions(options: { onBlocked?: (person: UserSummary) => void } = {}) {
  const [reportTarget, setReportTarget] = React.useState<ReportTarget | null>(null);
  const [blockTarget, setBlockTarget] = React.useState<UserSummary | null>(null);
  const { onBlocked } = options;

  const dialogs = (
    <>
      <ReportDialog
        target={reportTarget}
        onOpenChange={(open) => !open && setReportTarget(null)}
        onBlock={setBlockTarget}
      />
      <BlockDialog person={blockTarget} onOpenChange={(open) => !open && setBlockTarget(null)} onBlocked={onBlocked} />
    </>
  );

  return { report: setReportTarget, block: setBlockTarget, dialogs };
}
