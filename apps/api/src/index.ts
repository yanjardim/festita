import path from "node:path";
import { serve } from "@hono/node-server";
import { createDatabase } from "./db/client.js";
import { ensureDemoBetterAuthAndAvatars, seedIfEmpty } from "./db/seed.js";
import { createApp } from "./app.js";

const PORT = Number(process.env.PORT ?? 4000);
const AUTH_SECRET =
  process.env.BETTER_AUTH_SECRET ??
  process.env.JWT_SECRET ??
  "festita-dev-jwt-secret-change-me-in-production-32bytes";
const PUBLIC_WEB_URL = process.env.PUBLIC_WEB_URL ?? "http://localhost:3000";
const PUBLIC_API_URL = process.env.PUBLIC_API_URL ?? `http://localhost:${PORT}`;
const UPLOADS_DIR = process.env.UPLOADS_DIR ?? path.resolve(process.cwd(), "uploads");

const dbBundle = await createDatabase();
console.log(`[festita-api] Database ready (driver=${dbBundle.driver})`);

if (process.env.AUTO_SEED !== "false") {
  const seeded = await seedIfEmpty(dbBundle.db);
  if (seeded) {
    console.log("[festita-api] Seeded demo events and accounts (marina@festita.com / festita1234)");
  } else {
    await ensureDemoBetterAuthAndAvatars(dbBundle.db);
  }
}

const app = createApp({
  db: dbBundle.db,
  jwtSecret: AUTH_SECRET,
  publicWebUrl: PUBLIC_WEB_URL,
  publicApiUrl: PUBLIC_API_URL,
  uploadsDir: UPLOADS_DIR,
});

// Expire lapsed seat holds and waitlist offers even when nobody is looking at the event.
const ticketSweep = setInterval(() => {
  app.services.ticketing.sweepDue().catch((err) => console.error("[festita-api] ticket sweep failed", err));
}, 30_000);
ticketSweep.unref();

const server = serve(
  {
    fetch: app.fetch,
    port: PORT,
    hostname: "0.0.0.0",
  },
  (info) => {
    console.log(`[festita-api] Listening on http://${info.address}:${info.port}`);
  },
);

const shutdown = async () => {
  clearInterval(ticketSweep);
  server.close();
  await dbBundle.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
