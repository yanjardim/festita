import { z } from "zod";
import {
  CHAT_REACTIONS,
  EVENT_CATEGORIES,
  type ChatReaction,
  type ChatReactionDto,
  type EventCardDto,
  type EventCategory,
  type EventVisibility,
  type UserSummary,
} from "./schemas";
import { CATEGORY_CORE_LABELS, normalizeSearchText, tokenizeSearchQuery } from "./search";

// --- Constants ---------------------------------------------------------------

export const COMMUNITY_ROLES = ["owner", "admin", "moderator", "member"] as const;
export type CommunityRole = (typeof COMMUNITY_ROLES)[number];

export const COMMUNITY_VISIBILITIES = ["public", "approval", "invite_only"] as const;
export type CommunityVisibility = (typeof COMMUNITY_VISIBILITIES)[number];

export const COMMUNITY_POSTING_MODES = ["all_members", "staff_only"] as const;
export type CommunityPostingMode = (typeof COMMUNITY_POSTING_MODES)[number];

export const COMMUNITY_POST_TYPES = ["thread", "poll", "announcement"] as const;
export type CommunityPostType = (typeof COMMUNITY_POST_TYPES)[number];

export const COMMUNITY_ACCENT_KEYS = [
  "hibisco",
  "urucum",
  "maracuja",
  "jade",
  "mar",
  "anil",
  "acai",
  "ipe",
] as const;
export type CommunityAccentKey = (typeof COMMUNITY_ACCENT_KEYS)[number];

export const COMMUNITY_MAX_OWNED = 10;
export const COMMUNITY_MAX_POST_IMAGES = 4;
export const COMMUNITY_MAX_LINKS = 6;

export const RESERVED_COMMUNITY_SLUGS = new Set([
  "new",
  "create",
  "criar",
  "edit",
  "editar",
  "settings",
  "configuracoes",
  "invite",
  "convite",
  "admin",
  "api",
  "discover",
  "comunidades",
  "communities",
]);

export const COMMUNITY_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;

export const NOTIFICATION_TYPES = [
  "community_event_created",
  "community_event_cancelled",
  "community_announcement",
  "community_post_reply",
  "community_mention",
  "community_join_approved",
  "community_join_declined",
  "community_join_request",
  "community_invite",
  "community_report",
  "event_cancelled",
  "platform_report",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

// --- Validation Schemas ------------------------------------------------------

const mediaPathOrUrlSchema = z
  .string()
  .trim()
  .max(600)
  .refine(
    (v) => v.startsWith("/") || v.startsWith("http://") || v.startsWith("https://"),
    "Must be a valid URL or uploaded path",
  );

export const communityLinkSchema = z.object({
  label: z.string().trim().min(1).max(48),
  url: z
    .string()
    .trim()
    .url("Enter a valid link URL")
    .max(400)
    .refine((v) => v.startsWith("https://") || v.startsWith("http://"), "Link must start with http:// or https://"),
});
export type CommunityLinkDto = z.infer<typeof communityLinkSchema>;

export const communitySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(COMMUNITY_SLUG_REGEX, "Slug must be 3–48 lowercase letters, numbers, or hyphens")
  .refine((slug) => !RESERVED_COMMUNITY_SLUGS.has(slug), "This community address is reserved");

export const createCommunitySchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  slug: communitySlugSchema,
  tagline: z.string().trim().max(140).default(""),
  description: z.string().trim().max(2500).default(""),
  rules: z.string().trim().max(2500).default(""),
  links: z.array(communityLinkSchema).max(COMMUNITY_MAX_LINKS).default([]),
  category: z.enum(EVENT_CATEGORIES).default("community"),
  homeCity: z.string().trim().min(2, "Add a home city").max(100),
  homeLatitude: z.number().min(-90).max(90).nullable().optional(),
  homeLongitude: z.number().min(-180).max(180).nullable().optional(),
  visibility: z.enum(COMMUNITY_VISIBILITIES).default("public"),
  postingMode: z.enum(COMMUNITY_POSTING_MODES).default("all_members"),
  accent: z.enum(COMMUNITY_ACCENT_KEYS).default("hibisco"),
  coverUrl: mediaPathOrUrlSchema.nullable().optional(),
  coverPreset: z.string().trim().max(60).default("sunset-poster"),
  avatarUrl: mediaPathOrUrlSchema.nullable().optional(),
});
export type CreateCommunityInput = z.infer<typeof createCommunitySchema>;
export type CreateCommunityRequest = z.input<typeof createCommunitySchema>;

