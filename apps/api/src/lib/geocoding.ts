import {
  haversineKm,
  normalizeGeoBounds,
  normalizeSearchText,
  type GeoBounds,
  type GeoPlaceDto,
  type GeoPlaceType,
  type GeoSearchMode,
  type IpLocationDto,
} from "@festita/shared";

const DEFAULT_TIMEOUT_MS = 3200;
const DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org";
const DEFAULT_PHOTON_URL = "https://photon.komoot.io";
const PUBLIC_NOMINATIM_HOST = "nominatim.openstreetmap.org";

export interface GeocodingConfig {
  /** Nominatim base URL (NOMINATIM_URL). The public instance is never used for autocomplete. */
  nominatimUrl: string;
  /** Photon base URL (PHOTON_URL). Serves all as-you-type suggestions. */
  photonUrl: string;
  /** Sent on every upstream request; includes GEOCODING_CONTACT as usage policies require. */
  userAgent: string;
  /** Minimum spacing between calls to the public Nominatim (its policy: max 1 request/second). */
  nominatimMinIntervalMs: number;
  /** Longest a request waits for a public Nominatim slot before skipping it. */
  nominatimMaxWaitMs: number;
  cacheTtlMs: number;
  /** Empty/failed lookups are cached briefly so an upstream outage does not stick. */
  emptyCacheTtlMs: number;
  cacheMaxEntries: number;
}

function configFromEnv(env: Record<string, string | undefined>): GeocodingConfig {
  const contact = env.GEOCODING_CONTACT?.trim() || "https://festita.com";
  return {
    nominatimUrl: env.NOMINATIM_URL?.trim() || DEFAULT_NOMINATIM_URL,
    photonUrl: env.PHOTON_URL?.trim() || DEFAULT_PHOTON_URL,
    userAgent: `Festita/1.0 (${contact})`,
    nominatimMinIntervalMs: 1000,
    nominatimMaxWaitMs: 1200,
    cacheTtlMs: 15 * 60 * 1000,
    emptyCacheTtlMs: 60 * 1000,
    cacheMaxEntries: 500,
  };
}

/**
 * Hands out start times at least `intervalMs` apart. `reserve()` returns how long the caller
 * must wait for its slot, or null when that wait would exceed `maxWaitMs`.
 */
export function createMinIntervalGate(options: { intervalMs: number; maxWaitMs: number; now?: () => number }) {
  const now = options.now ?? Date.now;
  let nextFreeAt = Number.NEGATIVE_INFINITY;
  return {
    reserve(): number | null {
      const at = now();
      const slot = Math.max(at, nextFreeAt);
      const wait = slot - at;
      if (wait > options.maxWaitMs) return null;
      nextFreeAt = slot + options.intervalMs;
      return wait;
    },
  };
}

let config = configFromEnv(process.env);
let nominatimGate = gateFor(config);

function gateFor(cfg: GeocodingConfig) {
  return createMinIntervalGate({ intervalMs: cfg.nominatimMinIntervalMs, maxWaitMs: cfg.nominatimMaxWaitMs });
}

function isPublicNominatim(): boolean {
  try {
    return new URL(config.nominatimUrl).hostname === PUBLIC_NOMINATIM_HOST;
  } catch {
    return false;
  }
}

/** Public Nominatim forbids autocomplete; only a self-hosted instance may serve searches. */
function nominatimSearchAllowed(): boolean {
  return !isPublicNominatim();
}

function upstreamUrl(base: string, path: string, params: URLSearchParams): string {
  return `${base.replace(/\/+$/, "")}${path}?${params.toString()}`;
}

/** Override settings (tests, tooling). Clears cached responses. */
export function configureGeocoding(overrides: Partial<GeocodingConfig>) {
  config = { ...config, ...overrides };
  nominatimGate = gateFor(config);
  clearGeocodingCaches();
}

/** Re-read settings from the environment and drop all cached state. */
export function resetGeocoding() {
  config = configFromEnv(process.env);
  nominatimGate = gateFor(config);
  clearGeocodingCaches();
}

