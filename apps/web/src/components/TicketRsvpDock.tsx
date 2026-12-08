import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  CalendarPlus,
  Check,
  Copy,
  QrCode,
  Repeat2,
  Share2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  buildGoogleCalendarUrl,
  buildOutlookCalendarUrl,
  type EventDetailDto,
  type FriendshipDto,
  type RsvpStatus,
} from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { TicketCard, TicketDivider } from "./ui/card";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Input } from "./ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { UserAvatar } from "./UserAvatar";
import { PaidAdmission } from "./payments/PaidAdmission";

export interface TicketRsvpDockProps {
  event: EventDetailDto;
  guestEmail: string;
  onGuestEmailSaved: (email: string) => void;
  onEventUpdated: (event: EventDetailDto) => void;
  /** Called after an RSVP is saved, with the status the server recorded. */
  onRsvpSaved?: (status: RsvpStatus) => void;
  /** Rendered right under the RSVP ticket (e.g. the "host your own plan" prompt). */
  afterTicket?: React.ReactNode;
}

export function TicketRsvpDock({
  event,
  guestEmail,
  onGuestEmailSaved,
  onEventUpdated,
  onRsvpSaved,
  afterTicket,
}: TicketRsvpDockProps) {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const navigate = useNavigate();

  const [plusOnes, setPlusOnes] = React.useState(event.myRsvp?.plusOnes ?? 0);
  const [submitting, setSubmitting] = React.useState(false);

  const [guestModalOpen, setGuestModalOpen] = React.useState(false);
  const [pendingStatus, setPendingStatus] = React.useState<"going" | "maybe" | "cant_go">("going");
  const [guestName, setGuestName] = React.useState("");
  const [guestEmailInput, setGuestEmailInput] = React.useState(guestEmail);
  const [guestNote, setGuestNote] = React.useState("");

  const [shareOpen, setShareOpen] = React.useState(false);
  const [qrDataUrl, setQrDataUrl] = React.useState<string>("");

  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [friends, setFriends] = React.useState<FriendshipDto[]>([]);
  const [selectedFriends, setSelectedFriends] = React.useState<string[]>([]);
  const [inviteEmails, setInviteEmails] = React.useState("");

  const [cloneOpen, setCloneOpen] = React.useState(false);
  const [cloneDate, setCloneDate] = React.useState(() => {
    const d = new Date(event.startsAt);
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 16);
  });
  const [cloneTitle, setCloneTitle] = React.useState(`${event.title} (2)`);

  const shareUrl =
    typeof window !== "undefined" ? `${window.location.origin}/e/${event.slug}` : `/e/${event.slug}`;

  React.useEffect(() => {
    if (!shareOpen) return;
    let cancelled = false;
    void (async () => {
      const mod = await import("qrcode");
      const QRCode = (mod as unknown as { default?: typeof mod }).default ?? mod;
      const url = await QRCode.toDataURL(shareUrl, {
        width: 240,
        margin: 2,
        color: { dark: "#0B1F1E", light: "#FFFFFF" },
      });
      if (!cancelled) {
        setQrDataUrl(url);
      }
    })().catch(() => {
      // Ignore QR generation errors
    });
    return () => {
      cancelled = true;
    };
  }, [shareOpen, shareUrl]);

  React.useEffect(() => {
    if (!inviteOpen || !user) return;
    void getApiClient()
      .listFriends()
      .then((f) => {
        setFriends(f.friends.filter((item) => item.status === "accepted"));
      })
      .catch(() => {});
  }, [inviteOpen, user]);

  const submitRsvp = async (
    status: "going" | "maybe" | "cant_go",
    guestPayload?: { name: string; email: string; note?: string },
  ) => {
    if (!user && !guestPayload) {
      setPendingStatus(status);
      setGuestModalOpen(true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await getApiClient().rsvp(event.slug, {
        status,
        plusOnes: status === "cant_go" ? 0 : plusOnes,
        guestName: guestPayload?.name,
        guestEmail: guestPayload?.email,
        note: guestPayload?.note || undefined,
      });
      if (guestPayload?.email) {
        onGuestEmailSaved(guestPayload.email);
      }
      onEventUpdated(res.event);
      setGuestModalOpen(false);
      onRsvpSaved?.(res.rsvp.status);
      if (res.rsvp.status === "waitlisted") {
        toast(
          t("attendance.toastWaitlist", { position: res.rsvp.waitlistPosition ?? 1 }),
          "default",
        );
      } else if (status === "going") {
        toast(t("attendance.toastGoing"), "success");
      } else if (status === "maybe") {
        toast(t("attendance.toastMaybe"), "default");
      } else {
        toast(t("attendance.toastCantGo"), "default");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : t("attendance.errorSave"), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    track("event_shared", { channel: "copy" });
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast(t("eventDetail.linkCopiedToast"), "success");
    } catch {
      toast(t("eventDetail.copyFromBarToast"), "default");
    }
  };

  const handleSendInvites = async () => {
    const emails = inviteEmails
      .split(/[,\s]+/)
      .map((e) => e.trim())
      .filter((e) => e.includes("@"));
    try {
      const res = await getApiClient().sendInvites(event.slug, {
        userIds: selectedFriends,
        circleIds: [],
        emails,
      });
      toast(
        res.sentCount > 0
          ? t("eventDetail.invitedCountToast", { count: res.sentCount })
          : t("eventDetail.alreadyInvitedToast"),
        "success",
      );
      setInviteOpen(false);
      setSelectedFriends([]);
      setInviteEmails("");
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const handleClone = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const iso = new Date(cloneDate).toISOString();
      const res = await getApiClient().cloneEvent(event.slug, {
        startsAt: iso,
        title: cloneTitle.trim() || event.title,
        invitePreviousAttendees: true,
      });
      toast(t("eventDetail.clonedToast"), "success");
      setCloneOpen(false);
      await navigate({ to: "/e/$slug", params: { slug: res.event.slug } });
    } catch (err) {
      toast(err instanceof Error ? err.message : t("common.tryAgain"), "error");
    }
  };

  const locationString = event.addressHidden
    ? `${event.neighborhood} (${t("eventDetail.addressHiddenShort")})`
    : [event.venueName, event.address].filter(Boolean).join(", ");

  const googleCalUrl = buildGoogleCalendarUrl({
    id: event.id,
    slug: event.slug,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: locationString,
    url: shareUrl,
  });

  const outlookCalUrl = buildOutlookCalendarUrl({
    id: event.id,
    slug: event.slug,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: locationString,
    url: shareUrl,
  });

  const icsUrl = getApiClient().getEventIcsUrl(event.slug);
  const myStatus = event.myRsvpStatus;
  const spotsLeft =
    event.capacity !== null ? Math.max(0, event.capacity - event.goingCount) : null;
  const capacityPct =
    event.capacity !== null ? Math.min(100, Math.round((event.goingCount / event.capacity) * 100)) : null;

  const pendingStatusLabel =
    pendingStatus === "going"
      ? t("attendance.going")
      : pendingStatus === "maybe"
        ? t("attendance.maybe")
        : t("attendance.cantMakeIt");

  return (
    <div className="space-y-4">
      <TicketCard className="p-4 sm:p-5">
        {event.ticketingDetail ? (
          <PaidAdmission event={event} onEventUpdated={onEventUpdated} />
        ) : (
        <>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[var(--foreground)]">
              {myStatus === "going"
                ? t("attendance.onTheList")
                : myStatus === "waitlisted"
                  ? t("attendance.waitlistSpot", { position: event.myRsvp?.waitlistPosition ?? 1 })
                  : t("attendance.areYouComing")}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
              {user
                ? t("attendance.respondingAs", { name: user.displayName })
                : t("attendance.noAccountNeeded")}
            </p>
          </div>
          {myStatus === "going" && <Badge variant="going">{t("attendance.goingBadge")}</Badge>}
          {myStatus === "maybe" && <Badge variant="marigold">{t("attendance.maybe")}</Badge>}
          {myStatus === "waitlisted" && (
            <Badge variant="fiesta">{t("attendance.waitlistedBadge")}</Badge>
          )}
        </div>

        <div className="mt-4 flex items-center gap-1.5 sm:gap-2">
          <Button
            variant={myStatus === "going" ? "going" : "default"}
            disabled={submitting || event.status === "cancelled"}
            onClick={() => void submitRsvp("going")}
            className="min-w-0 flex-1 gap-1 whitespace-nowrap px-2 text-xs sm:px-3 sm:text-sm"
          >
            {myStatus === "going" && <Check className="h-3.5 w-3.5 shrink-0" />}
            {t("attendance.going")}
          </Button>
          <Button
            variant={myStatus === "maybe" ? "ink" : "outline"}
            disabled={submitting || event.status === "cancelled"}
            onClick={() => void submitRsvp("maybe")}
            className="min-w-0 flex-1 whitespace-nowrap px-2 text-xs sm:px-3 sm:text-sm"
          >
            {t("attendance.maybe")}
          </Button>
          <Button
            variant={myStatus === "cant_go" ? "destructive" : "secondary"}
            disabled={submitting || event.status === "cancelled"}
            onClick={() => void submitRsvp("cant_go")}
            className="min-w-0 flex-1 whitespace-nowrap px-2 text-xs sm:px-3 sm:text-sm"
          >
            {t("attendance.cantMakeIt")}
          </Button>
        </div>

        <div className="mt-3 flex items-center justify-between rounded-xl bg-[var(--secondary)] px-3.5 py-2.5">
          <span className="text-xs font-semibold text-[var(--foreground)]">
            {t("attendance.bringingExtra")}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPlusOnes((n) => Math.max(0, n - 1))}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-xs font-bold text-[var(--foreground)] hover:border-[var(--primary)] cursor-pointer"
              aria-label={t("attendance.decreaseGuests")}
            >
              -
            </button>
            <span className="tabular-nums w-6 text-center text-xs font-bold">+{plusOnes}</span>
            <button
              type="button"
              onClick={() => setPlusOnes((n) => Math.min(5, n + 1))}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-xs font-bold text-[var(--foreground)] hover:border-[var(--primary)] cursor-pointer"
              aria-label={t("attendance.increaseGuests")}
            >
              +
            </button>
            {(myStatus === "going" || myStatus === "maybe") &&
              plusOnes !== (event.myRsvp?.plusOnes ?? 0) && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitRsvp(myStatus)}
                  className="ml-1 rounded-full bg-[var(--primary)] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  {t("common.save")}
                </button>
              )}
          </div>
        </div>

        {event.capacity !== null && capacityPct !== null && (
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="tabular-nums text-[var(--foreground)]">
                {t("common.spotsFilled", { going: event.goingCount, capacity: event.capacity })}
              </span>
              <span className="text-[var(--muted-foreground)]">
                {spotsLeft === 0
                  ? t("common.waitlistCount", { count: event.waitlistCount })
                  : t("common.spotsLeft", { count: spotsLeft ?? 0 })}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--secondary)]">
              <div
                className="h-full rounded-full bg-[var(--primary)] transition-all"
                style={{ width: `${capacityPct}%` }}
              />
            </div>
          </div>
        )}
        </>
        )}

        <TicketDivider />

        <div className="space-y-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="w-full justify-center">
                <CalendarPlus className="h-4 w-4" />
                {t("eventDetail.saveToCalendar")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60">
              <DropdownMenuItem asChild>
                <a
                  href={googleCalUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => track("calendar_added", { channel: "google" })}
                >
                  {t("eventDetail.googleCalendar")}
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a
                  href={icsUrl}
                  download={`${event.slug}.ics`}
                  onClick={() => track("calendar_added", { channel: "ics" })}
                >
                  {t("eventDetail.appleOutlookIcs")}
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a
                  href={outlookCalUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => track("calendar_added", { channel: "outlook" })}
                >
                  {t("eventDetail.outlookWeb")}
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => void handleCopyLink()} className="w-full">
              <Copy className="h-4 w-4" />
              {t("eventDetail.copyLink")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                // The dialog leads with the QR code; copy and WhatsApp inside it are tracked on their own.
                track("event_shared", { channel: "qr" });
                setShareOpen(true);
              }}
              className="w-full"
            >
              <QrCode className="h-4 w-4" />
              {t("eventDetail.shareAndQr")}
            </Button>
          </div>

          {user && (
            <Button variant="outline" onClick={() => setInviteOpen(true)} className="w-full">
              <UserPlus className="h-4 w-4" />
              {t("eventDetail.inviteFriends")}
            </Button>
          )}

          {event.canManage && (
            <Button variant="ghost" onClick={() => setCloneOpen(true)} className="w-full text-xs">
              <Repeat2 className="h-3.5 w-3.5" />
              {t("eventDetail.runItBack")}
            </Button>
          )}
        </div>
      </TicketCard>

      {afterTicket}

      {/* Guest List Summary */}
      <div className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--foreground)]">
            <Users className="h-4 w-4 text-[var(--going)]" />
            {t("eventDetail.whosGoing")}
          </h2>
          <span className="tabular-nums text-xs font-semibold text-[var(--muted-foreground)]">
            {t("common.goingAndMaybe", { going: event.goingCount, maybe: event.maybeCount })}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {event.attendees
            .filter((a) => a.status === "going" || a.status === "maybe")
            .slice(0, 14)
            .map((attendee) => (
              <div
                key={attendee.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] py-1 pl-1 pr-2.5 text-xs font-medium text-[var(--foreground)]"
              >
                <UserAvatar
                  name={attendee.displayName}
                  avatarUrl={attendee.avatarUrl}
                  size="xs"
                  tone={attendee.status === "going" ? "going" : "marigold"}
                />
                <span>{attendee.displayName}</span>
                {attendee.plusOnes > 0 && (
                  <span className="tabular-nums text-[var(--muted-foreground)]">
                    +{attendee.plusOnes}
                  </span>
                )}
              </div>
            ))}
        </div>
      </div>

      {/* Zero-Friction Guest Dialog */}
      <Dialog open={guestModalOpen} onOpenChange={setGuestModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("attendance.joinAsGuestTitle")}</DialogTitle>
            <DialogDescription>{t("attendance.joinAsGuestDesc")}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submitRsvp(pendingStatus, {
                name: guestName.trim(),
                email: guestEmailInput.trim(),
                note: guestNote.trim(),
              });
            }}
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                {t("attendance.yourName")}
              </label>
              <Input
                required
                placeholder={t("attendance.yourNamePlaceholder")}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                {t("attendance.guestEmailLabel")}
              </label>
              <Input
                required
                type="email"
                placeholder={t("attendance.guestEmailPlaceholder")}
                value={guestEmailInput}
                onChange={(e) => setGuestEmailInput(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                {t("attendance.optionalNoteLabel")}
              </label>
              <Input
                placeholder={t("attendance.optionalNotePlaceholder")}
                value={guestNote}
                onChange={(e) => setGuestNote(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={submitting} className="w-full">
              {t("attendance.confirmStatus", { status: pendingStatusLabel })}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Share & QR Modal */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("eventDetail.shareTitle")}</DialogTitle>
            <DialogDescription>{t("eventDetail.shareDesc")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4">
            {qrDataUrl && (
              <div className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-white p-3 shadow-xs">
                <img src={qrDataUrl} alt="QR code" className="h-48 w-48" />
              </div>
            )}
            <div className="flex w-full gap-2">
              <Input readOnly value={shareUrl} className="text-xs" />
              <Button type="button" onClick={() => void handleCopyLink()}>
                <Copy className="h-4 w-4" />
                {t("common.copy")}
              </Button>
            </div>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                t("eventDetail.whatsappMessage", { title: event.title, url: shareUrl }),
              )}`}
              target="_blank"
              rel="noreferrer"
              className="w-full"
              onClick={() => track("event_shared", { channel: "whatsapp" })}
            >
              <Button type="button" variant="going" className="w-full">
                <Share2 className="h-4 w-4" />
                {t("eventDetail.sendViaWhatsapp")}
              </Button>
            </a>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invite Friends Modal */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("eventDetail.inviteTitle")}</DialogTitle>
            <DialogDescription>{t("eventDetail.inviteDesc")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {friends.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">
                  {t("common.friends")}
                </p>
                <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">
                  {friends.map((f) => {
                    const active = selectedFriends.includes(f.friend.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setSelectedFriends((prev) =>
                            active
                              ? prev.filter((id) => id !== f.friend.id)
                              : [...prev, f.friend.id],
                          )
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--going)] bg-[var(--going)] text-[var(--going-foreground)]"
                            : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]"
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
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                {t("eventDetail.inviteByEmailLabel")}
              </label>
              <Input
                placeholder={t("eventDetail.inviteByEmailPlaceholder")}
                value={inviteEmails}
                onChange={(e) => setInviteEmails(e.target.value)}
              />
            </div>

            <Button type="button" onClick={() => void handleSendInvites()} className="w-full">
              {t("eventDetail.sendInvitesBtn")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Run It Back Clone Modal */}
      <Dialog open={cloneOpen} onOpenChange={setCloneOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("eventDetail.cloneTitle")}</DialogTitle>
            <DialogDescription>{t("eventDetail.cloneDesc")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleClone} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t("eventDetail.cloneNewTitle")}
              </label>
              <Input value={cloneTitle} onChange={(e) => setCloneTitle(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t("eventDetail.cloneNewDate")}
              </label>
              <Input
                type="datetime-local"
                value={cloneDate}
                onChange={(e) => setCloneDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full">
              {t("eventDetail.cloneSubmit")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