export const updateCommunitySchema = createCommunitySchema.partial();
export type UpdateCommunityInput = z.infer<typeof updateCommunitySchema>;

export const communityDirectoryQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(EVENT_CATEGORIES).optional(),
  city: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});
export type CommunityDirectoryQuery = z.infer<typeof communityDirectoryQuerySchema>;

export const createCommunityPostSchema = z
  .object({
    type: z.enum(COMMUNITY_POST_TYPES).default("thread"),
    title: z.string().trim().min(2, "Add a title").max(160),
    body: z.string().trim().max(4000).default(""),
    images: z.array(mediaPathOrUrlSchema).max(COMMUNITY_MAX_POST_IMAGES).default([]),
    poll: z
      .object({
        options: z.array(z.string().trim().min(1).max(120)).min(2, "Add at least 2 options").max(8),
        allowMultiple: z.boolean().default(false),
        closesAt: z.string().datetime({ offset: true }).nullable().optional(),
        hideResultsUntilVote: z.boolean().default(false),
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.type === "poll" && !v.poll) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["poll"],
        message: "Poll options are required",
      });
    }
    if (v.type !== "poll" && v.poll) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["poll"],
        message: "Only poll posts can include poll options",
      });
    }
  });
export type CreateCommunityPostInput = z.infer<typeof createCommunityPostSchema>;
export type CreateCommunityPostRequest = z.input<typeof createCommunityPostSchema>;

export const updateCommunityPostModerationSchema = z.object({
  pinned: z.boolean().optional(),
  locked: z.boolean().optional(),
});
export type UpdateCommunityPostModerationInput = z.infer<typeof updateCommunityPostModerationSchema>;

export const createCommunityReplySchema = z.object({
  body: z.string().trim().min(1, "Write a reply").max(2000),
  imageUrl: mediaPathOrUrlSchema.nullable().optional(),
});
export type CreateCommunityReplyInput = z.infer<typeof createCommunityReplySchema>;

export const toggleCommunityReactionSchema = z.object({
  emoji: z.enum(CHAT_REACTIONS),
});

export const voteCommunityPollSchema = z.object({
  optionId: z.string().min(1),
});

export const createCommunityInviteLinkSchema = z.object({
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  maxUses: z.number().int().min(1).max(10_000).nullable().optional(),
});
export type CreateCommunityInviteLinkInput = z.infer<typeof createCommunityInviteLinkSchema>;

export const sendCommunityDirectInviteSchema = z.object({
  userIds: z.array(z.string().min(1)).max(30).default([]),
  handles: z.array(z.string().trim().toLowerCase().min(2).max(32)).max(30).default([]),
});
export type SendCommunityDirectInviteInput = z.infer<typeof sendCommunityDirectInviteSchema>;

export const respondCommunityInviteSchema = z.object({
  action: z.enum(["accept", "decline"]),
});

export const respondJoinRequestSchema = z.object({
  action: z.enum(["approve", "decline"]),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(["admin", "moderator", "member"]),
});

export const banCommunityMemberSchema = z.object({
  reason: z.string().trim().max(300).nullable().optional(),
});

export const transferOwnershipSchema = z.object({
  targetUserId: z.string().min(1),
});

export const updateCommunityMembershipPrefsSchema = z.object({
  muted: z.boolean(),
});

export const reportCommunityPostSchema = z.object({
  reason: z.string().trim().min(3, "Describe the reason").max(500),
  replyId: z.string().min(1).optional(),
});
export type ReportCommunityPostInput = z.infer<typeof reportCommunityPostSchema>;

