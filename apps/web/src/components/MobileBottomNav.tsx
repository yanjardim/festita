import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, Compass, PlusCircle, User, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/discover", label: "Discover", icon: Compass },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/create", label: "Create", icon: PlusCircle },
  { to: "/friends", label: "Friends", icon: Users },
  { to: "/profile", label: "Profile", icon: User },
] as const;

export function MobileBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 bg-[var(--stage)] px-2 pt-2 md:hidden"
      style={{ paddingBottom: "max(0.65rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto grid max-w-md grid-cols-5 items-center">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = pathname.startsWith(tab.to);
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
