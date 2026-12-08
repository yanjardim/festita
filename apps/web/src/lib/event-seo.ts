import type { EventDetailDto } from "@festita/shared";
import { DEFAULT_LOCALE, festitaI18n, formatDateRange } from "@festita/i18n";
import {
  OG_IMAGE_SIZE,
  buildBreadcrumbJsonLd,
  buildEventJsonLd,
  buildEventOgImageUrl,
  buildSeoHead,
  truncateMeta,
} from "@/lib/seo";
import { findSeoCategoryById } from "@/lib/seo-catalog";

/**
 * Head tags for an event page (`/e/$slug`). The share image is the host's cover when there is
 * one, otherwise the API's generated poster card, versioned by `updatedAt` so edits reach
 * WhatsApp and Facebook previews.
 */
export function buildEventPageHead(evt: EventDetailDto) {
  const isPrivate = evt.visibility !== "public";
  const catEntry = findSeoCategoryById(evt.category);
  const when = formatDateRange(evt.startsAt, evt.endsAt, DEFAULT_LOCALE);
  const title = `${evt.title} em ${evt.neighborhood} — Festita`;
  const confirmedLabel = festitaI18n.t("common.goingCount", {
    count: evt.goingCount,
    lng: DEFAULT_LOCALE,
  });
  const fallbackDesc = `${when} em ${evt.neighborhood} (${confirmedLabel}). Veja detalhes e confirme presença no Festita.`;
  const description = evt.description?.trim()
    ? truncateMeta(`${evt.description.trim()} · ${when}, ${evt.neighborhood}.`, 160)
    : fallbackDesc;

  const breadcrumbItems = [
    { name: "Explorar", path: "/discover" },
    ...(catEntry ? [{ name: catEntry.labelPt, path: `/eventos/${catEntry.slug}` }] : []),
    { name: evt.title, path: `/e/${evt.slug}` },
  ];

  const hasCover = Boolean(evt.coverUrl?.trim());

  return buildSeoHead({
    title,
    description,
    canonicalUrl: `/e/${evt.slug}`,
    image: hasCover ? evt.coverUrl : buildEventOgImageUrl(evt.slug, evt.updatedAt),
    imageSize: hasCover ? undefined : OG_IMAGE_SIZE,
    imageAlt: evt.title,
    noindex: isPrivate,
    nofollow: isPrivate,
    jsonLd: isPrivate ? undefined : [buildEventJsonLd(evt), buildBreadcrumbJsonLd(breadcrumbItems)],
  });
}