export const resolveCommunityReportSchema = z.object({
  status: z.enum(["resolved", "dismissed"]),
});

// --- DTOs --------------------------------------------------------------------

/** Compact community identity embedded on event cards, event detail pages, and notifications. */
export interface CommunityBadgeDto {
  id: string;
  slug: string;
  name: string;
  accent: CommunityAccentKey;
  avatarUrl: string | null;
  visibility: CommunityVisibility;
}

export interface CommunityNextEventDto {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  venueName: string;
  neighborhood: string;
}

export interface CommunityCardDto {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  category: EventCategory;
  homeCity: string;
  visibility: CommunityVisibility;
  accent: CommunityAccentKey;
  coverUrl: string | null;
  coverPreset: string;
  avatarUrl: string | null;
  memberCount: number;
  upcomingEventCount: number;
  nextEvent: CommunityNextEventDto | null;
  myRole: CommunityRole | null;
  hasUnread: boolean;
  muted: boolean;
  archivedAt: string | null;
}

export interface CommunityStaffDto {
  user: UserSummary;
  role: CommunityRole;
}

export interface CommunityDetailDto extends CommunityCardDto {
  description: string;
  rules: string;
  links: CommunityLinkDto[];
  homeLatitude: number | null;
  homeLongitude: number | null;
  postingMode: CommunityPostingMode;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  /** True when the viewer can read the feed (public, or active member). */
  canReadFeed: boolean;
  /** True when the viewer can publish a new thread or poll right now. */
  canCreatePost: boolean;
  /** True when the viewer is an owner or admin and can create/manage community events. */
  canManageEvents: boolean;
  /** True when the viewer is owner, admin, or moderator. */
  canModerate: boolean;
  /** True when the viewer is owner or admin. */
  canAdmin: boolean;
  /** Non-null when the viewer has a pending join request. */
  myJoinRequestStatus: "pending" | "declined" | null;
  /** True when the viewer is banned from this community. */
  isBanned: boolean;
  /** True when the viewer holds a pending direct invite to this community. */
  hasPendingInvite: boolean;
  pendingInviteId: string | null;
  /** Pending counts visible to staff. */
  pendingRequestCount: number;
  openReportCount: number;
  /** Friends of the viewer who are members (shown on invite-only gate and header). */
  friendsInCommunity: UserSummary[];
  /** Owner, admins, and moderators shown in the About / rail card. */
  staff: CommunityStaffDto[];
  /** Upcoming visible events for the rail and Events tab. */
  upcomingEvents: EventCardDto[];
  /** Recent past events for the Events tab. */
  pastEvents: EventCardDto[];
  /** True when this response is the closed invite-only gate (details withheld). */
  inviteOnlyGate: boolean;
  /** Set when accessed via an old renamed slug so clients can redirect to `slug`. */
  redirectedFromSlug?: string | null;
}

export interface CommunityPollOptionDto {
  id: string;
  label: string;
  voteCount: number;
  votedByMe: boolean;
}

export interface CommunityPollDto {
  allowMultiple: boolean;
  closesAt: string | null;
  closed: boolean;
  hideResultsUntilVote: boolean;
  resultsHidden: boolean;
  totalVotes: number;
  totalVoters: number;
  options: CommunityPollOptionDto[];
}

export interface CommunityReplyDto {
  id: string;
  postId: string;
  author: UserSummary;
  authorRole: CommunityRole | null;
  body: string;
  imageUrl: string | null;
  createdAt: string;
  canDelete: boolean;
}

export interface CommunityPostDto {
  id: string;
  communityId: string;
  type: CommunityPostType;
  title: string;
  body: string;
  images: string[];
  pinned: boolean;
  locked: boolean;
  author: UserSummary;
  authorRole: CommunityRole | null;
  poll: CommunityPollDto | null;
  reactions: ChatReactionDto[];
  replyCount: number;
  lastReplyAt: string | null;
  replyPreviewAuthors: UserSummary[];
  lastActivityAt: string;
  createdAt: string;
  isUnread: boolean;
  canDelete: boolean;
  canModerate: boolean;
}

