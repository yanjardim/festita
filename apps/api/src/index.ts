import { serve } from "@hono/node-server";
import { createDatabase } from "./db/client.js";
import { ensureDemoBetterAuthAndAvatars, seedIfEmpty } from "./db/seed.js";
import { createApp } from "./app.js";
import { ConfigError, loadServerConfig, type ServerConfig } from "./lib/config.js";

let config: ServerConfig;
try {
  config = loadServerConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(`[festita-api] ${err.message}`);
    process.exit(1);
  }
  throw err;
}
const { port: PORT, authSecret: AUTH_SECRET, publicWebUrl: PUBLIC_WEB_URL, publicApiUrl: PUBLIC_API_URL, uploadsDir: UPLOADS_DIR } =
  config;

const dbBundle = await createDatabase();
console.log(`[festita-api] Database ready (driver=${dbBundle.driver})`);

if (config.autoSeed) {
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
