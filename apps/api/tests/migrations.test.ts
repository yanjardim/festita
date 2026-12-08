import { afterEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDatabase, openDatabase, type AppDb, type DatabaseBundle } from "../src/db/client.js";
import { MIGRATIONS } from "../src/db/migrations/index.js";
import { BASELINE_STATEMENTS } from "../src/db/migrations/0001_baseline.js";
import {
  MigrationChecksumError,
  migrate,
  migrationStatus,
  type Migration,
} from "../src/db/migrations/runner.js";

async function rows<T>(db: AppDb, query: string): Promise<T[]> {
  const result = (await db.execute(sql.raw(query))) as unknown;
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

async function recorded(db: AppDb): Promise<Array<{ id: number; name: string; checksum: string; applied_at: unknown }>> {
  return rows(db, `SELECT id, name, checksum, applied_at FROM schema_migrations ORDER BY id`);
}

async function tableExists(db: AppDb, table: string): Promise<boolean> {
  const [row] = await rows<{ oid: string | null }>(db, `SELECT to_regclass('public.${table}')::text AS oid`);
  return row?.oid != null;
}

const silent = () => {};

/** Each migration appends its id to a probe table, so tests can observe what ran and in which order. */
function probe(id: number, name = `probe_${id}`): Migration {
  return {
    id,
    name,
    up: [
      `CREATE TABLE IF NOT EXISTS migration_probe (seq SERIAL PRIMARY KEY, migration_id INTEGER NOT NULL)`,
      `INSERT INTO migration_probe (migration_id) VALUES (${id})`,
    ],
  };
}

async function probeLog(db: AppDb): Promise<number[]> {
  const log = await rows<{ migration_id: number }>(db, `SELECT migration_id FROM migration_probe ORDER BY seq`);
  return log.map((r) => Number(r.migration_id));
}

// Every test boots its own PGlite (~2s idle, much more on a loaded machine).
describe("versioned migrations", { timeout: 30_000 }, () => {
  let bundle: DatabaseBundle | undefined;

  afterEach(async () => {
    await bundle?.close();
    bundle = undefined;
  });

  async function emptyDb(): Promise<AppDb> {
    bundle = await openDatabase({ inMemory: true });
    return bundle.db;
  }

  it("migrates a fresh database and records every migration", async () => {
    const db = await emptyDb();

    const result = await migrate(db, { log: silent });

    expect(result.applied).toEqual(MIGRATIONS.map((m) => m.name));
    expect(await tableExists(db, "users")).toBe(true);
    expect(await tableExists(db, "notifications")).toBe(true);
    const history = await recorded(db);
    expect(history.map((r) => Number(r.id))).toEqual(MIGRATIONS.map((m) => m.id));
    expect(history[0]?.name).toBe("baseline");
    expect(history.every((r) => /^[0-9a-f]{64}$/.test(r.checksum))).toBe(true);
  });

  it("0005 creates the cookieless analytics tables", async () => {
    const db = await emptyDb();
    await migrate(db, { log: silent });

    expect(MIGRATIONS.find((m) => m.id === 5)?.name).toBe("analytics");
    expect(await tableExists(db, "analytics_events")).toBe(true);
    expect(await tableExists(db, "analytics_salts")).toBe(true);
    const columns = await rows<{ column_name: string }>(
      db,
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'analytics_events' ORDER BY column_name`,
    );
    const names = columns.map((c) => c.column_name);
    expect(names).toEqual(
      expect.arrayContaining(["name", "path", "props", "platform", "signed_in", "visitor_hash", "occurred_at"]),
    );
    // Nothing that could identify a person.
    for (const forbidden of ["user_id", "email", "ip", "user_agent", "query"]) expect(names).not.toContain(forbidden);
  });

  it("is a no-op when re-run", async () => {
    const db = await emptyDb();
    await migrate(db, { log: silent });
    const before = await recorded(db);

    const second = await migrate(db, { log: silent });

    expect(second.applied).toEqual([]);
    expect(await recorded(db)).toEqual(before);
  });

  it("adopts a database created by the old boot-time statements without losing data", async () => {
    const db = await emptyDb();
    for (const statement of BASELINE_STATEMENTS) {
      await db.execute(sql.raw(statement));
    }
    await db.execute(
      sql.raw(`INSERT INTO users (id, email, handle, display_name, calendar_token)
               VALUES ('u1', 'ana@example.com', 'ana', 'Ana Souza', 'tok-1')`),
    );
    await db.execute(
      sql.raw(`INSERT INTO events (id, slug, host_id, title, category, starts_at, venue_name, neighborhood, address,
                                   latitude, longitude, visibility, search_text)
               VALUES ('e1', 'rooftop-samba', 'u1', 'Rooftop Samba', 'music', NOW(), 'Terraço', 'Lapa', 'Rua X',
                       -22.9, -43.2, 'public', '')`),
    );

    const result = await migrate(db, { log: silent });

    expect(result.applied).toEqual(MIGRATIONS.map((m) => m.name));
    const [user] = await rows<{ email: string }>(db, `SELECT email FROM users WHERE id = 'u1'`);
    expect(user?.email).toBe("ana@example.com");
    // 0002 backfills search_text for events written before the column was populated
    const [event] = await rows<{ search_text: string }>(db, `SELECT search_text FROM events WHERE id = 'e1'`);
    expect(event?.search_text).toContain("rooftop samba");
    expect(event?.search_text).toContain("ana souza");
  });

  it("applies migrations in id order, each exactly once", async () => {
    const db = await emptyDb();

    await migrate(db, { migrations: [probe(1), probe(2)], log: silent });
    const result = await migrate(db, { migrations: [probe(1), probe(2), probe(3), probe(4)], log: silent });

    expect(result.applied).toEqual(["probe_3", "probe_4"]);
    expect(await probeLog(db)).toEqual([1, 2, 3, 4]);
  });

  it("refuses a migration list that is not strictly ascending", async () => {
    const db = await emptyDb();

    await expect(migrate(db, { migrations: [probe(2), probe(1)], log: silent })).rejects.toThrow(/ascending/);
    await expect(migrate(db, { migrations: [probe(1), probe(1, "dupe")], log: silent })).rejects.toThrow(/ascending/);
  });

  it("refuses to apply a pending migration older than the latest applied one", async () => {
    const db = await emptyDb();
    await migrate(db, { migrations: [probe(1), probe(3)], log: silent });

    await expect(
      migrate(db, { migrations: [probe(1), probe(2), probe(3)], log: silent }),
    ).rejects.toThrow(/0002_probe_2.*older than.*0003/);
    expect(await probeLog(db)).toEqual([1, 3]);
  });

  it("throws loudly when an applied migration was edited", async () => {
    const db = await emptyDb();
    await migrate(db, { migrations: [probe(1), probe(2)], log: silent });
    const edited: Migration = { ...probe(1), up: [...(probe(1).up as string[]), `SELECT 1`] };

    const attempt = migrate(db, { migrations: [edited, probe(2), probe(3)], log: silent });

    await expect(attempt).rejects.toBeInstanceOf(MigrationChecksumError);
    await expect(attempt).rejects.toThrow(/0001_probe_1/);
    expect(await probeLog(db)).toEqual([1, 2]);
  });

  it("ignores whitespace-only reformatting of an applied migration", async () => {
    const db = await emptyDb();
    await migrate(db, { migrations: [probe(1)], log: silent });
    const reformatted: Migration = {
      ...probe(1),
      up: (probe(1).up as string[]).map((s) => `\n    ${s.replace(/ /g, "  ")}\n`),
    };

    await expect(migrate(db, { migrations: [reformatted], log: silent })).resolves.toEqual({ applied: [] });
  });

  it("rolls back and does not record a migration that fails", async () => {
    const db = await emptyDb();
    const broken: Migration = {
      id: 2,
      name: "broken",
      up: [`CREATE TABLE half_done (id INTEGER)`, `SELECT * FROM table_that_does_not_exist`],
    };

    await expect(migrate(db, { migrations: [probe(1), broken], log: silent })).rejects.toThrow(/0002_broken/);

    expect((await recorded(db)).map((r) => r.name)).toEqual(["probe_1"]);
    expect(await tableExists(db, "half_done")).toBe(false);
  });

  it("runs code migrations with a query helper inside the transaction", async () => {
    const db = await emptyDb();
    const codeMigration: Migration = {
      id: 2,
      name: "code",
      up: async (q) => {
        const found = await q<{ migration_id: number }>(sql`SELECT migration_id FROM migration_probe`);
        await q(sql`INSERT INTO migration_probe (migration_id) VALUES (${found.length * 100})`);
      },
    };

    await migrate(db, { migrations: [probe(1), codeMigration], log: silent });

    expect(await probeLog(db)).toEqual([1, 100]);
  });

  it("serializes concurrent runners so each migration applies once", async () => {
    const db = await emptyDb();
    const list = [probe(1), probe(2), probe(3)];

    const results = await Promise.all([
      migrate(db, { migrations: list, log: silent }),
      migrate(db, { migrations: list, log: silent }),
    ]);

    expect(await probeLog(db)).toEqual([1, 2, 3]);
    expect(results.flatMap((r) => r.applied).sort()).toEqual(["probe_1", "probe_2", "probe_3"]);
  });

  it("reports applied, pending, edited and unknown migrations in status", async () => {
    const db = await emptyDb();
    expect(await migrationStatus(db, { migrations: [probe(1)] })).toEqual({
      applied: [],
      pending: [{ id: 1, name: "probe_1" }],
      mismatched: [],
      unknown: [],
    });

    await migrate(db, { migrations: [probe(1), probe(2), probe(5)], log: silent });
    const edited: Migration = { ...probe(2), up: [`SELECT 2`] };
    const status = await migrationStatus(db, { migrations: [probe(1), edited, probe(3)] });

    expect(status.applied.map((m) => m.name)).toEqual(["probe_1", "probe_2"]);
    expect(status.pending).toEqual([{ id: 3, name: "probe_3" }]);
    expect(status.mismatched.map((m) => m.name)).toEqual(["probe_2"]);
    expect(status.unknown.map((m) => m.name)).toEqual(["probe_5"]);
  });

  it("createDatabase refuses to start with pending migrations when migrate-on-boot is off", async () => {
    await expect(createDatabase({ inMemory: true, migrateOnBoot: false })).rejects.toThrow(/pending/i);
  });

  it("createDatabase migrates on boot by default", async () => {
    bundle = await createDatabase({ inMemory: true });

    const status = await migrationStatus(bundle.db);

    expect(status.pending).toEqual([]);
    expect(status.applied.map((m) => m.id)).toEqual(MIGRATIONS.map((m) => m.id));
  });
});
