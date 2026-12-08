import { boundingBoxFromCenter, normalizeGeoBounds, type GeoBounds } from "./geo";
import type { EventCategory, GeoPlaceDto, GeoPlaceType } from "./schemas";

/**
 * Accent-insensitive, lowercase, whitespace-normalized string for fast matching
 * and Postgres GIN full-text indexing across English and Portuguese queries.
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9@\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits a search query into unique normalized tokens (capped to prevent abusive queries).
 */
export function tokenizeSearchQuery(query: string, maxTokens = 8): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of normalized.split(" ")) {
    const clean = part.replace(/^@+/, "");
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    tokens.push(clean);
    if (tokens.length >= maxTokens) break;
  }
  return tokens;
}

/**
 * Builds a PostgreSQL `to_tsquery('simple', ...)` expression for prefix-matching
 * every normalized token via the GIN full-text index.
 */
export function buildPostgresPrefixTsQuery(query: string): string | null {
  const tokens = tokenizeSearchQuery(query);
  const safe = tokens
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length > 0);
  if (safe.length === 0) return null;
  return safe.map((t) => `${t}:*`).join(" & ");
}

export const CATEGORY_SEARCH_SYNONYMS: Record<EventCategory, readonly string[]> = {
  music: [
    "music",
    "musica",
    "show",
    "concert",
    "concerto",
    "live",
    "dj",
    "jazz",
    "rock",
    "samba",
    "pagode",
    "techno",
    "house",
    "vinyl",
    "vinil",
    "gig",
  ],
  food_drink: [
    "food",
    "drink",
    "drinks",
    "comida",
    "bebida",
    "bebidas",
    "dinner",
    "jantar",
    "bar",
    "wine",
    "vinho",
    "brunch",
    "cafe",
    "coffee",
    "tasting",
    "degustacao",
    "gastronomia",
    "churrasco",
  ],
  outdoors: [
    "outdoors",
    "outdoor",
    "ar livre",
    "park",
    "parque",
    "hike",
    "trilha",
    "beach",
    "praia",
    "picnic",
    "piquenique",
    "sunset",
    "por do sol",
    "nature",
    "natureza",
  ],
  sports: [
    "sports",
    "sport",
    "esportes",
    "esporte",
    "run",
    "running",
    "corrida",
    "yoga",
    "soccer",
    "futebol",
    "bike",
    "cycling",
    "ciclismo",
    "tennis",
    "tenis",
    "fitness",
    "treino",
  ],
  culture: [
    "culture",
    "cultura",
    "art",
    "arte",
    "cinema",
    "film",
    "filme",
    "museum",
    "museu",
    "theater",
    "theatre",
    "teatro",
    "exhibition",
    "exposicao",
    "gallery",
    "galeria",
    "book",
    "livro",
  ],
  house_party: [
    "house party",
    "festa em casa",
    "festa",
    "party",
    "rooftop",
    "terraço",
    "terraco",
    "after",
    "social",
    "backyard",
    "quintal",
  ],
  tech: [
    "tech",
    "tecnologia",
    "ai",
    "ia",
    "coding",
    "code",
    "dev",
    "developer",
    "startup",
    "meetup",
    "hack",
    "hackathon",
    "product",
    "design",
  ],
  community: [
    "community",
    "comunidade",
    "neighborhood",
    "bairro",
    "networking",
    "volunteer",
    "voluntariado",
    "workshop",
    "oficina",
    "market",
    "feira",
    "swap",
    "troca",
  ],
};

export interface EventSearchFields {
  title: string;
  venueName: string;
  neighborhood: string;
  description?: string;
  category: EventCategory;
  hostDisplayName?: string | null;
  hostHandle?: string | null;
  communityName?: string | null;
}

/**
 * Direct English + Portuguese category names indexed on each event so searching
 * "music" / "música" or "food" / "comida" finds events in that category without
 * false positives (e.g., searching "wine" won't match an unrelated tacos event).
 */
