import { z } from "zod";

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

export const EVENT_VISIBILITIES = ["public", "friends", "invite_only"] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

export const EVENT_STATUSES = ["published", "cancelled"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const RSVP_STATUSES = ["going", "maybe", "cant_go", "waitlisted"] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export const TIME_FILTERS = ["all", "tonight", "weekend", "week"] as const;
export type TimeFilter = (typeof TIME_FILTERS)[number];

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
}

export interface AuthUser extends UserSummary {
  email: string;
  calendarToken: string;
  createdAt: string;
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
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  visibility: z.enum(EVENT_VISIBILITIES).default("public"),
  capacity: z.number().int().min(1).max(100000).nullable().optional(),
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
});
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = createEventSchema
  .omit({ initialBringItems: true, inviteUserIds: true, inviteCircleIds: true })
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

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  guestName: z.string().trim().min(1).max(80).optional(),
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
  friendsGoing: UserSummary[];
  goingPreview: UserSummary[];
  myRsvpStatus: RsvpStatus | null;
  distanceKm: number | null;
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

export interface EventCommentDto {
  id: string;
  author: UserSummary | null;
  guestName: string | null;
  body: string;
  createdAt: string;
}

export interface EventDetailDto extends EventCardDto {
  description: string;
  address: string | null;
  accessInstructions: string | null;
  revealAddressOnRsvp: boolean;
  addressHidden: boolean;
  cohosts: UserSummary[];
  canManage: boolean;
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
  comments: EventCommentDto[];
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
export const geoSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(160),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  limit: z.coerce.number().int().min(1).max(10).default(6),
});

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
  postcode: string;
  latitude: number;
  longitude: number;
}
