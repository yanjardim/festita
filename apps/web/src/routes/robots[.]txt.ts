import { createFileRoute } from "@tanstack/react-router";
import { getPublicWebUrl } from "@/lib/seo";

const ALLOW_PATHS = ["/", "/discover", "/comunidades", "/c/", "/eventos", "/e/", "/sobre", "/privacidade", "/termos"];

const DISALLOW_PATHS = [
  "/auth",
  "/calendar",
  "/friends",
  "/create",
  "/profile",
  "/c/new",
  "/c/invite/",
  "/e/*/manage",
  // Session/search-state query params create near-infinite duplicate URLs.
  "/*?*n=",
  "/*?*q=",
  "/*?*post=",
];

/** Search & answer-engine crawlers we explicitly welcome (same rules as everyone else). */
const EXPLICIT_AGENTS = [
  "Googlebot",
  "Bingbot",
  "Applebot",
  "OAI-SearchBot",
  "PerplexityBot",
  "Claude-SearchBot",
];

function ruleBlock(): string[] {
  return [
    ...ALLOW_PATHS.map((path) => `Allow: ${path}`),
    ...DISALLOW_PATHS.map((path) => `Disallow: ${path}`),
  ];
}

function buildRobotsTxt(siteUrl: string = getPublicWebUrl()): string {
  const lines: string[] = [];
  for (const agent of EXPLICIT_AGENTS) {
    lines.push(`User-agent: ${agent}`, ...ruleBlock(), "");
  }
  lines.push("User-agent: *", ...ruleBlock(), "");
  lines.push(`Sitemap: ${siteUrl.replace(/\/+$/, "")}/sitemap.xml`, "");
  return lines.join("\n");
}

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async () =>
        new Response(buildRobotsTxt(), {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        }),
    },
  },
});