export const CATEGORY_CORE_LABELS: Record<EventCategory, readonly string[]> = {
  music: ["music", "musica"],
  food_drink: ["food", "drink", "drinks", "comida", "bebida", "bebidas", "gastronomia"],
  outdoors: ["outdoors", "outdoor", "ar livre", "natureza"],
  sports: ["sports", "sport", "esportes", "esporte"],
  culture: ["culture", "cultura"],
  house_party: ["house party", "festa em casa"],
  tech: ["tech", "tecnologia"],
  community: ["community", "comunidade"],
};

/**
 * Produces the denormalized, accent-folded search corpus stored in `events.search_text`.
 */
export function buildEventSearchText(fields: EventSearchFields): string {
  const categoryTerms = CATEGORY_CORE_LABELS[fields.category] ?? [];
  const rawParts = [
    fields.title,
    fields.venueName,
    fields.neighborhood,
    fields.hostDisplayName ?? "",
    fields.hostHandle ?? "",
    fields.communityName ?? "",
    fields.category.replace(/_/g, " "),
    ...categoryTerms,
    fields.description ?? "",
  ];
  return normalizeSearchText(rawParts.join(" "));
}

/**
 * Matches categories whose English/Portuguese labels or synonyms match all query tokens.
 */
export function matchCategoriesForQuery(query: string): EventCategory[] {
  const tokens = tokenizeSearchQuery(query);
  if (tokens.length === 0) return [];
  const matches: Array<{ category: EventCategory; score: number }> = [];

  for (const [cat, synonyms] of Object.entries(CATEGORY_SEARCH_SYNONYMS) as Array<
    [EventCategory, readonly string[]]
  >) {
    const normalizedSynonyms = synonyms.map((s) => normalizeSearchText(s));
    const joined = `${cat.replace(/_/g, " ")} ${normalizedSynonyms.join(" ")}`;
    const allMatch = tokens.every((tok) => joined.includes(tok));
    if (!allMatch) continue;

    let score = 10;
    const primary = normalizedSynonyms[0] ?? "";
    const secondary = normalizedSynonyms[1] ?? "";
    if (tokens.length === 1 && (primary === tokens[0] || secondary === tokens[0])) {
      score += 100;
    } else if (normalizedSynonyms.some((s) => s.startsWith(tokens[0]!))) {
      score += 50;
    }
    matches.push({ category: cat, score });
  }

  matches.sort((a, b) => b.score - a.score);
  return matches.map((m) => m.category);
}

/**
 * Scores how strongly an event matches a user's "What" query.
 * Returns 0 when not all tokens match.
 * Ranking priority: exact/prefix title > title tokens > venue/neighborhood > host > category > description.
 */
