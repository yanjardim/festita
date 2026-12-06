import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Lock,
  MapPin,
  Megaphone,
  PackageCheck,
  Plus,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  EVENT_CATEGORIES,
  type EventCategory,
  type EventDetailDto,
  type EventVisibility,
  type RsvpAttendeeDto,
} from "@festita/shared";
import { festitaCoverPresets } from "@festita/design-tokens";
import {
  formatShortDate,
  formatTime24,
  normalizeLocale,
  useTranslation,
} from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { EventPosterArt } from "@/components/EventPosterArt";
import { UserAvatar } from "@/components/UserAvatar";
import { Map, MapMarker, useMap } from "@/components/ui/map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DateCalendarPicker } from "@/components/ui/date-calendar-picker";

export const Route = createFileRoute("/e/$slug_/manage")({
  component: ManageEventPage,
});

type ManageTab = "details" | "content" | "people" | "status";

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function PickerCameraSync({ lat, lng }: { lat: number; lng: number }) {
  const { map } = useMap();
  React.useEffect(() => {
    map?.easeTo({ center: [lng, lat], zoom: 14, duration: 400 });
  }, [map, lat, lng]);
  return null;
}

function ManageEventPage() {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, toast } = useAuth();

  const [activeTab, setActiveTab] = React.useState<ManageTab>("details");

  const eventQuery = useQuery({
    queryKey: ["event", slug, "manage", user?.id],
    queryFn: () => getApiClient().getEvent(slug),
    enabled: Boolean(user),
  });

  const friendsQuery = useQuery({
    queryKey: ["friends", user?.id],
    queryFn: () => getApiClient().listFriends(),
    enabled: Boolean(user),
  });

  const event = eventQuery.data?.event ?? null;
  const isPrimaryHost = Boolean(user && event && event.host.id === user.id);

  // --- Details Form State ---
  const [hydratedId, setHydratedId] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("house_party");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = React.useState(false);

  const [startsAt, setStartsAt] = React.useState("");
  const [endsAt, setEndsAt] = React.useState("");
  const [venueName, setVenueName] = React.useState("");
  const [neighborhood, setNeighborhood] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [accessInstructions, setAccessInstructions] = React.useState("");
  const [revealAddressOnRsvp, setRevealAddressOnRsvp] = React.useState(false);
  const [latitude, setLatitude] = React.useState(-23.5665);
  const [longitude, setLongitude] = React.useState(-46.6918);
  const [geoSearch, setGeoSearch] = React.useState("");
  const [searchingGeo, setSearchingGeo] = React.useState(false);
  const [visibility, setVisibility] = React.useState<EventVisibility>("public");
  const [capacity, setCapacity] = React.useState("");
  const [savingDetails, setSavingDetails] = React.useState(false);

  // --- Content Tab State ---
  const [broadcastMsg, setBroadcastMsg] = React.useState("");
  const [postingBroadcast, setPostingBroadcast] = React.useState(false);

  const [bringLabel, setBringLabel] = React.useState("");
  const [bringQty, setBringQty] = React.useState("1");
  const [addingBring, setAddingBring] = React.useState(false);

  const [pollQuestion, setPollQuestion] = React.useState("");
  const [pollOptions, setPollOptions] = React.useState<string[]>(["", ""]);
  const [pollAllowMultiple, setPollAllowMultiple] = React.useState(false);
  const [creatingPoll, setCreatingPoll] = React.useState(false);

  // --- People Tab State ---
  const [selectedInviteIds, setSelectedInviteIds] = React.useState<string[]>([]);
  const [inviteEmails, setInviteEmails] = React.useState("");
  const [sendingInvites, setSendingInvites] = React.useState(false);
  const [savingCohosts, setSavingCohosts] = React.useState(false);

  // --- Status & Danger State ---
  const [togglingStatus, setTogglingStatus] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deletingEvent, setDeletingEvent] = React.useState(false);

  React.useEffect(() => {
    if (!event || hydratedId === event.id) return;
    setHydratedId(event.id);
    setTitle(event.title);
    setDescription(event.description ?? "");
    setCategory(event.category);
    setCoverPreset(event.coverPreset || festitaCoverPresets[0]!.id);
    setCoverUrl(event.coverUrl ?? null);
    setStartsAt(toLocalDateTimeInput(event.startsAt));
    setEndsAt(toLocalDateTimeInput(event.endsAt));
    setVenueName(event.venueName);
    setNeighborhood(event.neighborhood);
    setAddress(event.address ?? "");
    setAccessInstructions(event.accessInstructions ?? "");
    setRevealAddressOnRsvp(event.revealAddressOnRsvp);
    setLatitude(event.latitude);
    setLongitude(event.longitude);
    setVisibility(event.visibility);
    setCapacity(event.capacity !== null ? String(event.capacity) : "");
  }, [event, hydratedId]);

  const syncUpdatedEvent = (updated: EventDetailDto) => {
    queryClient.setQueryData(["event", slug, "manage", user?.id], { event: updated });
    void queryClient.invalidateQueries({ queryKey: ["event", slug] });
    void queryClient.invalidateQueries({ queryKey: ["my-schedule"] });
    void queryClient.invalidateQueries({ queryKey: ["events"] });
  };

  const refreshEvent = async () => {
    await eventQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ["event", slug] });
    void queryClient.invalidateQueries({ queryKey: ["my-schedule"] });
  };

  const handleGeocode = async () => {
    if (!geoSearch.trim()) return;
    setSearchingGeo(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(geoSearch.trim())}`,
      );
      const list = (await resp.json()) as { lat: string; lon: string; display_name: string }[];
      const top = list[0];
      if (!top) {
        toast(t("create.spotNotFoundToast"), "error");
        return;
      }
      setLatitude(Number(top.lat));
      setLongitude(Number(top.lon));
      if (!address) setAddress(top.display_name.split(",").slice(0, 2).join(","));
      toast(t("create.pinUpdatedToast"), "success");
    } catch {
      toast(t("create.geoUnavailableToast"), "error");
    } finally {
      setSearchingGeo(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingCover(true);
    try {
      const res = await getApiClient().uploadCover(file, file.name);
      setCoverUrl(res.url);
      toast(t("create.coverUploadedToast"), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("create.uploadFailedTitle"), "error");
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    setSavingDetails(true);
    try {
      const res = await getApiClient().updateEvent(event.slug, {
        title: title.trim(),
        description: description.trim(),
        category,
        coverUrl,
        coverPreset,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        venueName: venueName.trim(),
        neighborhood: neighborhood.trim(),
        address: address.trim(),
        accessInstructions: accessInstructions.trim() || null,
        revealAddressOnRsvp,
        latitude,
        longitude,
        visibility,
        capacity: capacity.trim() ? Number(capacity) : null,
      });
      syncUpdatedEvent(res.event);
      toast(t("manage.savedToast"), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("manage.saveFailed"), "error");
    } finally {
      setSavingDetails(false);
    }
  };

  const handleAddBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event || !broadcastMsg.trim()) return;
    setPostingBroadcast(true);
    try {
      await getApiClient().addBroadcast(event.slug, broadcastMsg.trim(), true);
      setBroadcastMsg("");
      toast(t("eventDetail.updatePinnedToast"), "success");
      await refreshEvent();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setPostingBroadcast(false);
    }
  };

  const handleDeleteBroadcast = async (broadcastId: string) => {
    if (!event) return;
    try {
      await getApiClient().deleteBroadcast(event.slug, broadcastId);
      toast(t("manage.broadcastDeletedToast"), "success");
      await refreshEvent();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const handleAddBring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event || !bringLabel.trim()) return;
    setAddingBring(true);
    try {
      await getApiClient().addBringItem(event.slug, {
        label: bringLabel.trim(),
        quantity: bringQty.trim() || "1",
      });
      setBringLabel("");
      setBringQty("1");
      toast(t("eventDetail.bringAddedToast"), "success");
      await refreshEvent();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setAddingBring(false);
    }
  };

  const handleDeleteBring = async (itemId: string) => {
    if (!event) return;
    try {
      await getApiClient().deleteBringItem(event.slug, itemId);
      toast(t("manage.bringDeletedToast"), "success");
      await refreshEvent();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    const cleanOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || cleanOptions.length < 2) {
      toast(t("eventDetail.pollValidationToast"), "error");
      return;
    }
    setCreatingPoll(true);
    try {
      await getApiClient().createPoll(event.slug, {
        question: pollQuestion.trim(),
        options: cleanOptions,
        allowMultiple: pollAllowMultiple,
      });
      setPollQuestion("");
      setPollOptions(["", ""]);
      setPollAllowMultiple(false);
      toast(t("eventDetail.pollCreatedToast"), "success");
      await refreshEvent();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setCreatingPoll(false);
    }
  };

  const handleDeletePoll = async (pollId: string) => {
    if (!event) return;
    try {
      await getApiClient().deletePoll(event.slug, pollId);
      toast(t("manage.pollDeletedToast"), "success");
      await refreshEvent();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const handleToggleCohost = async (friendUserId: string) => {
    if (!event) return;
    setSavingCohosts(true);
    try {
      const currentIds = event.cohosts.map((c) => c.id);
      const nextIds = currentIds.includes(friendUserId)
        ? currentIds.filter((id) => id !== friendUserId)
        : [...currentIds, friendUserId];
      const res = await getApiClient().updateEvent(event.slug, { cohostIds: nextIds });
      syncUpdatedEvent(res.event);
      toast(t("manage.cohostAddedToast"), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setSavingCohosts(false);
    }
  };

  const handleSendInvites = async () => {
    if (!event) return;
    const emails = inviteEmails
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (selectedInviteIds.length === 0 && emails.length === 0) return;
    setSendingInvites(true);
    try {
      const res = await getApiClient().sendInvites(event.slug, {
        userIds: selectedInviteIds,
        circleIds: [],
        emails,
      });
      toast(
        res.sentCount > 0
          ? t("eventDetail.invitedCountToast", { count: res.sentCount })
          : t("eventDetail.alreadyInvitedToast"),
        "success",
      );
      setSelectedInviteIds([]);
      setInviteEmails("");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setSendingInvites(false);
    }
  };

  const handleToggleEventStatus = async () => {
    if (!event) return;
    const nextStatus = event.status === "cancelled" ? "published" : "cancelled";
    setTogglingStatus(true);
    try {
      const res = await getApiClient().updateEvent(event.slug, { status: nextStatus });
      syncUpdatedEvent(res.event);
      toast(
        nextStatus === "cancelled" ? t("manage.cancelledToast") : t("manage.restoredToast"),
        "success",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleDeleteEvent = async () => {
    if (!event) return;
    setDeletingEvent(true);
    try {
      await getApiClient().deleteEvent(event.slug);
      setDeleteOpen(false);
      toast(t("manage.deletedToast"), "success");
      void queryClient.invalidateQueries({ queryKey: ["my-schedule"] });
      void queryClient.invalidateQueries({ queryKey: ["events"] });
      await navigate({ to: "/profile" });
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    } finally {
      setDeletingEvent(false);
    }
  };

  if (!user) {
    return (
      <div className="bg-[var(--stage)] pb-4">
        <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
          <div className="festita-sheet px-4 py-16 text-center">
            <TicketCard className="mx-auto max-w-md p-8">
              <h1 className="font-display text-2xl font-extrabold">{t("manage.noAccessTitle")}</h1>
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                {t("manage.noAccessSub")}
              </p>
              <Button asChild className="mt-6 w-full">
                <Link to="/auth">{t("common.signIn")}</Link>
              </Button>
            </TicketCard>
          </div>
        </div>
      </div>
    );
  }

  if (eventQuery.isLoading) {
    return (
      <div className="bg-[var(--stage)] pb-4">
        <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
          <div className="festita-sheet px-4 py-16 text-center text-sm text-[var(--muted-foreground)]">
            {t("eventDetail.loading")}
          </div>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="bg-[var(--stage)] pb-4">
        <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
          <div className="festita-sheet px-4 py-16 text-center">
            <h1 className="font-display text-2xl font-bold">{t("eventDetail.notFoundTitle")}</h1>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              {t("eventDetail.notFoundSub")}
            </p>
            <Button asChild className="mt-6">
              <Link to="/profile">{t("common.profile")}</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!event.canManage) {
    return (
      <div className="bg-[var(--stage)] pb-4">
        <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
          <div className="festita-sheet px-4 py-16 text-center">
            <TicketCard className="mx-auto max-w-md p-8">
              <h1 className="font-display text-2xl font-extrabold">{t("manage.noAccessTitle")}</h1>
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                {t("manage.noAccessSub")}
              </p>
              <Button asChild className="mt-6 w-full">
                <Link to="/e/$slug" params={{ slug: event.slug }}>
                  {t("manage.backToEvent")}
                </Link>
              </Button>
            </TicketCard>
          </div>
        </div>
      </div>
    );
  }

  const acceptedFriends = (friendsQuery.data?.friends ?? []).filter((f) => f.status === "accepted");
  const cohostIdSet = new Set(event.cohosts.map((c) => c.id));
  const isPast = new Date(event.startsAt).getTime() < Date.now() - 3 * 3600 * 1000;

  const groupedAttendees: { label: string; tone: "going" | "marigold" | "default"; list: RsvpAttendeeDto[] }[] = [
    {
      label: t("manage.groupGoing", { count: event.attendees.filter((a) => a.status === "going").length }),
      tone: "going",
      list: event.attendees.filter((a) => a.status === "going"),
    },
    {
      label: t("manage.groupMaybe", { count: event.attendees.filter((a) => a.status === "maybe").length }),
      tone: "marigold",
      list: event.attendees.filter((a) => a.status === "maybe"),
    },
    {
      label: t("manage.groupWaitlisted", { count: event.attendees.filter((a) => a.status === "waitlisted").length }),
      tone: "default",
      list: event.attendees.filter((a) => a.status === "waitlisted"),
    },
    {
      label: t("manage.groupCantGo", { count: event.attendees.filter((a) => a.status === "cant_go").length }),
      tone: "default",
      list: event.attendees.filter((a) => a.status === "cant_go"),
    },
  ];

  return (
    <div className="bg-[var(--stage)] pb-4">
      {/* Velvet Frame Backstage Header */}
      <section className="festita-stage">
        <div className="mx-auto max-w-5xl px-4 pb-5 pt-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/e/$slug"
              params={{ slug: event.slug }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--stage-muted)] transition-colors hover:text-[var(--stage-foreground)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {t("manage.backToEvent")}
            </Link>

            <Button
              asChild
              size="sm"
              variant="outline"
              className="border-white/20 bg-white/10 text-white hover:bg-white/18 hover:text-white"
            >
              <Link to="/e/$slug" params={{ slug: event.slug }}>
                <ExternalLink className="h-3.5 w-3.5" />
                {t("manage.viewEventPage")}
              </Link>
            </Button>
          </div>

          {/* Signature Backstage Identity Strip */}
          <div className="mt-4 flex items-center gap-4">
            <div className="h-14 w-20 shrink-0 overflow-hidden rounded-xl border border-white/20 shadow-md">
              <EventPosterArt
                coverUrl={coverUrl}
                coverPreset={coverPreset}
                title={title || event.title}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-2xl font-extrabold text-[var(--stage-foreground)] sm:text-3xl">
                  {event.title}
                </h1>
                {event.status === "cancelled" ? (
                  <Badge variant="destructive">{t("manage.statusCancelled")}</Badge>
                ) : isPast ? (
                  <Badge variant="outline" className="border-white/25 bg-white/10 text-white">
                    {t("manage.statusPast")}
                  </Badge>
                ) : (
                  <Badge variant="going">{t("manage.statusLive")}</Badge>
                )}
              </div>
              <p className="tabular-nums mt-1 text-xs font-semibold text-[var(--stage-muted)]">
                {t("common.atTime", {
                  date: formatShortDate(event.startsAt, locale),
                  time: formatTime24(event.startsAt, locale),
                })}
                {", "}
                {t("common.goingCount", { count: event.goingCount })}
              </p>
            </div>
          </div>

          {/* Inline Backstage Section Tabs */}
          <div className="mt-5 flex gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { id: "details", label: t("manage.tabDetails"), icon: SlidersHorizontal },
                { id: "content", label: t("manage.tabContent"), icon: Megaphone },
                { id: "people", label: t("manage.tabPeople"), icon: Users },
                { id: "status", label: t("manage.tabStatus"), icon: Shield },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--background)] text-[var(--foreground)] shadow-xs"
                      : "border border-white/15 bg-white/8 text-white/80 hover:bg-white/14 hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Floating Porcelain Linen Sheet */}
      <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
        <div className="festita-sheet px-4 py-6 shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:px-6">
          {/* TAB 1: DETAILS & POSTER */}
          {activeTab === "details" && (
            <form onSubmit={handleSaveDetails} className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <div className="overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] shadow-[var(--shadow-card)]">
                  <div className="aspect-[16/10] w-full">
                    <EventPosterArt
                      coverUrl={coverUrl}
                      coverPreset={coverPreset}
                      title={title || event.title}
                    />
                  </div>
                </div>

                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--foreground)]">
                      {t("create.posterStyle")}
                    </p>
                    <div className="flex items-center gap-1.5">
                      {coverUrl && (
                        <button
                          type="button"
                          onClick={() => setCoverUrl(null)}
                          className="rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--destructive)] cursor-pointer"
                        >
                          {t("manage.deleteItemLabel")}
                        </button>
                      )}
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--border)]/50">
                        <ImagePlus className="h-3.5 w-3.5" />
                        {uploadingCover ? t("create.uploading") : t("create.uploadPhoto")}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handleCoverUpload(e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {festitaCoverPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setCoverUrl(null);
                          setCoverPreset(preset.id);
                        }}
                        className={`rounded-xl border p-2 text-left text-xs font-semibold transition-all cursor-pointer ${
                          !coverUrl && coverPreset === preset.id
                            ? "border-[var(--primary)] ring-2 ring-[var(--primary)]/25"
                            : "border-[var(--border)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <div
                          className="mb-1.5 h-8 w-full rounded-lg"
                          style={{
                            background: `linear-gradient(135deg, ${preset.bg} 0%, ${preset.bgEnd} 100%)`,
                          }}
                        />
                        <span className="block truncate">
                          {t(`coverPresets.${preset.id}` as const, { defaultValue: preset.label })}
                        </span>
                      </button>
                    ))}
                  </div>
                </Card>

                <Card className="p-4">
                  <p className="text-xs font-bold text-[var(--foreground)]">
                    {t("create.pinSpotTitle")}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Input
                      placeholder={t("create.searchSpotPlaceholder")}
                      value={geoSearch}
                      onChange={(e) => setGeoSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleGeocode();
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleGeocode()}
                      disabled={searchingGeo}
                    >
                      <Search className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="mt-3 h-52 overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)]">
                    <Map
                      center={[longitude, latitude]}
                      zoom={13.5}
                      onMapClick={(coords) => {
                        setLatitude(Number(coords.latitude.toFixed(5)));
                        setLongitude(Number(coords.longitude.toFixed(5)));
                      }}
                    >
                      <PickerCameraSync lat={latitude} lng={longitude} />
                      <MapMarker longitude={longitude} latitude={latitude}>
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[var(--primary)] text-[var(--primary-foreground)] shadow-md">
                          <MapPin className="h-4 w-4" />
                        </div>
                      </MapMarker>
                    </Map>
                  </div>
                  <p className="tabular-nums mt-1.5 text-[11px] text-[var(--muted-foreground)]">
                    {t("create.pinCoords", {
                      lat: latitude.toFixed(4),
                      lng: longitude.toFixed(4),
                    })}
                  </p>
                </Card>
              </div>

              <div className="space-y-4 lg:col-span-7">
                <Card className="space-y-4 p-5">
                  <div>
                    <label className="mb-1.5 block text-xs font-bold">
                      {t("create.eventTitleLabel")}
                    </label>
                    <Input
                      required
                      minLength={3}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="h-11 text-base font-semibold"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <DateCalendarPicker
                      label={t("create.startsLabel")}
                      value={startsAt}
                      onChange={setStartsAt}
                    />
                    <DateCalendarPicker
                      label={t("create.endsLabel")}
                      value={endsAt}
                      onChange={setEndsAt}
                      optional
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold">
                      {t("create.categoryLabel")}
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {EVENT_CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategory(cat)}
                          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                            category === cat
                              ? "border border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-xs"
                              : "border border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/50"
                          }`}
                        >
                          {t(`categories.${cat}`)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold">
                        {t("create.venueLabel")}
                      </label>
                      <Input
                        required
                        value={venueName}
                        onChange={(e) => setVenueName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-bold">
                        {t("create.neighborhoodLabel")}
                      </label>
                      <Input
                        required
                        value={neighborhood}
                        onChange={(e) => setNeighborhood(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold">
                      {t("create.addressLabel")}
                    </label>
                    <Input value={address} onChange={(e) => setAddress(e.target.value)} />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold">
                      {t("create.accessLabel")}
                    </label>
                    <Input
                      placeholder={t("create.accessPlaceholder")}
                      value={accessInstructions}
                      onChange={(e) => setAccessInstructions(e.target.value)}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5">
                    <div className="flex items-start gap-2.5">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                      <div>
                        <p className="text-sm font-bold text-[var(--foreground)]">
                          {t("create.revealTitle")}
                        </p>
                        <p className="text-xs text-[var(--muted-foreground)]">
                          {t("create.revealSub")}
                        </p>
                      </div>
                    </div>
                    <Switch checked={revealAddressOnRsvp} onCheckedChange={setRevealAddressOnRsvp} />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold">
                      {t("create.detailsLabel")}
                    </label>
                    <Textarea
                      rows={4}
                      placeholder={t("create.detailsPlaceholder")}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-bold">
                        {t("create.visibilityLabel")}
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(["public", "friends", "invite_only"] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setVisibility(opt)}
                            className={`rounded-full border py-2 text-xs font-semibold transition-colors cursor-pointer ${
                              visibility === opt
                                ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]"
                            }`}
                          >
                            {t(`visibility.${opt}`)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-bold">
                        {t("create.capacityLabel")}
                      </label>
                      <Input
                        type="number"
                        min={1}
                        placeholder={t("create.capacityPlaceholder")}
                        value={capacity}
                        onChange={(e) => setCapacity(e.target.value)}
                      />
                    </div>
                  </div>
                </Card>

                <Button
                  type="submit"
                  size="lg"
                  disabled={savingDetails || uploadingCover}
                  className="w-full"
                >
                  {savingDetails ? t("common.saving") : t("common.saveChanges")}
                </Button>
              </div>
            </form>
          )}

          {/* TAB 2: ANNOUNCEMENTS, BRING LIST & POLLS */}
          {activeTab === "content" && (
            <div className="space-y-6">
              {/* Host Announcements */}
              <Card className="border-[var(--accent)]/45 bg-[var(--marigold-tint)]/45 p-5">
                <div className="flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-[var(--primary)]" />
                  <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                    {t("eventDetail.hostUpdates")}
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {t("eventDetail.hostUpdatesEmpty")}
                </p>

                <form onSubmit={handleAddBroadcast} className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <Input
                    placeholder={t("eventDetail.pinUpdatePlaceholder")}
                    value={broadcastMsg}
                    onChange={(e) => setBroadcastMsg(e.target.value)}
                    className="min-w-0 flex-1 bg-[var(--card)]"
                  />
                  <Button type="submit" disabled={postingBroadcast} className="shrink-0">
                    <Send className="h-4 w-4" />
                    {t("eventDetail.pinUpdateBtn")}
                  </Button>
                </form>

                {event.broadcasts.length > 0 && (
                  <div className="mt-4 space-y-2.5">
                    {event.broadcasts.map((bc) => (
                      <div
                        key={bc.id}
                        className="flex items-start justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--card)] p-3.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--foreground)]">
                            {bc.message}
                          </p>
                          <p className="tabular-nums mt-1 text-xs text-[var(--muted-foreground)]">
                            {bc.author.displayName},{" "}
                            {t("common.atTime", {
                              date: formatShortDate(bc.createdAt, locale),
                              time: formatTime24(bc.createdAt, locale),
                            })}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBroadcast(bc.id)}
                          aria-label={t("manage.deleteItemLabel")}
                          className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--destructive)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Bring List Manager */}
                <Card className="p-5">
                  <div className="flex items-center gap-2">
                    <PackageCheck className="h-4 w-4 text-[var(--going)]" />
                    <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                      {t("eventDetail.bringTitle")}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {t("eventDetail.bringSub")}
                  </p>

                  <form onSubmit={handleAddBring} className="mt-4 flex min-w-0 gap-2">
                    <Input
                      placeholder={t("eventDetail.addBringPlaceholder")}
                      value={bringLabel}
                      onChange={(e) => setBringLabel(e.target.value)}
                      className="min-w-0 flex-1"
                    />
                    <Input
                      placeholder={t("create.qtyPlaceholder")}
                      value={bringQty}
                      onChange={(e) => setBringQty(e.target.value)}
                      className="w-20 shrink-0"
                    />
                    <Button type="submit" disabled={addingBring} className="shrink-0">
                      <Plus className="h-4 w-4" />
                      {t("common.add")}
                    </Button>
                  </form>

                  <div className="mt-4 space-y-2">
                    {event.bringItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--foreground)]">
                            {item.label}{" "}
                            <span className="font-normal text-[var(--muted-foreground)]">
                              ({item.quantity})
                            </span>
                          </p>
                          {item.claimedByName && (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[var(--going)]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {t("eventDetail.claimedBy", { name: item.claimedByName })}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBring(item.id)}
                          aria-label={t("manage.deleteItemLabel")}
                          className="rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--destructive)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    {event.bringItems.length === 0 && (
                      <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                        {t("eventDetail.bringEmpty")}
                      </p>
                    )}
                  </div>
                </Card>

                {/* Polls Manager */}
                <Card className="p-5">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-[var(--primary)]" />
                    <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                      {t("eventDetail.pollsTitle")}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {t("eventDetail.pollsSub")}
                  </p>

                  <form
                    onSubmit={handleCreatePoll}
                    className="mt-4 space-y-2.5 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5"
                  >
                    <Input
                      placeholder={t("eventDetail.pollQuestionPlaceholder")}
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                      required
                    />
                    <div className="space-y-2">
                      {pollOptions.map((opt, idx) => (
                        <div key={idx} className="flex gap-2">
                          <Input
                            placeholder={t("manage.pollOptionPlaceholder", { num: idx + 1 })}
                            value={opt}
                            onChange={(e) =>
                              setPollOptions((prev) =>
                                prev.map((val, i) => (i === idx ? e.target.value : val)),
                              )
                            }
                            className="flex-1"
                          />
                          {pollOptions.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded-lg px-2 text-[var(--muted-foreground)] hover:text-[var(--destructive)] cursor-pointer"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    {pollOptions.length < 6 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setPollOptions((prev) => [...prev, ""])}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t("manage.addPollOption")}
                      </Button>
                    )}
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-xs font-semibold text-[var(--muted-foreground)]">
                        {t("manage.allowMultipleLabel")}
                      </span>
                      <Switch
                        checked={pollAllowMultiple}
                        onCheckedChange={setPollAllowMultiple}
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={creatingPoll} className="w-full">
                      {t("eventDetail.publishPoll")}
                    </Button>
                  </form>

                  <div className="mt-4 space-y-3">
                    {event.polls.map((poll) => (
                      <div
                        key={poll.id}
                        className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-display text-sm font-bold text-[var(--foreground)]">
                              {poll.question}
                            </h3>
                            <p className="tabular-nums text-xs text-[var(--muted-foreground)]">
                              {t("eventDetail.votes", { count: poll.totalVotes })}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDeletePoll(poll.id)}
                            aria-label={t("manage.deleteItemLabel")}
                            className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--destructive)] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="mt-2.5 space-y-1.5">
                          {poll.options.map((opt) => {
                            const pct =
                              poll.totalVotes > 0
                                ? Math.round((opt.voteCount / poll.totalVotes) * 100)
                                : 0;
                            return (
                              <div
                                key={opt.id}
                                className="relative overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs"
                              >
                                <div
                                  className="absolute inset-y-0 left-0 bg-[var(--accent)]/30"
                                  style={{ width: `${pct}%` }}
                                />
                                <div className="relative flex items-center justify-between gap-2">
                                  <span className="font-semibold">{opt.label}</span>
                                  <span className="tabular-nums text-[var(--muted-foreground)]">
                                    {pct}% ({opt.voteCount})
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    {event.polls.length === 0 && (
                      <p className="py-4 text-center text-sm text-[var(--muted-foreground)]">
                        {t("eventDetail.pollsEmpty")}
                      </p>
                    )}
                  </div>
                </Card>
              </div>
            </div>
          )}

          {/* TAB 3: GUESTS, INVITES & CO-HOSTS */}
          {activeTab === "people" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Guest List */}
              <div className="space-y-4 lg:col-span-7">
                <Card className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                      {t("manage.guestsTitle")}
                    </h2>
                    <Badge variant="going" className="tabular-nums">
                      {t("common.goingCount", { count: event.goingCount })}
                    </Badge>
                  </div>

                  {event.attendees.length === 0 ? (
                    <p className="mt-4 text-sm text-[var(--muted-foreground)]">
                      {t("manage.guestsEmpty")}
                    </p>
                  ) : (
                    <div className="mt-4 space-y-5">
                      {groupedAttendees
                        .filter((g) => g.list.length > 0)
                        .map((group) => (
                          <div key={group.label} className="space-y-2">
                            <p className="text-xs font-bold text-[var(--muted-foreground)]">
                              {group.label}
                            </p>
                            <div className="space-y-2">
                              {group.list.map((attendee) => (
                                <div
                                  key={attendee.id}
                                  className="flex items-start justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-2.5"
                                >
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <UserAvatar
                                      name={attendee.displayName}
                                      avatarUrl={attendee.avatarUrl}
                                      size="md"
                                      tone={group.tone === "going" ? "going" : "marigold"}
                                    />
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-bold text-[var(--foreground)]">
                                        {attendee.displayName}
                                      </p>
                                      {attendee.handle && (
                                        <p className="text-xs text-[var(--muted-foreground)]">
                                          @{attendee.handle}
                                        </p>
                                      )}
                                      {attendee.note && (
                                        <p className="mt-1 text-xs text-[var(--foreground)]">
                                          “{attendee.note}”
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  {attendee.plusOnes > 0 && (
                                    <Badge variant="outline" className="shrink-0 tabular-nums">
                                      {t("manage.plusOnesBadge", { count: attendee.plusOnes })}
                                    </Badge>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </Card>
              </div>

              {/* Co-hosts & Quick Invites */}
              <div className="space-y-5 lg:col-span-5">
                <Card className="p-5">
                  <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                    {t("manage.cohostsTitle")}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {t("manage.cohostsSub")}
                  </p>

                  {/* Host + Current Co-hosts */}
                  <div className="mt-4 space-y-2">
                    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          name={event.host.displayName}
                          avatarUrl={event.host.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold">{event.host.displayName}</p>
                          <p className="text-xs text-[var(--muted-foreground)]">
                            @{event.host.handle}
                          </p>
                        </div>
                      </div>
                      <Badge variant="marigold">{t("manage.roleHost")}</Badge>
                    </div>

                    {event.cohosts.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar name={ch.displayName} avatarUrl={ch.avatarUrl} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold">{ch.displayName}</p>
                            <p className="text-xs text-[var(--muted-foreground)]">@{ch.handle}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={savingCohosts}
                          onClick={() => void handleToggleCohost(ch.id)}
                          className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--destructive)] cursor-pointer"
                        >
                          {t("manage.deleteItemLabel")}
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Add Friends as Co-hosts */}
                  <div className="mt-4 border-t border-[var(--border)] pt-4">
                    <p className="text-xs font-bold text-[var(--foreground)]">
                      {t("manage.addCohostTitle")}
                    </p>
                    {acceptedFriends.filter((f) => f.friend.id !== event.host.id && !cohostIdSet.has(f.friend.id)).length ===
                    0 ? (
                      <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
                        {t("manage.noFriendsForCohost")}
                      </p>
                    ) : (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {acceptedFriends
                          .filter(
                            (f) => f.friend.id !== event.host.id && !cohostIdSet.has(f.friend.id),
                          )
                          .map((f) => (
                            <button
                              key={f.friend.id}
                              type="button"
                              disabled={savingCohosts}
                              onClick={() => void handleToggleCohost(f.friend.id)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] py-1 pl-1.5 pr-3 text-xs font-semibold transition-colors hover:border-[var(--primary)] cursor-pointer"
                            >
                              <UserAvatar
                                name={f.friend.displayName}
                                avatarUrl={f.friend.avatarUrl}
                                size="xs"
                              />
                              <span>{f.friend.displayName}</span>
                              <Plus className="h-3 w-3 text-[var(--primary)]" />
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </Card>

                {/* Quick Invite Card */}
                <Card className="p-5">
                  <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                    {t("manage.inviteTitle")}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    {t("manage.inviteSub")}
                  </p>

                  {acceptedFriends.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {acceptedFriends.map((f) => {
                        const active = selectedInviteIds.includes(f.friend.id);
                        return (
                          <button
                            key={f.friend.id}
                            type="button"
                            onClick={() =>
                              setSelectedInviteIds((prev) =>
                                active
                                  ? prev.filter((id) => id !== f.friend.id)
                                  : [...prev, f.friend.id],
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-1.5 pr-3 text-xs font-semibold transition-colors cursor-pointer ${
                              active
                                ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]"
                            }`}
                          >
                            <UserAvatar
                              name={f.friend.displayName}
                              avatarUrl={f.friend.avatarUrl}
                              size="xs"
                            />
                            {f.friend.displayName}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-3">
                    <label className="mb-1 block text-xs font-bold">
                      {t("eventDetail.inviteByEmailLabel")}
                    </label>
                    <Input
                      placeholder={t("eventDetail.inviteByEmailPlaceholder")}
                      value={inviteEmails}
                      onChange={(e) => setInviteEmails(e.target.value)}
                    />
                  </div>

                  <Button
                    type="button"
                    disabled={
                      sendingInvites ||
                      (selectedInviteIds.length === 0 && !inviteEmails.trim())
                    }
                    onClick={() => void handleSendInvites()}
                    className="mt-3 w-full"
                  >
                    <UserPlus className="h-4 w-4" />
                    {t("eventDetail.sendInvitesBtn")}
                  </Button>
                </Card>
              </div>
            </div>
          )}

          {/* TAB 4: STATUS & DANGER ACTIONS */}
          {activeTab === "status" && (
            <div className="mx-auto max-w-2xl space-y-5">
              <Card className="p-5">
                <h2 className="font-display text-lg font-bold text-[var(--foreground)]">
                  {event.status === "cancelled"
                    ? t("manage.restoreEventTitle")
                    : t("manage.cancelEventTitle")}
                </h2>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  {event.status === "cancelled"
                    ? t("manage.restoreEventSub")
                    : t("manage.cancelEventSub")}
                </p>
                <div className="mt-4">
                  <Button
                    type="button"
                    variant={event.status === "cancelled" ? "going" : "outline"}
                    disabled={togglingStatus}
                    onClick={() => void handleToggleEventStatus()}
                  >
                    {event.status === "cancelled"
                      ? t("manage.restoreEventBtn")
                      : t("manage.cancelEventBtn")}
                  </Button>
                </div>
              </Card>

              <Card className="border-[var(--destructive)]/30 p-5">
                <div className="flex items-center gap-2 text-[var(--destructive)]">
                  <AlertTriangle className="h-4 w-4" />
                  <h2 className="font-display text-lg font-bold">{t("manage.dangerTitle")}</h2>
                </div>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  {isPrimaryHost ? t("manage.dangerSub") : t("manage.onlyHostCanDelete")}
                </p>
                {isPrimaryHost && (
                  <div className="mt-4">
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={() => setDeleteOpen(true)}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t("manage.deleteEventBtn")}
                    </Button>
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogTitle>{t("manage.deleteConfirmTitle")}</DialogTitle>
          <DialogDescription>{t("manage.deleteConfirmDesc")}</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingEvent}
              onClick={() => void handleDeleteEvent()}
            >
              {t("manage.deleteConfirmBtn")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
