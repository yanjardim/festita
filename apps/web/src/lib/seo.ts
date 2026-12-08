import type { CommunityDetailDto, EventCardDto, EventDetailDto } from "@festita/shared";

const DEFAULT_PUBLIC_WEB_URL = "https://festita.com";

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * Returns the public-facing canonical web origin (never an internal Docker hostname).
 */
export function getPublicWebUrl(): string {
  if (typeof window !== "undefined") {
    const configured = import.meta.env.VITE_PUBLIC_WEB_URL as string | undefined;
    if (configured && configured.trim().length > 0) {
      return stripTrailingSlash(configured.trim());
    }
    return stripTrailingSlash(window.location.origin);
  }
  const serverConfigured = process.env.PUBLIC_WEB_URL || process.env.VITE_PUBLIC_WEB_URL;
  if (serverConfigured && serverConfigured.trim().length > 0) {
    return stripTrailingSlash(serverConfigured.trim());
  }
  return DEFAULT_PUBLIC_WEB_URL;
}

/**
 * Returns the public-facing API origin for crawlable media URLs (og:image, JSON-LD image).
 * Never uses the internal Docker API_INTERNAL_URL: crawlers can't reach it, and it would leak
 * the internal hostname into page markup.
 */
export function getPublicExternalApiUrl(): string {
  const buildTime = import.meta.env.VITE_PUBLIC_API_URL as string | undefined;
  if (typeof window !== "undefined") {
    if (buildTime && buildTime.trim().length > 0) {
      return stripTrailingSlash(buildTime.trim());
    }
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  const configured =
    process.env.PUBLIC_API_URL || process.env.VITE_PUBLIC_API_URL || buildTime || "http://127.0.0.1:4000";
  return stripTrailingSlash(configured.trim());
}

/** Generated link-preview cards (API `/api/v1/og/...`) and `/og-default.png` are all this size. */
export const OG_IMAGE_SIZE = { width: 1200, height: 630, type: "image/png" } as const;

/**
 * Short, stable hash of an `updatedAt` timestamp for the image URL's `?v=` query. WhatsApp and
 * Facebook cache previews by image URL, so a new value after each edit makes them refetch.
 * (32-bit FNV-1a in base 36: runs the same during SSR and in the browser.)
 */
export function ogImageVersion(updatedAt: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < updatedAt.length; i++) {
    hash ^= updatedAt.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function ogImageUrl(kind: "events" | "communities", slug: string, updatedAt: string): string {
  return `${getPublicExternalApiUrl()}/api/v1/og/${kind}/${encodeURIComponent(slug)}.png?v=${ogImageVersion(updatedAt)}`;
}

/** Absolute URL of an event's generated preview card (used when the event has no cover). */
export function buildEventOgImageUrl(slug: string, updatedAt: string): string {
  return ogImageUrl("events", slug, updatedAt);
}

/** Absolute URL of a community's generated preview card (used when it has no cover). */
export function buildCommunityOgImageUrl(slug: string, updatedAt: string): string {
  return ogImageUrl("communities", slug, updatedAt);
}

export function toAbsoluteUrl(pathOrUrl: string, baseUrl: string = getPublicWebUrl()): string {
  const trimmed = pathOrUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const normalizedBase = stripTrailingSlash(baseUrl);
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${normalizedBase}${normalizedPath}`;
}

/**
 * Resolves an event cover or avatar URL to a publicly reachable absolute URL for OG/Twitter/Schema.
 */
export function resolvePublicMediaUrl(
  url: string | null | undefined,
  fallbackPath = "/og-default.png",
): string {
  if (url && url.trim().length > 0) {
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith("/uploads/") || trimmed.startsWith("/avatars/")) {
      return `${getPublicExternalApiUrl()}${trimmed}`;
    }
    return toAbsoluteUrl(trimmed);
  }
  return toAbsoluteUrl(fallbackPath);
}

export function truncateMeta(text: string, maxLen = 158): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > maxLen * 0.65 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,.;:!?-]+$/, "")}…`;
}

export function serializeJsonLd(data: unknown): string {
  // Escape closing script tags and HTML angle brackets for safe inline JSON-LD
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export interface SeoHeadOptions {
  title: string;
  description: string;
  path?: string;
  canonicalUrl?: string;
  omitCanonical?: boolean;
  image?: string | null;
  imageAlt?: string;
  /**
   * Size and MIME type of `image`, emitted as og:image:width/height/type. Only pass it when
   * known (generated cards); the fallback `/og-default.png` gets {@link OG_IMAGE_SIZE}.
   */
  imageSize?: { width: number; height: number; type: string };
  ogType?: "website" | "article";
  locale?: "pt-BR" | "en";
  noindex?: boolean;
  nofollow?: boolean;
  robots?: string;
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
}

export function buildSeoHead(options: SeoHeadOptions) {
  const siteUrl = getPublicWebUrl();
  const canonical = options.omitCanonical
    ? undefined
    : options.canonicalUrl
      ? toAbsoluteUrl(options.canonicalUrl, siteUrl)
      : options.path
        ? toAbsoluteUrl(options.path, siteUrl)
        : undefined;

  const description = truncateMeta(options.description, 160);
  const hasImage = Boolean(options.image && options.image.trim().length > 0);
  const ogImage = resolvePublicMediaUrl(options.image);
  const ogImageSize = hasImage ? options.imageSize : OG_IMAGE_SIZE;
  const ogLocale = options.locale === "en" ? "en_US" : "pt_BR";
  const robotsContent =
    options.robots ??
    (options.noindex
      ? options.nofollow
        ? "noindex, nofollow"
        : "noindex, follow"
      : undefined);

  const meta: Array<Record<string, string>> = [
    { title: options.title },
    { name: "description", content: description },
    { property: "og:site_name", content: "Festita" },
    { property: "og:title", content: options.title },
    { property: "og:description", content: description },
    { property: "og:type", content: options.ogType ?? "website" },
    { property: "og:locale", content: ogLocale },
    { property: "og:image", content: ogImage },
    ...(ogImageSize
      ? [
          { property: "og:image:width", content: String(ogImageSize.width) },
          { property: "og:image:height", content: String(ogImageSize.height) },
          { property: "og:image:type", content: ogImageSize.type },
        ]
      : []),
    { property: "og:image:alt", content: options.imageAlt ?? options.title },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: options.title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: ogImage },
    { name: "twitter:image:alt", content: options.imageAlt ?? options.title },
  ];

  if (canonical) {
    meta.push({ property: "og:url", content: canonical });
  }

  if (robotsContent) {
    meta.push({ name: "robots", content: robotsContent });
  }

  const links: Array<{ rel: string; href: string }> = [];
  if (canonical) {
    links.push({ rel: "canonical", href: canonical });
  }

  const schemas = options.jsonLd
    ? Array.isArray(options.jsonLd)
      ? options.jsonLd
      : [options.jsonLd]
    : [];

  const scripts = schemas.map((schema) => ({
    type: "application/ld+json",
    children: serializeJsonLd(schema),
  }));

  return { meta, links, scripts };
}

export function buildOrganizationJsonLd(siteUrl: string = getPublicWebUrl()) {
  const base = stripTrailingSlash(siteUrl);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Festita",
    url: base,
    logo: `${base}/apple-touch-icon.png`,
    description:
      "Plataforma social de eventos locais para descobrir o que acontece perto de você, organizar encontros com lista do que levar e confirmar presença em dois toques.",
    slogan: "Planos reais, fora do grupo de WhatsApp.",
  };
}

export function buildWebSiteJsonLd(siteUrl: string = getPublicWebUrl()) {
  const base = stripTrailingSlash(siteUrl);
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Festita",
    url: base,
    inLanguage: "pt-BR",
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${base}/discover?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
  siteUrl: string = getPublicWebUrl(),
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: toAbsoluteUrl(item.path, siteUrl),
    })),
  };
}

