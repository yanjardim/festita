/**
 * Link-preview (Open Graph) images: `GET /api/v1/og/events/:slug.png` and
 * `GET /api/v1/og/communities/:slug.png`, 1200×630 PNGs fetched by WhatsApp, Facebook, X, etc.
 *
 * These requests are anonymous by nature, so the card shows only what an anonymous visitor of
 * the page may see; {@link buildEventOgCard} and {@link buildCommunityOgCard} decide what that is.
 */
import type { Context, Hono } from "hono";
import { eq } from "drizzle-orm";
import type { AppDb } from "../db/client.js";
import { communities, events } from "../db/schema.js";
import {
  OG_CACHE_CONTROL,
  OG_RENDER_VERSION,
  buildCommunityOgCard,
  buildEventOgCard,
  etagMatches,
  ogEtag,
  type OgCardModel,
} from "../og/card-model.js";
import { OgImageCache } from "../og/cache.js";
import { renderOgCardPng } from "../og/render.js";

/** ~100 KB per image, so this caps the cache near 20 MB. */
const DEFAULT_CACHE_ENTRIES = 200;

/** Not-found answers may become valid (or a takedown may be lifted); keep them short-lived. */
const NOT_FOUND_CACHE = "public, max-age=60";

export interface OgRouteDeps {
  db: AppDb;
  cacheEntries?: number;
}

function slugFromFile(file: string): string | null {
  const match = /^([^/]+)\.png$/.exec(file);
  return match?.[1] ?? null;
}

export function registerOgRoutes(app: Hono, deps: OgRouteDeps) {
  const { db } = deps;
  const cache = new OgImageCache(deps.cacheEntries ?? DEFAULT_CACHE_ENTRIES);

  function notFound(c: Context, what: string) {
    c.header("Cache-Control", NOT_FOUND_CACHE);
    return c.json({ error: `${what} not found.` }, 404);
  }

  async function respond(c: Context, card: OgCardModel, etag: string) {
    const headers = { "Cache-Control": OG_CACHE_CONTROL, ETag: etag };
    if (etagMatches(c.req.header("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
    // Every generic card is the same picture, so they share one cache slot.
    const key = card.kind === "generic" ? `generic|${OG_RENDER_VERSION}` : etag;
    const png = await cache.getOrRender(key, () => renderOgCardPng(card));
    return new Response(png, {
      status: 200,
      headers: { ...headers, "Content-Type": "image/png", "Content-Length": String(png.byteLength) },
    });
  }

  app.get("/api/v1/og/events/:file", async (c) => {
    const slug = slugFromFile(c.req.param("file"));
    if (!slug) return notFound(c, "Image");
    const [evt] = await db.select().from(events).where(eq(events.slug, slug)).limit(1);
    const card = evt ? buildEventOgCard(evt) : null;
    if (!evt || !card) return notFound(c, "Event");
    return respond(c, card, ogEtag("event", evt.slug, evt.updatedAt));
  });

  app.get("/api/v1/og/communities/:file", async (c) => {
    const slug = slugFromFile(c.req.param("file"));
    if (!slug) return notFound(c, "Image");
    const [community] = await db.select().from(communities).where(eq(communities.slug, slug)).limit(1);
    const card = community ? buildCommunityOgCard(community) : null;
    if (!community || !card) return notFound(c, "Community");
    return respond(c, card, ogEtag("community", community.slug, community.updatedAt));
  });
}
