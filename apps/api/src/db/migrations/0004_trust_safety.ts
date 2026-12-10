import type { Migration } from "./runner.js";

/** Platform reports, user blocking, account suspension and admin takedowns. */
export const trustSafety: Migration = {
  id: 4,
  name: "trust_safety",
  up: [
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
  ],
};