export function buildEventJsonLd(
  event: EventDetailDto | EventCardDto,
  siteUrl: string = getPublicWebUrl(),
) {
  const eventUrl = toAbsoluteUrl(`/e/${event.slug}`, siteUrl);
  const addressHidden =
    "addressHidden" in event ? event.addressHidden : event.isApproximateLocation;
  const fullAddress =
    "address" in event && !addressHidden && event.address ? event.address : undefined;

  const location: Record<string, unknown> = {
    "@type": "Place",
    name: addressHidden ? event.neighborhood : event.venueName || event.neighborhood,
    address: {
      "@type": "PostalAddress",
      ...(fullAddress ? { streetAddress: fullAddress } : {}),
      addressLocality: event.neighborhood,
    },
  };

  if (!addressHidden && Number.isFinite(event.latitude) && Number.isFinite(event.longitude)) {
    location.geo = {
      "@type": "GeoCoordinates",
      latitude: event.latitude,
      longitude: event.longitude,
    };
  }

  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    description: event.description || `${event.title} em ${event.neighborhood} no Festita.`,
    startDate: event.startsAt,
    ...(event.endsAt ? { endDate: event.endsAt } : {}),
    eventStatus:
      event.status === "cancelled"
        ? "https://schema.org/EventCancelled"
        : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: eventUrl,
    image: [resolvePublicMediaUrl(event.coverUrl)],
    location,
    organizer: event.community
      ? {
          "@type": "Organization",
          name: event.community.name,
          url: toAbsoluteUrl(`/c/${event.community.slug}`, siteUrl),
        }
      : {
          "@type": "Person",
          name: event.host.displayName,
        },
    isAccessibleForFree: true,
    ...(event.capacity !== null ? { maximumAttendeeCapacity: event.capacity } : {}),
  };
}

export function buildItemListJsonLd(
  name: string,
  events: EventCardDto[],
  siteUrl: string = getPublicWebUrl(),
) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: events.length,
    itemListElement: events.slice(0, 20).map((evt, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: toAbsoluteUrl(`/e/${evt.slug}`, siteUrl),
      name: evt.title,
    })),
  };
}

export function buildCommunityOrganizationJsonLd(
  community: CommunityDetailDto,
  siteUrl: string = getPublicWebUrl(),
) {
  const url = toAbsoluteUrl(`/c/${community.slug}`, siteUrl);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: community.name,
    url,
    description:
      community.description ||
      community.tagline ||
      `${community.name} em ${community.homeCity} no Festita.`,
    ...(community.avatarUrl || community.coverUrl
      ? { logo: resolvePublicMediaUrl(community.avatarUrl ?? community.coverUrl) }
      : {}),
    ...(community.homeCity
      ? {
          address: {
            "@type": "PostalAddress",
            addressLocality: community.homeCity,
          },
        }
      : {}),
    ...(community.links.length > 0 ? { sameAs: community.links.map((l) => l.url) } : {}),
    ...(community.upcomingEvents.length > 0
      ? {
          event: community.upcomingEvents.slice(0, 6).map((evt) => buildEventJsonLd(evt, siteUrl)),
        }
      : {}),
  };
}

export function buildFaqJsonLd(items: Array<{ question: string; answer: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}