/** Nominatim `accept-language` value, e.g. "pt-BR" -> "pt-BR,pt,en" so names never come back in native script. */
function nominatimAcceptLanguage(lang?: string): string {
  const base = (lang ?? "en").trim() || "en";
  const primary = base.split(/[-_]/)[0]!.toLowerCase();
  return [...new Set([base, primary, "en"])].join(",");
}

/** Photon only localizes to a few languages (default/en/de/fr); "default" keeps local names (Lisboa, São Paulo). */
function photonLang(lang?: string): string | undefined {
  const primary = (lang ?? "").split(/[-_]/)[0]!.toLowerCase();
  return primary === "en" || primary === "de" || primary === "fr" ? primary : undefined;
}

const DISCOVERY_ADMIN_LAYERS = ["country", "state", "city", "district", "locality"] as const;
const DISCOVERY_LOCAL_LAYERS = ["city", "district", "locality"] as const;

/** Small TTL + LRU cache: reads refresh recency, inserts past capacity evict the stalest key. */
class TtlLruCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (Date.now() > entry.expiresAt) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number) {
    this.entries.delete(key);
    while (this.entries.size >= Math.max(1, config.cacheMaxEntries)) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
    this.entries.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  clear() {
    this.entries.clear();
  }
}

interface RankedPlaceCandidate {
  place: GeoPlaceDto;
  prominence: number;
  source: "nominatim" | "photon";
}

const searchCache = new TtlLruCache<GeoPlaceDto[]>();
const reverseCache = new TtlLruCache<GeoPlaceDto | null>();
const ipCache = new TtlLruCache<IpLocationDto | null>();
const inFlightSearches = new Map<string, Promise<GeoPlaceDto[]>>();

function clearGeocodingCaches() {
  searchCache.clear();
  reverseCache.clear();
  ipCache.clear();
  inFlightSearches.clear();
}

function getCached<T>(cache: TtlLruCache<T>, key: string): T | undefined {
  return cache.get(key);
}

function setCached<T>(cache: TtlLruCache<T>, key: string, value: T) {
  const empty = value === null || (Array.isArray(value) && value.length === 0);
  cache.set(key, value, empty ? config.emptyCacheTtlMs : config.cacheTtlMs);
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
    type?: string;
    extent?: [number, number, number, number]; // [west, north, east, south]
  };
}

interface NominatimItem {
  place_id?: number | string;
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
  type?: string;
  class?: string;
  addresstype?: string;
  importance?: number;
  boundingbox?: [string, string, string, string]; // [south, north, west, east]
  address?: {
    amenity?: string;
    building?: string;
    leisure?: string;
    tourism?: string;
    shop?: string;
    road?: string;
    pedestrian?: string;
    house_number?: string;
    suburb?: string;
    neighbourhood?: string;
    quarter?: string;
    city_district?: string;
    borough?: string;
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    region?: string;
    country?: string;
    postcode?: string;
  };
}

