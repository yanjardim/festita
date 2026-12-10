import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, Camera, Compass, Flag, LogOut, Plus, Settings, Ticket, Users } from "lucide-react";
import { useTranslation } from "@festita/i18n";
import { FestitaLogo } from "./FestitaLogo";
import { UserAvatar } from "./UserAvatar";
import { NotificationBell } from "./communities/NotificationBell";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

export function Header() {
  const { t } = useTranslation();
  const { user, logout, uploadAvatar, toast } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    try {
      await uploadAvatar(file);
    } catch (err) {
      toast(err instanceof Error ? err.message : t("create.uploadFailedTitle"), "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const navItems = [
    { to: "/discover", label: t("common.discover"), icon: Compass, public: true },
    { to: "/comunidades", label: t("common.communities"), icon: Flag, public: true },
    { to: "/calendar", label: t("common.calendar"), icon: CalendarDays, public: false },
    { to: "/friends", label: t("common.friends"), icon: Users, public: false },
  ] as const;
  // Schedule and friends are only for signed-in users.
  const visibleNavItems = user ? navItems : navItems.filter((item) => item.public);

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[var(--stage)]/95 text-[var(--stage-foreground)] backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 md:h-16">
        <div className="flex items-center gap-7">
          <Link to="/" className="focus-visible:outline-none">
            <FestitaLogo onDark />
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.to === "/comunidades"
                  ? pathname.startsWith("/comunidades") || pathname.startsWith("/c/")
                  : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors",
                    active
                      ? "bg-white/14 text-[var(--stage-foreground)]"
                      : "text-[var(--stage-muted)] hover:bg-white/8 hover:text-[var(--stage-foreground)]",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <Button asChild size="sm" className="hidden h-9 rounded-full px-4 md:inline-flex">
            <Link to="/create" search={{ source: "header" }}>
              <Plus className="h-4 w-4" />
              <span>{t("common.createEvent")}</span>
            </Link>
          </Button>

          {user ? (
            <>
              <NotificationBell />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handlePhotoChange(e)}
                className="hidden"
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-9 items-center gap-2 rounded-full border border-white/18 bg-white/10 pl-1.5 pr-1.5 text-sm font-semibold text-[var(--stage-foreground)] transition-colors hover:bg-white/16 cursor-pointer sm:pr-3"
                  >
                    <UserAvatar
                      name={user.displayName}
                      avatarUrl={user.avatarUrl}
                      size="sm"
                      className="ring-1 ring-white/30"
                    />
                    <span className="hidden sm:inline">{user.displayName.split(" ")[0]}</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="flex items-center gap-2.5 px-2.5 py-2">
                    <UserAvatar name={user.displayName} avatarUrl={user.avatarUrl} size="lg" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[var(--foreground)]">
                        {user.displayName}
                      </p>
                      <p className="truncate text-xs text-[var(--muted-foreground)]">
                        @{user.handle}
                      </p>
                    </div>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/profile" className="w-full">
                      <Settings className="h-4 w-4" />
                      {t("common.profileAndSettings")}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={uploadingPhoto}
                    onSelect={() => fileInputRef.current?.click()}
                  >
                    <Camera className="h-4 w-4" />
                    {uploadingPhoto ? t("common.uploadingPhoto") : t("common.changeProfilePhoto")}
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/tickets" className="w-full">
                      <Ticket className="h-4 w-4" />
                      {t("tickets.myTickets")}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/calendar" className="w-full">
                      <CalendarDays className="h-4 w-4" />
                      {t("common.calendar")}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/friends" className="w-full">
                      <Users className="h-4 w-4" />
                      {t("common.friends")}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => void logout()}
                    className="text-[var(--destructive)]"
                  >
                    <LogOut className="h-4 w-4" />
                    {t("common.signOut")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <Link
              to="/auth"
              className="inline-flex h-9 items-center justify-center rounded-full border border-white/20 bg-white/8 px-3.5 text-xs font-semibold text-[var(--stage-foreground)] transition-colors hover:bg-white/16"
            >
              {t("common.signIn")}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
