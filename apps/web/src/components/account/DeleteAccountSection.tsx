import * as React from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { ApiError } from "@festita/api-client";
import type { AccountDeletionBlockerDto } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const BLOCKERS_KEY = ["account", "deletion-blockers"] as const;

/** Profile danger zone: permanent account deletion behind a password confirmation. */
export function DeleteAccountSection() {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);

  return (
    <Card className="border-[var(--destructive)]/30 p-5">
      <h2 className="font-display text-lg font-extrabold text-[var(--foreground)]">{t("account.delete.sectionTitle")}</h2>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">{t("account.delete.sectionBody")}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => setOpen(true)}
          className="border-[var(--destructive)]/40 text-[var(--destructive)] hover:bg-[var(--destructive)]/10"
        >
          <Trash2 className="h-4 w-4" />
          {t("account.delete.openButton")}
        </Button>
        <Link
          to="/privacidade"
          hash="excluir-conta"
          className="text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:underline"
        >
          {t("account.delete.learnMore")}
        </Link>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open ? <DeleteAccountDialogBody onCancel={() => setOpen(false)} /> : null}</DialogContent>
      </Dialog>
    </Card>
  );
}

function BlockerList({ blockers }: { blockers: AccountDeletionBlockerDto[] }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="rounded-2xl border border-[var(--accent)]/50 bg-[var(--accent)]/10 p-4">
      <p className="text-sm font-bold">{t("account.delete.blockedTitle")}</p>
      <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">{t("account.delete.blockedBody")}</p>
      <ul className="mt-3 space-y-3">
        {blockers.map((blocker) => (
          <li key={blocker.code}>
            <p className="text-sm font-semibold">{t(`account.delete.blockers.${blocker.code}`)}</p>
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {blocker.items.map((item) => (
                <li key={item.id}>
                  {blocker.code === "owns_community" ? (
                    <Link
                      to="/c/$slug"
                      params={{ slug: item.slug }}
                      className="inline-block rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--border-strong)]"
                    >
                      {item.name}
                    </Link>
                  ) : (
                    <Link
                      to="/e/$slug"
                      params={{ slug: item.slug }}
                      className="inline-block rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--border-strong)]"
                    >
                      {item.name}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DeleteAccountDialogBody({ onCancel }: { onCancel: () => void }) {
  const { t } = useTranslation();
  const { deleteAccount, toast } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const blockersQuery = useQuery({
    queryKey: BLOCKERS_KEY,
    queryFn: () => getApiClient().getAccountDeletionBlockers(),
    staleTime: 0,
  });
  const blockers = blockersQuery.data?.blockers ?? [];
  const blocked = blockers.length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return setError(t("account.delete.passwordRequired"));
    setDeleting(true);
    setError(null);
    try {
      await deleteAccount(password);
      queryClient.clear();
      toast(t("account.delete.deletedToast"), "success");
      await navigate({ to: "/" });
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_password") {
        setError(t("account.delete.invalidPassword"));
      } else if (err instanceof ApiError && err.status === 409) {
        // Something changed since the dialog opened: show the up-to-date list.
        await blockersQuery.refetch();
      } else {
        setError(err instanceof Error ? err.message : t("common.tryAgain"));
      }
      setDeleting(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("account.delete.dialogTitle")}</DialogTitle>
        <DialogDescription>{t("account.delete.dialogIntro")}</DialogDescription>
      </DialogHeader>
      <ul className="mb-5 list-disc space-y-1.5 pl-5 text-sm text-[var(--foreground)] marker:text-[var(--destructive)]">
        <li>{t("account.delete.consequenceProfile")}</li>
        <li>{t("account.delete.consequenceEvents")}</li>
        <li>{t("account.delete.consequenceRsvps")}</li>
        <li>{t("account.delete.consequenceContent")}</li>
      </ul>

      {blockersQuery.isPending ? (
        <p role="status" className="text-sm text-[var(--muted-foreground)]">
          {t("account.delete.checking")}
        </p>
      ) : blocked ? (
        <>
          <BlockerList blockers={blockers} />
          <Button type="button" variant="outline" onClick={onCancel} className="mt-4 w-full">
            {t("account.delete.keepAccount")}
          </Button>
        </>
      ) : (
        <form onSubmit={(e) => void submit(e)}>
          <label htmlFor="delete-password" className="mb-1 block text-xs font-bold">
            {t("account.delete.passwordLabel")}
          </label>
          <Input
            id="delete-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "delete-password-error" : undefined}
          />
          {error && (
            <p id="delete-password-error" role="alert" className="mt-2 text-sm font-semibold text-[var(--destructive)]">
              {error}
            </p>
          )}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onCancel} disabled={deleting} className="sm:flex-1">
              {t("account.delete.keepAccount")}
            </Button>
            <Button type="submit" variant="destructive" disabled={deleting || !password} className="sm:flex-1">
              {deleting ? t("account.delete.deleting") : t("account.delete.confirmButton")}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
