import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, Compass, Flag, PlusCircle, User } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

/** The full-screen event chat owns the whole viewport on phones: no bottom nav, no footer. */
export function isFullScreenChatPath(pathname: string): boolean {
  return /^\/e\/[^/]+\/chat\/?$/.test(pathname);
}

export function MobileBottomNav() {
  const { t } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user } = useAuth();

  const allTabs = [
    { to: "/discover", label: t("common.discover"), icon: Compass, signedInOnly: false },
    { to: "/comunidades", label: t("common.communities"), icon: Flag, signedInOnly: false },
    { to: "/create", label: t("common.create"), icon: PlusCircle, signedInOnly: false },
    { to: "/calendar", label: t("common.calendar"), icon: CalendarDays, signedInOnly: true },
    { to: "/profile", label: t("common.profile"), icon: User, signedInOnly: false },
  ] as const;
  const tabs = allTabs.filter((tab) => user || !tab.signedInOnly);
  if (isFullScreenChatPath(pathname)) return null;

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 bg-[var(--stage)] px-2 pt-2 md:hidden"
      style={{ paddingBottom: "max(0.65rem, env(safe-area-inset-bottom))" }}
    >
      <div
        className="mx-auto grid max-w-md items-center"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active =
            tab.to === "/comunidades"
              ? pathname.startsWith("/comunidades") || pathname.startsWith("/c/")
              : pathname.startsWith(tab.to);
          return (
            <Link
              key={tab.to}
              to={tab.to}
              className="flex flex-col items-center justify-center gap-1 py-1 text-[11px] font-bold transition-colors"
            >
              <Icon
                className={cn(
                  "h-5 w-5 transition-colors",
                  active ? "text-[var(--primary)]" : "text-[var(--stage-muted)]",
                )}
              />
              <span
                className={cn(
                  "leading-none",
                  active ? "text-[var(--stage-foreground)]" : "text-[var(--stage-muted)]",
                )}
              >
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
