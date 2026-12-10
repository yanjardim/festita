/** Public pages listed in sitemap.xml besides events, communities and programmatic SEO pages. */
export const SITEMAP_STATIC_PATHS = [
  "/",
  "/discover",
  "/comunidades",
  "/sobre",
  "/contato",
  "/privacidade",
  "/termos",
];

export const ROBOTS_ALLOW_PATHS = [
  "/",
  "/discover",
  "/comunidades",
  "/c/",
  "/eventos",
  "/e/",
  "/sobre",
  "/contato",
  "/privacidade",
  "/termos",
];

export const ROBOTS_DISALLOW_PATHS = [
  // Team-only pages (reports queue, metrics); also noindex in their heads.
  "/admin",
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
    ...ROBOTS_ALLOW_PATHS.map((path) => `Allow: ${path}`),
    ...ROBOTS_DISALLOW_PATHS.map((path) => `Disallow: ${path}`),
  ];
}

export function buildRobotsTxt(siteUrl: string): string {
  const lines: string[] = [];
  for (const agent of EXPLICIT_AGENTS) {
    lines.push(`User-agent: ${agent}`, ...ruleBlock(), "");
  }
  lines.push("User-agent: *", ...ruleBlock(), "");
  lines.push(`Sitemap: ${siteUrl.replace(/\/+$/, "")}/sitemap.xml`, "");
  return lines.join("\n");
}