export interface CommunityMemberDto {
  user: UserSummary;
  role: CommunityRole;
  joinedAt: string;
}

export interface CommunityJoinRequestDto {
  id: string;
  user: UserSummary;
  status: "pending" | "approved" | "declined";
  createdAt: string;
}

export interface CommunityBanDto {
  user: UserSummary;
  reason: string | null;
  bannedBy: UserSummary | null;
  createdAt: string;
}

export interface CommunityInviteLinkDto {
  id: string;
  token: string;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  revokedAt: string | null;
  createdBy: UserSummary | null;
  createdAt: string;
}

export interface CommunityDirectInviteDto {
  id: string;
  community: CommunityBadgeDto;
  inviter: UserSummary;
  invitee: UserSummary;
  status: "pending" | "accepted" | "declined" | "revoked";
  createdAt: string;
}

export interface CommunityReportDto {
  id: string;
  postId: string | null;
  postTitle: string | null;
  replyId: string | null;
  replyExcerpt: string | null;
  reporter: UserSummary;
  reason: string;
  status: "open" | "resolved" | "dismissed";
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  actor: UserSummary | null;
  community: CommunityBadgeDto | null;
  linkPath: string;
  readAt: string | null;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}

export interface CommunityRealtimePacket {
  type:
    | "post_created"
    | "post_updated"
    | "post_deleted"
    | "reply_created"
    | "reply_deleted"
    | "poll_voted"
    | "reaction_updated"
    | "member_updated"
    | "event_created"
    | "community_updated";
  slug: string;
  timestamp: string;
}

// --- Pure Helpers ------------------------------------------------------------

