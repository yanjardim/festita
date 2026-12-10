import { createHash } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import type { AppDb } from "../client.js";

/**
 * Runs one query inside the migration's transaction and returns its rows, whatever
 * the driver (PGlite and postgres-js shape results differently).
 */
export type MigrationQuery = <T = Record<string, unknown>>(query: SQL | string) => Promise<T[]>;

export interface Migration {
  /** Positive integer, strictly ascending across `MIGRATIONS`; never reused. */
  id: number;
  /** snake_case; matches the file name after the number. */
  name: string;
  /**
   * SQL statements run in order, or a function for data migrations that need code.
   * SQL migrations are checksummed (whitespace-insensitive); for function migrations
   * only the id and name are, so keep them small and never edit them once shipped.
   */
  up: readonly string[] | ((query: MigrationQuery) => Promise<void>);
}

export interface MigrationStatus {
  /** Recorded in the database and present in the code (including mismatched ones). */
  applied: Array<{ id: number; name: string; appliedAt: Date }>;
  /** In the code, not yet recorded. */
  pending: Array<{ id: number; name: string }>;
  /** Recorded with a different name or checksum than the code has now. */
  mismatched: Array<{ id: number; name: string }>;
  /** Recorded in the database but absent from the code (e.g. a newer deploy ran them). */
  unknown: Array<{ id: number; name: string; appliedAt: Date }>;
}

/** An applied migration no longer matches its source: someone edited a shipped migration. */
export class MigrationChecksumError extends Error {
  override name = "MigrationChecksumError";
}

interface Options {
  /** Defaults to the app's `MIGRATIONS`. */
  migrations?: readonly Migration[];
}

/**
 * Applies pending migrations in id order, one transaction each, recording them in
 * `schema_migrations`. Safe to call on every boot and from several processes at
 * once: each step holds a transaction-scoped advisory lock and re-checks what is
 * already applied. Throws (applying nothing) if an applied migration was edited, the
 * list isn't strictly ascending, or a pending migration is older than one already
 * applied. A failing migration rolls back and is not recorded.
 */
export async function migrate(
  db: AppDb,
  options: Options & { log?: (message: string) => void } = {},
): Promise<{ applied: string[] }> {
  const migrations = await resolveMigrations(options.migrations);
  const log = options.log ?? ((message: string) => console.log(`[festita-api] ${message}`));

  await inTransaction(db, async (query) => {
    await lock(query);
    await query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  });

  const records = await readRecords(db);
  const status = compare(migrations, records);
  assertNoMismatches(status);
  if (status.unknown.length > 0) {
    log(
      `warning: database has migrations this build does not know about (${status.unknown
        .map(label)
        .join(", ")}); was a newer version deployed?`,
    );
  }
  const latestApplied = Math.max(0, ...records.map((r) => r.id));
  const tooOld = status.pending.find((m) => m.id < latestApplied);
  if (tooOld) {
    throw new Error(
      `Pending migration ${label(tooOld)} is older than ${label(
        records.find((r) => r.id === latestApplied)!,
      )}, which is already applied. Give it the next free id instead.`,
    );
  }

  const applied: string[] = [];
  for (const pending of status.pending) {
    const migration = migrations.find((m) => m.id === pending.id)!;
    const startedAt = Date.now();
    const ran = await inTransaction(db, async (query) => {
      await lock(query);
      const [existing] = await query<{ name: string; checksum: string }>(
        sql`SELECT name, checksum FROM schema_migrations WHERE id = ${migration.id}`,
      );
      if (existing) {
        // Another process applied it while we waited for the lock.
        assertNoMismatches(compare([migration], [{ id: migration.id, ...existing, appliedAt: new Date() }]));
        return false;
      }
      try {
        if (typeof migration.up === "function") {
          await migration.up(query);
        } else {
          for (const statement of migration.up) await query(statement);
        }
      } catch (error) {
        throw new Error(`Migration ${label(migration)} failed: ${(error as Error).message}`, { cause: error });
      }
      await query(
        sql`INSERT INTO schema_migrations (id, name, checksum) VALUES (${migration.id}, ${migration.name}, ${checksum(migration)})`,
      );
      return true;
    });
    if (ran) {
      applied.push(migration.name);
      log(`applied migration ${label(migration)} (${Date.now() - startedAt}ms)`);
    }
  }
  return { applied };
}

