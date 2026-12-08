import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { eq, sql } from "drizzle-orm";
import { buildEventSearchText, type EventCategory } from "@festita/shared";
import postgres from "postgres";
import * as schema from "./schema.js";

export type AppDb = PgliteDatabase<typeof schema> | PostgresJsDatabase<typeof schema>;

export interface DatabaseBundle {
  db: AppDb;
  driver: "pglite" | "postgres";
  close: () => Promise<void>;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL UNIQUE,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    image TEXT,
    handle TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT,
    avatar_url TEXT,
    bio TEXT,
    home_city TEXT,
    home_latitude DOUBLE PRECISION,
    home_longitude DOUBLE PRECISION,
    calendar_token TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS image TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS home_latitude DOUBLE PRECISION`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS home_longitude DOUBLE PRECISION`,
  `ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`,
  `UPDATE users SET name = display_name WHERE name = '' OR name IS NULL`,
  `UPDATE users SET image = avatar_url WHERE image IS NULL AND avatar_url IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL,
    token TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ip_address TEXT,
    user_agent TEXT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    access_token TEXT,
    refresh_token TEXT,
    id_token TEXT,
    access_token_expires_at TIMESTAMPTZ,
    refresh_token_expires_at TIMESTAMPTZ,
    scope TEXT,
    password TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id)`,
  `CREATE TABLE IF NOT EXISTS verifications (
    id TEXT PRIMARY KEY,
    identifier TEXT NOT NULL,
    value TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_verifications_identifier ON verifications(identifier)`,
  `CREATE TABLE IF NOT EXISTS friendships (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_friendships_pair ON friendships(requester_id, addressee_id)`,
  `CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id)`,
  `CREATE TABLE IF NOT EXISTS friend_circles (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_friend_circles_owner ON friend_circles(owner_id)`,
  `CREATE TABLE IF NOT EXISTS friend_circle_members (
    circle_id TEXT NOT NULL REFERENCES friend_circles(id) ON DELETE CASCADE,
    member_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (circle_id, member_user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'community',
    cover_url TEXT,
    cover_preset TEXT NOT NULL DEFAULT 'sunset-poster',
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    venue_name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    neighborhood TEXT NOT NULL,
    access_instructions TEXT,
    reveal_address_on_rsvp BOOLEAN NOT NULL DEFAULT FALSE,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    visibility TEXT NOT NULL DEFAULT 'public',
    capacity INTEGER,
    status TEXT NOT NULL DEFAULT 'published',
    search_text TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS search_text TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS ticketing_mode TEXT NOT NULL DEFAULT 'free'`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS refund_policy TEXT NOT NULL DEFAULT 'none'`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS discussion_enabled BOOLEAN NOT NULL DEFAULT TRUE`,
  `CREATE INDEX IF NOT EXISTS idx_events_starts_at ON events(starts_at)`,
  `CREATE INDEX IF NOT EXISTS idx_events_status_starts_at ON events(status, starts_at)`,
  `CREATE INDEX IF NOT EXISTS idx_events_geo ON events(latitude, longitude)`,
  `CREATE INDEX IF NOT EXISTS idx_events_host ON events(host_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_search_tsv ON events USING GIN (to_tsvector('simple', search_text))`,
  `CREATE TABLE IF NOT EXISTS event_cohosts (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (event_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS rsvps (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    guest_name TEXT,
    guest_email TEXT,
    status TEXT NOT NULL,
    plus_ones INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    waitlist_position INTEGER,
    check_in_token TEXT NOT NULL,
    checked_in_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rsvps_event ON rsvps(event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_rsvps_user ON rsvps(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_rsvps_guest_email ON rsvps(guest_email)`,
  `CREATE TABLE IF NOT EXISTS event_invites (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    invitee_email TEXT,
    status TEXT NOT NULL DEFAULT 'sent',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_event_invites_event ON event_invites(event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_event_invites_user ON event_invites(invitee_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_event_invites_email ON event_invites(invitee_email)`,
  `CREATE TABLE IF NOT EXISTS event_broadcasts (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    pinned BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_broadcasts_event ON event_broadcasts(event_id)`,
  `CREATE TABLE IF NOT EXISTS event_polls (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    allow_multiple BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_polls_event ON event_polls(event_id)`,
  `CREATE TABLE IF NOT EXISTS event_poll_options (
    id TEXT PRIMARY KEY,
    poll_id TEXT NOT NULL REFERENCES event_polls(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_poll_options_poll ON event_poll_options(poll_id)`,
  `CREATE TABLE IF NOT EXISTS event_poll_votes (
    poll_id TEXT NOT NULL REFERENCES event_polls(id) ON DELETE CASCADE,
    option_id TEXT NOT NULL REFERENCES event_poll_options(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (poll_id, option_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS event_bring_items (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    quantity TEXT NOT NULL DEFAULT '1',
    claimed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    claimed_by_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bring_items_event ON event_bring_items(event_id)`,
  `CREATE TABLE IF NOT EXISTS event_comments (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    guest_name TEXT,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_comments_event ON event_comments(event_id)`,
  `ALTER TABLE event_comments ADD COLUMN IF NOT EXISTS parent_id TEXT REFERENCES event_comments(id) ON DELETE CASCADE`,
  `CREATE INDEX IF NOT EXISTS idx_comments_parent ON event_comments(parent_id)`,
  `ALTER TABLE event_comments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS event_comment_reactions (
    comment_id TEXT NOT NULL REFERENCES event_comments(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (comment_id, user_id, emoji)
  )`,
  `CREATE TABLE IF NOT EXISTS user_interests (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    categories_json TEXT NOT NULL DEFAULT '[]',
    neighborhoods_json TEXT NOT NULL DEFAULT '[]',
    time_slots_json TEXT NOT NULL DEFAULT '[]',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS promotion_campaigns (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    tagline TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    tier TEXT NOT NULL DEFAULT 'boost_local',
    billing_model TEXT NOT NULL DEFAULT 'flat_package',
    target_categories_json TEXT NOT NULL DEFAULT '[]',
    target_neighborhoods_json TEXT NOT NULL DEFAULT '[]',
    target_city TEXT,
    target_radius_km DOUBLE PRECISION,
    target_placements_json TEXT NOT NULL DEFAULT '["discover","map","calendar"]',
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    priority_weight DOUBLE PRECISION NOT NULL DEFAULT 1.25,
    max_impressions INTEGER,
    daily_impression_cap INTEGER,
    currency TEXT NOT NULL DEFAULT 'BRL',
    budget_cents INTEGER NOT NULL DEFAULT 0,
    spent_cents INTEGER NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    payment_provider TEXT,
    external_checkout_id TEXT,
    external_payment_ref TEXT,
    paid_at TIMESTAMPTZ,
    impressions_count INTEGER NOT NULL DEFAULT 0,
    clicks_count INTEGER NOT NULL DEFAULT 0,
    rsvps_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_campaigns_event ON promotion_campaigns(event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_campaigns_owner ON promotion_campaigns(owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_campaigns_status_window ON promotion_campaigns(status, starts_at, ends_at)`,
  `CREATE TABLE IF NOT EXISTS user_signals (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    anon_id TEXT,
    event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
    campaign_id TEXT REFERENCES promotion_campaigns(id) ON DELETE SET NULL,
    signal_type TEXT NOT NULL,
    category TEXT,
    neighborhood TEXT,
    surface TEXT NOT NULL DEFAULT 'discover',
    platform TEXT NOT NULL DEFAULT 'web',
    metadata_json TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_signals_user_created ON user_signals(user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_user_signals_anon_created ON user_signals(anon_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_user_signals_event_type ON user_signals(event_id, signal_type)`,
  `CREATE INDEX IF NOT EXISTS idx_user_signals_campaign_type ON user_signals(campaign_id, signal_type)`,
  `CREATE TABLE IF NOT EXISTS campaign_ledger_events (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES promotion_campaigns(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    viewer_key TEXT,
    surface TEXT,
    platform TEXT,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    dedupe_key TEXT,
    metadata_json TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_ledger_dedupe ON campaign_ledger_events(dedupe_key)`,
  `CREATE INDEX IF NOT EXISTS idx_campaign_ledger_campaign_created ON campaign_ledger_events(campaign_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_campaign_ledger_viewer_event ON campaign_ledger_events(viewer_key, event_id, created_at)`,
  // --- Payments core & ticketing ---
  `ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS offer_expires_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS payout_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    external_account_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'onboarding',
    charges_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    display_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_accounts_external ON payout_accounts(provider, external_account_id)`,
  `CREATE TABLE IF NOT EXISTS payment_customers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    external_customer_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_customers_user_provider ON payment_customers(user_id, provider)`,
  `CREATE TABLE IF NOT EXISTS saved_payment_methods (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    external_payment_method_id TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'card',
    brand TEXT NOT NULL DEFAULT 'unknown',
    last4 TEXT NOT NULL,
    exp_month INTEGER NOT NULL,
    exp_year INTEGER NOT NULL,
    holder_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_saved_payment_methods_user ON saved_payment_methods(user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_saved_payment_methods_external ON saved_payment_methods(provider, external_payment_method_id)`,
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    payer_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    payout_account_id TEXT REFERENCES payout_accounts(id) ON DELETE SET NULL,
    provider TEXT NOT NULL,
    method TEXT NOT NULL,
    status TEXT NOT NULL,
    currency TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    base_amount_cents INTEGER NOT NULL,
    platform_fee_cents INTEGER NOT NULL DEFAULT 0,
    processing_fee_cents INTEGER NOT NULL DEFAULT 0,
    installments INTEGER NOT NULL DEFAULT 1,
    interest_cents INTEGER NOT NULL DEFAULT 0,
    refunded_cents INTEGER NOT NULL DEFAULT 0,
    saved_payment_method_id TEXT,
    card_brand TEXT,
    card_last4 TEXT,
    external_payment_id TEXT,
    next_action_json TEXT,
    failure_code TEXT,
    failure_message TEXT,
    idempotency_key TEXT NOT NULL UNIQUE,
    metadata_json TEXT,
    succeeded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payments_reference ON payments(purpose, reference_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_payer ON payments(payer_user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_external ON payments(provider, external_payment_id)`,
  `CREATE TABLE IF NOT EXISTS payment_refunds (
    id TEXT PRIMARY KEY,
    payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL,
    platform_fee_refund_cents INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    external_refund_id TEXT,
    requested_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    failure_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payment_refunds_payment ON payment_refunds(payment_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_refunds_external ON payment_refunds(external_refund_id)`,
  `CREATE TABLE IF NOT EXISTS payment_webhook_events (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    external_event_id TEXT NOT NULL,
    type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'received',
    error TEXT,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_webhook_events_external ON payment_webhook_events(provider, external_event_id)`,
  `CREATE TABLE IF NOT EXISTS event_ticket_types (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'BRL',
    capacity INTEGER,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_event_ticket_types_event ON event_ticket_types(event_id)`,
  `CREATE TABLE IF NOT EXISTS ticket_orders (
    id TEXT PRIMARY KEY,
    event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
    event_title TEXT NOT NULL,
    ticket_type_id TEXT REFERENCES event_ticket_types(id) ON DELETE SET NULL,
    ticket_type_name TEXT NOT NULL,
    buyer_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price_cents INTEGER NOT NULL,
    subtotal_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    platform_fee_bps INTEGER NOT NULL,
    platform_fee_cents INTEGER NOT NULL,
    refund_policy TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'direct',
    hold_expires_at TIMESTAMPTZ,
    current_payment_id TEXT,
    rsvp_id TEXT,
    paid_at TIMESTAMPTZ,
    refunded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ticket_orders_event_status ON ticket_orders(event_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_ticket_orders_buyer ON ticket_orders(buyer_user_id)`,
  // --- Communities & In-App Notifications ---
  `CREATE TABLE IF NOT EXISTS communities (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    tagline TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    rules TEXT NOT NULL DEFAULT '',
    links_json TEXT NOT NULL DEFAULT '[]',
    category TEXT NOT NULL DEFAULT 'community',
    home_city TEXT NOT NULL DEFAULT '',
    home_latitude DOUBLE PRECISION,
    home_longitude DOUBLE PRECISION,
    visibility TEXT NOT NULL DEFAULT 'public',
    posting_mode TEXT NOT NULL DEFAULT 'all_members',
    accent TEXT NOT NULL DEFAULT 'hibisco',
    cover_url TEXT,
    cover_preset TEXT NOT NULL DEFAULT 'sunset-poster',
    avatar_url TEXT,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    archived_at TIMESTAMPTZ,
    search_text TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_communities_owner ON communities(owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_communities_visibility ON communities(visibility)`,
  `CREATE INDEX IF NOT EXISTS idx_communities_category ON communities(category)`,
  `CREATE INDEX IF NOT EXISTS idx_communities_search_tsv ON communities USING GIN (to_tsvector('simple', search_text))`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS community_id TEXT REFERENCES communities(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS idx_events_community ON events(community_id)`,
  `ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS community_id TEXT REFERENCES communities(id) ON DELETE CASCADE`,
  `DROP INDEX IF EXISTS idx_payout_accounts_user_provider`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_accounts_personal_provider ON payout_accounts(user_id, provider) WHERE community_id IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_accounts_community_provider ON payout_accounts(community_id, provider) WHERE community_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS community_slug_redirects (
    old_slug TEXT PRIMARY KEY,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_slug_redirects_community ON community_slug_redirects(community_id)`,
  `CREATE TABLE IF NOT EXISTS community_members (
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    muted BOOLEAN NOT NULL DEFAULT FALSE,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (community_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_members_user ON community_members(user_id)`,
  `CREATE TABLE IF NOT EXISTS community_join_requests (
    id TEXT PRIMARY KEY,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_community_join_requests_pair ON community_join_requests(community_id, user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_community_join_requests_community_status ON community_join_requests(community_id, status)`,
  `CREATE TABLE IF NOT EXISTS community_bans (
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    banned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (community_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS community_invite_links (
    id TEXT PRIMARY KEY,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ,
    max_uses INTEGER,
    use_count INTEGER NOT NULL DEFAULT 0,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_invite_links_community ON community_invite_links(community_id)`,
  `CREATE TABLE IF NOT EXISTS community_invites (
    id TEXT PRIMARY KEY,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    responded_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_invites_community ON community_invites(community_id)`,
  `CREATE INDEX IF NOT EXISTS idx_community_invites_invitee ON community_invites(invitee_user_id, status)`,
  `CREATE TABLE IF NOT EXISTS community_posts (
    id TEXT PRIMARY KEY,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'thread',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    images_json TEXT NOT NULL DEFAULT '[]',
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    locked BOOLEAN NOT NULL DEFAULT FALSE,
    poll_allow_multiple BOOLEAN NOT NULL DEFAULT FALSE,
    poll_closes_at TIMESTAMPTZ,
    poll_hide_results BOOLEAN NOT NULL DEFAULT FALSE,
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    deleted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_posts_community_activity ON community_posts(community_id, pinned, last_activity_at)`,
  `CREATE TABLE IF NOT EXISTS community_poll_options (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_poll_options_post ON community_poll_options(post_id)`,
  `CREATE TABLE IF NOT EXISTS community_poll_votes (
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    option_id TEXT NOT NULL REFERENCES community_poll_options(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, option_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS community_post_replies (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    image_url TEXT,
    deleted_at TIMESTAMPTZ,
    deleted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_post_replies_post ON community_post_replies(post_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS community_post_reactions (
    post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id, emoji)
  )`,
  `CREATE TABLE IF NOT EXISTS community_reports (
    id TEXT PRIMARY KEY,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    post_id TEXT REFERENCES community_posts(id) ON DELETE CASCADE,
    reply_id TEXT REFERENCES community_post_replies(id) ON DELETE CASCADE,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_community_reports_community ON community_reports(community_id, status)`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    community_id TEXT REFERENCES communities(id) ON DELETE CASCADE,
    event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
    post_id TEXT REFERENCES community_posts(id) ON DELETE CASCADE,
    link_path TEXT NOT NULL,
    metadata_json TEXT,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, read_at)`,
  // --- Trust & Safety: platform reports, blocking, suspension, admin takedowns ---
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS suspension_reason TEXT`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ`,
  `ALTER TABLE communities ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    details TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    resolution TEXT,
    moderator_note TEXT,
    resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_open_per_reporter ON reports(reporter_id, target_type, target_id) WHERE status = 'open'`,
  `CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports(status, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_reports_target ON reports(target_type, target_id)`,
  `CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_id)`,
];

export async function ensureSchema(db: AppDb): Promise<void> {
  for (const statement of SCHEMA_STATEMENTS) {
    await db.execute(sql.raw(statement));
  }

  // Backfill normalized search_text for any pre-existing events created before the column existed
  const missingSearchRows = await db
    .select({
      id: schema.events.id,
      title: schema.events.title,
      venueName: schema.events.venueName,
      neighborhood: schema.events.neighborhood,
      description: schema.events.description,
      category: schema.events.category,
      hostDisplayName: schema.users.displayName,
      hostHandle: schema.users.handle,
    })
    .from(schema.events)
    .leftJoin(schema.users, eq(schema.events.hostId, schema.users.id))
    .where(eq(schema.events.searchText, ""));

  for (const row of missingSearchRows) {
    const searchText = buildEventSearchText({
      title: row.title,
      venueName: row.venueName,
      neighborhood: row.neighborhood,
      description: row.description,
      category: row.category as EventCategory,
      hostDisplayName: row.hostDisplayName,
      hostHandle: row.hostHandle,
    });
    if (searchText) {
      await db
        .update(schema.events)
        .set({ searchText })
        .where(eq(schema.events.id, row.id));
    }
  }
}

export async function createDatabase(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
  inMemory?: boolean;
}): Promise<DatabaseBundle> {
  const url = options?.databaseUrl ?? process.env.DATABASE_URL;
  if (!options?.inMemory && url && (url.startsWith("postgres://") || url.startsWith("postgresql://"))) {
    const client = postgres(url, { max: 10 });
    const db = drizzlePostgres(client, { schema });
    await ensureSchema(db);
    return {
      db,
      driver: "postgres",
      close: async () => {
        await client.end({ timeout: 5 });
      },
    };
  }

  let pglite: PGlite;
  if (options?.inMemory || process.env.NODE_ENV === "test") {
    pglite = new PGlite();
  } else {
    const dataDir = options?.pgliteDir ?? path.resolve(process.cwd(), ".data/pgdata");
    mkdirSync(dataDir, { recursive: true });
    pglite = new PGlite(dataDir);
  }
  const db = drizzlePglite(pglite, { schema });
  await ensureSchema(db);
  return {
    db,
    driver: "pglite",
    close: async () => {
      await pglite.close();
    },
  };
}
