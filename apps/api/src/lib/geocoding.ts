import type { GeoPlaceDto } from "@festita/shared";

const USER_AGENT = "Festita/1.0 (https://festita.com)";
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<GeoPlaceDto[]>>();
const reverseCache = new Map<string, CacheEntry<GeoPlaceDto | null>>();

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, value: T) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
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
  };
}

interface NominatimItem {
  place_id?: number | string;
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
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
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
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

function normalizePhotonFeature(feature: PhotonFeature, idx: number): GeoPlaceDto | null {
  const coords = feature.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;
  const [longitude, latitude] = coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const p = feature.properties ?? {};
  const streetLine = formatStreetLine(p.street, p.housenumber);
  const name = p.name?.trim() ?? "";
  const neighborhood = (p.district || p.locality || "").trim();
  const city = (p.city || p.county || "").trim();
  const state = (p.state || "").trim();
  const postcode = (p.postcode || "").trim();

  const title = name && streetLine && name.toLowerCase() !== streetLine.toLowerCase()
    ? name
    : streetLine || name || neighborhood || city;

  if (!title) return null;

  const address = streetLine || name;
  const venueName = name || streetLine || neighborhood;
  const subtitleParts: string[] = [];
  if (name && streetLine && name.toLowerCase() !== streetLine.toLowerCase()) {
    subtitleParts.push(streetLine);
  }
  if (neighborhood && neighborhood.toLowerCase() !== title.toLowerCase()) {
    subtitleParts.push(neighborhood);
  }
  if (city && city.toLowerCase() !== title.toLowerCase()) {
    subtitleParts.push(city);
  }
  if (state && state.toLowerCase() !== city.toLowerCase()) {
    subtitleParts.push(state);
  }

  return {
    id: `photon_${p.osm_type ?? "x"}_${p.osm_id ?? idx}_${latitude.toFixed(5)}`,
    title,
    subtitle: subtitleParts.join(", "),
    venueName,
    address,
    neighborhood: neighborhood || city,
    city,
    state,
    postcode,
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
  };
}

function normalizeNominatimItem(item: NominatimItem, idx: number): GeoPlaceDto | null {
  const latitude = Number(item.lat);
  const longitude = Number(item.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const a = item.address ?? {};
  const road = a.road || a.pedestrian || "";
  const streetLine = formatStreetLine(road, a.house_number);
  const poiName =
    (item.name || a.amenity || a.leisure || a.tourism || a.building || a.shop || "").trim();
  const neighborhood = (a.suburb || a.neighbourhood || a.quarter || a.city_district || "").trim();
  const city = (a.city || a.town || a.village || a.municipality || "").trim();
  const state = (a.state || "").trim();
  const postcode = (a.postcode || "").trim();

  const title =
    poiName && streetLine && poiName.toLowerCase() !== streetLine.toLowerCase()
      ? poiName
      : streetLine || poiName || item.display_name?.split(",")[0]?.trim() || "";
  if (!title) return null;

  const address = streetLine || poiName || title;
  const venueName = poiName || streetLine || neighborhood || title;
  const subtitleParts: string[] = [];
  if (poiName && streetLine && poiName.toLowerCase() !== streetLine.toLowerCase()) {
    subtitleParts.push(streetLine);
  }
  if (neighborhood && neighborhood.toLowerCase() !== title.toLowerCase()) {
    subtitleParts.push(neighborhood);
  }
  if (city && city.toLowerCase() !== title.toLowerCase()) {
    subtitleParts.push(city);
  }
  if (state && state.toLowerCase() !== city.toLowerCase()) {
    subtitleParts.push(state);
  }

  return {
    id: `nom_${item.place_id ?? idx}`,
    title,
    subtitle: subtitleParts.join(", ") || item.display_name || "",
    venueName,
    address,
    neighborhood: neighborhood || city,
    city,
    state,
    postcode,
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
  };
}

function deduplicatePlaces(places: GeoPlaceDto[], limit: number): GeoPlaceDto[] {
  const seen = new Set<string>();
  const out: GeoPlaceDto[] = [];
  for (const p of places) {
    const key = `${p.title.toLowerCase()}|${p.neighborhood.toLowerCase()}|${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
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
  bias?: { lat: number; lng: number },
): Promise<GeoPlaceDto[]> {
  const params = new URLSearchParams({ q, limit: String(Math.min(limit + 2, 10)) });
  if (bias) {
    params.set("lat", String(bias.lat));
    params.set("lon", String(bias.lng));
  }
  const data = await fetchJsonWithTimeout<{ features?: PhotonFeature[] }>(
    `https://photon.komoot.io/api/?${params.toString()}`,
  );
  if (!data?.features) return [];
  return data.features
    .map((f, idx) => normalizePhotonFeature(f, idx))
    .filter((p): p is GeoPlaceDto => Boolean(p));
}

async function searchNominatim(q: string, limit: number): Promise<GeoPlaceDto[]> {
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    addressdetails: "1",
    limit: String(limit),
  });
  const data = await fetchJsonWithTimeout<NominatimItem[]>(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
  );
  if (!Array.isArray(data)) return [];
  return data
    .map((item, idx) => normalizeNominatimItem(item, idx))
    .filter((p): p is GeoPlaceDto => Boolean(p));
}

