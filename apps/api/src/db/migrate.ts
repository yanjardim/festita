/**
 * Migration CLI.
 *
 *   pnpm --filter @festita/api db:migrate          apply pending migrations
 *   pnpm --filter @festita/api db:migrate:status   show applied / pending; exits 1 if
 *                                                  anything is pending or was edited
 *
 * Targets DATABASE_URL when set, otherwise the local PGlite dir (PGLITE_DATA_DIR or
 * apps/api/.data/pgdata). PGlite allows one process per data dir, so stop the API first.
 */
import { openDatabase } from "./client.js";
import { migrate, migrationStatus } from "./migrations/runner.js";

const command = process.argv[2] ?? "up";
if (command !== "up" && command !== "status") {
  console.error(`Unknown command "${command}". Use "up" or "status".`);
  process.exit(2);
}

const bundle = await openDatabase();
let exitCode = 0;
try {
  console.log(`[festita-api] Database driver=${bundle.driver}`);
  if (command === "up") {
    const { applied } = await migrate(bundle.db);
    console.log(applied.length === 0 ? "[festita-api] Schema is up to date." : `[festita-api] Applied ${applied.length} migration(s).`);
  } else {
    const status = await migrationStatus(bundle.db);
    const pad = (id: number) => String(id).padStart(4, "0");
    const mismatched = new Set(status.mismatched.map((m) => m.id));
    for (const m of status.applied) {
      const flag = mismatched.has(m.id) ? "  EDITED AFTER APPLY" : "";
      console.log(`  applied  ${pad(m.id)}_${m.name}  ${m.appliedAt.toISOString()}${flag}`);
    }
    for (const m of status.pending) console.log(`  pending  ${pad(m.id)}_${m.name}`);
    for (const m of status.unknown) console.log(`  unknown  ${pad(m.id)}_${m.name}  (not in this build)`);
    console.log(
      `[festita-api] ${status.applied.length} applied, ${status.pending.length} pending, ` +
        `${status.mismatched.length} edited, ${status.unknown.length} unknown.`,
    );
    if (status.pending.length > 0 || status.mismatched.length > 0) exitCode = 1;
  }
} catch (error) {
  console.error(`[festita-api] ${(error as Error).message}`);
  exitCode = 1;
} finally {
  await bundle.close();
}
process.exit(exitCode);
