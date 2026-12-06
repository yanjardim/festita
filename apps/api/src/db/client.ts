import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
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
    calendar_token TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS image TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_events_starts_at ON events(starts_at)`,
  `CREATE INDEX IF NOT EXISTS idx_events_geo ON events(latitude, longitude)`,
  `CREATE INDEX IF NOT EXISTS idx_events_host ON events(host_id)`,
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
];

export async function ensureSchema(db: AppDb): Promise<void> {
  for (const statement of SCHEMA_STATEMENTS) {
    await db.execute(sql.raw(statement));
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
