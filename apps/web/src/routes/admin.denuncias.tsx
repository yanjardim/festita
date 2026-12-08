import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, EyeOff, Flag, ShieldAlert, ShieldCheck, UserX } from "lucide-react";
import {
  REMOVABLE_REPORT_TARGET_TYPES,
  REPORT_TARGET_TYPES,
  type AdminReportDto,
  type ReportStatus,
  type ReportTargetType,
} from "@festita/shared";
import { formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { buildSeoHead } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { AdminNav } from "@/components/AdminNav";
import { RequireAuth } from "@/components/RequireAuth";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/admin/denuncias")({
  head: () =>
    buildSeoHead({
      title: "Denúncias — Festita",
      description: "Fila de moderação da equipe do Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: () => (
    <RequireAuth>
      <AdminReportsPage />
    </RequireAuth>
  ),
});

type StatusFilter = ReportStatus | "all";
const STATUS_FILTERS: StatusFilter[] = ["open", "resolved", "dismissed", "all"];
// event_comment is stored as event_chat_message, so it never needs its own filter.
const TYPE_FILTERS = REPORT_TARGET_TYPES.filter((type) => type !== "event_comment");
const REMOVABLE = new Set<string>(REMOVABLE_REPORT_TARGET_TYPES);
const DAY_MS = 24 * 60 * 60 * 1000;

function useRelativeAge() {
  const { locale } = useFestitaLocale();
  const rtf = React.useMemo(() => new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "short" }), [locale]);
  return (iso: string) => {
    const minutes = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60_000));
    if (minutes < 60) return rtf.format(-minutes, "minute");
    const hours = Math.round(minutes / 60);
    if (hours < 48) return rtf.format(-hours, "hour");
    return rtf.format(-Math.round(hours / 24), "day");
  };
}

function AdminReportsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [status, setStatus] = React.useState<StatusFilter>("open");
  const [targetType, setTargetType] = React.useState<ReportTargetType | "">("");

  const adminQuery = useQuery({
    queryKey: ["admin", "me", user?.id],
    queryFn: () => getApiClient().getAdminStatus(),
    staleTime: 5 * 60_000,
  });
  const isAdmin = adminQuery.data?.isAdmin === true;

  const reportsQuery = useQuery({
    queryKey: ["admin", "reports", status, targetType],
    queryFn: ({ signal }) =>
      getApiClient().listAdminReports({ status, targetType: targetType || undefined, limit: 100 }, { signal }),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });

  if (adminQuery.isLoading) {
    return <div className="min-h-[60vh] bg-[var(--background)]" aria-hidden="true" />;
  }

  if (!isAdmin) {
    return (
      <div className="bg-[var(--background)]">
        <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
          <ShieldAlert className="h-8 w-8 text-[var(--muted-foreground)]" aria-hidden="true" />
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em]">{t("safety.admin.forbiddenTitle")}</h1>
          <p className="text-sm text-[var(--muted-foreground)]">{t("safety.admin.forbiddenBody")}</p>
        </div>
      </div>
    );
  }

  const counts = reportsQuery.data?.counts;
  const reports = reportsQuery.data?.reports ?? [];

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:py-10">
        <header className="flex flex-col-reverse gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="font-display text-[32px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--foreground)]">
              {t("safety.admin.title")}
            </h1>
            <p className="mt-1 max-w-[60ch] text-sm text-[var(--muted-foreground)]">{t("safety.admin.subtitle")}</p>
          </div>
          <AdminNav current="/admin/denuncias" />
        </header>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label={t("safety.admin.title")} className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((value) => {
              const selected = status === value;
              const count = value !== "all" ? counts?.[value] : undefined;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setStatus(value)}
                  className={cn(
                    "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
                    selected
                      ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)]"
                      : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]",
                  )}
                >
                  {t(`safety.admin.status.${value}`)}
                  {count !== undefined && (
                    <span
                      className={cn(
                        "tabular-nums",
                        value === "open" && count > 0 && !selected
                          ? "text-[var(--primary)]"
                          : selected
                            ? "text-[var(--stage-foreground)]/75"
                            : "text-[var(--muted-foreground)]",
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <label className="flex items-center gap-2 text-sm font-bold">
            {t("safety.admin.typeFilter")}
            <select
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as ReportTargetType | "")}
              className="h-9 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 text-sm font-semibold text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              <option value="">{t("safety.admin.typeAll")}</option>
              {TYPE_FILTERS.map((type) => (
                <option key={type} value={type}>
                  {t(`safety.admin.targetTypes.${type}`)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-5 space-y-3">
          {reportsQuery.isLoading ? (
            <p className="py-10 text-center text-sm text-[var(--muted-foreground)]">{t("common.loading")}</p>
          ) : reportsQuery.isError ? (
            <Card className="flex flex-col items-center gap-3 p-8 text-center">
              <p className="text-sm font-bold">{t("safety.admin.loadError")}</p>
              <Button size="sm" variant="outline" onClick={() => void reportsQuery.refetch()}>
                {t("safety.admin.retry")}
              </Button>
            </Card>
          ) : reports.length === 0 ? (
            <Card className="flex flex-col items-center gap-2 border-dashed p-10 text-center">
              <ShieldCheck className="h-7 w-7 text-[var(--going)]" aria-hidden="true" />
              <p className="text-sm font-bold">
                {status === "open" ? t("safety.admin.emptyOpen") : t("safety.admin.empty")}
              </p>
            </Card>
          ) : (
            reports.map((report) => <ReportCard key={report.id} report={report} />)
          )}
        </div>
      </div>
    </div>
  );
}

function ReportCard({ report }: { report: AdminReportDto }) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const { toast } = useAuth();
  const queryClient = useQueryClient();
  const age = useRelativeAge();
  const [note, setNote] = React.useState("");
  const { target } = report;
  const author = target.author;
  const isOpen = report.status === "open";
  const overdue = isOpen && Date.now() - Date.parse(report.createdAt) > DAY_MS;
  const moderatorNote = note.trim() || undefined;

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
  const onError = (err: unknown) => toast(err instanceof Error ? err.message : t("safety.errorGeneric"), "error");

  const update = useMutation({
    mutationFn: (status: "resolved" | "dismissed") =>
      getApiClient().updateAdminReport(report.id, {
        status,
        resolution: status === "dismissed" ? "no_violation" : undefined,
        moderatorNote,
      }),
    onSuccess: (_res, status) => {
      toast(status === "resolved" ? t("safety.admin.resolvedToast") : t("safety.admin.dismissedToast"), "success");
      refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () =>
      getApiClient().removeReportedContent({
        targetType: report.targetType as (typeof REMOVABLE_REPORT_TARGET_TYPES)[number],
        targetId: report.targetId,
        reportId: report.id,
        moderatorNote,
      }),
    onSuccess: () => {
      toast(t("safety.admin.removedToast"), "success");
      refresh();
    },
    onError,
  });
  const suspend = useMutation({
    mutationFn: (userId: string) => getApiClient().suspendUser(userId, { reason: moderatorNote, reportId: report.id }),
    onSuccess: () => {
      toast(t("safety.admin.suspendedToast", { name: author?.displayName ?? "" }), "success");
      refresh();
    },
    onError,
  });
  const unsuspend = useMutation({
    mutationFn: (userId: string) => getApiClient().unsuspendUser(userId),
    onSuccess: () => {
      toast(t("safety.admin.unsuspendedToast", { name: author?.displayName ?? "" }), "success");
      refresh();
    },
    onError,
  });
  const busy = update.isPending || remove.isPending || suspend.isPending || unsuspend.isPending;
  const canRemove = isOpen && REMOVABLE.has(report.targetType) && target.exists && !target.removed;

  return (
    <Card className={cn("p-4 sm:p-5", overdue && "border-[var(--primary)]/60")}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[var(--foreground)]">
          <Flag className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
          {t(`safety.reasons.${report.reason}.label`)}
        </span>
        <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 font-bold text-[var(--foreground)]">
          {t(`safety.admin.targetTypes.${report.targetType}`)}
        </span>
        <time dateTime={report.createdAt} className="font-medium tabular-nums text-[var(--muted-foreground)]">
          {age(report.createdAt)}
        </time>
        {overdue && (
          <span className="rounded-full bg-[var(--fiesta-tint)] px-2 py-0.5 font-bold text-[var(--fiesta-deep)]">
            {t("safety.admin.overdue")}
          </span>
        )}
        {isOpen && report.openReportsOnTarget > 1 && (
          <span className="font-bold text-[var(--foreground)]">
            {t("safety.admin.openOnTarget", { count: report.openReportsOnTarget })}
          </span>
        )}
      </div>

      {/* The reported content, inline */}
      <div className="mt-3 rounded-xl border-l-[3px] border-[var(--primary)] bg-[var(--secondary)]/60 px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {target.title && <p className="text-sm font-bold text-[var(--foreground)]">{target.title}</p>}
          {target.context && <p className="text-xs text-[var(--muted-foreground)]">{target.context}</p>}
          {(!target.exists || target.removed) && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--card)] px-2 py-0.5 text-[11px] font-bold text-[var(--muted-foreground)]">
              <EyeOff className="h-3 w-3" aria-hidden="true" />
              {target.exists ? t("safety.admin.removedBadge") : t("safety.admin.deletedBadge")}
            </span>
          )}
        </div>
        {target.excerpt && (
          <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-[var(--foreground)]">
            {target.excerpt}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          {author ? (
            <span className="inline-flex min-w-0 items-center gap-2 text-xs">
              <UserAvatar name={author.displayName} avatarUrl={author.avatarUrl} size="xs" tone="neutral" />
              <span className="truncate font-bold text-[var(--foreground)]">{author.displayName}</span>
              <span className="truncate text-[var(--muted-foreground)]">@{author.handle}</span>
              {author.suspended && (
                <span className="rounded-full bg-[var(--destructive)] px-2 py-0.5 text-[11px] font-bold text-[var(--destructive-foreground)]">
                  {t("safety.admin.suspendedBadge")}
                </span>
              )}
            </span>
          ) : (
            <span className="text-xs text-[var(--muted-foreground)]">{t("safety.admin.guestAuthor")}</span>
          )}
          {target.linkPath && target.exists && !target.removed && (
            <a
              href={target.linkPath}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
            >
              {t("safety.admin.openContent")}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <div className="mt-3 text-sm">
        <p className="text-xs text-[var(--muted-foreground)]">
          {report.reporter
            ? t("safety.admin.reportedBy", { name: `${report.reporter.displayName} (@${report.reporter.handle})` })
            : t("safety.admin.reporterDeleted")}
        </p>
        {report.details && (
          <p className="mt-1 whitespace-pre-wrap break-words text-[var(--foreground)]">“{report.details}”</p>
        )}
      </div>

      {isOpen ? (
        <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
          <Input
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("safety.admin.notePlaceholder")}
            className="h-9"
          />
          <div className="flex flex-wrap gap-2">
            {canRemove && (
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => window.confirm(t("safety.admin.confirmRemove")) && remove.mutate()}
              >
                <EyeOff className="h-3.5 w-3.5" />
                {t("safety.admin.removeContent")}
              </Button>
            )}
            {author && !author.suspended && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                className="text-[var(--destructive)]"
                onClick={() =>
                  window.confirm(t("safety.admin.confirmSuspend", { name: author.displayName })) &&
                  suspend.mutate(author.id)
                }
              >
                <UserX className="h-3.5 w-3.5" />
                {t("safety.admin.suspendAuthor", { name: author.displayName })}
              </Button>
            )}
            <Button size="sm" variant="ink" disabled={busy} onClick={() => update.mutate("resolved")}>
              {t("safety.admin.resolve")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => update.mutate("dismissed")}>
              {t("safety.admin.dismiss")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-xs text-[var(--muted-foreground)]">
          <p>
            <strong className="text-[var(--foreground)]">
              {report.resolution ? t(`safety.admin.resolutions.${report.resolution}`) : t(`safety.admin.status.${report.status}`)}
            </strong>
            {report.resolvedAt && (
              <>
                {" — "}
                {formatShortDate(report.resolvedAt, locale)} {formatTime24(report.resolvedAt, locale)}
              </>
            )}
            {report.resolvedBy && <> {t("safety.admin.by", { name: report.resolvedBy.displayName })}</>}
            {report.moderatorNote && <span className="mt-0.5 block text-[var(--foreground)]">{report.moderatorNote}</span>}
          </p>
          {author?.suspended && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => unsuspend.mutate(author.id)}>
              {t("safety.admin.unsuspendAuthor", { name: author.displayName })}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
