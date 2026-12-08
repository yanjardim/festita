# Database & migrations

The API runs on Postgres 17 + PostGIS in production and on embedded PGlite locally and in
tests (`apps/api/.data/pgdata`, or `PGLITE_DATA_DIR`). Both get their schema from the same
**versioned migrations** in `apps/api/src/db/migrations/`.

## How it works

- Each migration is a TypeScript module, `NNNN_short_name.ts`, exporting a `Migration`:
  `{ id, name, up }`. `up` is a list of SQL statements, or an async function for data
  migrations that need code.
- `migrations/index.ts` lists them in order. There is no filesystem globbing, so they work
  unchanged under tsx and in Docker.
- Applied migrations are recorded in `schema_migrations (id, name, checksum, applied_at)`.
  The runner applies the pending ones in id order, **each in its own transaction**: a
  migration that fails is rolled back and not recorded.
- Before running anything, the runner checks every applied migration against the code. If
  one was edited (its SQL checksum or its name changed), it throws
  `MigrationChecksumError` and applies nothing. Whitespace-only reformatting is ignored.
- Each step takes `pg_advisory_xact_lock`, so several API instances can boot at once and
  only one applies a given migration.
- `0001_baseline` is the schema as it stood when migrations were introduced (the old
  boot-time `SCHEMA_STATEMENTS`). It is idempotent, so it applies cleanly to databases that
  were created before migrations existed.

## Commands

```bash
pnpm --filter @festita/api db:migrate          # apply pending migrations
pnpm --filter @festita/api db:migrate:status   # list applied / pending; exits 1 if anything is pending or edited
```

Both use `DATABASE_URL` when set, and the local PGlite dir otherwise. PGlite allows only one
process per data dir, so stop the dev API before you run them locally.

**On boot**, the API applies pending migrations before seeding. To run migrations as a
separate release step instead, set `MIGRATE_ON_BOOT=false`. The API then only checks the
schema, and refuses to start if a migration is pending or was edited.

## Adding a migration

1. Create `apps/api/src/db/migrations/NNNN_what_it_does.ts` with the next free id:

   ```ts
   import type { Migration } from "./runner.js";

   export const addEventTags: Migration = {
     id: 3,
     name: "add_event_tags",
     up: [
       `ALTER TABLE events ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}'`,
       `CREATE INDEX IF NOT EXISTS idx_events_tags ON events USING GIN (tags)`,
     ],
   };
   ```

2. Append it to `MIGRATIONS` in `migrations/index.ts`.
3. Update `schema.ts` (the Drizzle model the app queries through) to match. The migration
   changes the database; `schema.ts` only describes it.
4. Run `pnpm --filter @festita/api test`. Every test database is built from the
   migrations, so a broken migration fails the whole suite.

### Rules

- **Never edit, reorder or delete a migration once it has been merged.** Fix a mistake with
  a new migration. Editing an applied one makes every API instance refuse to start.
- **Use the next free id.** The runner refuses a pending migration whose id is lower than
  one already applied. If two branches both took the same number, the second to merge
  renumbers.
- **Keep changes additive and backwards-compatible.** During a deploy, the old version of
  the API is still serving traffic on the new schema. Add nullable columns, or columns with
  defaults, plus new tables and indexes. To rename or drop something, expand and contract:
  add the new shape, deploy code that writes both and reads the new one, backfill, and only
  in a later release drop the old shape.
- **Prefer SQL `up` lists.** They are checksummed. A function `up` is checksummed only by id
  and name, so use it only for data backfills that need app code, and query fixed columns
  with raw SQL rather than through `schema.ts`, which will keep changing.
- **Prefer `IF NOT EXISTS` / `IF EXISTS`** for DDL. It costs nothing, and it keeps the
  migration safe on databases that got the change some other way (for example, a dev DB
  that ran a feature branch).
- **Mind locks on big tables.** Each migration runs in one transaction, so
  `CREATE INDEX CONCURRENTLY` is not available, and `ALTER TABLE` takes an exclusive lock
  for its duration. Adding a column with a constant default is instant on Postgres 11+;
  rewriting a large table is not.

### Rolling forward

There are no down migrations. If a migration fails in production, its transaction rolls
back, nothing is recorded, and the API refuses to start (or `db:migrate` exits 1). Fix it
in a new commit: correct the failing migration if it was never applied anywhere, otherwise
add a follow-up migration. Then redeploy. If a release must be reverted, the previous build
keeps running against the newer schema: unknown migrations only log a warning, which is
another reason to keep changes backwards-compatible.

### Local dev databases

If you switch between branches with different migrations, the runner may report an
applied migration as edited or unknown. Your local data is disposable, so delete
`apps/api/.data/pgdata` and restart; the API recreates and reseeds it.
