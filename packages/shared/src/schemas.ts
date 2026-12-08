import { z } from "zod";
import type { GeoBounds } from "./geo";
import { createEventTicketingSchema, type EventTicketingDto, type EventTicketingSummaryDto } from "./payments";
import type { CommunityBadgeDto, CommunityRole } from "./community";

export const EVENT_CATEGORIES = [
  "music",
  "food_drink",
  "outdoors",
  "sports",
  "culture",
  "house_party",
  "tech",
  "community",
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  music: "Music",
  food_drink: "Food & drink",
  outdoors: "Outdoors",
  sports: "Sports",
  culture: "Culture",
  house_party: "House party",
  tech: "Tech",
  community: "Community",
};

export const EVENT_VISIBILITIES = ["public", "friends", "members_only", "invite_only"] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

export const EVENT_STATUSES = ["published", "cancelled"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const RSVP_STATUSES = ["going", "maybe", "cant_go", "waitlisted"] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export const TIME_FILTERS = [
  "all",
  "tonight",
  "tomorrow",
  "weekend",
  "week",
  "month",
] as const;
export type TimeFilter = (typeof TIME_FILTERS)[number];

export const DISCOVERY_SORTS = ["recommended", "soonest", "nearby", "popular"] as const;
export type DiscoverySort = (typeof DISCOVERY_SORTS)[number];

export const DISCOVERY_SURFACES = [
  "discover",
  "landing",
  "map",
  "calendar",
  "event_detail",
  "friends",
] as const;
export type DiscoverySurface = (typeof DISCOVERY_SURFACES)[number];

export const SIGNAL_PLATFORMS = ["web", "ios", "android"] as const;
export type SignalPlatform = (typeof SIGNAL_PLATFORMS)[number];

export const SIGNAL_TYPES = [
  "impression",
  "click",
  "view",
  "rsvp_going",
  "rsvp_maybe",
  "rsvp_cant_go",
  "save",
  "share",
  "dismiss",
  "category_filter",
  "search",
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export const PREFERRED_TIME_SLOTS = [
  "weekday_day",
  "weekday_evening",
  "weekend_day",
  "weekend_night",
] as const;
export type PreferredTimeSlot = (typeof PREFERRED_TIME_SLOTS)[number];

export const MATCH_REASON_CODES = [
  "promoted",
  "friends_going",
  "matches_interest",
  "in_your_neighborhood",
  "near_you",
  "happening_soon",
  "trending",
  "hosted_by_friend",
] as const;
export type MatchReasonCode = (typeof MATCH_REASON_CODES)[number];

export const CAMPAIGN_TIERS = [
  "boost_local",
  "city_spotlight",
  "featured_takeover",
] as const;
export type CampaignTier = (typeof CAMPAIGN_TIERS)[number];

export const CAMPAIGN_STATUSES = [
  "draft",
  "pending_payment",
  "active",
  "paused",
  "completed",
  "cancelled",
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_PLACEMENTS = ["discover", "landing", "map", "calendar"] as const;
export type CampaignPlacement = (typeof CAMPAIGN_PLACEMENTS)[number];

export const CAMPAIGN_BILLING_MODELS = ["flat_package", "cpm", "cpc"] as const;
export type CampaignBillingModel = (typeof CAMPAIGN_BILLING_MODELS)[number];

export const CAMPAIGN_PAYMENT_STATUSES = [
  "unpaid",
  "demo_credited",
  "pending",
  "paid",
  "refunded",
  "failed",
] as const;
export type CampaignPaymentStatus = (typeof CAMPAIGN_PAYMENT_STATUSES)[number];

export interface CampaignTierConfigDto {
  id: CampaignTier;
  priceCents: number;
  currency: string;
  priorityWeight: number;
  defaultDurationDays: number;
  defaultDailyCap: number;
  defaultMaxImpressions: number;
  defaultPlacements: CampaignPlacement[];
}

export const CAMPAIGN_TIER_CONFIGS: Record<CampaignTier, CampaignTierConfigDto> = {
  boost_local: {
    id: "boost_local",
    priceCents: 4900,
    currency: "BRL",
    priorityWeight: 1.25,
    defaultDurationDays: 3,
    defaultDailyCap: 400,
    defaultMaxImpressions: 1200,
    defaultPlacements: ["discover", "map", "calendar"],
  },
  city_spotlight: {
    id: "city_spotlight",
    priceCents: 12900,
    currency: "BRL",
    priorityWeight: 1.75,
    defaultDurationDays: 7,
    defaultDailyCap: 1200,
    defaultMaxImpressions: 7500,
    defaultPlacements: ["discover", "landing", "map", "calendar"],
  },
  featured_takeover: {
    id: "featured_takeover",
    priceCents: 29900,
    currency: "BRL",
    priorityWeight: 2.5,
    defaultDurationDays: 14,
    defaultDailyCap: 3500,
    defaultMaxImpressions: 35000,
    defaultPlacements: ["landing", "discover", "map", "calendar"],
  },
};

// --- Auth & Users ---
export const registerSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  displayName: z.string().trim().min(2, "Display name must be at least 2 characters").max(80),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,24}$/, "Handle must be 3–24 lowercase letters, numbers, or underscores")
    .optional(),
  homeCity: z.string().trim().max(80).optional(),
  homeLatitude: z.number().min(-90).max(90).optional(),
  homeLongitude: z.number().min(-180).max(180).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().min(10).optional(),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  bio: z.string().trim().max(280).nullable().optional(),
  homeCity: z.string().trim().max(80).nullable().optional(),
  homeLatitude: z.number().min(-90).max(90).nullable().optional(),
  homeLongitude: z.number().min(-180).max(180).nullable().optional(),
  avatarUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (value) => value.startsWith("/") || value.startsWith("http://") || value.startsWith("https://"),
      "Avatar URL must be a valid URL or path",
    )
    .nullable()
    .optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export interface UserSummary {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  homeCity: string | null;
  homeLatitude?: number | null;
  homeLongitude?: number | null;
}