/** Compares the code's migrations with what the database has recorded. Read-only. */
export async function migrationStatus(db: AppDb, options: Options = {}): Promise<MigrationStatus> {
  const migrations = await resolveMigrations(options.migrations);
  return compare(migrations, await readRecords(db));
}

// ---------------------------------------------------------------------------

interface MigrationRecord {
  id: number;
  name: string;
  checksum: string;
  appliedAt: Date;
}

/** Any constant works; this keeps the key readable in pg_locks. */
const LOCK_KEY = sql`hashtext('festita:schema_migrations')`;

async function lock(query: MigrationQuery): Promise<void> {
  await query(sql`SELECT pg_advisory_xact_lock(${LOCK_KEY})`);
}

async function resolveMigrations(list: readonly Migration[] | undefined): Promise<readonly Migration[]> {
  const migrations = list ?? (await import("./index.js")).MIGRATIONS;
  for (let i = 0; i < migrations.length; i++) {
    const m = migrations[i]!;
    if (!Number.isInteger(m.id) || m.id < 1) throw new Error(`Migration ${label(m)} needs a positive integer id`);
    if (i > 0 && m.id <= migrations[i - 1]!.id) {
      throw new Error(
        `Migrations must be listed in strictly ascending id order: ${label(migrations[i - 1]!)} is followed by ${label(m)}`,
      );
    }
  }
  return migrations;
}

async function readRecords(db: AppDb): Promise<MigrationRecord[]> {
  const query = queryFor(db);
  const [table] = await query<{ oid: string | null }>(sql`SELECT to_regclass('schema_migrations')::text AS oid`);
  if (!table?.oid) return [];
  const rows = await query<{ id: number; name: string; checksum: string; applied_at: Date | string }>(
    sql`SELECT id, name, checksum, applied_at FROM schema_migrations ORDER BY id`,
  );
  return rows.map((r) => ({ id: Number(r.id), name: r.name, checksum: r.checksum, appliedAt: new Date(r.applied_at) }));
}

function compare(migrations: readonly Migration[], records: readonly MigrationRecord[]): MigrationStatus {
  const recordById = new Map(records.map((r) => [r.id, r]));
  const knownIds = new Set(migrations.map((m) => m.id));
  const status: MigrationStatus = { applied: [], pending: [], mismatched: [], unknown: [] };
  for (const m of migrations) {
    const record = recordById.get(m.id);
    if (!record) {
      status.pending.push({ id: m.id, name: m.name });
      continue;
    }
    status.applied.push({ id: m.id, name: m.name, appliedAt: record.appliedAt });
    if (record.name !== m.name || record.checksum !== checksum(m)) {
      status.mismatched.push({ id: m.id, name: m.name });
    }
  }
  for (const r of records) {
    if (!knownIds.has(r.id)) status.unknown.push({ id: r.id, name: r.name, appliedAt: r.appliedAt });
  }
  return status;
}

function assertNoMismatches(status: MigrationStatus): void {
  if (status.mismatched.length === 0) return;
  throw new MigrationChecksumError(
    `Applied migration(s) ${status.mismatched.map(label).join(", ")} no longer match what the database recorded. ` +
      `Never edit a migration after it has been applied: revert the edit and add a new migration instead. ` +
      `(Local dev database from another branch? Delete apps/api/.data/pgdata.)`,
  );
}

function checksum(migration: Migration): string {
  const body =
    typeof migration.up === "function"
      ? { kind: "code", name: migration.name }
      : { kind: "sql", statements: migration.up.map((s) => s.replace(/\s+/g, " ").trim()) };
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

function label(m: { id: number; name: string }): string {
  return `${String(m.id).padStart(4, "0")}_${m.name}`;
}

interface Executor {
  execute(query: SQL): Promise<unknown>;
}

function queryFor(executor: Executor): MigrationQuery {
  return async <T>(query: SQL | string) => {
    const result = await executor.execute(typeof query === "string" ? sql.raw(query) : query);
    // postgres-js returns an array of rows; PGlite returns { rows }.
    return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
  };
}

function inTransaction<T>(db: AppDb, fn: (query: MigrationQuery) => Promise<T>): Promise<T> {
  // Both drivers expose the same transaction API; the cast sidesteps the uncallable union signature.
  const transactional = db as unknown as { transaction<R>(fn: (tx: Executor) => Promise<R>): Promise<R> };
  return transactional.transaction((tx) => fn(queryFor(tx)));
}
