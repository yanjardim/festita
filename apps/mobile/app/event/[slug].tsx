import * as React from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, Lock, MapPin, Megaphone, Share2, Users } from "lucide-react-native";
import { EVENT_CATEGORY_LABELS } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { formatShortDate, formatTime24 } from "@/lib/config";
import { saveEventToDeviceCalendar } from "@/lib/calendar";
import { Button } from "@/components/ui/button";
import { Badge, Input, TicketCard, TicketDivider } from "@/components/ui/card";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { UserAvatar } from "@/components/ui/UserAvatar";

const C = festitaColors.light;

export default function MobileEventDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { user } = useMobileAuth();
  const insets = useSafeAreaInsets();

  const [guestName, setGuestName] = React.useState("");
  const [guestEmail, setGuestEmail] = React.useState("");
  const [commentText, setCommentText] = React.useState("");
  const [hubTab, setHubTab] = React.useState<"bring" | "polls" | "chat">("bring");
  const [busy, setBusy] = React.useState(false);

  const { data, refetch, isLoading } = useQuery({
    queryKey: ["mobile-event", slug, guestEmail],
    queryFn: () => mobileApi.getEvent(slug, guestEmail || undefined),
    enabled: Boolean(slug),
  });

  const event = data?.event;

  const handleRsvp = async (status: "going" | "maybe" | "cant_go") => {
    if (!event) return;
    if (!user && (!guestName.trim() || !guestEmail.trim())) {
      Alert.alert("Join as a guest", "Enter your name and email below to respond without an account.");
      return;
    }
    setBusy(true);
    try {
      const res = await mobileApi.rsvp(event.slug, {
        status,
        plusOnes: 0,
        guestName: user ? undefined : guestName.trim(),
        guestEmail: user ? undefined : guestEmail.trim(),
      });
      await refetch();
      if (res.rsvp.status === "waitlisted") {
        Alert.alert("Added to waitlist", `You're #${res.rsvp.waitlistPosition ?? 1} on the waitlist.`);
      }
    } catch (err) {
      Alert.alert("Could not save response", err instanceof Error ? err.message : "Try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    if (!event) return;
    const shareUrl = `https://festita.com/e/${event.slug}`;
    await Share.share({
      title: event.title,
      message: `${event.title} (${formatShortDate(event.startsAt)} at ${formatTime24(event.startsAt)}). Join on Festita: ${shareUrl}`,
      url: shareUrl,
    });
  };

  const handleSaveCalendar = async () => {
    if (!event) return;
    const location = event.addressHidden
      ? `${event.neighborhood} (Confirm you're going on Festita to unlock the exact address)`
      : [event.venueName, event.address].filter(Boolean).join(", ");
    const res = await saveEventToDeviceCalendar({
      id: event.id,
      slug: event.slug,
      title: event.title,
      description: event.description,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      location,
      url: `https://festita.com/e/${event.slug}`,
    });
    if (res.savedNatively) {
      Alert.alert("Saved to calendar", "A 2-hour reminder was added automatically.");
    }
  };

  if (isLoading || !event) {
    return (
      <View style={styles.loading}>
        <Text style={styles.sub}>Loading event...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 20) + 32 }]}
    >
      <View style={styles.posterCard}>
        <EventPosterArt coverUrl={event.coverUrl} coverPreset={event.coverPreset} height={212} />
        <View style={styles.posterBadge}>
          <Badge label={EVENT_CATEGORY_LABELS[event.category]} tone="marigold" />
        </View>
      </View>

      <Text style={styles.title}>{event.title}</Text>
      <View style={styles.hostRow}>
        <UserAvatar
          name={event.host.displayName}
          avatarUrl={event.host.avatarUrl}
          size={28}
        />
        <Text style={styles.hostText}>Hosted by {event.host.displayName}</Text>
      </View>

      <View style={styles.infoBox}>
        <Text style={styles.dateText}>
          {formatShortDate(event.startsAt)} at {formatTime24(event.startsAt)}
        </Text>
        <View style={styles.row}>
          <MapPin size={15} color={C.fiesta} />
          <Text style={styles.venueText}>
            {event.venueName}, {event.neighborhood}
          </Text>
        </View>
        {event.addressHidden ? (
          <View style={styles.row}>
            <Lock size={14} color={C.fiestaDeep} />
            <Text style={styles.lockedText}>Confirm you're going to unlock the exact address</Text>
          </View>
        ) : (
          <>
            {event.address ? <Text style={styles.sub}>{event.address}</Text> : null}
            {event.accessInstructions ? (
              <Text style={styles.accessNote}>{event.accessInstructions}</Text>
            ) : null}
          </>
        )}
      </View>

      {/* Ticket RSVP Dock */}
      <TicketCard style={{ gap: 10 }}>
        <View style={styles.between}>
          <Text style={styles.sectionTitle}>Are you coming?</Text>
          <View style={styles.row}>
            <Users size={14} color={C.verdigris} />
            <Text style={styles.goingCount}>{event.goingCount} going</Text>
          </View>
        </View>

        {!user && (
          <View style={{ gap: 8 }}>
            <Input placeholder="Your name (join as guest)" value={guestName} onChangeText={setGuestName} />
            <Input
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Your email"
              value={guestEmail}
              onChangeText={setGuestEmail}
            />
          </View>
        )}

        <View style={styles.rsvpRow}>
          <View style={{ flex: 1 }}>
            <Button
              label="I'm going"
              variant={event.myRsvpStatus === "going" ? "going" : "primary"}
              compact
              disabled={busy}
              onPress={() => void handleRsvp("going")}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label="Maybe"
              variant={event.myRsvpStatus === "maybe" ? "ink" : "outline"}
              compact
              disabled={busy}
              onPress={() => void handleRsvp("maybe")}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label="Can't make it"
              variant={event.myRsvpStatus === "cant_go" ? "destructive" : "secondary"}
              compact
              disabled={busy}
              onPress={() => void handleRsvp("cant_go")}
            />
          </View>
        </View>

        <TicketDivider />

        <View style={styles.rsvpRow}>
          <View style={{ flex: 1 }}>
            <Button
              label="Save to calendar"
              variant="outline"
              compact
              icon={<CalendarPlus size={14} color={C.ink} />}
              onPress={() => void handleSaveCalendar()}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label="Share invite"
              variant="secondary"
              compact
              icon={<Share2 size={14} color={C.ink} />}
              onPress={() => void handleShare()}
            />
          </View>
        </View>
      </TicketCard>

      {event.description ? <Text style={styles.desc}>{event.description}</Text> : null}

      {/* Who's going attendee facepile */}
      {event.attendees.filter((a) => a.status === "going" || a.status === "maybe").length > 0 && (
        <View style={styles.infoBox}>
          <View style={styles.between}>
            <Text style={styles.sectionTitle}>Who's going</Text>
            <Text style={styles.sub}>
              {event.goingCount} going, {event.maybeCount} maybe
            </Text>
          </View>
          <View style={styles.attendeeWrap}>
            {event.attendees
              .filter((a) => a.status === "going" || a.status === "maybe")
              .slice(0, 12)
              .map((attendee) => (
                <View key={attendee.id} style={styles.attendeeChip}>
                  <UserAvatar
                    name={attendee.displayName}
                    avatarUrl={attendee.avatarUrl}
                    size={22}
                    tone={attendee.status === "going" ? "going" : "marigold"}
                  />
                  <Text style={styles.attendeeName}>{attendee.displayName}</Text>
                  {attendee.plusOnes > 0 && (
                    <Text style={styles.sub}>+{attendee.plusOnes}</Text>
                  )}
                </View>
              ))}
          </View>
        </View>
      )}

      {/* Pinned Broadcasts */}
      {event.broadcasts.length > 0 && (
        <View style={styles.broadcastCard}>
          <View style={styles.row}>
            <Megaphone size={15} color={C.fiesta} />
            <Text style={styles.sectionTitle}>Host updates</Text>
          </View>
          {event.broadcasts.map((b) => (
            <View key={b.id} style={{ gap: 4 }}>
              <Text style={styles.desc}>{b.message}</Text>
              <View style={styles.row}>
                <UserAvatar
                  name={b.author.displayName}
                  avatarUrl={b.author.avatarUrl}
                  size={18}
                />
                <Text style={styles.sub}>{b.author.displayName}</Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Event Hub Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
        {(
          [
            { k: "bring", label: `Bring list (${event.bringItems.length})` },
            { k: "polls", label: `Polls (${event.polls.length})` },
            { k: "chat", label: `Discussion (${event.comments.length})` },
          ] as const
        ).map((t) => (
          <Pressable
            key={t.k}
            onPress={() => setHubTab(t.k)}
            style={[styles.tabPill, hubTab === t.k && styles.tabPillActive]}
          >
            <Text style={[styles.tabText, hubTab === t.k && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {hubTab === "bring" && (
        <View style={styles.hubSection}>
          {event.bringItems.map((item) => {
            const isMine =
              (user && item.claimedByUserId === user.id) ||
              (!user && guestName.trim() && item.claimedByName === guestName.trim());
            const claimed = Boolean(item.claimedByName);
            return (
              <View key={item.id} style={styles.hubItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>
                    {item.label} ({item.quantity})
                  </Text>
                  {claimed && (
                    <Text style={styles.claimedText}>Claimed by {item.claimedByName}</Text>
                  )}
                </View>
                <Button
                  label={isMine ? "Unclaim" : claimed ? "Claimed" : "Claim"}
                  variant={isMine ? "outline" : claimed ? "secondary" : "going"}
                  disabled={claimed && !isMine}
                  compact
                  onPress={async () => {
                    try {
                      await mobileApi.toggleClaimBringItem(
                        event.slug,
                        item.id,
                        user ? undefined : guestName.trim() || "Guest",
                      );
                      await refetch();
                    } catch (err) {
                      Alert.alert("Could not update item", err instanceof Error ? err.message : "Try again.");
                    }
                  }}
                />
              </View>
            );
          })}
          {event.bringItems.length === 0 && (
            <Text style={styles.sub}>Nothing on the bring list yet.</Text>
          )}
        </View>
      )}

      {hubTab === "polls" && (
        <View style={styles.hubSection}>
          {event.polls.map((poll) => (
            <View key={poll.id} style={styles.infoBox}>
              <Text style={styles.itemTitle}>{poll.question}</Text>
              {poll.options.map((opt) => {
                const pct =
                  poll.totalVotes > 0 ? Math.round((opt.voteCount / poll.totalVotes) * 100) : 0;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={async () => {
                      if (!user) {
                        Alert.alert("Sign in", "Sign in on the Profile tab to vote in polls.");
                        return;
                      }
                      await mobileApi.votePoll(event.slug, poll.id, opt.id);
                      await refetch();
                    }}
                    style={[styles.pollOpt, opt.votedByMe && styles.pollOptActive]}
                  >
                    <View style={[styles.pollFill, { width: `${pct}%` }]} />
                    <Text style={styles.itemTitle}>{opt.label}</Text>
                    <Text style={styles.sub}>{pct}% ({opt.voteCount})</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          {event.polls.length === 0 && <Text style={styles.sub}>No polls yet.</Text>}
        </View>
      )}

      {hubTab === "chat" && (
        <View style={styles.hubSection}>
          <View style={styles.rsvpRow}>
            <View style={{ flex: 1 }}>
              <Input
                placeholder="Write a message..."
                value={commentText}
                onChangeText={setCommentText}
              />
            </View>
            <Button
              label="Post"
              compact
              onPress={async () => {
                if (!commentText.trim()) return;
                await mobileApi.addComment(
                  event.slug,
                  commentText.trim(),
                  user ? undefined : guestName.trim() || "Guest",
                );
                setCommentText("");
                await refetch();
              }}
            />
          </View>
          {event.comments.map((cm) => {
            const name = cm.author?.displayName ?? cm.guestName ?? "Guest";
            return (
              <View key={cm.id} style={styles.commentRow}>
                <UserAvatar
                  name={name}
                  avatarUrl={cm.author?.avatarUrl}
                  size={32}
                  tone="neutral"
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.itemTitle}>{name}</Text>
                  <Text style={styles.desc}>{cm.body}</Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.canvas },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.canvas },
  posterCard: {
    borderRadius: festitaRadii.ticket,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
    position: "relative",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  posterBadge: { position: "absolute", top: 12, left: 12 },
  title: { fontSize: 26, fontWeight: "800", color: C.ink, letterSpacing: -0.5 },
  hostRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  hostText: { fontSize: 13, fontWeight: "700", color: C.ink },
  sub: { fontSize: 13, color: C.graphite },
  attendeeWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  attendeeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.canvas,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  attendeeName: { fontSize: 12, fontWeight: "700", color: C.ink },
  commentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
  },
  desc: { fontSize: 14, lineHeight: 21, color: C.ink },
  infoBox: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 6,
  },
  dateText: { fontSize: 14, fontWeight: "800", color: C.fiesta },
  venueText: { fontSize: 14, fontWeight: "700", color: C.ink, flex: 1 },
  lockedText: { fontSize: 12, fontWeight: "700", color: C.fiestaDeep },
  accessNote: {
    fontSize: 12,
    fontWeight: "600",
    color: C.verdigrisDeep,
    backgroundColor: C.verdigrisTint,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: festitaRadii.control,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  goingCount: { fontSize: 13, fontWeight: "700", color: C.ink },
  rsvpRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  broadcastCard: {
    backgroundColor: C.marigoldTint,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: "rgba(255, 184, 0, 0.45)",
    padding: 14,
    gap: 8,
  },
  tabRow: { gap: 8 },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
  },
  tabPillActive: { backgroundColor: C.stage, borderColor: C.stage },
  tabText: { fontSize: 12, fontWeight: "700", color: C.ink },
  tabTextActive: { color: "#FFFFFF" },
  hubSection: { gap: 10 },
  hubItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
  },
  itemTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  claimedText: { fontSize: 12, fontWeight: "600", color: C.verdigris, marginTop: 2 },
  pollOpt: {
    position: "relative",
    overflow: "hidden",
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 11,
    borderRadius: festitaRadii.control,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  pollOptActive: { borderColor: C.fiesta, backgroundColor: C.surface },
  pollFill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(255, 184, 0, 0.24)",
  },
});
