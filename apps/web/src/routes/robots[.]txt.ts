import { createFileRoute } from "@tanstack/react-router";
import { buildRobotsTxt } from "@/lib/crawl-rules";
import { getPublicWebUrl } from "@/lib/seo";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async () =>
        new Response(buildRobotsTxt(getPublicWebUrl()), {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        }),
    },
  },
});