export interface IpLocationDto {
  city: string;
  state: string;
  country: string;
  label: string;
  latitude: number;
  longitude: number;
}

export interface AuthUser extends UserSummary {
  email: string;
  /** True once the person clicked the verification link sent to `email`. */
  emailVerified: boolean;
  calendarToken: string;
  createdAt: string;
}

// --- Account lifecycle ---
export const deleteAccountSchema = z.object({
  password: z.string().min(1, "Enter your password to confirm.").max(128),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

export const ACCOUNT_DELETION_BLOCKER_CODES = ["owns_community", "paid_event_has_sales", "has_upcoming_tickets"] as const;
export type AccountDeletionBlockerCode = (typeof ACCOUNT_DELETION_BLOCKER_CODES)[number];

/** Something that must be resolved before the account can be deleted. */
export interface AccountDeletionBlockerDto {
  code: AccountDeletionBlockerCode;
  /** Communities (owns_community) or events (the other codes) involved. */
  items: Array<{ id: string; slug: string; name: string }>;
}

export interface AuthResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken?: string;
}

// --- Friends & Circles ---
export const friendRequestSchema = z.object({
  targetUserId: z.string().min(1).optional(),
  handle: z.string().trim().toLowerCase().min(2).optional(),
});

export const respondFriendSchema = z.object({
  action: z.enum(["accept", "decline"]),
});

export const createCircleSchema = z.object({
  name: z.string().trim().min(1).max(60),
  memberIds: z.array(z.string().min(1)).default([]),
});
export type CreateCircleInput = z.infer<typeof createCircleSchema>;

export const updateCircleSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  memberIds: z.array(z.string().min(1)).optional(),
});
export type UpdateCircleInput = z.infer<typeof updateCircleSchema>;

export interface FriendCircleDto {
  id: string;
  name: string;
  members: UserSummary[];
  createdAt: string;
}

export interface FriendshipDto {
  id: string;
  status: "pending" | "accepted";
  direction: "incoming" | "outgoing";
  friend: UserSummary;
  createdAt: string;
}