interface ViaCepResponse {
  erro?: boolean;
  cep?: string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

function formatStreetLine(street?: string, houseNumber?: string): string {
  const s = street?.trim() ?? "";
  const n = houseNumber?.trim() ?? "";
  if (s && n) return `${s}, ${n}`;
  return s;
}

function classifyPhotonPlaceType(p: NonNullable<PhotonFeature["properties"]>): GeoPlaceType {
  const t = (p.type ?? "").toLowerCase();
  const val = (p.osm_value ?? "").toLowerCase();

  if (t === "country" || val === "country") return "country";
  if (t === "state" || val === "state" || val === "province" || val === "region") return "state";
  if (
    t === "city" ||
    val === "city" ||
    val === "town" ||
    val === "municipality" ||
    t === "county"
  ) {
    return "city";
  }
  if (
    t === "district" ||
    t === "locality" ||
    val === "suburb" ||
    val === "neighbourhood" ||
    val === "quarter" ||
    val === "borough" ||
    val === "village" ||
    val === "hamlet"
  ) {
    return "neighborhood";
  }
  if (t === "street" || p.street) {
    return p.name && p.osm_key && p.osm_key !== "highway" ? "venue" : "street";
  }
  if (t === "house") return "street";
  return "venue";
}

function estimatePhotonProminence(
  p: NonNullable<PhotonFeature["properties"]>,
  placeType: GeoPlaceType,
): number {
  const val = (p.osm_value ?? "").toLowerCase();
  if (placeType === "country") return 0.92;
  if (placeType === "state") return 0.74;
  if (val === "city") return 0.72;
  if (val === "administrative" && placeType === "city") return 0.62;
  if (val === "municipality") return 0.54;
  if (val === "suburb" || val === "neighbourhood" || val === "quarter" || val === "borough") {
    return 0.56;
  }
  if (val === "administrative" && placeType === "neighborhood") return 0.58;
  if (val === "town") return 0.38;
  if (val === "village") return 0.24;
  if (val === "hamlet") return 0.14;
  if (placeType === "neighborhood") return 0.42;
  if (placeType === "city") return 0.45;
  return 0.25;
}

function classifyNominatimPlaceType(item: NominatimItem): GeoPlaceType | null {
  const addrType = (item.addresstype ?? item.type ?? "").toLowerCase();
  const cls = (item.class ?? "").toLowerCase();

  // Filter out waterways / natural features that Nominatim sometimes tags with addresstype=country
  if (cls === "waterway" || cls === "railway" || cls === "natural") {
    return "venue";
  }

  if (addrType === "country") return "country";
  if (
    addrType === "state" ||
    addrType === "province" ||
    addrType === "region" ||
    addrType === "state_district"
  ) {
    return "state";
  }
  if (
    addrType === "city" ||
    addrType === "town" ||
    addrType === "municipality" ||
    addrType === "county" ||
    addrType === "administrative"
  ) {
    // A county/admin area with no city above it is a region (e.g. "Lisbon" district), never a country.
    if (
      (addrType === "county" || addrType === "administrative") &&
      !item.address?.city &&
      !item.address?.town &&
      !item.address?.municipality
    ) {
      return "state";
    }
    return "city";
  }
  if (
    addrType === "suburb" ||
    addrType === "neighbourhood" ||
    addrType === "quarter" ||
    addrType === "city_district" ||
    addrType === "district" ||
    addrType === "borough" ||
    addrType === "village" ||
    addrType === "hamlet"
  ) {
    return "neighborhood";
  }
  if (cls === "highway" || addrType === "road" || addrType === "street" || addrType === "house") {
    return "street";
  }
  return "venue";
}

function parsePhotonBounds(extent?: [number, number, number, number]): GeoBounds | null {
  if (!extent || extent.length < 4) return null;
  const [west, north, east, south] = extent;
  return normalizeGeoBounds({ north, south, east, west });
}

function parseNominatimBounds(bb?: [string, string, string, string]): GeoBounds | null {
  if (!bb || bb.length < 4) return null;
  const south = Number(bb[0]);
  const north = Number(bb[1]);
  const west = Number(bb[2]);
  const east = Number(bb[3]);
  return normalizeGeoBounds({ north, south, east, west });
}

function normalizePhotonFeature(
  feature: PhotonFeature,
  idx: number,
): RankedPlaceCandidate | null {
  const coords = feature.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;
  const [longitude, latitude] = coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const p = feature.properties ?? {};
  const placeType = classifyPhotonPlaceType(p);
  const streetLine = formatStreetLine(p.street, p.housenumber);
  const name = p.name?.trim() ?? "";
  const neighborhood = (p.district || p.locality || "").trim();
  const city = (p.city || p.county || "").trim();
  const state = (p.state || "").trim();
  const country = (p.country || "").trim();
  const postcode = (p.postcode || "").trim();

  const title =
    placeType === "country"
      ? name || country
      : placeType === "state"
        ? name || state
        : placeType === "city"
          ? name || city
          : name && streetLine && name.toLowerCase() !== streetLine.toLowerCase()
            ? name
            : streetLine || name || neighborhood || city || state || country;

  if (!title) return null;

  const address = streetLine || name || title;
  const venueName = name || streetLine || neighborhood || city || title;
  const subtitleParts: string[] = [];
  const pushUnique = (val: string) => {
    if (!val) return;
    const low = val.toLowerCase();
    if (low === title.toLowerCase()) return;
    if (subtitleParts.some((s) => s.toLowerCase() === low)) return;
    subtitleParts.push(val);
  };

  if (
    (placeType === "venue" || placeType === "street") &&
    name &&
    streetLine &&
    name.toLowerCase() !== streetLine.toLowerCase()
  ) {
    pushUnique(streetLine);
  }
  if (placeType !== "country" && placeType !== "state") {
    pushUnique(neighborhood);
    pushUnique(city);
  }
  if (placeType !== "country") {
    pushUnique(state);
    pushUnique(country);
  }

  return {
    place: {
      id: `photon_${p.osm_type ?? "x"}_${p.osm_id ?? idx}_${latitude.toFixed(5)}`,
      title,
      subtitle: subtitleParts.join(", "),
      venueName,
      address,
      neighborhood: neighborhood || city || title,
      city,
      state,
      country,
      postcode,
      placeType,
      latitude: Number(latitude.toFixed(6)),
      longitude: Number(longitude.toFixed(6)),
      bounds: parsePhotonBounds(p.extent),
    },
    prominence: estimatePhotonProminence(p, placeType),
    source: "photon",
  };
}

function normalizeNominatimItem(
  item: NominatimItem,
  idx: number,
  mode: GeoSearchMode = "address",
): RankedPlaceCandidate | null {
  const latitude = Number(item.lat);
  const longitude = Number(item.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const cls = (item.class ?? "").toLowerCase();
  if (mode === "discovery" && (cls === "waterway" || cls === "railway")) {
    return null;
  }

  const a = item.address ?? {};
  const placeType = classifyNominatimPlaceType(item);
  if (!placeType) return null;

  const road = a.road || a.pedestrian || "";
  const streetLine = formatStreetLine(road, a.house_number);
  const poiName = (
    item.name ||
    a.amenity ||
    a.leisure ||
    a.tourism ||
    a.building ||
    a.shop ||
    ""
  ).trim();
  const neighborhood = (
    a.suburb ||
    a.neighbourhood ||
    a.quarter ||
    a.city_district ||
    a.borough ||
    ""
  ).trim();
  const city = (a.city || a.town || a.village || a.municipality || "").trim();
  const state = (a.state || a.region || "").trim();
  const country = (a.country || "").trim();
  const postcode = (a.postcode || "").trim();

  const title =
    placeType === "country"
      ? item.name?.trim() || country
      : placeType === "state"
        ? item.name?.trim() || state
        : placeType === "city"
          ? item.name?.trim() || city
          : poiName && streetLine && poiName.toLowerCase() !== streetLine.toLowerCase()
            ? poiName
            : streetLine || poiName || item.display_name?.split(",")[0]?.trim() || "";
  if (!title) return null;

  const address = streetLine || poiName || title;
  const venueName = poiName || streetLine || neighborhood || title;
  const subtitleParts: string[] = [];
  const pushUnique = (val: string) => {
    if (!val) return;
    const low = val.toLowerCase();
    if (low === title.toLowerCase()) return;
    if (subtitleParts.some((s) => s.toLowerCase() === low)) return;
    subtitleParts.push(val);
  };

  if (
    (placeType === "venue" || placeType === "street") &&
    poiName &&
    streetLine &&
    poiName.toLowerCase() !== streetLine.toLowerCase()
  ) {
    pushUnique(streetLine);
  }
  if (placeType !== "country" && placeType !== "state") {
    pushUnique(neighborhood);
    pushUnique(city);
  }
  if (placeType !== "country") {
    pushUnique(state);
    pushUnique(country);
  }

  const rawImp = typeof item.importance === "number" && Number.isFinite(item.importance)
    ? Math.max(0, Math.min(1, item.importance))
    : 0.4;

  // Down-rank duplicate county polygons when a cleaner city node exists (e.g. Lisboa county vs Lisboa city)
  const addrType = (item.addresstype ?? "").toLowerCase();
  const prominence = addrType === "county" ? Math.max(0.15, rawImp - 0.16) : rawImp;

  return {
    place: {
      id: `nom_${item.place_id ?? idx}`,
      title,
      subtitle:
        placeType === "country"
          ? ""
          : subtitleParts.join(", ") || item.display_name || "",
      venueName,
      address,
      neighborhood: neighborhood || city || title,
      city,
      state,
      country,
      postcode,
      placeType,
      latitude: Number(latitude.toFixed(6)),
      longitude: Number(longitude.toFixed(6)),
      bounds: parseNominatimBounds(item.boundingbox),
    },
    prominence,
    source: "nominatim",
  };
}

const DISCOVERY_TYPE_WEIGHT: Record<GeoPlaceType, number> = {
  country: 118,
  city: 108,
  state: 94,
  neighborhood: 84,
  venue: 32,
  street: 18,
};

function rankDiscoveryCandidates(
  candidates: RankedPlaceCandidate[],
  query: string,
  bias?: { lat: number; lng: number },
): RankedPlaceCandidate[] {
  const normQ = normalizeSearchText(query);

  const scoreCandidate = (c: RankedPlaceCandidate): number => {
    const p = c.place;
    let score = (DISCOVERY_TYPE_WEIGHT[p.placeType] ?? 15) + c.prominence * 155;

    const normTitle = normalizeSearchText(p.title);
    const normSub = normalizeSearchText(p.subtitle);
    if (normTitle === normQ) score += 52;
    else if (normTitle.startsWith(normQ)) score += 34;
    else if (normTitle.includes(normQ)) score += 18;
    else if (normSub.includes(normQ)) score += 8;

    // Nominatim matches localized/English exonyms (e.g. "Lisbon" -> "Lisboa", "Brazil" -> "Brasil")
    // with high Wikidata importance even when OSM's native title differs from the typed exonym.
    if (c.source === "nominatim" && c.prominence >= 0.6) {
      score += 58;
    }

    if (p.bounds) score += 8;

    // Gentle proximity boost for neighborhoods/local cities near the user's current map,
    // without ever letting a local street or neighborhood outrank an exact country/capital match.
    if (bias && (p.placeType === "neighborhood" || p.placeType === "city")) {
      const distKm = haversineKm(bias.lat, bias.lng, p.latitude, p.longitude);
      if (distKm < 15) score += 56;
      else if (distKm < 40) score += 44;
      else if (distKm < 250) score += 14;
    }

    return score;
  };

  return [...candidates].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
}

function deduplicatePlaces(places: GeoPlaceDto[], limit: number, mode: GeoSearchMode): GeoPlaceDto[] {
  const out: GeoPlaceDto[] = [];
  const seenKeys = new Set<string>();

  for (const p of places) {
    const textKey = `${p.placeType}|${normalizeSearchText(p.title)}|${normalizeSearchText(p.city || p.state || p.country)}`;
    if (seenKeys.has(textKey)) continue;

    // In discovery mode, also merge multilingual duplicates at nearly identical coordinates
    // (e.g. "Lisboa, Portugal" from Nominatim and "Lisbon, Portugal" from Photon)
    if (mode === "discovery") {
      const normTitle = normalizeSearchText(p.title);
      const sameGeoDuplicate = out.some((existing) => {
        const distKm = haversineKm(existing.latitude, existing.longitude, p.latitude, p.longitude);
        if (existing.placeType === p.placeType) {
          return distKm < (p.placeType === "country" ? 350 : p.placeType === "state" ? 120 : 12);
        }
        // Different type but same name in the same spot: keep only the higher-ranked one.
        // (Far-apart same-name pairs like São Paulo city vs São Paulo state are kept.)
        return normalizeSearchText(existing.title) === normTitle && distKm < 40;
      });
      if (sameGeoDuplicate) continue;
    }

    seenKeys.add(textKey);
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": config.userAgent,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchPhoton(
  q: string,
  limit: number,
  options?: {
    bias?: { lat: number; lng: number };
    biasScale?: number;
    layers?: readonly string[];
    lang?: string;
  },
): Promise<RankedPlaceCandidate[]> {
  const params = new URLSearchParams({ q, limit: String(Math.min(limit + 4, 12)) });
  const pLang = photonLang(options?.lang);
  if (pLang) params.set("lang", pLang);
  if (options?.layers) {
    for (const layer of options.layers) {
      params.append("layer", layer);
    }
  }
  if (options?.bias) {
    params.set("lat", String(options.bias.lat));
    params.set("lon", String(options.bias.lng));
    if (options.biasScale !== undefined) {
      params.set("location_bias_scale", String(options.biasScale));
    }
  }
  const data = await fetchJsonWithTimeout<{ features?: PhotonFeature[] }>(
    upstreamUrl(config.photonUrl, "/api/", params),
  );
  if (!data?.features) return [];
  return data.features
    .map((f, idx) => normalizePhotonFeature(f, idx))
    .filter((p): p is RankedPlaceCandidate => Boolean(p));
}

async function searchNominatim(
  q: string,
  limit: number,
  mode: GeoSearchMode = "address",
  lang?: string,
): Promise<RankedPlaceCandidate[]> {
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    addressdetails: "1",
    limit: String(limit),
    "accept-language": nominatimAcceptLanguage(lang),
  });
  const data = await fetchNominatim<NominatimItem[]>("/search", params);
  if (!Array.isArray(data)) return [];
  return data
    .map((item, idx) => normalizeNominatimItem(item, idx, mode))
    .filter((p): p is RankedPlaceCandidate => Boolean(p));
}

/**
 * Every Nominatim request goes through here. Calls to the public instance are spaced by the
 * gate: a request waits for the next free slot when it is close, and skips Nominatim (callers
 * treat that like "no result") when the queue is already longer than nominatimMaxWaitMs. That
 * keeps us within the 1 request/second policy without letting a burst pile up slow requests.
 */
async function fetchNominatim<T>(path: string, params: URLSearchParams): Promise<T | null> {
  if (isPublicNominatim()) {
    const wait = nominatimGate.reserve();
    if (wait === null) return null;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return fetchJsonWithTimeout<T>(upstreamUrl(config.nominatimUrl, path, params));
}

async function searchBrazilianCep(cepDigits: string): Promise<GeoPlaceDto[]> {
  const cep = await fetchJsonWithTimeout<ViaCepResponse>(
    `https://viacep.com.br/ws/${cepDigits}/json/`,
    3000,
  );
  if (!cep || cep.erro || !cep.localidade) return [];

  const street = cep.logradouro?.trim() ?? "";
  const neighborhood = cep.bairro?.trim() ?? "";
  const city = cep.localidade.trim();
  const state = cep.uf?.trim() ?? "";
  const queryText = [street, neighborhood, city, state, "Brasil"].filter(Boolean).join(", ");

  let geo = await searchPhoton(queryText, 3);
  if (geo.length === 0 && nominatimSearchAllowed()) {
    geo = await searchNominatim(queryText, 3);
  }
  const best = geo[0]?.place;
  if (!best) return [];

  const title = street || neighborhood || city;
  const subtitle = [neighborhood, city, state, "Brasil", cep.cep].filter(Boolean).join(", ");
  return [
    {
      id: `cep_${cepDigits}`,
      title,
      subtitle,
      venueName: street || neighborhood || city,
      address: street || best.address,
      neighborhood: neighborhood || best.neighborhood || city,
      city,
      state,
      country: "Brasil",
      postcode: cep.cep ?? cepDigits,
      placeType: street ? "street" : neighborhood ? "neighborhood" : "city",
      latitude: best.latitude,
      longitude: best.longitude,
      bounds: best.bounds,
    },
  ];
}

export async function searchAddresses(opts: {
  q: string;
  lat?: number;
  lng?: number;
  limit?: number;
  mode?: GeoSearchMode;
  /** UI locale (e.g. "pt-BR", "en") used to localize place names. */
  lang?: string;
}): Promise<GeoPlaceDto[]> {
  const q = opts.q.trim();
  const limit = opts.limit ?? 6;
  const mode: GeoSearchMode = opts.mode ?? "address";
  if (q.length < 2) return [];

  const bias =
    opts.lat !== undefined && opts.lng !== undefined
      ? { lat: opts.lat, lng: opts.lng }
      : undefined;

  const lang = opts.lang;
  const cacheKey = `${mode}|${lang ?? "-"}|${normalizeSearchText(q)}|${bias ? `${bias.lat.toFixed(1)},${bias.lng.toFixed(1)}` : "none"}|${limit}`;
  const cached = getCached(searchCache, cacheKey);
  if (cached) return cached;

  const existingFlight = inFlightSearches.get(cacheKey);
  if (existingFlight) return existingFlight;

  const work = (async (): Promise<GeoPlaceDto[]> => {
    const cepMatch = q.match(/^(\d{5})-?(\d{3})$/);
    if (cepMatch) {
      const cepResults = await searchBrazilianCep(`${cepMatch[1]}${cepMatch[2]}`);
      if (cepResults.length > 0) {
        setCached(searchCache, cacheKey, cepResults);
        return cepResults;
      }
    }

    if (mode === "discovery") {
      // Run in parallel for zero extra latency:
      // 1) Nominatim (Wikipedia/Wikidata importance ranking — puts Brazil, Portugal, Lisbon, Tokyo #1)
      // 2) Global Photon filtered strictly to admin layers (country/state/city/district/locality — nails partial prefixes)
      // 3) Biased local Photon admin layers (ensures local neighborhoods like Pinheiros, São Paulo surface immediately)
      // (1) only runs against a self-hosted Nominatim: the public one forbids autocomplete.
      const [nomResults, globalAdminPhoton, localAdminPhoton] = await Promise.all([
        nominatimSearchAllowed()
          ? searchNominatim(q, Math.max(limit, 6), "discovery", lang)
          : Promise.resolve([] as RankedPlaceCandidate[]),
        searchPhoton(q, Math.max(limit, 6), { layers: DISCOVERY_ADMIN_LAYERS, lang }),
        bias
          ? searchPhoton(q, 4, {
              bias,
              biasScale: 0.35,
              layers: DISCOVERY_LOCAL_LAYERS,
              lang,
            })
          : Promise.resolve([] as RankedPlaceCandidate[]),
      ]);

      let merged = [...nomResults, ...globalAdminPhoton, ...localAdminPhoton];

      // Only fall back to general street/venue search if admin layers returned very few results
      if (merged.length < 2) {
        const general = await searchPhoton(q, limit, { bias, lang });
        merged = [...merged, ...general];
      }

      const ranked = rankDiscoveryCandidates(merged, q, bias).map((c) => c.place);
      const deduped = deduplicatePlaces(ranked, limit, "discovery");
      setCached(searchCache, cacheKey, deduped);
      return deduped;
    }

    // Address / event-creation mode: exact streets, venues, house numbers biased near user
    let results = await searchPhoton(q, limit, { bias, lang });
    if (results.length < 2 && nominatimSearchAllowed()) {
      const fallback = await searchNominatim(q, limit, "address", lang);
      results = [...results, ...fallback];
    }

    const deduped = deduplicatePlaces(
      results.map((r) => r.place),
      limit,
      "address",
    );
    setCached(searchCache, cacheKey, deduped);
    return deduped;
  })();

  inFlightSearches.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inFlightSearches.delete(cacheKey);
  }
}

export async function reverseGeocodePoint(lat: number, lng: number): Promise<GeoPlaceDto | null> {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = getCached(reverseCache, cacheKey);
  if (cached !== undefined) return cached;

  const photonData = await fetchJsonWithTimeout<{ features?: PhotonFeature[] }>(
    upstreamUrl(config.photonUrl, "/reverse", new URLSearchParams({ lat: String(lat), lon: String(lng) })),
  );
  let place = photonData?.features?.[0]
    ? normalizePhotonFeature(photonData.features[0], 0)?.place ?? null
    : null;

  if (!place) {
    // A single lookup on an explicit user action (map pin), so public Nominatim is allowed here.
    const nomData = await fetchNominatim<NominatimItem>(
      "/reverse",
      new URLSearchParams({ format: "jsonv2", addressdetails: "1", lat: String(lat), lon: String(lng) }),
    );
    if (nomData && nomData.lat && nomData.lon) {
      place = normalizeNominatimItem(nomData, 0, "address")?.place ?? null;
    }
  }

  if (place) {
    place = {
      ...place,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
    };
  }

  setCached(reverseCache, cacheKey, place);
  return place;
}

function isPrivateOrLocalIp(raw: string): boolean {
  const ip = raw.trim().toLowerCase().replace(/^::ffff:/, "");
  if (!ip) return true;
  if (ip === "::1" || ip === "localhost" || ip.startsWith("127.")) return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("169.254.")) return true;
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80:")) return true;
  const m172 = ip.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

interface IpWhoResponse {
  success?: boolean;
  city?: string;
  region?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
}

interface IpApiCoResponse {
  error?: boolean;
  city?: string;
  region?: string;
  country_name?: string;
  latitude?: number;
  longitude?: number;
}

/**
 * Resolves an approximate city + coordinates from client IP (or host egress IP in local/LAN dev).
 * Used as a privacy-friendly fallback when browser geolocation is blocked (e.g. non-HTTPS HTTP).
 */
export async function lookupIpLocation(rawClientIp?: string | null): Promise<IpLocationDto | null> {
  const firstIp = rawClientIp?.split(",")[0]?.trim() ?? "";
  const publicIp = firstIp && !isPrivateOrLocalIp(firstIp) ? firstIp : "";
  const cacheKey = publicIp || "self";

  const cached = getCached(ipCache, cacheKey);
  if (cached !== undefined) return cached;

  const ipWhoUrl = publicIp
    ? `https://ipwho.is/${encodeURIComponent(publicIp)}`
    : "https://ipwho.is/";
  const ipWho = await fetchJsonWithTimeout<IpWhoResponse>(ipWhoUrl, 2500);
  if (
    ipWho &&
    ipWho.success !== false &&
    typeof ipWho.latitude === "number" &&
    typeof ipWho.longitude === "number" &&
    Number.isFinite(ipWho.latitude) &&
    Number.isFinite(ipWho.longitude) &&
    ipWho.city
  ) {
    const city = ipWho.city.trim();
    const state = (ipWho.region ?? "").trim();
    const country = (ipWho.country ?? "").trim();
    const result: IpLocationDto = {
      city,
      state,
      country,
      label: city,
      latitude: Number(ipWho.latitude.toFixed(4)),
      longitude: Number(ipWho.longitude.toFixed(4)),
    };
    setCached(ipCache, cacheKey, result);
    return result;
  }

  const ipApiUrl = publicIp
    ? `https://ipapi.co/${encodeURIComponent(publicIp)}/json/`
    : "https://ipapi.co/json/";
  const ipApi = await fetchJsonWithTimeout<IpApiCoResponse>(ipApiUrl, 2500);
  if (
    ipApi &&
    !ipApi.error &&
    typeof ipApi.latitude === "number" &&
    typeof ipApi.longitude === "number" &&
    Number.isFinite(ipApi.latitude) &&
    Number.isFinite(ipApi.longitude) &&
    ipApi.city
  ) {
    const city = ipApi.city.trim();
    const state = (ipApi.region ?? "").trim();
    const country = (ipApi.country_name ?? "").trim();
    const result: IpLocationDto = {
      city,
      state,
      country,
      label: city,
      latitude: Number(ipApi.latitude.toFixed(4)),
      longitude: Number(ipApi.longitude.toFixed(4)),
    };
    setCached(ipCache, cacheKey, result);
    return result;
  }

  setCached(ipCache, cacheKey, null);
  return null;
}
