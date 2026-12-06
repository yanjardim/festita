import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, Camera, Compass, LogOut, Moon, Plus, Settings, Sun, Users } from "lucide-react";
import { FestitaLogo } from "./FestitaLogo";
import { UserAvatar } from "./UserAvatar";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function Header() {
  const { user, logout, uploadAvatar, toast } = useAuth();
  const { theme, toggleTheme } = useTheme();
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
      toast(err instanceof Error ? err.message : "Could not upload photo.", "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const navItems = [
    { to: "/discover", label: "Discover", icon: Compass },
    { to: "/calendar", label: "Calendar", icon: CalendarDays },
    { to: "/friends", label: "Friends", icon: Users },
  ] as const;

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[var(--stage)]/95 text-[var(--stage-foreground)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-7">
          <Link to="/" className="focus-visible:outline-none">
            <FestitaLogo onDark />
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.to);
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

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/6 text-[var(--stage-foreground)] transition-colors hover:bg-white/14 cursor-pointer"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <Button asChild size="sm" className="h-9 rounded-full px-4">
            <Link to="/create">
              <Plus className="h-4 w-4" />
              <span>Create event</span>
            </Link>
          </Button>

          {user ? (
            <>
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
                    className="flex h-9 items-center gap-2 rounded-full border border-white/18 bg-white/10 pl-1.5 pr-3 text-sm font-semibold text-[var(--stage-foreground)] transition-colors hover:bg-white/16 cursor-pointer"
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
                    <UserAvatar
                      name={user.displayName}
                      avatarUrl={user.avatarUrl}
                      size="lg"
                    />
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
                      Profile &amp; settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={uploadingPhoto}
                    onSelect={() => fileInputRef.current?.click()}
                  >
                    <Camera className="h-4 w-4" />
                    {uploadingPhoto ? "Uploading photo..." : "Change profile photo"}
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/calendar" className="w-full">
                      <CalendarDays className="h-4 w-4" />
                      Calendar
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/friends" className="w-full">
                      <Users className="h-4 w-4" />
                      Friends
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void logout()} className="text-[var(--destructive)]">
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <Link
              to="/auth"
              className="inline-flex h-9 items-center justify-center rounded-full border border-white/20 bg-white/8 px-4 text-xs font-semibold text-[var(--stage-foreground)] transition-colors hover:bg-white/16"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>

      {/* Mobile web quick nav bar */}
      <div className="flex items-center justify-around border-t border-white/10 bg-[var(--stage-elevated)] px-2 py-1.5 md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                active
                  ? "bg-[var(--primary)] text-white"
                  : "text-[var(--stage-muted)] hover:text-white",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </Link>
          );
        })}
        {user && (
          <Link
            to="/profile"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
              pathname.startsWith("/profile")
                ? "bg-[var(--primary)] text-white"
                : "text-[var(--stage-muted)] hover:text-white",
            )}
          >
            <Settings className="h-3.5 w-3.5" />
            Profile
          </Link>
        )}
      </div>
    </header>
  );
}