// --- Events ---
export const createEventSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(120),
  description: z.string().trim().max(4000).default(""),
  category: z.enum(EVENT_CATEGORIES).default("community"),
  coverUrl: z.string().trim().max(600).nullable().optional(),
  coverPreset: z.string().trim().max(60).default("sunset-poster"),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).default("UTC"),
  venueName: z.string().trim().min(1, "Add a venue or spot name").max(120),
  address: z.string().trim().max(240).default(""),
  neighborhood: z.string().trim().min(1, "Add a neighborhood or area").max(120),
  accessInstructions: z.string().trim().max(500).nullable().optional(),
  revealAddressOnRsvp: z.boolean().default(false),
  discussionEnabled: z.boolean().default(true),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  visibility: z.enum(EVENT_VISIBILITIES).default("public"),
  capacity: z.number().int().min(1).max(100000).nullable().optional(),
  communityId: z.string().trim().min(1).max(120).nullable().optional(),
  cohostIds: z.array(z.string().min(1)).default([]),
  initialBringItems: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(100),
        quantity: z.string().trim().max(40).default("1"),
      }),
    )
    .default([]),
  inviteUserIds: z.array(z.string().min(1)).default([]),
  inviteCircleIds: z.array(z.string().min(1)).default([]),
  /** Set to sell tickets from the start. Omit for a free event. Requires an active payout account. */
  ticketing: createEventTicketingSchema.nullable().optional(),
});
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = createEventSchema
  .omit({ initialBringItems: true, inviteUserIds: true, inviteCircleIds: true, ticketing: true })
  .partial()
  .extend({
    status: z.enum(EVENT_STATUSES).optional(),
  });
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const cloneEventSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  title: z.string().trim().min(3).max(120).optional(),
  invitePreviousAttendees: z.boolean().default(true),
});
export type CloneEventInput = z.infer<typeof cloneEventSchema>;

export const discoveryQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(EVENT_CATEGORIES).optional(),
  time: z.enum(TIME_FILTERS).default("all"),
  dateFrom: z.string().trim().max(40).optional(),
  dateTo: z.string().trim().max(40).optional(),
  sort: z.enum(DISCOVERY_SORTS).default("recommended"),
  surface: z.enum(DISCOVERY_SURFACES).default("discover"),
  includePast: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(false),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().min(0.5).max(500).optional(),
  north: z.coerce.number().min(-90).max(90).optional(),
  south: z.coerce.number().min(-90).max(90).optional(),
  east: z.coerce.number().min(-180).max(180).optional(),
  west: z.coerce.number().min(-180).max(180).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});
export type DiscoveryQuery = z.infer<typeof discoveryQuerySchema>;

// --- Interests, Behavioral Signals & Self-Serve Promotion Campaigns ---
export const updateInterestsSchema = z.object({
  categories: z.array(z.enum(EVENT_CATEGORIES)).max(EVENT_CATEGORIES.length).default([]),
  neighborhoods: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  timeSlots: z.array(z.enum(PREFERRED_TIME_SLOTS)).max(PREFERRED_TIME_SLOTS.length).default([]),
});
export type UpdateInterestsInput = z.infer<typeof updateInterestsSchema>;

export const trackSignalSchema = z.object({
  signalType: z.enum(SIGNAL_TYPES),
  eventId: z.string().trim().min(1).max(120).optional(),
  campaignId: z.string().trim().min(1).max(120).optional(),
  category: z.enum(EVENT_CATEGORIES).optional(),
  neighborhood: z.string().trim().max(120).optional(),
  surface: z.enum(DISCOVERY_SURFACES).default("discover"),
  platform: z.enum(SIGNAL_PLATFORMS).default("web"),
  anonId: z.string().trim().min(6).max(120).optional(),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});
export type TrackSignalInput = z.infer<typeof trackSignalSchema>;

export const trackSignalBatchSchema = z.object({
  anonId: z.string().trim().min(6).max(120).optional(),
  signals: z.array(trackSignalSchema).min(1).max(50),
});
export type TrackSignalBatchInput = z.infer<typeof trackSignalBatchSchema>;