export function scoreEventSearchMatch(query: string, candidate: EventSearchFields): number {
  const normalizedQuery = normalizeSearchText(query);
  const tokens = tokenizeSearchQuery(query);
  if (!normalizedQuery || tokens.length === 0) return 0;

  const title = normalizeSearchText(candidate.title);
  const venue = normalizeSearchText(candidate.venueName);
  const neighborhood = normalizeSearchText(candidate.neighborhood);
  const hostName = normalizeSearchText(candidate.hostDisplayName ?? "");
  const hostHandle = normalizeSearchText(candidate.hostHandle ?? "");
  const communityName = normalizeSearchText(candidate.communityName ?? "");
  const description = normalizeSearchText(candidate.description ?? "");
  const categoryCorpus = normalizeSearchText(
    `${candidate.category.replace(/_/g, " ")} ${(CATEGORY_CORE_LABELS[candidate.category] ?? []).join(" ")}`,
  );

  const combined = `${title} ${venue} ${neighborhood} ${hostName} ${hostHandle} ${communityName} ${categoryCorpus} ${description}`;

  // Every query token must appear somewhere in the event's searchable fields
  for (const tok of tokens) {
    if (!combined.includes(tok)) return 0;
  }

  let score = 0;

  // Phrase-level bonuses on title / venue / neighborhood
  if (title === normalizedQuery) {
    score += 140;
  } else if (title.startsWith(normalizedQuery)) {
    score += 100;
  } else if (title.includes(normalizedQuery)) {
    score += 75;
  }

  if (venue === normalizedQuery || neighborhood === normalizedQuery) {
    score += 65;
  } else if (venue.startsWith(normalizedQuery) || neighborhood.startsWith(normalizedQuery)) {
    score += 48;
  } else if (venue.includes(normalizedQuery) || neighborhood.includes(normalizedQuery)) {
    score += 36;
  }

  if (hostHandle && (hostHandle === normalizedQuery || `@${hostHandle}` === normalizedQuery)) {
    score += 60;
  } else if (hostName && hostName.includes(normalizedQuery)) {
    score += 42;
  }

  // Per-token field weighting (rewards word-start matches higher than mid-word matches)
  const titleWords = title.split(" ");
  const venueWords = venue.split(" ");
  const hoodWords = neighborhood.split(" ");

  for (const tok of tokens) {
    if (titleWords.some((w) => w.startsWith(tok))) {
      score += 34;
    } else if (title.includes(tok)) {
      score += 22;
    } else if (venueWords.some((w) => w.startsWith(tok)) || hoodWords.some((w) => w.startsWith(tok))) {
      score += 24;
    } else if (venue.includes(tok) || neighborhood.includes(tok)) {
      score += 16;
    } else if (hostName.includes(tok) || hostHandle.includes(tok) || communityName.includes(tok)) {
      score += 18;
    } else if (categoryCorpus.includes(tok)) {
      score += 14;
    } else if (description.includes(tok)) {
      score += 8;
    }
  }

  return score;
}

/**
 * Default fallback zoom level when a geocoded place does not include an explicit bounding box.
 */
export function placeDefaultZoom(placeType: GeoPlaceType): number {
  switch (placeType) {
    case "country":
      return 5.2;
    case "state":
      return 7.2;
    case "city":
      return 11.4;
    case "neighborhood":
      return 13.8;
    case "street":
      return 15.2;
    case "venue":
      return 15.6;
  }
}

/**
 * Fallback half-width radius in km used to synthesize bounds if a geocoding result lacks an extent.
 */
export function placeDefaultRadiusKm(placeType: GeoPlaceType): number {
  switch (placeType) {
    case "country":
      return 650;
    case "state":
      return 180;
    case "city":
      return 18;
    case "neighborhood":
      return 2.6;
    case "street":
      return 0.9;
    case "venue":
      return 0.8;
  }
}

/**
 * Always resolves usable map GeoBounds for a GeoPlaceDto — preferring the provider's
 * real geographic bounding box and falling back to a placeType-appropriate radius box.
 */
export function boundsForGeoPlace(
  place: Pick<GeoPlaceDto, "latitude" | "longitude" | "placeType" | "bounds">,
): GeoBounds {
  if (place.bounds) {
    const normalized = normalizeGeoBounds(place.bounds);
    if (normalized) return normalized;
  }
  const fallback = boundingBoxFromCenter(
    place.latitude,
    place.longitude,
    placeDefaultRadiusKm(place.placeType),
  );
  return (
    normalizeGeoBounds(fallback) ?? {
      north: Math.min(90, place.latitude + 0.05),
      south: Math.max(-90, place.latitude - 0.05),
      east: Math.min(180, place.longitude + 0.05),
      west: Math.max(-180, place.longitude - 0.05),
    }
  );
}

/**
 * Computes padded bounding box around a list of event coordinates so the map can
 * cleanly frame search results when expanding globally.
 */
