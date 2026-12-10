import { Link } from "@tanstack/react-router";
import { useTranslation } from "@festita/i18n";
import { ADMIN_PAGES, type AdminPagePath } from "@/lib/admin-metrics";
import { cn } from "@/lib/utils";

/** Links between the team-only pages, shown in each one's header. */
export function AdminNav({ current }: { current: AdminPagePath }) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("metrics.adminNav.label")} className="flex gap-1 rounded-full bg-[var(--secondary)] p-1">
      {ADMIN_PAGES.map((page) => {
        const active = page.to === current;
        return (
          <Link
            key={page.to}
            to={page.to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center rounded-full px-3.5 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
              active
                ? "bg-[var(--card)] text-[var(--foreground)] shadow-[var(--shadow-card)]"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
            )}
          >
            {t(page.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