export const createCampaignSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  tagline: z.string().trim().max(160).nullable().optional(),
  tier: z.enum(CAMPAIGN_TIERS).default("boost_local"),
  billingModel: z.enum(CAMPAIGN_BILLING_MODELS).default("flat_package"),
  targetCategories: z.array(z.enum(EVENT_CATEGORIES)).max(EVENT_CATEGORIES.length).default([]),
  targetNeighborhoods: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  targetCity: z.string().trim().max(80).nullable().optional(),
  targetRadiusKm: z.number().min(1).max(200).nullable().optional(),
  targetPlacements: z.array(z.enum(CAMPAIGN_PLACEMENTS)).min(1).max(4).optional(),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
  maxImpressions: z.number().int().min(100).max(500000).nullable().optional(),
  dailyImpressionCap: z.number().int().min(50).max(100000).nullable().optional(),
  budgetCents: z.number().int().min(0).max(100_000_000).optional(),
  currency: z.string().trim().min(3).max(6).default("BRL"),
  activateImmediately: z.boolean().default(true),
});
export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;

export const updateCampaignSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  tagline: z.string().trim().max(160).nullable().optional(),
  status: z.enum(["active", "paused", "cancelled"]).optional(),
  targetCategories: z.array(z.enum(EVENT_CATEGORIES)).max(EVENT_CATEGORIES.length).optional(),
  targetNeighborhoods: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  targetCity: z.string().trim().max(80).nullable().optional(),
  targetRadiusKm: z.number().min(1).max(200).nullable().optional(),
  targetPlacements: z.array(z.enum(CAMPAIGN_PLACEMENTS)).min(1).max(4).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
  maxImpressions: z.number().int().min(100).max(500000).nullable().optional(),
  dailyImpressionCap: z.number().int().min(50).max(100000).nullable().optional(),
});
export type UpdateCampaignInput = z.infer<typeof updateCampaignSchema>;

// --- RSVPs & Invites ---
export const upsertRsvpSchema = z.object({
  status: z.enum(["going", "maybe", "cant_go"]),
  plusOnes: z.number().int().min(0).max(5).default(0),
  note: z.string().trim().max(240).nullable().optional(),
  guestName: z.string().trim().min(1).max(80).optional(),
  guestEmail: z.string().trim().email().max(255).optional(),
});
export type UpsertRsvpInput = z.infer<typeof upsertRsvpSchema>;

export const sendInvitesSchema = z.object({
  userIds: z.array(z.string().min(1)).default([]),
  circleIds: z.array(z.string().min(1)).default([]),
  emails: z.array(z.string().trim().email()).default([]),
});
export type SendInvitesInput = z.infer<typeof sendInvitesSchema>;

// --- Event Hub (Broadcasts, Polls, Bring List, Comments) ---
export const createBroadcastSchema = z.object({
  message: z.string().trim().min(1).max(600),
  pinned: z.boolean().default(true),
});

export const createPollSchema = z.object({
  question: z.string().trim().min(2).max(180),
  allowMultiple: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(100)).min(2).max(6),
});

export const votePollSchema = z.object({
  optionId: z.string().min(1),
});

export const createBringItemSchema = z.object({
  label: z.string().trim().min(1).max(100),
  quantity: z.string().trim().max(40).default("1"),
});

export const claimBringItemSchema = z.object({
  guestName: z.string().trim().min(1).max(80).optional(),
});

/** The quick reactions the event chat offers, in tray order. */
export const CHAT_REACTIONS = ["🎉", "❤️", "😂", "👍", "🔥", "🙌"] as const;
export type ChatReaction = (typeof CHAT_REACTIONS)[number];

/** Posting in the event chat requires an account; guests can only read the preview. */
export const createChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  /** Quote an existing message (messenger-style reply). */
  replyToId: z.string().min(1).optional(),
});

export const toggleChatReactionSchema = z.object({
  emoji: z.enum(CHAT_REACTIONS),
});

// --- Output DTOs ---
export interface RsvpAttendeeDto {
  id: string;
  userId: string | null;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  status: RsvpStatus;
  plusOnes: number;
  note: string | null;
  waitlistPosition: number | null;
  isFriend: boolean;
  updatedAt: string;
}

export interface EventPromotionDto {
  campaignId: string;
  tier: CampaignTier;
  tagline: string | null;
  isPromoted: true;
}

