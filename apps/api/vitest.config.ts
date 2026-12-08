import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Each integration suite boots an in-memory PGlite database in beforeAll, which can take
    // well over the 10s default on small or busy machines (CI runners, parallel turbo runs).
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
