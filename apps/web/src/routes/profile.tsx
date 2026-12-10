import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CalendarDays,
  Camera,
  Check,
  ExternalLink,
  Eye,
  Globe,
  LogOut,
  Moon,
  Navigation,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import {
  EVENT_CATEGORIES,
  PREFERRED_TIME_SLOTS,
  type EventCategory,
  type PreferredTimeSlot,
} from "@festita/shared";
import { formatShortDate, formatTime24, normalizeLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { useAppLocale } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { DistanceUnitToggle } from "@/components/DistancePill";
import { HomeLocationPicker } from "@/components/HomeLocationPicker";
import { geoPlaceToSavedHome, useUserLocation, type SavedHomeLocation } from "@/lib/location";
import { EventPosterArt } from "@/components/EventPosterArt";
import { UserAvatar } from "@/components/UserAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { BlockedUsersCard } from "@/components/safety/BlockedUsersCard";
import { buildSeoHead } from "@/lib/seo";
import { DeleteAccountSection } from "@/components/account/DeleteAccountSection";
import { VerifyEmailBanner } from "@/components/account/VerifyEmailBanner";

const VISIBILITY_KEYS = ["public", "friends", "invite_only"] as const;

export const Route = createFileRoute("/profile")({
  head: () =>
    buildSeoHead({
      title: "Perfil e configurações — Festita",
      description: "Gerencie seu perfil, interesses, localização e preferências no Festita.",
      noindex: true,
      nofollow: true,
      omitCanonical: true,
    }),
  component: ProfilePage,
});

function ProfilePage() {
  const { t, i18n } = useTranslation();
  const activeLocale = normalizeLocale(i18n.language);
  const { locale, setLocale } = useAppLocale();
  const { theme, setTheme } = useTheme();
  const { user, updateProfile, uploadAvatar, logout, toast } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);

  const [displayName, setDisplayName] = React.useState("");
  const [homeCity, setHomeCity] = React.useState("");
  // undefined = untouched; null = cleared or typed without picking; object = picked suggestion
  const [homePick, setHomePick] = React.useState<SavedHomeLocation | null | undefined>(undefined);
  const { setHomeLocation, clearHomeLocation } = useUserLocation();
  const [bio, setBio] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [savingInterests, setSavingInterests] = React.useState(false);

  const [eventReminders, setEventReminders] = React.useState(true);
  const [friendAlerts, setFriendAlerts] = React.useState(true);
  const [defaultPrivacyIdx, setDefaultPrivacyIdx] = React.useState(0);

  React.useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setHomeCity(user.homeCity ?? "");
      setHomePick(undefined);
      setBio(user.bio ?? "");
    }
  }, [user]);

  const scheduleQuery = useQuery({
    queryKey: ["my-schedule", user?.id],
    queryFn: () => getApiClient().getMySchedule(),
    enabled: Boolean(user),
  });

  const interestsQuery = useQuery({
    queryKey: ["my-interests", user?.id],
    queryFn: () => getApiClient().getMyInterests(),
    enabled: Boolean(user),
  });

  const interestProfile = interestsQuery.data?.profile ?? null;

  const toggleInterestCategory = async (cat: EventCategory) => {
    if (!interestProfile || savingInterests) return;
    const current = interestProfile.explicitCategories;
    const next = current.includes(cat) ? current.filter((c) => c !== cat) : [...current, cat];
    setSavingInterests(true);
    try {
      const res = await getApiClient().updateMyInterests({
        categories: next,
        neighborhoods: interestProfile.explicitNeighborhoods,
        timeSlots: interestProfile.explicitTimeSlots,
      });
      queryClient.setQueryData(["my-interests", user?.id], res);
      await queryClient.invalidateQueries({ queryKey: ["events"] });
      await queryClient.invalidateQueries({ queryKey: ["landing-events"] });
      toast(t("interests.savedToast"), "success");
    } catch {
      toast(t("interests.saveFailed"), "error");
    } finally {
      setSavingInterests(false);
    }
  };

  const toggleTimeSlot = async (slot: PreferredTimeSlot) => {
    if (!interestProfile || savingInterests) return;
    const current = interestProfile.explicitTimeSlots;
    const next = current.includes(slot) ? current.filter((s) => s !== slot) : [...current, slot];
    setSavingInterests(true);
    try {
      const res = await getApiClient().updateMyInterests({
        categories: interestProfile.explicitCategories,
        neighborhoods: interestProfile.explicitNeighborhoods,
        timeSlots: next,
      });
      queryClient.setQueryData(["my-interests", user?.id], res);
      await queryClient.invalidateQueries({ queryKey: ["events"] });
      toast(t("interests.savedToast"), "success");
    } catch {
      toast(t("interests.saveFailed"), "error");
    } finally {
      setSavingInterests(false);
    }
  };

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
        bio: bio.trim() || null,
      });
      if (homePick !== undefined) {
        const typed = homeCity.trim();
        if (homePick) {
          await setHomeLocation(homePick);
        } else if (!typed) {
          await clearHomeLocation();
        } else {
          // Typed a city without choosing a suggestion: resolve it so distances still work
          const { places } = await getApiClient().searchPlaces(typed, { mode: "discovery", limit: 1 });
          if (places[0]) {
            await setHomeLocation({ ...geoPlaceToSavedHome(places[0]), label: typed });
          } else {
            await updateProfile({ homeCity: typed, homeLatitude: null, homeLongitude: null });
          }
        }
      }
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

  const themePill = (
    <div
      role="group"
      aria-label={t("common.theme")}
      className="inline-flex shrink-0 rounded-full border border-[var(--border)] bg-[var(--secondary)] p-0.5 text-xs font-bold"
    >
      <button
        type="button"
        aria-pressed={theme === "light"}
        onClick={() => setTheme("light")}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
          theme === "light"
            ? "bg-[var(--stage)] text-[var(--stage-foreground)] shadow-xs"
            : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        }`}
      >
        <Sun className="h-3.5 w-3.5" />
        {t("common.themeLight")}
      </button>
      <button
        type="button"
        aria-pressed={theme === "dark"}
        onClick={() => setTheme("dark")}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
          theme === "dark"
            ? "bg-[var(--stage)] text-[var(--stage-foreground)] shadow-xs"
            : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        }`}
      >
        <Moon className="h-3.5 w-3.5" />
        {t("common.themeDark")}
      </button>
    </div>
  );

  if (!user) {
    return (
      <div className="bg-[var(--background)] px-4 py-16 text-center sm:px-6">
        <TicketCard className="mx-auto max-w-md p-8">
          <h1 className="font-display text-2xl font-extrabold">{t("profile.title")}</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {t("profile.signInPromptWeb")}
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth">{t("common.signIn")}</Link>
          </Button>
          <div className="mt-6 space-y-3 border-t border-[var(--border)] pt-4 text-left">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {theme === "dark" ? (
                  <Moon className="h-4 w-4 text-[var(--muted-foreground)]" />
                ) : (
                  <Sun className="h-4 w-4 text-[var(--muted-foreground)]" />
                )}
                <span className="text-xs font-bold text-[var(--foreground)]">
                  {t("common.theme")}
                </span>
              </div>
              {themePill}
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Globe className="h-4 w-4 text-[var(--muted-foreground)]" />
                <span className="text-xs font-bold text-[var(--foreground)]">
                  {t("common.language")}
                </span>
              </div>
              {languagePill}
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Navigation className="h-4 w-4 text-[var(--muted-foreground)]" />
                <span className="text-xs font-bold text-[var(--foreground)]">
                  {t("common.distanceUnit")}
                </span>
              </div>
              <DistanceUnitToggle />
            </div>
          </div>
        </TicketCard>
      </div>
    );
  }

  const hostingEvents = scheduleQuery.data?.hosting ?? [];
  const goingCount = scheduleQuery.data?.upcoming.length ?? 0;
  const hostingCount = hostingEvents.length;
  const pastCount = scheduleQuery.data?.past.length ?? 0;

  return (
    <div className="bg-[var(--background)] pb-12">
      <header className="border-b border-[var(--border)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5 px-4 pb-6 pt-7 sm:px-6 sm:pt-8">
          <div className="flex items-center gap-4">
            <div className="relative">
              <UserAvatar
                name={user.displayName}
                avatarUrl={user.avatarUrl}
                size="xl"
                className="h-16 w-16 ring-2 ring-[var(--card)] shadow-sm"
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
                className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--background)] bg-[var(--primary)] text-white hover:opacity-90 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
            </div>
            <div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
                {user.displayName}
              </h1>
              <p className="text-sm font-medium text-[var(--muted-foreground)]">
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
          >
            <Camera className="h-4 w-4" />
            {uploadingPhoto ? t("common.uploadingPhoto") : t("common.changePhoto")}
          </Button>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
          <div className="mb-6 empty:hidden">
            <VerifyEmailBanner />
          </div>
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

          {/* Interests & Recommendation Taste Profile */}
          <Card className="mt-6 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="inline-flex items-center gap-2 font-display text-lg font-bold text-[var(--foreground)]">
                  <Sparkles className="h-4 w-4 text-[var(--primary)]" />
                  {t("interests.sectionTitle")}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                  {t("interests.sectionSub")}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {EVENT_CATEGORIES.map((cat) => {
                const selected = interestProfile?.explicitCategories.includes(cat) ?? false;
                return (
                  <button
                    key={cat}
                    type="button"
                    disabled={savingInterests}
                    onClick={() => void toggleInterestCategory(cat)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      selected
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)] shadow-xs"
                        : "border border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/70"
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5" />}
                    {t(`categories.${cat}`)}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 border-t border-[var(--border)] pt-4">
              <p className="text-xs font-bold text-[var(--foreground)]">
                {t("interests.timeSlotTitle")}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {PREFERRED_TIME_SLOTS.map((slot) => {
                  const selected = interestProfile?.explicitTimeSlots.includes(slot) ?? false;
                  const slotKey =
                    slot === "weekday_day"
                      ? "interests.slotWeekdayDay"
                      : slot === "weekday_evening"
                        ? "interests.slotWeekdayEvening"
                        : slot === "weekend_day"
                          ? "interests.slotWeekendDay"
                          : "interests.slotWeekendNight";
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={savingInterests}
                      onClick={() => void toggleTimeSlot(slot)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? "bg-[var(--stage)] text-[var(--stage-foreground)]"
                          : "border border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      }`}
                    >
                      {t(slotKey as never)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted-foreground)]">
                {t("interests.learnedLabel")}
              </p>
              {interestProfile && interestProfile.topCategories.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {interestProfile.topCategories.map((cat) => (
                    <span
                      key={cat}
                      className="rounded-full bg-[var(--marigold-tint)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--marigold-ink)]"
                    >
                      {t(`categories.${cat}`)} ·{" "}
                      {Math.round((interestProfile.categoryScores[cat] ?? 0) * 100)}%
                    </span>
                  ))}
                  {interestProfile.topNeighborhoods.map((hood) => (
                    <span
                      key={hood}
                      className="rounded-full bg-[var(--secondary)] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[var(--foreground)]"
                    >
                      {hood}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {t("interests.learnedEmpty")}
                </p>
              )}
            </div>
          </Card>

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
                  <HomeLocationPicker
                    value={homeCity}
                    onChangeText={(next) => {
                      setHomeCity(next);
                      setHomePick(null);
                    }}
                    onSelect={(place) => {
                      setHomeCity(place.label);
                      setHomePick(place);
                    }}
                    onClear={() => setHomePick(null)}
                    placeholder={t("profile.homeCityPlaceholder")}
                  />
                  <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
                    {t("profile.homeCityHint")}
                  </p>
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
                      {theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                    </span>
                    <div>
                      <p className="text-sm font-bold">{t("common.theme")}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {t("common.themeSub")}
                      </p>
                    </div>
                  </div>
                  {themePill}
                </div>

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
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]">
                      <Navigation className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold">{t("common.distanceUnit")}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {t("common.distanceUnitSub")}
                      </p>
                    </div>
                  </div>
                  <DistanceUnitToggle />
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
                    onClick={() => track("calendar_added", { channel: "webcal" })}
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

              <BlockedUsersCard />

              <Card className="divide-y divide-[var(--border)] overflow-hidden">
                <div className="flex items-center gap-3 p-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--secondary)] text-[var(--foreground)]">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{user.email}</p>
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

              <DeleteAccountSection />
            </div>
          </div>
      </div>
    </div>
  );
}