async function searchBrazilianCep(cepDigits: string): Promise<GeoPlaceDto[]> {
  const cep = await fetchJsonWithTimeout<ViaCepResponse>(
    `https://viacep.com.br/ws/${cepDigits}/json/`,
    3500,
  );
  if (!cep || cep.erro || !cep.localidade) return [];

  const street = cep.logradouro?.trim() ?? "";
  const neighborhood = cep.bairro?.trim() ?? "";
  const city = cep.localidade.trim();
  const state = cep.uf?.trim() ?? "";
  const queryText = [street, neighborhood, city, state, "Brasil"].filter(Boolean).join(", ");

  let geo = await searchPhoton(queryText, 3);
  if (geo.length === 0) {
    geo = await searchNominatim(queryText, 3);
  }
  const best = geo[0];
  if (!best) return [];

  const title = street || neighborhood || city;
  const subtitle = [neighborhood, city, state, cep.cep].filter(Boolean).join(", ");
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
      postcode: cep.cep ?? cepDigits,
      latitude: best.latitude,
      longitude: best.longitude,
    },
  ];
}

export async function searchAddresses(opts: {
  q: string;
  lat?: number;
  lng?: number;
  limit?: number;
}): Promise<GeoPlaceDto[]> {
  const q = opts.q.trim();
  const limit = opts.limit ?? 6;
  if (q.length < 2) return [];

  const bias =
    opts.lat !== undefined && opts.lng !== undefined
      ? { lat: opts.lat, lng: opts.lng }
      : undefined;

  const cacheKey = `${q.toLowerCase()}|${bias ? `${bias.lat.toFixed(2)},${bias.lng.toFixed(2)}` : "none"}|${limit}`;
  const cached = getCached(searchCache, cacheKey);
  if (cached) return cached;

  // Support direct Brazilian CEP search (e.g., 05422-000 or 01310100)
  const cepMatch = q.match(/^(\d{5})-?(\d{3})$/);
  if (cepMatch) {
    const cepResults = await searchBrazilianCep(`${cepMatch[1]}${cepMatch[2]}`);
    if (cepResults.length > 0) {
      setCached(searchCache, cacheKey, cepResults);
      return cepResults;
    }
  }

  let results = await searchPhoton(q, limit, bias);
  if (results.length < 2) {
    const fallback = await searchNominatim(q, limit);
    results = [...results, ...fallback];
  }

  const deduped = deduplicatePlaces(results, limit);
  setCached(searchCache, cacheKey, deduped);
  return deduped;
}

export async function reverseGeocodePoint(lat: number, lng: number): Promise<GeoPlaceDto | null> {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = getCached(reverseCache, cacheKey);
  if (cached !== undefined) return cached;

  const photonData = await fetchJsonWithTimeout<{ features?: PhotonFeature[] }>(
    `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`,
  );
  let place = photonData?.features?.[0] ? normalizePhotonFeature(photonData.features[0], 0) : null;

  if (!place) {
    const nomData = await fetchJsonWithTimeout<NominatimItem>(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${lat}&lon=${lng}`,
    );
    if (nomData && nomData.lat && nomData.lon) {
      place = normalizeNominatimItem(nomData, 0);
    }
  }

  // Keep exact requested pin coordinates so the marker doesn't unexpectedly jump away from where the user clicked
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