export function boundsFromEventPoints(
  points: readonly { latitude: number; longitude: number }[],
): GeoBounds | null {
  if (points.length === 0) return null;
  if (points.length === 1) {
    const p = points[0]!;
    return normalizeGeoBounds(boundingBoxFromCenter(p.latitude, p.longitude, 3.5));
  }

  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;

  for (const p of points) {
    if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude)) continue;
    if (p.latitude > north) north = p.latitude;
    if (p.latitude < south) south = p.latitude;
    if (p.longitude > east) east = p.longitude;
    if (p.longitude < west) west = p.longitude;
  }

  if (north < south || east < west) return null;

  const latPad = Math.max((north - south) * 0.18, 0.02);
  const lngPad = Math.max((east - west) * 0.18, 0.02);
  return normalizeGeoBounds({
    north: Math.min(90, north + latPad),
    south: Math.max(-90, south - latPad),
    east: Math.min(180, east + lngPad),
    west: Math.max(-180, west - lngPad),
  });
}

// --- Date Range Helpers (shared across Web, Mobile, and API) ---
const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDateKey(value: string | null | undefined): value is string {
  if (!value) return false;
  const m = DATE_KEY_RE.exec(value.trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const check = new Date(y, mo - 1, d);
  return check.getFullYear() === y && check.getMonth() === mo - 1 && check.getDate() === d;
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseLocalDateKey(key: string): Date | null {
  if (!isValidDateKey(key)) return null;
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y!, m! - 1, d!, 0, 0, 0, 0);
}

export function countInclusiveDays(fromKey: string, toKey: string): number {
  const a = parseLocalDateKey(fromKey);
  const b = parseLocalDateKey(toKey);
  if (!a || !b) return 1;
  const diff = Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000));
  return Math.max(1, diff + 1);
}

/**
 * Returns local calendar start/end dates for a Discovery TimeFilter preset so the
 * calendar UI can show concrete date subtitles and highlight the matching days.
 */
export function getPresetCalendarDates(
  preset: "all" | "tonight" | "tomorrow" | "weekend" | "week" | "month",
  now = new Date(),
): { from: Date; to: Date } | null {
  if (preset === "all") return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (preset === "tonight") {
    return { from: today, to: today };
  }

  if (preset === "tomorrow") {
    const tmr = new Date(today);
    tmr.setDate(tmr.getDate() + 1);
    return { from: tmr, to: tmr };
  }

  if (preset === "weekend") {
    const day = today.getDay(); // 0=Sun, 5=Fri, 6=Sat
    const start = new Date(today);
    const end = new Date(today);
    if (day === 0) {
      // Already Sunday: just today
      return { from: start, to: end };
    }
    if (day === 6) {
      // Saturday -> Sunday
      end.setDate(end.getDate() + 1);
      return { from: start, to: end };
    }
    if (day === 5) {
      // Friday -> Sunday
      end.setDate(end.getDate() + 2);
      return { from: start, to: end };
    }
    const daysToFri = 5 - day;
    start.setDate(start.getDate() + daysToFri);
    end.setDate(start.getDate() + 2);
    return { from: start, to: end };
  }

  if (preset === "week") {
    const end = new Date(today);
    end.setDate(end.getDate() + 6);
    return { from: today, to: end };
  }

  if (preset === "month") {
    const end = new Date(today);
    end.setDate(end.getDate() + 29);
    return { from: today, to: end };
  }

  return null;
}

/**
 * Converts a local `YYYY-MM-DD` date pair into exact ISO start/end boundaries
 * in the user's local timezone for accurate API filtering.
 */
export function dateKeysToIsoBounds(
  fromKey: string | null | undefined,
  toKey: string | null | undefined,
): { dateFrom?: string; dateTo?: string } {
  const fromDate = fromKey ? parseLocalDateKey(fromKey) : null;
  const toDate = toKey ? parseLocalDateKey(toKey) : fromDate;
  if (!fromDate && !toDate) return {};
  const start = fromDate ? new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate(), 0, 0, 0, 0) : null;
  const end = toDate ? new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 23, 59, 59, 999) : null;
  return {
    dateFrom: start?.toISOString(),
    dateTo: end?.toISOString(),
  };
}
