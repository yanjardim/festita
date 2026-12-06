import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  CalendarDays,
  Camera,
  ExternalLink,
  Eye,
  Globe,
  LogOut,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { formatShortDate, formatTime24, normalizeLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useAppLocale } from "@/lib/i18n";
import { EventPosterArt } from "@/components/EventPosterArt";
import { UserAvatar } from "@/components/UserAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const VISIBILITY_KEYS = ["public", "friends", "invite_only"] as const;

export const Route = createFileRoute("/profile")({
  component: ProfilePage,
});

function ProfilePage() {
  const { t, i18n } = useTranslation();
  const activeLocale = normalizeLocale(i18n.language);
  const { locale, setLocale } = useAppLocale();
  const { user, updateProfile, uploadAvatar, logout, toast } = useAuth();
  const navigate = useNavigate();

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);

  const [displayName, setDisplayName] = React.useState("");
  const [homeCity, setHomeCity] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const [eventReminders, setEventReminders] = React.useState(true);
  const [friendAlerts, setFriendAlerts] = React.useState(true);
  const [defaultPrivacyIdx, setDefaultPrivacyIdx] = React.useState(0);

  React.useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setHomeCity(user.homeCity ?? "");
      setBio(user.bio ?? "");
    }
  }, [user]);

  const scheduleQuery = useQuery({
    queryKey: ["my-schedule", user?.id],
    queryFn: () => getApiClient().getMySchedule(),
    enabled: Boolean(user),
  });

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    try {
      await uploadAvatar(file);
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      toast(t("profile.nameRequired"), "error");
      return;
    }
    setSaving(true);
    try {
      await updateProfile({
        displayName: displayName.trim(),
        homeCity: homeCity.trim() || null,
        bio: bio.trim() || null,
      });
      toast(t("profile.profileUpdatedToast"), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    await navigate({ to: "/" });
  };

  const languagePill = (
    <div className="inline-flex shrink-0 rounded-full border border-[var(--border)] bg-[var(--secondary)] p-0.5 text-xs font-bold">
      <button
        type="button"
        onClick={() => setLocale("pt-BR")}
        className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
          locale === "pt-BR"
            ? "bg-[var(--stage)] text-[var(--stage-foreground)] shadow-xs"
            : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        }`}
      >
        PT-BR
      </button>
      <button
        type="button"
        onClick={() => setLocale("en")}
        className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
          locale === "en"
            ? "bg-[var(--stage)] text-[var(--stage-foreground)] shadow-xs"
            : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        }`}
      >
        EN
      </button>
    </div>
  );

  if (!user) {
    return (
      <div className="bg-[var(--stage)] pb-4">
        <div className="mx-auto max-w-[1440px] px-0 sm:px-3 lg:px-4">
          <div className="festita-sheet px-4 py-16 text-center">
            <TicketCard className="mx-auto max-w-md p-8">
              <h1 className="font-display text-2xl font-extrabold">{t("profile.title")}</h1>
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                {t("profile.signInPromptWeb")}
              </p>
              <Button asChild className="mt-6 w-full">
                <Link to="/auth">{t("common.signIn")}</Link>
              </Button>
              <div className="mt-6 flex items-center justify-between border-t border-[var(--border)] pt-4 text-left">
                <div className="flex items-center gap-2.5">
                  <Globe className="h-4 w-4 text-[var(--muted-foreground)]" />
                  <span className="text-xs font-bold text-[var(--foreground)]">
                    {t("common.language")}
                  </span>
                </div>
                {languagePill}
              </div>
            </TicketCard>
          </div>
        </div>
      </div>
    );
  }

  const hostingEvents = scheduleQuery.data?.hosting ?? [];
  const goingCount = scheduleQuery.data?.upcoming.length ?? 0;
  const hostingCount = hostingEvents.length;
  const pastCount = scheduleQuery.data?.past.length ?? 0;

  return (
    <div className="bg-[var(--stage)] pb-4">
      <section className="festita-stage">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5 px-4 py-7 sm:px-6">
          <div className="flex items-center gap-4">
            <div className="relative">
              <UserAvatar
                name={user.displayName}
                avatarUrl={user.avatarUrl}
                size="xl"
                className="h-16 w-16 ring-2 ring-white/25"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handlePhotoUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => fileInputRef.current?.click()}
                aria-label={t("common.changeProfilePhoto")}
                className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--stage)] bg-[var(--primary)] text-white hover:opacity-90 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
            </div>
            <div>
              <h1 className="font-display text-2xl font-extrabold text-[var(--stage-foreground)] sm:text-3xl">
                {user.displayName}
              </h1>
              <p className="text-sm font-medium text-[var(--stage-muted)]">
                @{user.handle}
                {user.homeCity ? `, ${user.homeCity}` : ""}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploadingPhoto}
            onClick={() => fileInputRef.current?.click()}
            className="border-white/20 bg-white/10 text-white hover:bg-white/18 hover:text-white"
          >
            <Camera className="h-4 w-4" />
            {uploadingPhoto ? t("common.uploadingPhoto") : t("common.changePhoto")}
          </Button>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
        <div className="festita-sheet px-4 py-6 shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:px-6">
          {/* Activity Counters */}
          <div className="grid grid-cols-3 gap-3">
            <Link
              to="/calendar"
              className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4 text-center transition-colors hover:border-[var(--border-strong)]"
            >
              <p className="tabular-nums font-display text-2xl font-extrabold text-[var(--foreground)]">
                {goingCount}
              </p>
              <p className="text-xs font-semibold text-[var(--muted-foreground)]">
                {t("profile.goingStat")}
              </p>
            </Link>
            <a
              href="#meus-eventos"
              className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4 text-center transition-colors hover:border-[var(--border-strong)]"
            >
              <p className="tabular-nums font-display text-2xl font-extrabold text-[var(--foreground)]">
                {hostingCount}
              </p>
              <p className="text-xs font-semibold text-[var(--muted-foreground)]">
                {t("profile.hostingStat")}
              </p>
            </a>
            <div className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4 text-center">
              <p className="tabular-nums font-display text-2xl font-extrabold text-[var(--foreground)]">
                {pastCount}
              </p>
              <p className="text-xs font-semibold text-[var(--muted-foreground)]">
                {t("profile.attendedStat")}
              </p>
            </div>
          </div>

          {/* My Created & Co-hosted Events */}
          <section id="meus-eventos" className="mt-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-extrabold text-[var(--foreground)]">
                  {t("manage.myEventsTitle")}
                </h2>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {t("manage.myEventsSub")}
                </p>
              </div>
              <Button asChild size="sm">
                <Link to="/create">
                  <Plus className="h-4 w-4" />
                  {t("common.createEvent")}
                </Link>
              </Button>
            </div>

            {hostingEvents.length === 0 ? (
              <Card className="mt-3 border-dashed p-6 text-center">
                <p className="font-display text-base font-bold text-[var(--foreground)]">
                  {t("manage.myEventsEmptyTitle")}
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs text-[var(--muted-foreground)]">
                  {t("manage.myEventsEmptySub")}
                </p>
                <Button asChild size="sm" className="mt-4">
                  <Link to="/create">
                    <Plus className="h-4 w-4" />
                    {t("common.createEvent")}
                  </Link>
                </Button>
              </Card>
            ) : (
              <div className="mt-3 divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)]">
                {hostingEvents.map((evt) => {
                  const isPast = new Date(evt.startsAt).getTime() < Date.now() - 3 * 3600 * 1000;
                  const isPrimaryHost = evt.host.id === user.id;
                  return (
                    <div
                      key={evt.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <Link
                          to="/e/$slug/manage"
                          params={{ slug: evt.slug }}
                          className="h-14 w-20 shrink-0 overflow-hidden rounded-xl border border-[var(--border)]"
                        >
                          <EventPosterArt
                            coverUrl={evt.coverUrl}
                            coverPreset={evt.coverPreset}
                            title={evt.title}
                          />
                        </Link>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="tabular-nums text-xs font-bold text-[var(--primary)]">
                              {t("common.atTime", {
                                date: formatShortDate(evt.startsAt, activeLocale),
                                time: formatTime24(evt.startsAt, activeLocale),
                              })}
                            </span>
                            {evt.status === "cancelled" ? (
                              <Badge variant="destructive">{t("manage.statusCancelled")}</Badge>
                            ) : isPast ? (
                              <Badge variant="outline">{t("manage.statusPast")}</Badge>
                            ) : (
                              <Badge variant="going">{t("manage.statusLive")}</Badge>
                            )}
                            <Badge variant="default">
                              {isPrimaryHost ? t("manage.roleHost") : t("manage.roleCohost")}
                            </Badge>
                          </div>
                          <Link
                            to="/e/$slug/manage"
                            params={{ slug: evt.slug }}
                            className="mt-0.5 block truncate font-display text-base font-bold text-[var(--foreground)] hover:text-[var(--primary)]"
                          >
                            {evt.title}
                          </Link>
                          <p className="tabular-nums truncate text-xs text-[var(--muted-foreground)]">
                            {evt.venueName}, {evt.neighborhood},{" "}
                            {t("common.goingCount", { count: evt.goingCount })}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link to="/e/$slug" params={{ slug: evt.slug }}>
                            <ExternalLink className="h-3.5 w-3.5" />
                            {t("manage.viewEventPage")}
                          </Link>
                        </Button>
                        <Button asChild size="sm">
                          <Link to="/e/$slug/manage" params={{ slug: evt.slug }}>
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            {t("manage.button")}
                          </Link>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Edit Profile Form */}
            <Card className="p-5 lg:col-span-6">
              <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                {t("profile.profileDetails")}
              </h2>
              <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-bold">
                    {t("profile.displayNameLabel")}
                  </label>
                  <Input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t("profile.displayNamePlaceholder")}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-bold">
                    {t("profile.homeCityLabel")}
                  </label>
                  <Input
                    value={homeCity}
                    onChange={(e) => setHomeCity(e.target.value)}
                    placeholder={t("profile.homeCityPlaceholder")}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-bold">{t("profile.bioLabel")}</label>
                  <Textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder={t("profile.bioPlaceholder")}
                  />
                </div>
                <Button type="submit" disabled={saving} className="w-full">
                  {saving ? t("common.saving") : t("common.saveChanges")}
                </Button>
              </form>
            </Card>

            {/* Settings & Account */}
            <div className="space-y-5 lg:col-span-6">
              <Card className="divide-y divide-[var(--border)] overflow-hidden">
                <div className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]">
                      <Globe className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold">{t("common.language")}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {t("common.languageSub")}
                      </p>
                    </div>
                  </div>
                  {languagePill}
                </div>

                <div className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--going-tint)] text-[var(--going)]">
                      <Bell className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold">{t("profile.remindersTitle")}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {t("profile.remindersSub")}
                      </p>
                    </div>
                  </div>
                  <Switch checked={eventReminders} onCheckedChange={setEventReminders} />
                </div>

                <div className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--marigold-tint)] text-[var(--marigold-ink)]">
                      <Users className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold">{t("profile.friendAlertsTitle")}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {t("profile.friendAlertsSub")}
                      </p>
                    </div>
                  </div>
                  <Switch checked={friendAlerts} onCheckedChange={setFriendAlerts} />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setDefaultPrivacyIdx((i) => (i + 1) % VISIBILITY_KEYS.length)
                  }
                  className="flex w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:bg-[var(--background)] cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]">
                      <Eye className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold">{t("profile.defaultVisibilityTitle")}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {t("profile.defaultVisibilitySubWeb")}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[var(--primary)]">
                    {t(`visibility.${VISIBILITY_KEYS[defaultPrivacyIdx]}`)}
                  </span>
                </button>

                {scheduleQuery.data?.webcalUrl && (
                  <a
                    href={scheduleQuery.data.webcalUrl}
                    className="flex items-center justify-between gap-4 p-4 transition-colors hover:bg-[var(--background)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0369A1]">
                        <CalendarDays className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-bold">{t("profile.syncCalendarTitle")}</p>
                        <p className="text-xs text-[var(--muted-foreground)]">
                          {t("profile.syncCalendarSub")}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[var(--foreground)]">
                      {t("common.open")}
                    </span>
                  </a>
                )}
              </Card>

              <Card className="divide-y divide-[var(--border)] overflow-hidden">
                <div className="flex items-center gap-3 p-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{user.email}</p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {t("profile.betterAuthSub")}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-[var(--background)] cursor-pointer"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FEE2E2] text-[var(--destructive)]">
                    <LogOut className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-[var(--destructive)]">
                      {t("common.signOut")}
                    </p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {t("profile.signOutWebSub")}
                    </p>
                  </div>
                </button>
              </Card>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
