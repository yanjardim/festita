import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";
import { migrate, migrationStatus } from "./migrations/runner.js";

export type AppDb = PgliteDatabase<typeof schema> | PostgresJsDatabase<typeof schema>;

export interface DatabaseBundle {
  db: AppDb;
  driver: "pglite" | "postgres";
  close: () => Promise<void>;
}

export interface OpenDatabaseOptions {
  /** Postgres URL; defaults to `DATABASE_URL`. Without one, embedded PGlite is used. */
  databaseUrl?: string;
  /** PGlite data directory; defaults to `PGLITE_DATA_DIR` or `<cwd>/.data/pgdata`. */
  pgliteDir?: string;
  /** Use a throwaway in-memory PGlite (also forced when NODE_ENV=test). */
  inMemory?: boolean;
}

/**
 * Connects to the database without touching its schema. Used by the migration CLI;
 * the app should use {@link createDatabase}.
 */
export async function openDatabase(options?: OpenDatabaseOptions): Promise<DatabaseBundle> {
  const url = options?.databaseUrl ?? process.env.DATABASE_URL;
  if (!options?.inMemory && url && (url.startsWith("postgres://") || url.startsWith("postgresql://"))) {
    const client = postgres(url, { max: 10, onnotice: () => {} });
    const db = drizzlePostgres(client, { schema });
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
    const dataDir =
      options?.pgliteDir ?? process.env.PGLITE_DATA_DIR ?? path.resolve(process.cwd(), ".data/pgdata");
    mkdirSync(dataDir, { recursive: true });
    pglite = new PGlite(dataDir);
  }
  const db = drizzlePglite(pglite, { schema });
  return {
    db,
    driver: "pglite",
    close: async () => {
      await pglite.close();
    },
  };
}

/**
 * Opens the database and brings its schema up to date.
 *
 * With `migrateOnBoot` (default: `MIGRATE_ON_BOOT` env, true unless set to "false")
 * pending migrations are applied. Otherwise the schema is only checked, and this
 * throws if any migration is pending or was edited after being applied — run
 * `pnpm --filter @festita/api db:migrate` first.
 */
export async function createDatabase(
  options?: OpenDatabaseOptions & { migrateOnBoot?: boolean },
): Promise<DatabaseBundle> {
  const migrateOnBoot = options?.migrateOnBoot ?? process.env.MIGRATE_ON_BOOT !== "false";
  const bundle = await openDatabase(options);
  try {
    if (migrateOnBoot) {
      await migrate(bundle.db);
    } else {
      const status = await migrationStatus(bundle.db);
      const problems = [
        ...status.pending.map((m) => `pending: ${m.id} ${m.name}`),
        ...status.mismatched.map((m) => `edited after apply: ${m.id} ${m.name}`),
      ];
      if (problems.length > 0) {
        throw new Error(
          `Database schema is not up to date and MIGRATE_ON_BOOT=false (${problems.join("; ")}). ` +
            `Run \`pnpm --filter @festita/api db:migrate\`.`,
        );
      }
    }
  } catch (error) {
    await bundle.close();
    throw error;
  }
  return bundle;
}
