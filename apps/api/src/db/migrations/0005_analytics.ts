import type { Migration } from "./runner.js";

/**
 * First-party, cookieless product analytics.
 *
 * `analytics_events` holds no user ids, emails, IPs, user agents or query strings: only the
 * event name, a normalized route path, bounded props, the platform, a signed-in flag and a
 * visitor hash that rotates every UTC day. `analytics_salts` keeps the current day's random
 * salt so restarts on the same day hash visitors the same way; older salts are deleted.
 */
export const analytics: Migration = {
  id: 5,
  name: "analytics",
  up: [
    `CREATE TABLE IF NOT EXISTS analytics_events (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props JSONB NOT NULL DEFAULT '{}'::jsonb,
  platform TEXT NOT NULL DEFAULT 'web',
  signed_in BOOLEAN NOT NULL DEFAULT FALSE,
  visitor_hash TEXT,
  origin TEXT NOT NULL DEFAULT 'client',
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
    `CREATE INDEX IF NOT EXISTS idx_analytics_events_occurred ON analytics_events(occurred_at)`,
    `CREATE INDEX IF NOT EXISTS idx_analytics_events_name_occurred ON analytics_events(name, occurred_at)`,
    `CREATE TABLE IF NOT EXISTS analytics_salts (
  day DATE PRIMARY KEY,
  salt TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`,
  ],
};