export function canManageCommunityEvents(role: CommunityRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export function canAdminCommunity(role: CommunityRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export function canModerateCommunity(role: CommunityRole | null | undefined): boolean {
  return role === "owner" || role === "admin" || role === "moderator";
}

export function canPostInCommunity(
  role: CommunityRole | null | undefined,
  postingMode: CommunityPostingMode,
): boolean {
  if (!role) return false;
  if (postingMode === "staff_only") return canModerateCommunity(role);
  return true;
}

export function defaultEventVisibilityForCommunity(visibility: CommunityVisibility): EventVisibility {
  return visibility === "invite_only" ? "members_only" : "public";
}

/**
 * Generates a crisp 2-character monogram for a community pennant ("Corre Minhocão" -> "CM",
 * "Roda de Samba do Bixiga" -> "RS").
 */
export function getCommunityMonogram(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  const stopWords = new Set(["de", "da", "do", "das", "dos", "e", "the", "of", "and"]);
  const words = cleaned
    .split(/[^a-zA-Z0-9]+/)
    .filter((w) => w.length > 0);
  const meaningful = words.filter((w) => !stopWords.has(w.toLowerCase()));
  const pool = meaningful.length >= 2 ? meaningful : words;
  if (pool.length === 0) return "FT";
  if (pool.length === 1) return pool[0]!.slice(0, 2).toUpperCase();
  return `${pool[0]![0] ?? ""}${pool[1]![0] ?? ""}`.toUpperCase();
}

export interface CommunitySearchFields {
  name: string;
  slug: string;
  tagline?: string;
  description?: string;
  category: EventCategory;
  homeCity: string;
}

export function buildCommunitySearchText(fields: CommunitySearchFields): string {
  const categoryTerms = CATEGORY_CORE_LABELS[fields.category] ?? [];
  return normalizeSearchText(
    [
      fields.name,
      fields.slug.replace(/-/g, " "),
      fields.tagline ?? "",
      fields.homeCity,
      fields.category.replace(/_/g, " "),
      ...categoryTerms,
      fields.description ?? "",
    ].join(" "),
  );
}

export function scoreCommunitySearchMatch(query: string, candidate: CommunitySearchFields): number {
  const normalizedQuery = normalizeSearchText(query);
  const tokens = tokenizeSearchQuery(query);
  if (!normalizedQuery || tokens.length === 0) return 0;

  const name = normalizeSearchText(candidate.name);
  const city = normalizeSearchText(candidate.homeCity);
  const tagline = normalizeSearchText(candidate.tagline ?? "");
  const description = normalizeSearchText(candidate.description ?? "");
  const categoryCorpus = normalizeSearchText(
    `${candidate.category.replace(/_/g, " ")} ${(CATEGORY_CORE_LABELS[candidate.category] ?? []).join(" ")}`,
  );
  const combined = `${name} ${city} ${tagline} ${categoryCorpus} ${description}`;

  for (const tok of tokens) {
    if (!combined.includes(tok)) return 0;
  }

  let score = 0;
  if (name === normalizedQuery) score += 140;
  else if (name.startsWith(normalizedQuery)) score += 100;
  else if (name.includes(normalizedQuery)) score += 70;

  if (city.includes(normalizedQuery)) score += 40;
  if (tagline.includes(normalizedQuery)) score += 30;

  const nameWords = name.split(" ");
  for (const tok of tokens) {
    if (nameWords.some((w) => w.startsWith(tok))) score += 32;
    else if (name.includes(tok)) score += 20;
    else if (city.includes(tok)) score += 18;
    else if (tagline.includes(tok)) score += 14;
    else if (categoryCorpus.includes(tok)) score += 12;
    else if (description.includes(tok)) score += 6;
  }
  return score;
}

const MENTION_RE = /(?:^|[^a-zA-Z0-9._%+-])@([a-z0-9_]{3,24})\b/gi;

/** Extracts unique lowercase `@handle` mentions from plain text, ignoring email addresses. */
export function extractMentions(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  let match: RegExpExecArray | null;
  MENTION_RE.lastIndex = 0;
  while ((match = MENTION_RE.exec(text)) !== null) {
    const handle = match[1]!.toLowerCase();
    if (!seen.has(handle)) {
      seen.add(handle);
      out.push(handle);
    }
  }
  return out;
}

export type RichTextToken =
  | { kind: "text"; value: string }
  | { kind: "link"; value: string; href: string }
  | { kind: "mention"; value: string; handle: string };

const RICH_TOKEN_RE = /(https?:\/\/[^\s<>()]+)|(^|[^a-zA-Z0-9._%+-])(@[a-z0-9_]{3,24})\b/gi;

/**
 * Splits plain text into safe tokens for rendering clickable URLs and `@handle` mentions
 * on both web and React Native without raw HTML parsing.
 */
export function parseRichTextTokens(text: string): RichTextToken[] {
  if (!text) return [];
  const tokens: RichTextToken[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  RICH_TOKEN_RE.lastIndex = 0;

  const pushText = (value: string) => {
    if (!value) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === "text") {
      prev.value += value;
    } else {
      tokens.push({ kind: "text", value });
    }
  };

  while ((match = RICH_TOKEN_RE.exec(text)) !== null) {
    const fullStart = match.index;
    if (match[1]) {
      // URL match; strip common trailing sentence punctuation
      let url = match[1];
      let trailing = "";
      while (/[.,;:!?)}\]]$/.test(url)) {
        trailing = url.slice(-1) + trailing;
        url = url.slice(0, -1);
      }
      if (fullStart > lastIndex) {
        pushText(text.slice(lastIndex, fullStart));
      }
      tokens.push({ kind: "link", value: url, href: url });
      if (trailing) {
        pushText(trailing);
      }
      lastIndex = fullStart + match[0].length;
    } else if (match[3]) {
      const prefix = match[2] ?? "";
      const mention = match[3];
      const mentionStart = fullStart + prefix.length;
      if (mentionStart > lastIndex) {
        pushText(text.slice(lastIndex, mentionStart));
      }
      tokens.push({ kind: "mention", value: mention, handle: mention.slice(1).toLowerCase() });
      lastIndex = mentionStart + mention.length;
    }
  }

  if (lastIndex < text.length) {
    pushText(text.slice(lastIndex));
  }
  return tokens;
}

export type { ChatReaction };
