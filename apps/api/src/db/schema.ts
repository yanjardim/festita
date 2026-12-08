import {
  type AnyPgColumn,
  bigserial,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  handle: text("handle").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash"),
  avatarUrl: text("avatar_url"),
  bio: text("bio"),
  homeCity: text("home_city"),
  homeLatitude: doublePrecision("home_latitude"),
  homeLongitude: doublePrecision("home_longitude"),
  calendarToken: text("calendar_token").notNull().unique(),
  /** Set by a platform admin; suspended people can't sign in or post. */
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  suspensionReason: text("suspension_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  /** Set when the account was deleted; the row stays as an anonymized "deleted user" tombstone. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [index("idx_sessions_user").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_accounts_user").on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_verifications_identifier").on(t.identifier)],
);

export const friendships = pgTable(
  "friendships",
  {
    id: text("id").primaryKey(),
    requesterId: text("requester_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addresseeId: text("addressee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull(), // "pending" | "accepted"
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_friendships_pair").on(t.requesterId, t.addresseeId),
    index("idx_friendships_addressee").on(t.addresseeId),
  ],
);

export const friendCircles = pgTable(
  "friend_circles",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_friend_circles_owner").on(t.ownerId)],
);

export const friendCircleMembers = pgTable(
  "friend_circle_members",
  {
    circleId: text("circle_id")
      .notNull()
      .references(() => friendCircles.id, { onDelete: "cascade" }),
    memberUserId: text("member_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.circleId, t.memberUserId] })],
);

export const events = pgTable(
  "events",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    hostId: text("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    communityId: text("community_id").references(() => communities.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("community"),
    coverUrl: text("cover_url"),
    coverPreset: text("cover_preset").notNull().default("sunset-poster"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    timezone: text("timezone").notNull().default("UTC"),
    venueName: text("venue_name").notNull(),
    address: text("address").notNull().default(""),
    neighborhood: text("neighborhood").notNull(),
    accessInstructions: text("access_instructions"),
    revealAddressOnRsvp: boolean("reveal_address_on_rsvp").notNull().default(false),
    discussionEnabled: boolean("discussion_enabled").notNull().default(true),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    visibility: text("visibility").notNull().default("public"),
    capacity: integer("capacity"),
    status: text("status").notNull().default("published"),
    ticketingMode: text("ticketing_mode").notNull().default("free"), // free | paid
    refundPolicy: text("refund_policy").notNull().default("none"), // none | until_7d | until_48h
    searchText: text("search_text").notNull().default(""),
    /** Taken down by a platform admin: hidden everywhere, kept for the record. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_events_starts_at").on(t.startsAt),
    index("idx_events_geo").on(t.latitude, t.longitude),
    index("idx_events_host").on(t.hostId),
    index("idx_events_community").on(t.communityId),
  ],
);

export const eventCohosts = pgTable(
  "event_cohosts",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

export const rsvps = pgTable(
  "rsvps",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestName: text("guest_name"),
    guestEmail: text("guest_email"),
    status: text("status").notNull(), // "going" | "maybe" | "cant_go" | "waitlisted"
    plusOnes: integer("plus_ones").notNull().default(0),
    note: text("note"),
    waitlistPosition: integer("waitlist_position"),
    /** Paid events: a waitlisted guest's time-limited chance to buy a freed seat. */
    offerExpiresAt: timestamp("offer_expires_at", { withTimezone: true }),
    checkInToken: text("check_in_token").notNull(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_rsvps_event").on(t.eventId),
    index("idx_rsvps_user").on(t.userId),
    index("idx_rsvps_guest_email").on(t.guestEmail),
  ],
);

export const eventInvites = pgTable(
  "event_invites",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    inviteeUserId: text("invitee_user_id").references(() => users.id, { onDelete: "cascade" }),
    inviteeEmail: text("invitee_email"),
    status: text("status").notNull().default("sent"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_event_invites_event").on(t.eventId),
    index("idx_event_invites_user").on(t.inviteeUserId),
    index("idx_event_invites_email").on(t.inviteeEmail),
  ],
);

export const eventBroadcasts = pgTable(
  "event_broadcasts",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    message: text("message").notNull(),
    pinned: boolean("pinned").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_broadcasts_event").on(t.eventId)],
);

export const eventPolls = pgTable(
  "event_polls",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    allowMultiple: boolean("allow_multiple").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_polls_event").on(t.eventId)],
);

export const eventPollOptions = pgTable(
  "event_poll_options",
  {
    id: text("id").primaryKey(),
    pollId: text("poll_id")
      .notNull()
      .references(() => eventPolls.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("idx_poll_options_poll").on(t.pollId)],
);

export const eventPollVotes = pgTable(
  "event_poll_votes",
  {
    pollId: text("poll_id")
      .notNull()
      .references(() => eventPolls.id, { onDelete: "cascade" }),
    optionId: text("option_id")
      .notNull()
      .references(() => eventPollOptions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.pollId, t.optionId, t.userId] })],
);

export const eventBringItems = pgTable(
  "event_bring_items",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    quantity: text("quantity").notNull().default("1"),
    claimedByUserId: text("claimed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    claimedByName: text("claimed_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_bring_items_event").on(t.eventId)],
);

export const eventComments = pgTable(
  "event_comments",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => users.id, { onDelete: "set null" }),
    guestName: text("guest_name"),
    /** The exact message this one quotes (messenger-style reply), if any. */
    parentId: text("parent_id").references((): AnyPgColumn => eventComments.id, {
      onDelete: "cascade",
    }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    /** Soft delete: removed messages leave the timeline but replies keep a "removed" quote. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("idx_comments_event").on(t.eventId), index("idx_comments_parent").on(t.parentId)],
);

export const eventCommentReactions = pgTable(
  "event_comment_reactions",
  {
    commentId: text("comment_id")
      .notNull()
      .references(() => eventComments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.commentId, t.userId, t.emoji] })],
);

// --- Recommendation Engine, Behavioral Signals & Self-Serve Promotion Campaigns ---

export const userInterests = pgTable("user_interests", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  categoriesJson: text("categories_json").notNull().default("[]"),
  neighborhoodsJson: text("neighborhoods_json").notNull().default("[]"),
  timeSlotsJson: text("time_slots_json").notNull().default("[]"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const promotionCampaigns = pgTable(
  "promotion_campaigns",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tagline: text("tagline"),
    status: text("status").notNull().default("draft"), // draft | pending_payment | active | paused | completed | cancelled
    tier: text("tier").notNull().default("boost_local"), // boost_local | city_spotlight | featured_takeover
    billingModel: text("billing_model").notNull().default("flat_package"), // flat_package | cpm | cpc
    targetCategoriesJson: text("target_categories_json").notNull().default("[]"),
    targetNeighborhoodsJson: text("target_neighborhoods_json").notNull().default("[]"),
    targetCity: text("target_city"),
    targetRadiusKm: doublePrecision("target_radius_km"),
    targetPlacementsJson: text("target_placements_json").notNull().default('["discover","map","calendar"]'),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    priorityWeight: doublePrecision("priority_weight").notNull().default(1.25),
    maxImpressions: integer("max_impressions"),
    dailyImpressionCap: integer("daily_impression_cap"),
    currency: text("currency").notNull().default("BRL"),
    budgetCents: integer("budget_cents").notNull().default(0),
    spentCents: integer("spent_cents").notNull().default(0),
    paymentStatus: text("payment_status").notNull().default("unpaid"), // unpaid | demo_credited | pending | paid | refunded | failed
    paymentProvider: text("payment_provider"),
    externalCheckoutId: text("external_checkout_id"),
    externalPaymentRef: text("external_payment_ref"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    impressionsCount: integer("impressions_count").notNull().default(0),
    clicksCount: integer("clicks_count").notNull().default(0),
    rsvpsCount: integer("rsvps_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_campaigns_event").on(t.eventId),
    index("idx_campaigns_owner").on(t.ownerId),
    index("idx_campaigns_status_window").on(t.status, t.startsAt, t.endsAt),
  ],
);

export const userSignals = pgTable(
  "user_signals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    anonId: text("anon_id"),
    eventId: text("event_id").references(() => events.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => promotionCampaigns.id, {
      onDelete: "set null",
    }),
    signalType: text("signal_type").notNull(),
    category: text("category"),
    neighborhood: text("neighborhood"),
    surface: text("surface").notNull().default("discover"),
    platform: text("platform").notNull().default("web"),
    metadataJson: text("metadata_json"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_user_signals_user_created").on(t.userId, t.createdAt),
    index("idx_user_signals_anon_created").on(t.anonId, t.createdAt),
    index("idx_user_signals_event_type").on(t.eventId, t.signalType),
    index("idx_user_signals_campaign_type").on(t.campaignId, t.signalType),
  ],
);

export const campaignLedgerEvents = pgTable(
  "campaign_ledger_events",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => promotionCampaigns.id, { onDelete: "cascade" }),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // impression | click | rsvp_conversion | billing_checkout_created | billing_paid | billing_refunded | status_changed
    viewerKey: text("viewer_key"),
    surface: text("surface"),
    platform: text("platform"),
    amountCents: integer("amount_cents").notNull().default(0),
    dedupeKey: text("dedupe_key"),
    metadataJson: text("metadata_json"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_campaign_ledger_dedupe").on(t.dedupeKey),
    index("idx_campaign_ledger_campaign_created").on(t.campaignId, t.createdAt),
    index("idx_campaign_ledger_viewer_event").on(t.viewerKey, t.eventId, t.createdAt),
  ],
);

// --- Payments core & ticketing ---

export const payoutAccounts = pgTable(
  "payout_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    communityId: text("community_id").references(() => communities.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalAccountId: text("external_account_id").notNull(),
    status: text("status").notNull().default("onboarding"), // onboarding | pending_review | active | restricted
    chargesEnabled: boolean("charges_enabled").notNull().default(false),
    payoutsEnabled: boolean("payouts_enabled").notNull().default(false),
    displayName: text("display_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_payout_accounts_external").on(t.provider, t.externalAccountId),
  ],
);

export const paymentCustomers = pgTable(
  "payment_customers",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalCustomerId: text("external_customer_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("idx_payment_customers_user_provider").on(t.userId, t.provider)],
);

export const savedPaymentMethods = pgTable(
  "saved_payment_methods",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalPaymentMethodId: text("external_payment_method_id").notNull(),
    type: text("type").notNull().default("card"),
    brand: text("brand").notNull().default("unknown"),
    last4: text("last4").notNull(),
    expMonth: integer("exp_month").notNull(),
    expYear: integer("exp_year").notNull(),
    holderName: text("holder_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_saved_payment_methods_user").on(t.userId),
    uniqueIndex("idx_saved_payment_methods_external").on(t.provider, t.externalPaymentMethodId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: text("id").primaryKey(),
    purpose: text("purpose").notNull(), // ticket_order | promotion
    referenceId: text("reference_id").notNull(),
    payerUserId: text("payer_user_id").references(() => users.id, { onDelete: "set null" }),
    payoutAccountId: text("payout_account_id").references(() => payoutAccounts.id, {
      onDelete: "set null",
    }),
    provider: text("provider").notNull(),
    method: text("method").notNull(), // card | pix | boleto | platform_credit
    status: text("status").notNull(), // processing | requires_action | succeeded | failed | cancelled | refunded
    currency: text("currency").notNull(),
    /** What the buyer is charged (base + installment interest). */
    amountCents: integer("amount_cents").notNull(),
    baseAmountCents: integer("base_amount_cents").notNull(),
    platformFeeCents: integer("platform_fee_cents").notNull().default(0),
    processingFeeCents: integer("processing_fee_cents").notNull().default(0),
    installments: integer("installments").notNull().default(1),
    interestCents: integer("interest_cents").notNull().default(0),
    refundedCents: integer("refunded_cents").notNull().default(0),
    savedPaymentMethodId: text("saved_payment_method_id"),
    cardBrand: text("card_brand"),
    cardLast4: text("card_last4"),
    externalPaymentId: text("external_payment_id"),
    nextActionJson: text("next_action_json"),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    metadataJson: text("metadata_json"),
    succeededAt: timestamp("succeeded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_payments_reference").on(t.purpose, t.referenceId),
    index("idx_payments_payer").on(t.payerUserId),
    uniqueIndex("idx_payments_external").on(t.provider, t.externalPaymentId),
  ],
);

export const paymentRefunds = pgTable(
  "payment_refunds",
  {
    id: text("id").primaryKey(),
    paymentId: text("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    platformFeeRefundCents: integer("platform_fee_refund_cents").notNull().default(0),
    reason: text("reason").notNull(), // buyer_cancelled | event_cancelled | event_deleted | switched_to_free | seat_unavailable
    status: text("status").notNull().default("pending"), // pending | succeeded | failed
    externalRefundId: text("external_refund_id"),
    requestedByUserId: text("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    failureMessage: text("failure_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_payment_refunds_payment").on(t.paymentId),
    uniqueIndex("idx_payment_refunds_external").on(t.externalRefundId),
  ],
);

export const paymentWebhookEvents = pgTable(
  "payment_webhook_events",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    externalEventId: text("external_event_id").notNull(),
    type: text("type").notNull(),
    payloadJson: text("payload_json").notNull(),
    status: text("status").notNull().default("received"), // received | processed | failed
    error: text("error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("idx_payment_webhook_events_external").on(t.provider, t.externalEventId)],
);

export const eventTicketTypes = pgTable(
  "event_ticket_types",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("BRL"),
    /** Null = limited only by the event capacity. */
    capacity: integer("capacity"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_event_ticket_types_event").on(t.eventId)],
);

export const ticketOrders = pgTable(
  "ticket_orders",
  {
    id: text("id").primaryKey(),
    /** Kept as financial history when the event is deleted (set null + title snapshot). */
    eventId: text("event_id").references(() => events.id, { onDelete: "set null" }),
    eventTitle: text("event_title").notNull(),
    ticketTypeId: text("ticket_type_id").references(() => eventTicketTypes.id, { onDelete: "set null" }),
    ticketTypeName: text("ticket_type_name").notNull(),
    buyerUserId: text("buyer_user_id").references(() => users.id, { onDelete: "set null" }),
    status: text("status").notNull().default("pending"), // pending | paid | expired | cancelled | refund_pending | refunded
    quantity: integer("quantity").notNull().default(1),
    unitPriceCents: integer("unit_price_cents").notNull(),
    subtotalCents: integer("subtotal_cents").notNull(),
    currency: text("currency").notNull(),
    platformFeeBps: integer("platform_fee_bps").notNull(),
    platformFeeCents: integer("platform_fee_cents").notNull(),
    refundPolicy: text("refund_policy").notNull(),
    source: text("source").notNull().default("direct"), // direct | waitlist_offer
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    currentPaymentId: text("current_payment_id"),
    rsvpId: text("rsvp_id"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_ticket_orders_event_status").on(t.eventId, t.status),
    index("idx_ticket_orders_buyer").on(t.buyerUserId),
  ],
);

// --- Communities & In-App Notifications ---

export const communities = pgTable(
  "communities",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    tagline: text("tagline").notNull().default(""),
    description: text("description").notNull().default(""),
    rules: text("rules").notNull().default(""),
    linksJson: text("links_json").notNull().default("[]"),
    category: text("category").notNull().default("community"),
    homeCity: text("home_city").notNull().default(""),
    homeLatitude: doublePrecision("home_latitude"),
    homeLongitude: doublePrecision("home_longitude"),
    visibility: text("visibility").notNull().default("public"), // public | approval | invite_only
    postingMode: text("posting_mode").notNull().default("all_members"), // all_members | staff_only
    accent: text("accent").notNull().default("hibisco"),
    coverUrl: text("cover_url"),
    coverPreset: text("cover_preset").notNull().default("sunset-poster"),
    avatarUrl: text("avatar_url"),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    searchText: text("search_text").notNull().default(""),
    /** Taken down by a platform admin: hidden everywhere, kept for the record. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_communities_owner").on(t.ownerId),
    index("idx_communities_visibility").on(t.visibility),
    index("idx_communities_category").on(t.category),
  ],
);

export const communitySlugRedirects = pgTable(
  "community_slug_redirects",
  {
    oldSlug: text("old_slug").primaryKey(),
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_community_slug_redirects_community").on(t.communityId)],
);

export const communityMembers = pgTable(
  "community_members",
  {
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"), // owner | admin | moderator | member
    muted: boolean("muted").notNull().default(false),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.communityId, t.userId] }),
    index("idx_community_members_user").on(t.userId),
  ],
);

export const communityJoinRequests = pgTable(
  "community_join_requests",
  {
    id: text("id").primaryKey(),
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"), // pending | approved | declined
    reviewedBy: text("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_community_join_requests_pair").on(t.communityId, t.userId),
    index("idx_community_join_requests_community_status").on(t.communityId, t.status),
  ],
);

export const communityBans = pgTable(
  "community_bans",
  {
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bannedBy: text("banned_by").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.communityId, t.userId] })],
);

export const communityInviteLinks = pgTable(
  "community_invite_links",
  {
    id: text("id").primaryKey(),
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    maxUses: integer("max_uses"),
    useCount: integer("use_count").notNull().default(0),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_community_invite_links_community").on(t.communityId)],
);

export const communityInvites = pgTable(
  "community_invites",
  {
    id: text("id").primaryKey(),
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    inviteeUserId: text("invitee_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"), // pending | accepted | declined | revoked
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_community_invites_community").on(t.communityId),
    index("idx_community_invites_invitee").on(t.inviteeUserId, t.status),
  ],
);

export const communityPosts = pgTable(
  "community_posts",
  {
    id: text("id").primaryKey(),
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("thread"), // thread | poll | announcement
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    imagesJson: text("images_json").notNull().default("[]"),
    pinned: boolean("pinned").notNull().default(false),
    locked: boolean("locked").notNull().default(false),
    pollAllowMultiple: boolean("poll_allow_multiple").notNull().default(false),
    pollClosesAt: timestamp("poll_closes_at", { withTimezone: true }),
    pollHideResults: boolean("poll_hide_results").notNull().default(false),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_community_posts_community_activity").on(t.communityId, t.pinned, t.lastActivityAt)],
);

export const communityPollOptions = pgTable(
  "community_poll_options",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("idx_community_poll_options_post").on(t.postId)],
);

export const communityPollVotes = pgTable(
  "community_poll_votes",
  {
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    optionId: text("option_id")
      .notNull()
      .references(() => communityPollOptions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.optionId, t.userId] })],
);

export const communityPostReplies = pgTable(
  "community_post_replies",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    imageUrl: text("image_url"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_community_post_replies_post").on(t.postId, t.createdAt)],
);

export const communityPostReactions = pgTable(
  "community_post_reactions",
  {
    postId: text("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId, t.emoji] })],
);

export const communityReports = pgTable(
  "community_reports",
  {
    id: text("id").primaryKey(),
    communityId: text("community_id")
      .notNull()
      .references(() => communities.id, { onDelete: "cascade" }),
    postId: text("post_id").references(() => communityPosts.id, { onDelete: "cascade" }),
    replyId: text("reply_id").references(() => communityPostReplies.id, { onDelete: "cascade" }),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("open"), // open | resolved | dismissed
    resolvedBy: text("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_community_reports_community").on(t.communityId, t.status)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
    communityId: text("community_id").references(() => communities.id, { onDelete: "cascade" }),
    eventId: text("event_id").references(() => events.id, { onDelete: "cascade" }),
    postId: text("post_id").references(() => communityPosts.id, { onDelete: "cascade" }),
    linkPath: text("link_path").notNull(),
    metadataJson: text("metadata_json"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_notifications_user_created").on(t.userId, t.createdAt),
    index("idx_notifications_user_unread").on(t.userId, t.readAt),
  ],
);

// --- Trust & Safety ---

export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey(),
    reporterId: text("reporter_id").references(() => users.id, { onDelete: "set null" }),
    targetType: text("target_type").notNull(), // user | event | event_chat_message | community | community_post | community_reply
    targetId: text("target_id").notNull(),
    /** Who the reported content belongs to, so admins can act on the person. */
    targetUserId: text("target_user_id").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    details: text("details"),
    status: text("status").notNull().default("open"), // open | resolved | dismissed
    resolution: text("resolution"),
    moderatorNote: text("moderator_note"),
    resolvedBy: text("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_reports_status_created").on(t.status, t.createdAt),
    index("idx_reports_target").on(t.targetType, t.targetId),
  ],
);

export const userBlocks = pgTable(
  "user_blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] }), index("idx_user_blocks_blocked").on(t.blockedId)],
);

// --- Product analytics (cookieless; see migrations/0005_analytics.ts) ---

export const analyticsEvents = pgTable(
  "analytics_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    name: text("name").notNull(),
    /** Normalized route path ("/e/:slug"), never a query string or a private slug. */
    path: text("path"),
    props: jsonb("props").$type<Record<string, string | number | boolean>>().notNull().default({}),
    platform: text("platform").notNull().default("web"), // web | ios | android | unknown
    signedIn: boolean("signed_in").notNull().default(false),
    /** sha256(daily salt + IP + user agent), truncated; null when there was no client request. */
    visitorHash: text("visitor_hash"),
    origin: text("origin").notNull().default("client"), // client | server
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_analytics_events_occurred").on(t.occurredAt),
    index("idx_analytics_events_name_occurred").on(t.name, t.occurredAt),
  ],
);

export const analyticsSalts = pgTable("analytics_salts", {
  day: date("day", { mode: "string" }).primaryKey(),
  salt: text("salt").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
