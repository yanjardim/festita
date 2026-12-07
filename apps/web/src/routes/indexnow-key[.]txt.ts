import { createFileRoute } from "@tanstack/react-router";

/**
 * Serves the IndexNow verification key when `INDEXNOW_KEY` is configured.
 * Set `INDEXNOW_KEY_LOCATION=https://<host>/indexnow-key.txt` in the API environment.
 */
export const Route = createFileRoute("/indexnow-key.txt")({
  server: {
    handlers: {
      GET: async () => {
        const key = process.env.INDEXNOW_KEY?.trim();
        if (!key) {
          return new Response("Not Found", { status: 404 });
        }
        return new Response(key, {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
          },
        });
      },
    },
  },
});
