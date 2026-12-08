import * as React from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ExpoLinking from "expo-linking";
import * as ImagePicker from "expo-image-picker";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  CalendarPlus,
  Check,
  Clock,
  ImagePlus,
  Landmark,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  MoreHorizontal,
  Pin,
  Plus,
  Send,
  Share2,
  Trash2,
  Users,
  X,
} from "lucide-react-native";
import {
  CHAT_REACTIONS,
  COMMUNITY_ACCENT_KEYS,
  COMMUNITY_POSTING_MODES,
  COMMUNITY_VISIBILITIES,
  type ChatReaction,
  type CommunityAccentKey,
  type CommunityMemberDto,
  type CommunityPostDto,
  type CommunityPostType,
  type CommunityPostingMode,
  type CommunityVisibility,
  type UserSummary,
} from "@festita/shared";
import { festitaColors, getCommunityAccent } from "@festita/design-tokens";
import {
  formatChatTime,
  formatDateSealParts,
  formatShortDate,
  formatTime24,
  normalizeLocale,
  useTranslation,
} from "@festita/i18n";
import { mobileApi, useMobileAuth } from "@/lib/auth";
import { resolveMobileMediaUrl } from "@/lib/config";
import { useCommunityStream } from "@/lib/community-stream";
import { usePullToRefresh } from "@/lib/pull-to-refresh";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { AvatarStack, UserAvatar } from "@/components/ui/UserAvatar";
import { MobileCommunityPennant } from "@/components/communities/MobileCommunityPennant";
import { MobileRichText } from "@/components/communities/MobileRichText";
import { useMobileSafety, type MobileReportTarget } from "@/components/safety/MobileSafety";

const C = festitaColors.light;

type TabKey = "feed" | "events" | "members" | "about";