export interface EventCardDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: EventCategory;
  coverUrl: string | null;
  coverPreset: string;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  venueName: string;
  neighborhood: string;
  latitude: number;
  longitude: number;
  isApproximateLocation: boolean;
  visibility: EventVisibility;
  status: EventStatus;
  capacity: number | null;
  goingCount: number;
  maybeCount: number;
  waitlistCount: number;
  host: UserSummary;
  /** Set when the event is hosted by a community. */
  community?: CommunityBadgeDto | null;
  friendsGoing: UserSummary[];
  goingPreview: UserSummary[];
  myRsvpStatus: RsvpStatus | null;
  distanceKm: number | null;
  relevanceScore?: number;
  matchReasons?: MatchReasonCode[];
  promotion?: EventPromotionDto | null;
  /** Null for free events. */
  ticketing?: EventTicketingSummaryDto | null;
}

export interface DiscoveryMetaDto {
  personalized: boolean;
  sort: DiscoverySort;
  promotedCount: number;
  topCategories: EventCategory[];
}

export interface UserInterestProfileDto {
  explicitCategories: EventCategory[];
  explicitNeighborhoods: string[];
  explicitTimeSlots: PreferredTimeSlot[];
  categoryScores: Record<EventCategory, number>;
  topCategories: EventCategory[];
  topNeighborhoods: string[];
  signalCount: number;
  isColdStart: boolean;
  updatedAt: string | null;
}

export interface PromotionCampaignDto {
  id: string;
  eventId: string;
  eventSlug?: string;
  eventTitle?: string;
  ownerId: string;
  name: string;
  tagline: string | null;
  status: CampaignStatus;
  tier: CampaignTier;
  billingModel: CampaignBillingModel;
  targetCategories: EventCategory[];
  targetNeighborhoods: string[];
  targetCity: string | null;
  targetRadiusKm: number | null;
  targetPlacements: CampaignPlacement[];
  startsAt: string;
  endsAt: string;
  priorityWeight: number;
  maxImpressions: number | null;
  dailyImpressionCap: number | null;
  currency: string;
  budgetCents: number;
  spentCents: number;
  paymentStatus: CampaignPaymentStatus;
  paymentProvider: string | null;
  externalCheckoutId: string | null;
  paidAt: string | null;
  impressionsCount: number;
  clicksCount: number;
  rsvpsCount: number;
  ctr: number;
  rsvpRate: number;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignAnalyticsDto {
  campaign: PromotionCampaignDto;
  daily: Array<{
    day: string;
    impressions: number;
    clicks: number;
    rsvps: number;
  }>;
  byPlatform: Record<SignalPlatform, { impressions: number; clicks: number; rsvps: number }>;
  estimatedReachRemaining: number | null;
}

export interface BroadcastDto {
  id: string;
  message: string;
  pinned: boolean;
  author: UserSummary;
  createdAt: string;
}

export interface PollOptionDto {
  id: string;
  label: string;
  voteCount: number;
  votedByMe: boolean;
}

export interface PollDto {
  id: string;
  question: string;
  allowMultiple: boolean;
  totalVotes: number;
  options: PollOptionDto[];
  createdAt: string;
}

export interface BringItemDto {
  id: string;
  label: string;
  quantity: string;
  claimedByUserId: string | null;
  claimedByName: string | null;
}

/** The message a reply quotes. `removed` when its author or a host deleted it. */
export interface ChatQuoteDto {
  id: string;
  authorName: string;
  body: string | null;
  removed: boolean;
}

export interface ChatReactionDto {
  emoji: ChatReaction;
  count: number;
  reactedByMe: boolean;
}

/** One message in the event chat timeline (oldest first). */
export interface ChatMessageDto {
  id: string;
  author: UserSummary | null;
  /** Legacy messages posted before the chat required an account. */
  guestName: string | null;
  body: string;
  createdAt: string;
  /** Written by the host or a co-host. */
  fromHost: boolean;
  replyTo: ChatQuoteDto | null;
  reactions: ChatReactionDto[];
}

export interface EventDetailDto extends EventCardDto {
  description: string;
  address: string | null;
  accessInstructions: string | null;
  revealAddressOnRsvp: boolean;
  addressHidden: boolean;
  /** When false the host turned the chat off: `recentMessages` is empty and posting is rejected. */
  discussionEnabled: boolean;
  /** Messages in the chat (removed ones excluded). */
  commentCount: number;
  cohosts: UserSummary[];
  canManage: boolean;
  /** Viewer's role in the hosting community, if any. */
  communityRole?: CommunityRole | null;
  /** True when the viewer can connect or change the payout account used by this event. */
  canManagePayouts?: boolean;
  myRsvp: {
    id: string;
    status: RsvpStatus;
    plusOnes: number;
    note: string | null;
    waitlistPosition: number | null;
    checkInToken: string;
  } | null;
  attendees: RsvpAttendeeDto[];
  broadcasts: BroadcastDto[];
  polls: PollDto[];
  bringItems: BringItemDto[];
  /** The last few chat messages, oldest first. The full timeline needs an account. */
  recentMessages: ChatMessageDto[];
  /** Full ticketing state for paid events (null for free events). */
  ticketingDetail: EventTicketingDto | null;
  /** Last edit to the event itself; versions the generated link-preview image URL. */
  updatedAt: string;
}

export interface MyScheduleDto {
  upcoming: EventCardDto[];
  hosting: EventCardDto[];
  invited: EventCardDto[];
  past: EventCardDto[];
  calendarFeedUrl: string;
  webcalUrl: string;
}

export interface EventRealtimePacket {
  type: "rsvp_updated" | "broadcast_added" | "poll_updated" | "bring_updated" | "comment_added" | "event_updated";
  slug: string;
  timestamp: string;
}

// --- Geocoding & Address Autocomplete ---
export const GEO_PLACE_TYPES = [
  "country",
  "state",
  "city",
  "neighborhood",
  "street",
  "venue",
] as const;
export type GeoPlaceType = (typeof GEO_PLACE_TYPES)[number];

export const GEO_SEARCH_MODES = ["discovery", "address"] as const;
export type GeoSearchMode = (typeof GEO_SEARCH_MODES)[number];

export const geoSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(160),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  limit: z.coerce.number().int().min(1).max(10).default(6),
  mode: z.enum(GEO_SEARCH_MODES).default("address"),
  lang: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/)
    .optional(),
});
export type GeoSearchQuery = z.infer<typeof geoSearchQuerySchema>;

