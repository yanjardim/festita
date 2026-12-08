import { createFileRoute } from "@tanstack/react-router";
import { getPublicApiUrl } from "@/lib/api";
import { getCoreProgrammaticPaths } from "@/lib/seo-catalog";
import { getPublicWebUrl, toAbsoluteUrl } from "@/lib/seo";

const STATIC_PATHS = ["/", "/discover", "/comunidades", "/sobre", "/privacidade", "/termos"];
const API_TIMEOUT_MS = 4000;

interface SitemapEntry {
  loc: string;
  lastmod?: string;
}

interface SitemapEventRow {
  slug: string;
  updatedAt?: string | null;
  startsAt?: string | null;
}

interface SitemapCommunityRow {
  slug: string;
  updatedAt?: string | null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toW3cDate(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Public event slugs: dedicated sitemap feed first, discovery list as fallback, `[]` if the API is down. */
async function loadPublicEvents(): Promise<SitemapEventRow[]> {
  const apiBase = getPublicApiUrl().replace(/\/+$/, "");
  const feed = await fetchJson<{ events?: SitemapEventRow[] }>(`${apiBase}/api/v1/sitemap/events`);
  if (feed?.events && Array.isArray(feed.events)) return feed.events;

  const fallback = await fetchJson<{ events?: SitemapEventRow[] }>(
    `${apiBase}/api/v1/events?time=all&limit=200`,
  );
  return Array.isArray(fallback?.events) ? fallback.events : [];
}

async function loadPublicCommunities(): Promise<SitemapCommunityRow[]> {
  const apiBase = getPublicApiUrl().replace(/\/+$/, "");
  const feed = await fetchJson<{ communities?: SitemapCommunityRow[] }>(
    `${apiBase}/api/v1/sitemap/communities`,
  );
  return Array.isArray(feed?.communities) ? feed.communities : [];
}

async function buildSitemapXml(siteUrl: string = getPublicWebUrl()): Promise<string> {
  const entries: SitemapEntry[] = [];
  const seen = new Set<string>();
  const push = (entry: SitemapEntry) => {
    if (seen.has(entry.loc)) return;
    seen.add(entry.loc);
    entries.push(entry);
  };

  for (const path of [...STATIC_PATHS, ...getCoreProgrammaticPaths()]) {
    push({ loc: toAbsoluteUrl(path, siteUrl) });
  }

  for (const evt of await loadPublicEvents()) {
    if (!evt?.slug) continue;
    push({
      loc: toAbsoluteUrl(`/e/${encodeURIComponent(evt.slug)}`, siteUrl),
      lastmod: toW3cDate(evt.updatedAt) ?? toW3cDate(evt.startsAt),
    });
  }

  for (const comm of await loadPublicCommunities()) {
    if (!comm?.slug) continue;
    push({
      loc: toAbsoluteUrl(`/c/${encodeURIComponent(comm.slug)}`, siteUrl),
      lastmod: toW3cDate(comm.updatedAt),
    });
  }

  const body = entries
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>${
          entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : ""
        }\n  </url>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () =>
        new Response(await buildSitemapXml(), {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
          },
        }),
    },
  },
});