function MobilePostItem({
  slug,
  communityName,
  communityAccent,
  post,
  isMember,
  isArchived,
  onChanged,
  onSafetyMenu,
}: {
  slug: string;
  communityName: string;
  communityAccent: string;
  post: CommunityPostDto;
  isMember: boolean;
  isArchived: boolean;
  onChanged: () => void;
  /** Report the post or a reply to Festita (and the community's moderators), or block its author. */
  onSafetyMenu: (target: MobileReportTarget, blockPerson: UserSummary) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { user } = useMobileAuth();
  const palette = getCommunityAccent(communityAccent);
  const queryClient = useQueryClient();

  const [repliesOpen, setRepliesOpen] = React.useState(false);
  const [replyText, setReplyText] = React.useState("");
  const [replyImg, setReplyImg] = React.useState<string | null>(null);
  const [showReactions, setShowReactions] = React.useState(false);

  const detailQuery = useQuery({
    queryKey: ["mobile-community-post", slug, post.id],
    queryFn: () => mobileApi.getCommunityPost(slug, post.id),
    enabled: repliesOpen,
  });

  const voteMutation = useMutation({
    mutationFn: (optionId: string) => mobileApi.voteCommunityPoll(slug, post.id, optionId),
    onSuccess: onChanged,
    onError: (err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain")),
  });

  const reactMutation = useMutation({
    mutationFn: (emoji: ChatReaction) => mobileApi.toggleCommunityPostReaction(slug, post.id, emoji),
    onSuccess: () => {
      setShowReactions(false);
      onChanged();
    },
  });

  const replyMutation = useMutation({
    mutationFn: () => mobileApi.createCommunityReply(slug, post.id, { body: replyText.trim(), imageUrl: replyImg }),
    onSuccess: () => {
      setReplyText("");
      setReplyImg(null);
      void queryClient.invalidateQueries({ queryKey: ["mobile-community-post", slug, post.id] });
      onChanged();
    },
    onError: (err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain")),
  });

  const moderateMutation = useMutation({
    mutationFn: (input: { pinned?: boolean; locked?: boolean }) =>
      mobileApi.moderateCommunityPost(slug, post.id, input),
    onSuccess: onChanged,
  });

  const deleteMutation = useMutation({
    mutationFn: () => mobileApi.deleteCommunityPost(slug, post.id),
    onSuccess: onChanged,
  });

  const pickReplyPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.72,
      base64: true,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    try {
      const payload = asset.base64
        ? { base64: asset.base64, name: asset.fileName ?? "reply.jpg", type: asset.mimeType ?? "image/jpeg" }
        : { uri: asset.uri, name: asset.fileName ?? "reply.jpg", type: asset.mimeType ?? "image/jpeg" };
      const { url } = await mobileApi.uploadImage(payload, "cover");
      setReplyImg(url);
    } catch (err) {
      Alert.alert(t("create.uploadFailedTitle"), err instanceof Error ? err.message : t("common.tryAgain"));
    }
  };

  const openPostSafety = () =>
    onSafetyMenu(
      {
        type: "community_post",
        id: post.id,
        person: post.author,
        // Members can also put it in the community's own moderation queue.
        moderators: isMember
          ? { communityName, send: (reason) => mobileApi.reportCommunityPost(slug, post.id, { reason }) }
          : null,
      },
      post.author,
    );

  const isAnnouncement = post.type === "announcement";
  const replies = detailQuery.data?.replies ?? [];

  return (
    <View
      style={[
        styles.postCard,
        isAnnouncement && [styles.noticeBox, { backgroundColor: palette.tint }],
      ]}
    >
      <View style={styles.postTop}>
        {isAnnouncement ? (
          <View style={styles.noticeFlag}>
            <MobileCommunityPennant name={communityName} accent={communityAccent} size="xs" />
            <Text style={[styles.noticeFlagText, { color: palette.ink }]}>
              {t("communities.feed.pinnedNotice")}
            </Text>
          </View>
        ) : (
          <View style={styles.authorRow}>
            {post.isUnread && <View style={styles.postNewDot} />}
            <UserAvatar name={post.author.displayName} avatarUrl={post.author.avatarUrl} size={26} />
            <Text style={styles.authorName}>{post.author.displayName}</Text>
            {post.authorRole && post.authorRole !== "member" && (
              <View style={[styles.rolePill, { backgroundColor: palette.tint }]}>
                <Text style={[styles.rolePillText, { color: palette.ink }]}>
                  {t(`communities.roles.${post.authorRole}`)}
                </Text>
              </View>
            )}
            <Text style={styles.postTime}>{formatChatTime(post.createdAt, locale)}</Text>
          </View>
        )}

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {post.canModerate && !isArchived && (
            <Pressable onPress={() => moderateMutation.mutate({ pinned: !post.pinned })} hitSlop={8}>
              <Pin size={15} color={post.pinned ? palette.accent : C.graphite} />
            </Pressable>
          )}
          {user && post.author.id !== user.id ? (
            <Pressable
              onPress={openPostSafety}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("safety.moreActions")}
            >
              <MoreHorizontal size={16} color={C.graphite} />
            </Pressable>
          ) : null}
          {post.canDelete && !isArchived && (
            <Pressable onPress={() => deleteMutation.mutate()} hitSlop={8}>
              <Trash2 size={14} color={C.crimson} />
            </Pressable>
          )}
        </View>
      </View>

      <Text style={styles.postTitle}>{post.title}</Text>
      {post.body ? (
        <MobileRichText text={post.body} accentInk={palette.ink} style={styles.postBody} />
      ) : null}

      {post.images.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbRow}>
          {post.images.map((url) => {
            const uri = resolveMobileMediaUrl(url);
            if (!uri) return null;
            return <Image key={url} source={{ uri }} style={styles.thumbImg} />;
          })}
        </ScrollView>
      )}

      {/* Poll */}
      {post.poll && (
        <View style={styles.pollWrap}>
          {post.poll.options.map((opt) => {
            const pct =
              !post.poll!.resultsHidden && post.poll!.totalVotes > 0
                ? Math.round((opt.voteCount / post.poll!.totalVotes) * 100)
                : 0;
            const disabled = !isMember || isArchived || post.poll!.closed || voteMutation.isPending;
            return (
              <Pressable
                key={opt.id}
                disabled={disabled}
                onPress={() => voteMutation.mutate(opt.id)}
                style={styles.pollOpt}
              >
                {!post.poll!.resultsHidden && (
                  <View
                    style={[
                      styles.pollBar,
                      {
                        width: `${pct}%`,
                        backgroundColor: palette.accent,
                        opacity: opt.votedByMe ? 0.42 : 0.2,
                      },
                    ]}
                  />
                )}
                <View style={styles.pollOptLabelWrap}>
                  {opt.votedByMe && <Check size={14} color={C.ink} strokeWidth={2.8} />}
                  <Text style={styles.pollOptLabel} numberOfLines={1}>
                    {opt.label}
                  </Text>
                </View>
                {!post.poll!.resultsHidden && <Text style={styles.pollPct}>{pct}%</Text>}
              </Pressable>
            );
          })}
          <Text style={styles.pollMeta}>
            {post.poll.resultsHidden
              ? t("communities.feed.resultsHiddenHint")
              : t("communities.feed.voteCount", { count: post.poll.totalVotes })}
            {post.poll.closed ? ` · ${t("communities.feed.pollClosed")}` : ""}
          </Text>
        </View>
      )}

      {/* Footer: Reactions + Replies */}
      <View style={styles.postFoot}>
        {post.reactions.map((r) => (
          <Pressable
            key={r.emoji}
            disabled={!isMember || isArchived}
            onPress={() => reactMutation.mutate(r.emoji)}
            style={[
              styles.reactPill,
              r.reactedByMe && { backgroundColor: palette.tint, borderColor: palette.accent },
            ]}
          >
            <Text style={styles.reactText}>
              {r.emoji} {r.count}
            </Text>
          </Pressable>
        ))}
        {isMember && !isArchived && (
          <Pressable onPress={() => setShowReactions((v) => !v)} style={styles.reactAddBtn}>
            <Text style={{ fontSize: 12, fontWeight: "700", color: C.graphite }}>+</Text>
          </Pressable>
        )}
        <Pressable style={styles.repliesBtn} onPress={() => setRepliesOpen((v) => !v)}>
          <MessageSquare size={14} color={C.graphite} />
          <Text style={styles.repliesText}>
            {t("communities.feed.replies", { count: post.replyCount })}
          </Text>
        </Pressable>
      </View>

      {showReactions && (
        <View style={styles.reactionTray}>
          {CHAT_REACTIONS.map((emoji) => (
            <Pressable key={emoji} onPress={() => reactMutation.mutate(emoji)} style={styles.trayEmoji}>
              <Text style={{ fontSize: 18 }}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {repliesOpen && (
        <View style={styles.repliesWrap}>
          {detailQuery.isLoading ? (
            <ActivityIndicator size="small" color={C.fiesta} />
          ) : (
            replies.map((rep) => (
              <View key={rep.id} style={styles.replyItem}>
                <View style={styles.authorRow}>
                  <UserAvatar name={rep.author.displayName} avatarUrl={rep.author.avatarUrl} size={20} />
                  <Text style={[styles.authorName, { fontSize: 12.5 }]}>{rep.author.displayName}</Text>
                  <Text style={styles.postTime}>{formatChatTime(rep.createdAt, locale)}</Text>
                  {user && rep.author.id !== user.id ? (
                    <Pressable
                      onPress={() =>
                        onSafetyMenu({ type: "community_reply", id: rep.id, person: rep.author }, rep.author)
                      }
                      hitSlop={8}
                      style={{ marginLeft: "auto" }}
                      accessibilityRole="button"
                      accessibilityLabel={t("safety.moreActions")}
                    >
                      <MoreHorizontal size={14} color={C.graphite} />
                    </Pressable>
                  ) : null}
                </View>
                <MobileRichText text={rep.body} accentInk={palette.ink} style={styles.replyBody} />
                {rep.imageUrl && resolveMobileMediaUrl(rep.imageUrl) && (
                  <Image source={{ uri: resolveMobileMediaUrl(rep.imageUrl)! }} style={styles.replyImg} />
                )}
              </View>
            ))
          )}

          {post.locked ? (
            <Text style={styles.pollMeta}>{t("communities.feed.lockedClosed")}</Text>
          ) : isMember && !isArchived ? (
            <View style={styles.replyComposer}>
              <Pressable onPress={() => void pickReplyPhoto()} style={styles.replyImgBtn}>
                <ImagePlus size={16} color={replyImg ? palette.accent : C.graphite} />
              </Pressable>
              <TextInput
                value={replyText}
                onChangeText={setReplyText}
                placeholder={t("communities.feed.replyPlaceholder")}
                placeholderTextColor={C.graphite}
                style={styles.replyInput}
              />
              <Pressable
                disabled={!replyText.trim() || replyMutation.isPending}
                onPress={() => replyMutation.mutate()}
                style={[styles.replySendBtn, { backgroundColor: palette.accent }]}
              >
                <Send size={14} color={palette.onAccent} />
              </Pressable>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

export default function CommunityDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const { user } = useMobileAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [tab, setTab] = React.useState<TabKey>("feed");
  const scrollY = React.useRef(new Animated.Value(0)).current;
  const [heroHeight, setHeroHeight] = React.useState(0);
  const [composerOpen, setComposerOpen] = React.useState(false);
  const [postType, setPostType] = React.useState<CommunityPostType>("thread");
  const [postTitle, setPostTitle] = React.useState("");
  const [postBody, setPostBody] = React.useState("");
  const [postImages, setPostImages] = React.useState<string[]>([]);
  const [pollOptions, setPollOptions] = React.useState(["", ""]);
  const [pollMultiple, setPollMultiple] = React.useState(false);
  const [pollHideResults, setPollHideResults] = React.useState(false);
  const [inviteTokenInput, setInviteTokenInput] = React.useState("");
  const [directHandle, setDirectHandle] = React.useState("");
  const [editingSettings, setEditingSettings] = React.useState(false);
  const [editName, setEditName] = React.useState("");
  const [editTagline, setEditTagline] = React.useState("");
  const [editDescription, setEditDescription] = React.useState("");
  const [editRules, setEditRules] = React.useState("");
  const [editVisibility, setEditVisibility] = React.useState<CommunityVisibility>("public");
  const [editPostingMode, setEditPostingMode] = React.useState<CommunityPostingMode>("all_members");
  const [editAccent, setEditAccent] = React.useState<CommunityAccentKey>("hibisco");
  const [savingSettings, setSavingSettings] = React.useState(false);

  const communityQuery = useQuery({
    queryKey: ["mobile-community", slug],
    queryFn: () => mobileApi.getCommunity(slug!),
    enabled: Boolean(slug),
  });
  const community = communityQuery.data?.community ?? null;

  const postsQuery = useQuery({
    queryKey: ["mobile-community-posts", slug],
    queryFn: () => mobileApi.listCommunityPosts(slug!, { limit: 50 }),
    enabled: Boolean(slug && community && community.canReadFeed && !community.inviteOnlyGate),
  });

  const membersQuery = useQuery({
    queryKey: ["mobile-community-members", slug],
    queryFn: () => mobileApi.listCommunityMembers(slug!),
    enabled: Boolean(slug && community && tab === "members" && community.canReadFeed),
  });

  const payoutQuery = useQuery({
    queryKey: ["mobile-community-payout", slug],
    queryFn: () => mobileApi.getCommunityPayoutAccount(slug!),
    enabled: Boolean(slug && community && community.canAdmin && tab === "about"),
  });

  const refreshAll = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["mobile-community", slug] });
    void queryClient.invalidateQueries({ queryKey: ["mobile-community-posts", slug] });
    void queryClient.invalidateQueries({ queryKey: ["mobile-community-members", slug] });
    void queryClient.invalidateQueries({ queryKey: ["mobile-my-communities"] });
  }, [queryClient, slug]);
  const safety = useMobileSafety({ onBlocked: refreshAll });

  // Only spins on a real pull; background refetches must not move the scroll view.
  const pullToRefresh = usePullToRefresh(
    React.useCallback(
      () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: ["mobile-community", slug] }),
          queryClient.invalidateQueries({ queryKey: ["mobile-community-posts", slug] }),
          queryClient.invalidateQueries({ queryKey: ["mobile-community-members", slug] }),
          queryClient.invalidateQueries({ queryKey: ["mobile-my-communities"] }),
        ]),
      [queryClient, slug],
    ),
  );

  // Live SSE updates
  useCommunityStream(
    community?.slug,
    Boolean(community && community.canReadFeed && !community.inviteOnlyGate),
    refreshAll,
  );

  // Mark seen
  const seenRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!community || !user || !community.myRole) return;
    if (seenRef.current === community.slug) return;
    seenRef.current = community.slug;
    void mobileApi
      .markCommunitySeen(community.slug)
      .then(() => queryClient.invalidateQueries({ queryKey: ["mobile-my-communities"] }))
      .catch(() => {});
  }, [community?.slug, community?.myRole, user, queryClient]);

  const joinMutation = useMutation({
    mutationFn: () => mobileApi.joinCommunity(slug!),
    onSuccess: refreshAll,
    onError: (err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain")),
  });

  const leaveMutation = useMutation({
    mutationFn: () => mobileApi.leaveCommunity(slug!),
    onSuccess: refreshAll,
    onError: (err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain")),
  });

  const muteMutation = useMutation({
    mutationFn: (muted: boolean) => mobileApi.updateCommunityPrefs(slug!, muted),
    onSuccess: refreshAll,
  });

  const createPostMutation = useMutation({
    mutationFn: () =>
      mobileApi.createCommunityPost(slug!, {
        type: postType,
        title: postTitle.trim(),
        body: postBody.trim(),
        images: postType === "poll" ? [] : postImages,
        poll:
          postType === "poll"
            ? {
                options: pollOptions.map((o) => o.trim()).filter(Boolean),
                allowMultiple: pollMultiple,
                hideResultsUntilVote: pollHideResults,
              }
            : undefined,
      }),
    onSuccess: () => {
      setPostTitle("");
      setPostBody("");
      setPostImages([]);
      setPollOptions(["", ""]);
      setComposerOpen(false);
      refreshAll();
    },
    onError: (err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain")),
  });

  const redeemMutation = useMutation({
    mutationFn: (raw: string) => {
      const m = /\/c\/invite\/([^/?#]+)/.exec(raw.trim());
      return mobileApi.redeemCommunityInviteLink(m ? m[1]! : raw.trim());
    },
    onSuccess: () => {
      setInviteTokenInput("");
      refreshAll();
    },
    onError: (err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain")),
  });

  const acceptInviteMutation = useMutation({
    mutationFn: (id: string) => mobileApi.respondCommunityDirectInvite(id, "accept"),
    onSuccess: refreshAll,
  });

  const openMemberActions = (member: CommunityMemberDto) => {
    if (!community || !user || member.user.id === user.id) return;
    const personTarget: MobileReportTarget = { type: "user", id: member.user.id, person: member.user };
    // Everyone can report or block a person; moderation choices come on top for moderators.
    if (!community.canModerate || isArchived || member.role === "owner") {
      safety.openMenu(personTarget, member.user);
      return;
    }
    const buttons: Array<{ text: string; style?: "cancel" | "destructive"; onPress?: () => void }> = [];
    if (community.canAdmin) {
      if (member.role !== "admin") {
        buttons.push({
          text: t("communities.members.promoteAdmin"),
          onPress: () =>
            void mobileApi
              .updateCommunityMemberRole(community.slug, member.user.id, "admin")
              .then(refreshAll)
              .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : "")),
        });
      }
      if (member.role !== "moderator") {
        buttons.push({
          text: t("communities.members.promoteMod"),
          onPress: () =>
            void mobileApi
              .updateCommunityMemberRole(community.slug, member.user.id, "moderator")
              .then(refreshAll)
              .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : "")),
        });
      }
      if (member.role !== "member") {
        buttons.push({
          text: t("communities.members.setMember"),
          onPress: () =>
            void mobileApi
              .updateCommunityMemberRole(community.slug, member.user.id, "member")
              .then(refreshAll)
              .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : "")),
        });
      }
    }
    buttons.push({
      text: t("communities.members.removeMember"),
      style: "destructive",
      onPress: () =>
        void mobileApi
          .removeCommunityMember(community.slug, member.user.id)
          .then(refreshAll)
          .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : "")),
    });
    buttons.push({
      text: t("communities.members.banMember"),
      style: "destructive",
      onPress: () =>
        void mobileApi
          .banCommunityMember(community.slug, member.user.id)
          .then(refreshAll)
          .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : "")),
    });
    buttons.push({
      text: t("safety.reportPerson", { name: member.user.displayName }),
      onPress: () => safety.report(personTarget),
    });
    buttons.push({ text: t("common.cancel"), style: "cancel" });
    Alert.alert(member.user.displayName, `@${member.user.handle}`, buttons);
  };

  const openSettingsEditor = () => {
    if (!community) return;
    setEditName(community.name);
    setEditTagline(community.tagline);
    setEditDescription(community.description);
    setEditRules(community.rules);
    setEditVisibility(community.visibility);
    setEditPostingMode(community.postingMode);
    setEditAccent(community.accent);
    setEditingSettings(true);
  };

  const saveSettings = async () => {
    if (!community || editName.trim().length < 2) return;
    setSavingSettings(true);
    try {
      await mobileApi.updateCommunity(community.slug, {
        name: editName.trim(),
        tagline: editTagline.trim(),
        description: editDescription.trim(),
        rules: editRules.trim(),
        visibility: editVisibility,
        postingMode: editPostingMode,
        accent: editAccent,
      });
      setEditingSettings(false);
      refreshAll();
      Alert.alert(t("communities.settings.saved"));
    } catch (err) {
      Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : t("common.tryAgain"));
    } finally {
      setSavingSettings(false);
    }
  };

  const pickPostPhoto = async () => {
    if (postImages.length >= 4) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.72,
      base64: true,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    try {
      const payload = asset.base64
        ? { base64: asset.base64, name: asset.fileName ?? "post.jpg", type: asset.mimeType ?? "image/jpeg" }
        : { uri: asset.uri, name: asset.fileName ?? "post.jpg", type: asset.mimeType ?? "image/jpeg" };
      const { url } = await mobileApi.uploadImage(payload, "cover");
      setPostImages((prev) => [...prev, url].slice(0, 4));
    } catch (err) {
      Alert.alert(t("create.uploadFailedTitle"), err instanceof Error ? err.message : t("common.tryAgain"));
    }
  };

  if (communityQuery.isLoading) {
    return (
      <SafeAreaView style={styles.loadingRoot}>
        <ActivityIndicator color={C.fiesta} />
      </SafeAreaView>
    );
  }

  if (!community) {
    return (
      <SafeAreaView style={styles.loadingRoot}>
        <Text style={{ color: C.stageInk, fontSize: 16, fontWeight: "800" }}>
          {t("communities.emptyDirectory")}
        </Text>
        <Pressable onPress={() => router.back()} style={styles.gateGhostBtn}>
          <Text style={styles.gateGhostText}>{t("common.back")}</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const palette = getCommunityAccent(community.accent);

  // Invite-only gate (matches mockup Phone C)
  if (community.inviteOnlyGate) {
    return (
      <SafeAreaView style={styles.gateRoot} edges={["top", "bottom"]}>
        <View style={styles.gateTop}>
          <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
            <ArrowLeft size={20} color={C.stageInk} />
          </Pressable>
        </View>
        <View style={styles.gateBody}>
          <MobileCommunityPennant
            name={community.name}
            accent={community.accent}
            avatarUrl={community.avatarUrl}
            size="xl"
          />
          <Text style={styles.gateTitle}>{community.name}</Text>
          <Text style={styles.gateSub}>
            {community.isBanned
              ? t("communities.gate.bannedDesc")
              : t("communities.gate.inviteOnlyDesc")}
          </Text>
          {!community.isBanned && (
            <Text style={styles.gateSub}>{t("communities.gate.inviteOnlyHint")}</Text>
          )}
          {community.friendsInCommunity.length > 0 && (
            <View style={styles.gateFriends}>
              <AvatarStack users={community.friendsInCommunity} size={22} max={3} borderColor={C.stage} />
              <Text style={styles.gateFriendsText}>
                {community.friendsInCommunity.length === 1
                  ? t("communities.gate.friendsIn_one", {
                      name: community.friendsInCommunity[0]!.displayName,
                    })
                  : t("communities.gate.friendsIn_other", {
                      name: community.friendsInCommunity[0]!.displayName,
                      count: community.friendsInCommunity.length - 1,
                    })}
              </Text>
            </View>
          )}

          <View style={styles.gateActions}>
            {community.hasPendingInvite && community.pendingInviteId ? (
              <Pressable
                style={[styles.gatePrimaryBtn, { backgroundColor: palette.accent }]}
                onPress={() => acceptInviteMutation.mutate(community.pendingInviteId!)}
              >
                <Check size={16} color={palette.onAccent} />
                <Text style={[styles.gatePrimaryText, { color: palette.onAccent }]}>
                  {t("communities.actions.acceptInvite")}
                </Text>
              </Pressable>
            ) : !community.isBanned ? (
              <>
                <TextInput
                  value={inviteTokenInput}
                  onChangeText={setInviteTokenInput}
                  placeholder={t("communities.gate.pastePrompt")}
                  placeholderTextColor="rgba(248,246,241,0.45)"
                  style={styles.gateInput}
                />
                <Pressable
                  style={[styles.gatePrimaryBtn, { backgroundColor: palette.accent }]}
                  onPress={() => {
                    if (!user) {
                      router.push("/(tabs)/profile");
                      return;
                    }
                    if (inviteTokenInput.trim()) redeemMutation.mutate(inviteTokenInput);
                  }}
                >
                  <Link2 size={16} color={palette.onAccent} />
                  <Text style={[styles.gatePrimaryText, { color: palette.onAccent }]}>
                    {user ? t("communities.gate.redeem") : t("common.signIn")}
                  </Text>
                </Pressable>
              </>
            ) : null}

            <Pressable style={styles.gateGhostBtn} onPress={() => router.back()}>
              <Text style={styles.gateGhostText}>{t("communities.actions.backToDirectory")}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const isMember = Boolean(community.myRole);
  const isArchived = Boolean(community.archivedAt);
  const nextEvent = community.upcomingEvents[0] ?? null;
  const posts = postsQuery.data?.posts ?? [];
  // Stretchy cover: the art lives behind the ScrollView and follows the scroll offset,
  // so pulling to refresh stretches the cover into the overscroll gap instead of
  // exposing a blank background. The refresh spinner draws on top of it.
  const coverH = heroHeight || HERO_FALLBACK_HEIGHT;
  const coverTransform = [
    {
      translateY: scrollY.interpolate({
        inputRange: [-coverH, 0, coverH],
        outputRange: [coverH / 2, 0, -coverH],
        extrapolateLeft: "extend",
        extrapolateRight: "clamp",
      }),
    },
    {
      scale: scrollY.interpolate({
        inputRange: [-coverH, 0],
        outputRange: [2, 1],
        extrapolateLeft: "extend",
        extrapolateRight: "clamp",
      }),
    },
  ];

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <View style={styles.scrollFrame}>
        <Animated.View
          pointerEvents="none"
          style={[styles.coverBackdrop, { height: coverH, transform: coverTransform }]}
        >
          <EventPosterArt
            coverUrl={community.coverUrl}
            coverPreset={community.coverPreset}
            height={coverH}
          />
          <View style={styles.heroScrim} />
        </Animated.View>
      <Animated.ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
        refreshControl={
          <RefreshControl
            refreshing={pullToRefresh.refreshing}
            onRefresh={() => void pullToRefresh.onRefresh()}
            tintColor={C.stageInk}
            colors={[C.fiesta]}
          />
        }
      >
        {/* Community Cover Header (matches mockup Phone A/B) */}
        <View
          style={styles.hero}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            if (h > 0 && h !== heroHeight) setHeroHeight(h);
          }}
        >

          <View style={styles.heroTopRow}>
            <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
              <ArrowLeft size={20} color={C.stageInk} />
            </Pressable>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {isMember && !isArchived && (
                <Pressable
                  onPress={() => muteMutation.mutate(!community.muted)}
                  style={styles.backBtn}
                  hitSlop={8}
                >
                  {community.muted ? (
                    <BellOff size={18} color={C.stageInk} />
                  ) : (
                    <Bell size={18} color={C.stageInk} />
                  )}
                </Pressable>
              )}
              {community.visibility !== "invite_only" && (
                <Pressable
                  onPress={() => {
                    void Share.share({ message: `${community.name} — https://festita.com/c/${community.slug}` });
                  }}
                  style={styles.backBtn}
                  hitSlop={8}
                >
                  <Share2 size={18} color={C.stageInk} />
                </Pressable>
              )}
              {user && !community.canAdmin ? (
                <Pressable
                  onPress={() => safety.openMenu({ type: "community", id: community.id }, null)}
                  style={styles.backBtn}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t("safety.moreActions")}
                >
                  <MoreHorizontal size={18} color={C.stageInk} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.heroBody}>
            <MobileCommunityPennant
              name={community.name}
              accent={community.accent}
              avatarUrl={community.avatarUrl}
              size="lg"
            />
            <Text style={styles.heroName}>{community.name}</Text>
            <View style={styles.heroMetaRow}>
              <View style={styles.heroMetaItem}>
                <Users size={13} color={C.stageMuted} />
                <Text style={styles.heroMetaText}>
                  <Text style={{ color: C.stageInk, fontWeight: "800" }}>{community.memberCount}</Text>{" "}
                  {t("communities.tabs.members").toLowerCase()}
                </Text>
              </View>
              {community.homeCity ? (
                <View style={styles.heroMetaItem}>
                  <MapPin size={13} color={C.stageMuted} />
                  <Text style={styles.heroMetaText}>{community.homeCity}</Text>
                </View>
              ) : null}
              {community.visibility !== "public" && (
                <View style={styles.heroMetaItem}>
                  <Lock size={13} color={C.stageMuted} />
                  <Text style={styles.heroMetaText}>
                    {t(`communities.visibility.${community.visibility}`)}
                  </Text>
                </View>
              )}
            </View>

            {/* Primary Action Bar */}
            {!isArchived && !community.isBanned && (
              <View style={styles.heroActions}>
                {isMember ? (
                  <Pressable
                    style={styles.joinedBtn}
                    onPress={() => {
                      if (community.myRole === "owner") return;
                      Alert.alert(t("communities.actions.leave"), t("communities.actions.leaveConfirm"), [
                        { text: t("common.cancel"), style: "cancel" },
                        { text: t("communities.actions.leave"), style: "destructive", onPress: () => leaveMutation.mutate() },
                      ]);
                    }}
                  >
                    <Check size={15} color={C.stageInk} />
                    <Text style={styles.joinedBtnText}>
                      {community.myRole === "owner"
                        ? t("communities.roles.owner")
                        : t("communities.actions.joined")}
                    </Text>
                  </Pressable>
                ) : community.hasPendingInvite && community.pendingInviteId ? (
                  <Pressable
                    style={[styles.joinBtn, { backgroundColor: palette.accent }]}
                    onPress={() => acceptInviteMutation.mutate(community.pendingInviteId!)}
                  >
                    <Check size={16} color={palette.onAccent} />
                    <Text style={[styles.joinBtnText, { color: palette.onAccent }]}>
                      {t("communities.actions.acceptInvite")}
                    </Text>
                  </Pressable>
                ) : community.myJoinRequestStatus === "pending" ? (
                  <View style={styles.joinedBtn}>
                    <Clock size={15} color={C.stageInk} />
                    <Text style={styles.joinedBtnText}>{t("communities.actions.requestPending")}</Text>
                  </View>
                ) : (
                  <Pressable
                    style={[styles.joinBtn, { backgroundColor: palette.accent }]}
                    onPress={() => {
                      if (!user) {
                        router.push("/(tabs)/profile");
                        return;
                      }
                      joinMutation.mutate();
                    }}
                  >
                    <Plus size={16} color={palette.onAccent} />
                    <Text style={[styles.joinBtnText, { color: palette.onAccent }]}>
                      {community.visibility === "approval"
                        ? t("communities.actions.requestJoin")
                        : t("communities.actions.join")}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </View>

        <View style={styles.sheet}>
        {/* 4 Tabs */}
        <View style={styles.tabBar}>
          {(["feed", "events", "members", "about"] as TabKey[])
            .filter((k) => !(k === "members" && !community.canReadFeed))
            .map((k) => {
              const active = tab === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => setTab(k)}
                  style={[
                    styles.tabItem,
                    active && { borderBottomColor: palette.accent },
                  ]}
                >
                  <Text style={[styles.tabText, active && { color: C.ink }]}>
                    {t(`communities.tabs.${k}`)}
                  </Text>
                </Pressable>
              );
            })}
        </View>

        {/* Tab Body */}
        <View style={styles.bodyPad}>
          {/* TAB 1: MURAL */}
          {tab === "feed" && (
            <>
              {nextEvent && (
                <Pressable
                  style={styles.nextEventBanner}
                  onPress={() => router.push({ pathname: "/event/[slug]", params: { slug: nextEvent.slug } })}
                >
                  <View style={styles.dateSeal}>
                    <Text style={styles.sealWeek}>
                      {formatDateSealParts(nextEvent.startsAt, locale).weekday}
                    </Text>
                    <Text style={styles.sealDay}>
                      {formatDateSealParts(nextEvent.startsAt, locale).day}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.nextEventTitle} numberOfLines={1}>
                      {nextEvent.title}
                    </Text>
                    <Text style={styles.nextEventMeta} numberOfLines={1}>
                      {formatTime24(nextEvent.startsAt, locale)}, {nextEvent.venueName}
                    </Text>
                  </View>
                  <View style={styles.rsvpChip}>
                    <Text style={styles.rsvpChipText}>{t("attendance.going")}</Text>
                  </View>
                </Pressable>
              )}

              {!community.canReadFeed ? (
                <View style={styles.lockedCard}>
                  <Lock size={22} color={C.graphite} />
                  <Text style={styles.lockedTitle}>{t("communities.feed.lockedBanner")}</Text>
                  <Text style={styles.lockedSub}>
                    {community.myJoinRequestStatus === "pending"
                      ? t("communities.feed.lockedPending")
                      : t("communities.feed.lockedRequest")}
                  </Text>
                </View>
              ) : (
                <>
                  {community.canCreatePost && (
                    !composerOpen ? (
                      <View style={styles.composerBar}>
                        <Pressable
                          style={{ flex: 1 }}
                          onPress={() => {
                            setPostType("thread");
                            setComposerOpen(true);
                          }}
                        >
                          <Text style={{ color: C.graphite, fontSize: 14 }}>
                            {t("communities.feed.composerPlaceholder")}
                          </Text>
                        </Pressable>
                        <Pressable
                          style={styles.composerChip}
                          onPress={() => {
                            setPostType("poll");
                            setComposerOpen(true);
                          }}
                        >
                          <BarChart3 size={14} color={C.ink} />
                          <Text style={styles.composerChipText}>{t("communities.feed.newPoll")}</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={styles.composerBox}>
                        <View style={styles.composerModes}>
                          {(["thread", "poll", ...(community.canAdmin ? ["announcement"] : [])] as CommunityPostType[]).map(
                            (m) => (
                              <Pressable
                                key={m}
                                onPress={() => setPostType(m)}
                                style={[styles.modeBtn, postType === m && styles.modeBtnActive]}
                              >
                                <Text style={[styles.modeText, postType === m && { color: C.stageInk }]}>
                                  {m === "thread"
                                    ? t("communities.feed.newThread")
                                    : m === "poll"
                                      ? t("communities.feed.newPoll")
                                      : t("communities.feed.newAnnouncement")}
                                </Text>
                              </Pressable>
                            ),
                          )}
                          <Pressable onPress={() => setComposerOpen(false)} style={{ marginLeft: "auto" }}>
                            <X size={18} color={C.graphite} />
                          </Pressable>
                        </View>
                        <TextInput
                          value={postTitle}
                          onChangeText={setPostTitle}
                          placeholder={
                            postType === "poll"
                              ? t("communities.feed.pollQuestionPlaceholder")
                              : t("communities.feed.titlePlaceholder")
                          }
                          placeholderTextColor={C.graphite}
                          style={[styles.input, { fontWeight: "700" }]}
                        />
                        <TextInput
                          value={postBody}
                          onChangeText={setPostBody}
                          multiline
                          placeholder={t("communities.feed.bodyPlaceholder")}
                          placeholderTextColor={C.graphite}
                          style={[styles.input, { minHeight: 70, textAlignVertical: "top" }]}
                        />
                        {postType === "poll" ? (
                          <View style={{ gap: 8 }}>
                            {pollOptions.map((opt, idx) => (
                              <TextInput
                                key={idx}
                                value={opt}
                                onChangeText={(val) => {
                                  const next = [...pollOptions];
                                  next[idx] = val;
                                  setPollOptions(next);
                                }}
                                placeholder={t("communities.feed.pollOptionPlaceholder", { index: idx + 1 })}
                                placeholderTextColor={C.graphite}
                                style={styles.input}
                              />
                            ))}
                            {pollOptions.length < 8 && (
                              <Pressable
                                onPress={() => setPollOptions([...pollOptions, ""])}
                                style={styles.composerChip}
                              >
                                <Plus size={13} color={C.ink} />
                                <Text style={styles.composerChipText}>{t("communities.feed.addOption")}</Text>
                              </Pressable>
                            )}
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                              <Pressable
                                onPress={() => setPollMultiple((v) => !v)}
                                style={[styles.composerChip, pollMultiple && { backgroundColor: palette.tint }]}
                              >
                                <Text style={styles.composerChipText}>{t("communities.feed.allowMultiple")}</Text>
                              </Pressable>
                              <Pressable
                                onPress={() => setPollHideResults((v) => !v)}
                                style={[styles.composerChip, pollHideResults && { backgroundColor: palette.tint }]}
                              >
                                <Text style={styles.composerChipText}>{t("communities.feed.hideResultsUntilVote")}</Text>
                              </Pressable>
                            </View>
                          </View>
                        ) : (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <Pressable onPress={() => void pickPostPhoto()} style={styles.composerChip}>
                              <ImagePlus size={14} color={C.ink} />
                              <Text style={styles.composerChipText}>
                                {t("communities.feed.addPhoto")} ({postImages.length}/4)
                              </Text>
                            </Pressable>
                          </View>
                        )}
                        <Pressable
                          disabled={
                            postTitle.trim().length < 2 ||
                            (postType === "poll" && pollOptions.filter((o) => o.trim()).length < 2) ||
                            createPostMutation.isPending
                          }
                          onPress={() => createPostMutation.mutate()}
                          style={[styles.publishBtn, { backgroundColor: palette.accent }]}
                        >
                          <Text style={[styles.publishBtnText, { color: palette.onAccent }]}>
                            {createPostMutation.isPending
                              ? t("communities.feed.publishing")
                              : t("communities.feed.publish")}
                          </Text>
                        </Pressable>
                      </View>
                    )
                  )}

                  {posts.length === 0 ? (
                    <View style={styles.lockedCard}>
                      <Text style={styles.lockedTitle}>{t("communities.feed.empty")}</Text>
                      <Text style={styles.lockedSub}>{t("communities.feed.emptySub")}</Text>
                    </View>
                  ) : (
                    posts.map((p) => (
                      <MobilePostItem
                        key={p.id}
                        slug={community.slug}
                        communityName={community.name}
                        communityAccent={community.accent}
                        post={p}
                        isMember={isMember}
                        isArchived={isArchived}
                        onChanged={refreshAll}
                        onSafetyMenu={safety.openMenu}
                      />
                    ))
                  )}
                </>
              )}
            </>
          )}

          {/* TAB 2: EVENTS */}
          {tab === "events" && (
            <View style={{ gap: 12 }}>
              {community.canManageEvents && (
                <Pressable
                  style={[styles.publishBtn, { backgroundColor: C.fiesta }]}
                  onPress={() =>
                    router.push({
                      pathname: "/(tabs)/create",
                      params: { communityId: community.id },
                    } as never)
                  }
                >
                  <CalendarPlus size={16} color="#FFF" />
                  <Text style={[styles.publishBtnText, { color: "#FFF" }]}>
                    {t("communities.actions.createEvent")}
                  </Text>
                </Pressable>
              )}

              {community.upcomingEvents.length === 0 ? (
                <Text style={styles.pollMeta}>{t("communities.noUpcomingEvents")}</Text>
              ) : (
                community.upcomingEvents.map((evt) => (
                  <Pressable
                    key={evt.id}
                    style={styles.nextEventBanner}
                    onPress={() => router.push({ pathname: "/event/[slug]", params: { slug: evt.slug } })}
                  >
                    <View style={styles.dateSeal}>
                      <Text style={styles.sealWeek}>{formatDateSealParts(evt.startsAt, locale).weekday}</Text>
                      <Text style={styles.sealDay}>{formatDateSealParts(evt.startsAt, locale).day}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.nextEventTitle} numberOfLines={1}>
                        {evt.title}
                      </Text>
                      <Text style={styles.nextEventMeta} numberOfLines={1}>
                        {formatShortDate(evt.startsAt, locale)}, {formatTime24(evt.startsAt, locale)} · {evt.venueName}
                      </Text>
                    </View>
                  </Pressable>
                ))
              )}

              {community.pastEvents.length > 0 && (
                <>
                  <Text style={[styles.sectionHeader, { marginTop: 8 }]}>
                    {t("communities.rail.past")}
                  </Text>
                  {community.pastEvents.map((evt) => (
                    <Pressable
                      key={evt.id}
                      style={[styles.nextEventBanner, { opacity: 0.7 }]}
                      onPress={() => router.push({ pathname: "/event/[slug]", params: { slug: evt.slug } })}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.nextEventTitle}>{evt.title}</Text>
                        <Text style={styles.nextEventMeta}>{formatShortDate(evt.startsAt, locale)}</Text>
                      </View>
                    </Pressable>
                  ))}
                </>
              )}
            </View>
          )}

          {/* TAB 3: MEMBERS */}
          {tab === "members" && (
            <View style={{ gap: 14 }}>
              {community.canModerate && (
                <View style={styles.cardBox}>
                  <Text style={styles.sectionHeader}>{t("communities.invites.title")}</Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TextInput
                      value={directHandle}
                      onChangeText={setDirectHandle}
                      placeholder={t("communities.invites.handlePlaceholder")}
                      placeholderTextColor={C.graphite}
                      autoCapitalize="none"
                      style={[styles.input, { flex: 1 }]}
                    />
                    <Pressable
                      style={[styles.smallBtn, { backgroundColor: palette.accent }]}
                      onPress={() => {
                        const clean = directHandle.trim().replace(/^@+/, "");
                        if (!clean) return;
                        void mobileApi
                          .sendCommunityDirectInvites(community.slug, { handles: [clean], userIds: [] })
                          .then(() => {
                            setDirectHandle("");
                            Alert.alert(t("communities.invites.sent"));
                          })
                          .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : ""));
                      }}
                    >
                      <Text style={{ color: palette.onAccent, fontSize: 12, fontWeight: "800" }}>
                        {t("communities.invites.sendInvite")}
                      </Text>
                    </Pressable>
                  </View>
                  <Pressable
                    style={styles.composerChip}
                    onPress={() => {
                      void mobileApi
                        .createCommunityInviteLink(community.slug)
                        .then(({ link }) =>
                          Share.share({
                            message: `https://festita.com/c/invite/${link.token}`,
                          }),
                        )
                        .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : ""));
                    }}
                  >
                    <Link2 size={14} color={C.ink} />
                    <Text style={styles.composerChipText}>{t("communities.invites.createLink")}</Text>
                  </Pressable>
                </View>
              )}

              {(membersQuery.data?.pendingRequests ?? []).length > 0 && (
                <View style={styles.cardBox}>
                  <Text style={styles.sectionHeader}>{t("communities.members.pendingRequests")}</Text>
                  {(membersQuery.data?.pendingRequests ?? []).map((req) => (
                    <View key={req.id} style={styles.memberRow}>
                      <UserAvatar name={req.user.displayName} avatarUrl={req.user.avatarUrl} size={32} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.authorName}>{req.user.displayName}</Text>
                        <Text style={styles.postTime}>@{req.user.handle}</Text>
                      </View>
                      <Pressable
                        style={[styles.smallBtn, { backgroundColor: C.verdigris }]}
                        onPress={() =>
                          void mobileApi
                            .respondCommunityJoinRequest(community.slug, req.id, "approve")
                            .then(refreshAll)
                        }
                      >
                        <Text style={{ color: "#FFF", fontSize: 11.5, fontWeight: "800" }}>
                          {t("communities.members.approve")}
                        </Text>
                      </Pressable>
                      <Pressable
                        style={[styles.smallBtn, { backgroundColor: C.surfaceMuted }]}
                        onPress={() =>
                          void mobileApi
                            .respondCommunityJoinRequest(community.slug, req.id, "decline")
                            .then(refreshAll)
                        }
                      >
                        <Text style={{ color: C.ink, fontSize: 11.5, fontWeight: "700" }}>
                          {t("communities.members.decline")}
                        </Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              {(membersQuery.data?.members ?? []).map((m) => {
                // Moderators get role actions; everyone signed in can report or block someone else.
                const canAct = Boolean(user) && m.user.id !== user?.id;
                return (
                  <Pressable
                    key={m.user.id}
                    disabled={!canAct}
                    onPress={() => openMemberActions(m)}
                    style={styles.memberRow}
                  >
                    <UserAvatar name={m.user.displayName} avatarUrl={m.user.avatarUrl} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.authorName}>{m.user.displayName}</Text>
                      <Text style={styles.postTime}>@{m.user.handle}</Text>
                    </View>
                    {m.role !== "member" && (
                      <View style={[styles.rolePill, { backgroundColor: palette.tint }]}>
                        <Text style={[styles.rolePillText, { color: palette.ink }]}>
                          {t(`communities.roles.${m.role}`)}
                        </Text>
                      </View>
                    )}
                    {canAct && (
                      <Text style={{ fontSize: 12, fontWeight: "700", color: C.graphite }}>···</Text>
                    )}
                  </Pressable>
                );
              })}

              {community.canModerate && (membersQuery.data?.bans ?? []).length > 0 && (
                <View style={styles.cardBox}>
                  <Text style={styles.sectionHeader}>{t("communities.members.bannedList")}</Text>
                  {(membersQuery.data?.bans ?? []).map((b) => (
                    <View key={b.user.id} style={styles.memberRow}>
                      <UserAvatar name={b.user.displayName} avatarUrl={b.user.avatarUrl} size={32} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.authorName}>{b.user.displayName}</Text>
                        <Text style={styles.postTime}>@{b.user.handle}</Text>
                      </View>
                      <Pressable
                        style={[styles.smallBtn, { backgroundColor: C.surfaceMuted }]}
                        onPress={() =>
                          void mobileApi
                            .unbanCommunityMember(community.slug, b.user.id)
                            .then(refreshAll)
                        }
                      >
                        <Text style={{ color: C.ink, fontSize: 11.5, fontWeight: "700" }}>
                          {t("communities.members.unban")}
                        </Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* TAB 4: ABOUT */}
          {tab === "about" && (
            <View style={{ gap: 14 }}>
              <View style={styles.cardBox}>
                <Text style={styles.sectionHeader}>{t("communities.rail.about")}</Text>
                <Text style={styles.postBody}>
                  {community.description || community.tagline || "—"}
                </Text>
                {community.rules ? (
                  <>
                    <Text style={[styles.sectionHeader, { marginTop: 10 }]}>
                      {t("communities.rail.rules")}
                    </Text>
                    <Text style={styles.postBody}>{community.rules}</Text>
                  </>
                ) : null}
              </View>

              {community.staff.length > 0 && (
                <View style={styles.cardBox}>
                  <Text style={styles.sectionHeader}>{t("communities.rail.organizers")}</Text>
                  {community.staff.map((s) => (
                    <View key={s.user.id} style={styles.memberRow}>
                      <UserAvatar name={s.user.displayName} avatarUrl={s.user.avatarUrl} size={30} />
                      <Text style={[styles.authorName, { flex: 1 }]}>{s.user.displayName}</Text>
                      <View style={[styles.rolePill, { backgroundColor: palette.tint }]}>
                        <Text style={[styles.rolePillText, { color: palette.ink }]}>
                          {t(`communities.roles.${s.role}`)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {community.canAdmin && !isArchived && (
                <View style={styles.cardBox}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={styles.sectionHeader}>{t("communities.settings.title")}</Text>
                    <Pressable
                      onPress={() => (editingSettings ? setEditingSettings(false) : openSettingsEditor())}
                      style={styles.composerChip}
                    >
                      <Text style={styles.composerChipText}>
                        {editingSettings ? t("common.cancel") : t("communities.actions.manage")}
                      </Text>
                    </Pressable>
                  </View>
                  {editingSettings && (
                    <View style={{ gap: 10 }}>
                      <TextInput
                        value={editName}
                        onChangeText={setEditName}
                        placeholder={t("communities.settings.namePlaceholder")}
                        placeholderTextColor={C.graphite}
                        style={styles.input}
                      />
                      <TextInput
                        value={editTagline}
                        onChangeText={setEditTagline}
                        placeholder={t("communities.settings.taglinePlaceholder")}
                        placeholderTextColor={C.graphite}
                        style={styles.input}
                      />
                      <TextInput
                        value={editDescription}
                        onChangeText={setEditDescription}
                        multiline
                        placeholder={t("communities.settings.descriptionPlaceholder")}
                        placeholderTextColor={C.graphite}
                        style={[styles.input, { minHeight: 72, textAlignVertical: "top" }]}
                      />
                      <TextInput
                        value={editRules}
                        onChangeText={setEditRules}
                        multiline
                        placeholder={t("communities.settings.rulesPlaceholder")}
                        placeholderTextColor={C.graphite}
                        style={[styles.input, { minHeight: 60, textAlignVertical: "top" }]}
                      />
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                        {COMMUNITY_VISIBILITIES.map((v) => (
                          <Pressable
                            key={v}
                            onPress={() => setEditVisibility(v)}
                            style={[styles.modeBtn, editVisibility === v && styles.modeBtnActive]}
                          >
                            <Text style={[styles.modeText, editVisibility === v && { color: C.stageInk }]}>
                              {t(`communities.visibility.${v}`)}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                        {COMMUNITY_POSTING_MODES.map((pm) => (
                          <Pressable
                            key={pm}
                            onPress={() => setEditPostingMode(pm)}
                            style={[styles.modeBtn, editPostingMode === pm && styles.modeBtnActive]}
                          >
                            <Text style={[styles.modeText, editPostingMode === pm && { color: C.stageInk }]}>
                              {t(`communities.postingMode.${pm}`)}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        {COMMUNITY_ACCENT_KEYS.map((key) => {
                          const p = getCommunityAccent(key);
                          return (
                            <Pressable
                              key={key}
                              onPress={() => setEditAccent(key)}
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: 14,
                                backgroundColor: p.accent,
                                borderWidth: editAccent === key ? 3 : 1,
                                borderColor: editAccent === key ? C.ink : "transparent",
                              }}
                            />
                          );
                        })}
                      </View>
                      <Pressable
                        disabled={savingSettings || editName.trim().length < 2}
                        onPress={() => void saveSettings()}
                        style={[styles.publishBtn, { backgroundColor: palette.accent }]}
                      >
                        <Text style={[styles.publishBtnText, { color: palette.onAccent }]}>
                          {savingSettings ? t("common.saving") : t("common.saveChanges")}
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              )}

              {community.canAdmin && !isArchived && (
                <View style={styles.cardBox}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Landmark size={16} color={C.ink} />
                    <Text style={styles.sectionHeader}>{t("communities.settings.payoutsTitle")}</Text>
                  </View>
                  <Text style={styles.postBody}>
                    {payoutQuery.data?.account?.chargesEnabled
                      ? t("communities.settings.payoutsActive")
                      : t("communities.settings.payoutsNeeded")}
                  </Text>
                  {community.myRole === "owner" && !payoutQuery.data?.account?.chargesEnabled ? (
                    <Pressable
                      style={[styles.publishBtn, { backgroundColor: C.stage }]}
                      onPress={() => {
                        const returnUrl = ExpoLinking.createURL(`/community/${community.slug}`);
                        void mobileApi
                          .startCommunityPayoutOnboarding(community.slug, returnUrl)
                          .then(({ account }) => {
                            if (account.onboardingUrl) void Linking.openURL(account.onboardingUrl);
                          })
                          .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : ""));
                      }}
                    >
                      <Text style={[styles.publishBtnText, { color: C.stageInk }]}>
                        {t("communities.settings.payoutsConnect")}
                      </Text>
                    </Pressable>
                  ) : community.myRole !== "owner" ? (
                    <Text style={styles.postTime}>{t("communities.settings.payoutsOwnerOnly")}</Text>
                  ) : null}
                </View>
              )}

              {community.myRole === "owner" && !isArchived && (
                <Pressable
                  style={styles.dangerBtn}
                  onPress={() => {
                    Alert.alert(
                      t("communities.settings.archiveTitle"),
                      t("communities.settings.archiveConfirm"),
                      [
                        { text: t("common.cancel"), style: "cancel" },
                        {
                          text: t("communities.settings.archiveAction"),
                          style: "destructive",
                          onPress: () => {
                            void mobileApi
                              .archiveCommunity(community.slug)
                              .then(refreshAll)
                              .catch((err) => Alert.alert(t("common.tryAgain"), err instanceof Error ? err.message : ""));
                          },
                        },
                      ],
                    );
                  }}
                >
                  <Archive size={15} color={C.crimson} />
                  <Text style={styles.dangerBtnText}>{t("communities.settings.archiveAction")}</Text>
                </Pressable>
              )}

              {isMember && community.myRole !== "owner" && !isArchived && (
                <Pressable
                  style={styles.dangerBtn}
                  onPress={() => {
                    Alert.alert(t("communities.actions.leave"), t("communities.actions.leaveConfirm"), [
                      { text: t("common.cancel"), style: "cancel" },
                      { text: t("communities.actions.leave"), style: "destructive", onPress: () => leaveMutation.mutate() },
                    ]);
                  }}
                >
                  <LogOut size={15} color={C.crimson} />
                  <Text style={styles.dangerBtnText}>{t("communities.actions.leave")}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        </View>
      </Animated.ScrollView>
      </View>
    </SafeAreaView>
  );
}

const HERO_FALLBACK_HEIGHT = 320;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.stage },
  loadingRoot: { flex: 1, backgroundColor: C.stage, alignItems: "center", justifyContent: "center", gap: 14 },
  gateRoot: { flex: 1, backgroundColor: C.stage },
  gateTop: { paddingHorizontal: 16, paddingVertical: 8 },
  gateBody: { flex: 1, alignItems: "center", paddingHorizontal: 28, paddingTop: 12 },
  gateTitle: { color: C.stageInk, fontSize: 28, fontWeight: "900", textAlign: "center", marginTop: 22, letterSpacing: -0.6 },
  gateSub: { color: C.stageMuted, fontSize: 14.5, textAlign: "center", marginTop: 8, lineHeight: 20 },
  gateFriends: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 18 },
  gateFriendsText: { color: C.stageMuted, fontSize: 12.5, fontWeight: "600" },
  gateActions: { marginTop: "auto", width: "100%", gap: 10, paddingBottom: 16 },
  gateInput: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(248,246,241,0.22)",
    backgroundColor: "rgba(248,246,241,0.08)",
    color: C.stageInk,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  gatePrimaryBtn: {
    height: 48,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  gatePrimaryText: { fontSize: 15, fontWeight: "800" },
  gateGhostBtn: {
    height: 46,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(248,246,241,0.28)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  gateGhostText: { color: C.stageInk, fontSize: 14, fontWeight: "700" },
  scrollFrame: { flex: 1, backgroundColor: C.canvas, overflow: "hidden" },
  coverBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: C.stage,
    overflow: "hidden",
  },
  scroll: { flex: 1, backgroundColor: "transparent" },
  scrollContent: { flexGrow: 1 },
  sheet: { flexGrow: 1, backgroundColor: C.canvas },
  hero: { paddingBottom: 18 },
  heroScrim: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(11,31,30,0.6)" },
  heroTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(11,31,30,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroBody: { paddingHorizontal: 18, paddingTop: 6 },
  heroName: { color: C.stageInk, fontSize: 30, fontWeight: "900", letterSpacing: -0.7, marginTop: 10 },
  heroMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 6 },
  heroMetaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  heroMetaText: { color: C.stageMuted, fontSize: 13, fontWeight: "600" },
  heroActions: { flexDirection: "row", gap: 8, marginTop: 16 },
  joinBtn: {
    flex: 1,
    height: 42,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  joinBtnText: { fontSize: 14.5, fontWeight: "800" },
  joinedBtn: {
    flex: 1,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(248,246,241,0.28)",
    backgroundColor: "rgba(248,246,241,0.1)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  joinedBtnText: { color: C.stageInk, fontSize: 14, fontWeight: "700" },
  tabBar: {
    flexDirection: "row",
    paddingHorizontal: 18,
    gap: 20,
    borderBottomWidth: 1,
    borderBottomColor: C.hairline,
    backgroundColor: C.canvas,
  },
  tabItem: { paddingVertical: 13, borderBottomWidth: 3, borderBottomColor: "transparent" },
  tabText: { fontSize: 14, fontWeight: "800", color: C.graphite },
  bodyPad: { padding: 16, paddingBottom: 40 },
  nextEventBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    marginBottom: 14,
  },
  dateSeal: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: C.marigold,
    alignItems: "center",
    justifyContent: "center",
  },
  sealWeek: { fontSize: 9.5, fontWeight: "800", color: C.ink, textTransform: "uppercase" },
  sealDay: { fontSize: 17, fontWeight: "900", color: C.ink, lineHeight: 19 },
  nextEventTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
  nextEventMeta: { fontSize: 12, color: C.graphite, marginTop: 2 },
  rsvpChip: { backgroundColor: C.fiesta, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999 },
  rsvpChipText: { color: "#FFF", fontSize: 12.5, fontWeight: "800" },
  lockedCard: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: C.hairline,
    borderRadius: 16,
    padding: 22,
    alignItems: "center",
    gap: 6,
  },
  lockedTitle: { fontSize: 15, fontWeight: "800", color: C.ink, textAlign: "center" },
  lockedSub: { fontSize: 13, color: C.graphite, textAlign: "center" },
  composerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  composerChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    alignSelf: "flex-start",
  },
  composerChipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  composerBox: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: 16,
    padding: 14,
    gap: 10,
    marginBottom: 14,
  },
  composerModes: { flexDirection: "row", alignItems: "center", gap: 6 },
  modeBtn: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: C.surfaceMuted },
  modeBtnActive: { backgroundColor: C.stage },
  modeText: { fontSize: 12, fontWeight: "700", color: C.graphite },
  input: {
    backgroundColor: C.canvas,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: C.ink,
  },
  publishBtn: {
    height: 42,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  publishBtnText: { fontSize: 14, fontWeight: "800" },
  postCard: {
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: C.hairline,
  },
  noticeBox: { borderRadius: 16, padding: 16, borderBottomWidth: 0, marginBottom: 6 },
  postTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  noticeFlag: { flexDirection: "row", alignItems: "center", gap: 6 },
  noticeFlagText: { fontSize: 12.5, fontWeight: "800" },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 7, flexWrap: "wrap", flex: 1 },
  postNewDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.fiesta },
  authorName: { fontSize: 13.5, fontWeight: "700", color: C.ink },
  rolePill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  rolePillText: { fontSize: 10.5, fontWeight: "800" },
  postTime: { fontSize: 12, color: C.graphite },
  postTitle: { fontSize: 16.5, fontWeight: "800", color: C.ink, marginTop: 8, lineHeight: 22 },
  postBody: { fontSize: 14, color: "#2C3D3B", lineHeight: 20, marginTop: 4 },
  thumbRow: { gap: 8, marginTop: 10 },
  thumbImg: { width: 132, height: 96, borderRadius: 10, backgroundColor: C.surfaceMuted },
  pollWrap: { gap: 7, marginTop: 10 },
  pollOpt: {
    height: 42,
    borderRadius: 10,
    backgroundColor: C.surfaceMuted,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  pollBar: { position: "absolute", left: 0, top: 0, bottom: 0 },
  pollOptLabelWrap: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 },
  pollOptLabel: { fontSize: 13.5, fontWeight: "600", color: C.ink },
  pollPct: { fontSize: 13.5, fontWeight: "800", color: C.ink },
  pollMeta: { fontSize: 12, color: C.graphite, marginTop: 2 },
  postFoot: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 7, marginTop: 12 },
  reactPill: {
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  reactText: { fontSize: 12.5, fontWeight: "700", color: C.ink },
  reactAddBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  repliesBtn: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 5 },
  repliesText: { fontSize: 12.5, fontWeight: "700", color: C.graphite },
  reactionTray: {
    flexDirection: "row",
    gap: 6,
    marginTop: 8,
    backgroundColor: C.surface,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: C.hairline,
    alignSelf: "flex-start",
  },
  trayEmoji: { padding: 3 },
  repliesWrap: {
    marginTop: 12,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: C.hairline,
    gap: 10,
  },
  replyItem: { gap: 3 },
  replyBody: { fontSize: 13.5, color: C.ink, lineHeight: 19 },
  replyImg: { width: 160, height: 110, borderRadius: 10, marginTop: 4 },
  replyComposer: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  replyImgBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  replyInput: {
    flex: 1,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    fontSize: 13.5,
    color: C.ink,
  },
  replySendBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  cardBox: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
    gap: 10,
  },
  sectionHeader: { fontSize: 13, fontWeight: "800", color: C.graphite, textTransform: "uppercase" },
  memberRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  smallBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999 },
  dangerBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: C.crimson,
    borderRadius: 999,
    paddingVertical: 11,
  },
  dangerBtnText: { color: C.crimson, fontSize: 13.5, fontWeight: "800" },
});
