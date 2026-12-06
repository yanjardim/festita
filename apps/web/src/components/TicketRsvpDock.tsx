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
import QRCode from "qrcode";
import {
  buildGoogleCalendarUrl,
  buildOutlookCalendarUrl,
  type EventDetailDto,
  type FriendCircleDto,
  type FriendshipDto,
} from "@festita/shared";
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
import { UserAvatar } from "./UserAvatar";

export interface TicketRsvpDockProps {
  event: EventDetailDto;
  guestEmail: string;
  onGuestEmailSaved: (email: string) => void;
  onEventUpdated: (event: EventDetailDto) => void;
}

export function TicketRsvpDock({
  event,
  guestEmail,
  onGuestEmailSaved,
  onEventUpdated,
}: TicketRsvpDockProps) {
  const { user, toast } = useAuth();
  const navigate = useNavigate();

  const [plusOnes, setPlusOnes] = React.useState(event.myRsvp?.plusOnes ?? 0);
  const [submitting, setSubmitting] = React.useState(false);

  // Guest RSVP dialog
  const [guestModalOpen, setGuestModalOpen] = React.useState(false);
  const [pendingStatus, setPendingStatus] = React.useState<"going" | "maybe" | "cant_go">("going");
  const [guestName, setGuestName] = React.useState("");
  const [guestEmailInput, setGuestEmailInput] = React.useState(guestEmail);
  const [guestNote, setGuestNote] = React.useState("");

  // QR & Share dialog
  const [shareOpen, setShareOpen] = React.useState(false);
  const [qrDataUrl, setQrDataUrl] = React.useState<string>("");

  // Invite friends & circles dialog
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [friends, setFriends] = React.useState<FriendshipDto[]>([]);
  const [circles, setCircles] = React.useState<FriendCircleDto[]>([]);
  const [selectedFriends, setSelectedFriends] = React.useState<string[]>([]);
  const [selectedCircles, setSelectedCircles] = React.useState<string[]>([]);
  const [inviteEmails, setInviteEmails] = React.useState("");

  // Run it back (clone) dialog
  const [cloneOpen, setCloneOpen] = React.useState(false);
  const [cloneDate, setCloneDate] = React.useState(() => {
    const d = new Date(event.startsAt);
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 16);
  });
  const [cloneTitle, setCloneTitle] = React.useState(`${event.title} (round 2)`);

  const shareUrl =
    typeof window !== "undefined" ? `${window.location.origin}/e/${event.slug}` : `/e/${event.slug}`;

  React.useEffect(() => {
    if (!shareOpen) return;
    void QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: "#0B1F1E", light: "#FFFFFF" },
    }).then(setQrDataUrl);
  }, [shareOpen, shareUrl]);

  React.useEffect(() => {
    if (!inviteOpen || !user) return;
    const api = getApiClient();
    void Promise.all([api.listFriends(), api.listCircles()])
      .then(([f, c]) => {
        setFriends(f.friends.filter((item) => item.status === "accepted"));
        setCircles(c.circles);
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
      if (res.rsvp.status === "waitlisted") {
        toast(`Added to waitlist (#${res.rsvp.waitlistPosition ?? 1})`, "default");
      } else if (status === "going") {
        toast("You're going!", "success");
      } else if (status === "maybe") {
        toast("Marked as maybe", "default");
      } else {
        toast("Updated to can't make it", "default");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save your response.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast("Invite link copied", "success");
    } catch {
      toast("Copy the link from the address bar", "default");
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
        circleIds: selectedCircles,
        emails,
      });
      toast(
        res.sentCount > 0 ? `Invited ${res.sentCount} people` : "Everyone selected was already invited",
        "success",
      );
      setInviteOpen(false);
      setSelectedFriends([]);
      setSelectedCircles([]);
      setInviteEmails("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't send invites.", "error");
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
      toast("New plan created and crew invited", "success");
      setCloneOpen(false);
      await navigate({ to: "/e/$slug", params: { slug: res.event.slug } });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't clone this plan.", "error");
    }
  };

  const locationString = event.addressHidden
    ? `${event.neighborhood} (Confirm you're going on Festita to unlock the exact address)`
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

  return (
    <div className="space-y-4">
      <TicketCard className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[var(--foreground)]">
              {myStatus === "going"
                ? "You're on the list"
                : myStatus === "waitlisted"
                  ? `Waitlist spot #${event.myRsvp?.waitlistPosition ?? 1}`
                  : "Are you coming?"}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
              {user ? `Responding as ${user.displayName}` : "No account needed to join"}
            </p>
          </div>
          {myStatus === "going" && <Badge variant="going">Going</Badge>}
          {myStatus === "maybe" && <Badge variant="marigold">Maybe</Badge>}
          {myStatus === "waitlisted" && <Badge variant="fiesta">Waitlisted</Badge>}
        </div>

        <div className="mt-4 flex items-center gap-1.5 sm:gap-2">
          <Button
            variant={myStatus === "going" ? "going" : "default"}
            disabled={submitting || event.status === "cancelled"}
            onClick={() => void submitRsvp("going")}
            className="min-w-0 flex-[1.05] gap-1 whitespace-nowrap px-2 text-xs sm:px-3 sm:text-sm"
          >
            {myStatus === "going" && <Check className="h-3.5 w-3.5 shrink-0" />}
            I'm going
          </Button>
          <Button
            variant={myStatus === "maybe" ? "ink" : "outline"}
            disabled={submitting || event.status === "cancelled"}
            onClick={() => void submitRsvp("maybe")}
            className="min-w-0 flex-[0.8] whitespace-nowrap px-2 text-xs sm:px-3 sm:text-sm"
          >
            Maybe
          </Button>
          <Button
            variant={myStatus === "cant_go" ? "destructive" : "secondary"}
            disabled={submitting || event.status === "cancelled"}
            onClick={() => void submitRsvp("cant_go")}
            className="min-w-0 flex-[1.2] whitespace-nowrap px-2 text-xs sm:px-3 sm:text-sm"
          >
            Can't make it
          </Button>
        </div>

        <div className="mt-3 flex items-center justify-between rounded-xl bg-[var(--secondary)] px-3.5 py-2.5">
          <span className="text-xs font-semibold text-[var(--foreground)]">Bringing extra guests?</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPlusOnes((n) => Math.max(0, n - 1))}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-xs font-bold text-[var(--foreground)] hover:border-[var(--primary)] cursor-pointer"
              aria-label="Decrease guests"
            >
              -
            </button>
            <span className="tabular-nums w-6 text-center text-xs font-bold">+{plusOnes}</span>
            <button
              type="button"
              onClick={() => setPlusOnes((n) => Math.min(5, n + 1))}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-xs font-bold text-[var(--foreground)] hover:border-[var(--primary)] cursor-pointer"
              aria-label="Increase guests"
            >
              +
            </button>
            {(myStatus === "going" || myStatus === "maybe") && plusOnes !== (event.myRsvp?.plusOnes ?? 0) && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitRsvp(myStatus)}
                className="ml-1 rounded-full bg-[var(--primary)] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                Save
              </button>
            )}
          </div>
        </div>

        {event.capacity !== null && capacityPct !== null && (
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="tabular-nums text-[var(--foreground)]">
                {event.goingCount} / {event.capacity} spots filled
              </span>
              <span className="text-[var(--muted-foreground)]">
                {spotsLeft === 0
                  ? `${event.waitlistCount} on waitlist`
                  : `${spotsLeft} left`}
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

        <TicketDivider />

        <div className="space-y-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="w-full justify-center">
                <CalendarPlus className="h-4 w-4" />
                Save to calendar
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60">
              <DropdownMenuItem asChild>
                <a href={googleCalUrl} target="_blank" rel="noreferrer">
                  Google Calendar
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={icsUrl} download={`${event.slug}.ics`}>
                  Apple Calendar / Outlook (.ics)
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={outlookCalUrl} target="_blank" rel="noreferrer">
                  Outlook Web
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => void handleCopyLink()} className="w-full">
              <Copy className="h-4 w-4" />
              Copy link
            </Button>
            <Button variant="secondary" onClick={() => setShareOpen(true)} className="w-full">
              <QrCode className="h-4 w-4" />
              Share & QR
            </Button>
          </div>

          {user && (
            <Button variant="outline" onClick={() => setInviteOpen(true)} className="w-full">
              <UserPlus className="h-4 w-4" />
              Invite friends or circle
            </Button>
          )}

          {event.canManage && (
            <Button variant="ghost" onClick={() => setCloneOpen(true)} className="w-full text-xs">
              <Repeat2 className="h-3.5 w-3.5" />
              Run it back (duplicate plan)
            </Button>
          )}
        </div>
      </TicketCard>

      {/* Guest List Summary */}
      <div className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-[var(--foreground)]">
            <Users className="h-4 w-4 text-[var(--going)]" />
            Who's going
          </h3>
          <span className="tabular-nums text-xs font-semibold text-[var(--muted-foreground)]">
            {event.goingCount} going, {event.maybeCount} maybe
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {event.attendees
            .filter((a) => a.status === "going" || a.status === "maybe")
            .slice(0, 14)
            .map((attendee) => (
              <div
                key={attendee.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--background)] pl-1 pr-2.5 py-1 text-xs font-medium text-[var(--foreground)]"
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

      {/* Zero-Friction Guest RSVP Dialog */}
      <Dialog open={guestModalOpen} onOpenChange={setGuestModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Join as a guest</DialogTitle>
            <DialogDescription>
              No account needed. If you sign up later with this email, your plans sync automatically.
            </DialogDescription>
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
                Your name
              </label>
              <Input
                required
                placeholder="e.g. Alex Silva"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Email (for updates & address reveal)
              </label>
              <Input
                required
                type="email"
                placeholder="alex@example.com"
                value={guestEmailInput}
                onChange={(e) => setGuestEmailInput(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Optional note to host
              </label>
              <Input
                placeholder="Bringing sparkling water!"
                value={guestNote}
                onChange={(e) => setGuestNote(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={submitting} className="w-full">
              Confirm {pendingStatus === "going" ? "I'm going" : pendingStatus === "maybe" ? "Maybe" : "Can't make it"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Share & QR Modal */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share this Festita</DialogTitle>
            <DialogDescription>
              Drop the link in WhatsApp or let friends scan the code in person.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4">
            {qrDataUrl && (
              <div className="rounded-[var(--radius-poster)] border border-[var(--border)] bg-white p-3 shadow-xs">
                <img src={qrDataUrl} alt="Event QR code" className="h-48 w-48" />
              </div>
            )}
            <div className="flex w-full gap-2">
              <Input readOnly value={shareUrl} className="text-xs" />
              <Button type="button" onClick={() => void handleCopyLink()}>
                <Copy className="h-4 w-4" />
                Copy
              </Button>
            </div>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${event.title} — Join on Festita: ${shareUrl}`)}`}
              target="_blank"
              rel="noreferrer"
              className="w-full"
            >
              <Button type="button" variant="going" className="w-full">
                <Share2 className="h-4 w-4" />
                Send via WhatsApp
              </Button>
            </a>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invite Friends & Circles Modal */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite friends & circles</DialogTitle>
            <DialogDescription>
              Pick a saved Friend Circle for one-tap invites, or add email addresses.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {circles.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">
                  Friend circles
                </p>
                <div className="flex flex-wrap gap-2">
                  {circles.map((c) => {
                    const active = selectedCircles.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setSelectedCircles((prev) =>
                            active ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                          )
                        }
                        className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                            : "border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/50"
                        }`}
                      >
                        {c.name} ({c.members.length})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {friends.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">Friends</p>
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
                        className={`inline-flex items-center gap-1.5 rounded-full border pl-1 pr-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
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
                Invite by email (comma-separated)
              </label>
              <Input
                placeholder="friend@example.com, buddy@example.com"
                value={inviteEmails}
                onChange={(e) => setInviteEmails(e.target.value)}
              />
            </div>

            <Button type="button" onClick={() => void handleSendInvites()} className="w-full">
              Send invites
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Run It Back Clone Modal */}
      <Dialog open={cloneOpen} onOpenChange={setCloneOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Run it back</DialogTitle>
            <DialogDescription>
              Duplicate this event for a new date and automatically invite everyone who went last time.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleClone} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">New title</label>
              <Input value={cloneTitle} onChange={(e) => setCloneTitle(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">New start date & time</label>
              <Input
                type="datetime-local"
                value={cloneDate}
                onChange={(e) => setCloneDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full">
              Create next edition
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