export const geoReverseQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export interface GeoPlaceDto {
  id: string;
  title: string;
  subtitle: string;
  venueName: string;
  address: string;
  neighborhood: string;
  city: string;
  state: string;
  country: string;
  postcode: string;
  placeType: GeoPlaceType;
  latitude: number;
  longitude: number;
  bounds: GeoBounds | null;
}

// --- Discovery Search Suggestions ("What" Autocomplete) ---
export const eventSuggestQuerySchema = z.object({
  q: z.string().trim().min(1).max(120),
  category: z.enum(EVENT_CATEGORIES).optional(),
  time: z.enum(TIME_FILTERS).default("all"),
  dateFrom: z.string().trim().max(40).optional(),
  dateTo: z.string().trim().max(40).optional(),
  north: z.coerce.number().min(-90).max(90).optional(),
  south: z.coerce.number().min(-90).max(90).optional(),
  east: z.coerce.number().min(-180).max(180).optional(),
  west: z.coerce.number().min(-180).max(180).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  limit: z.coerce.number().int().min(1).max(12).default(6),
});
export type EventSuggestQuery = z.infer<typeof eventSuggestQuerySchema>;

export interface EventSuggestionDto {
  id: string;
  slug: string;
  title: string;
  category: EventCategory;
  startsAt: string;
  venueName: string;
  neighborhood: string;
  latitude: number;
  longitude: number;
  isApproximateLocation: boolean;
  coverUrl: string | null;
  coverPreset: string;
  goingCount: number;
  inBounds: boolean;
}

export interface VenueSuggestionDto {
  label: string;
  neighborhood: string;
  latitude: number;
  longitude: number;
  eventCount: number;
}

export interface EventSuggestResponseDto {
  inArea: EventSuggestionDto[];
  otherPlaces: EventSuggestionDto[];
  categories: EventCategory[];
  venues: VenueSuggestionDto[];
}
