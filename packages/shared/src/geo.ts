const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export interface GeoBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export function boundingBoxFromCenter(lat: number, lng: number, radiusKm: number): GeoBounds {
  const latDelta = radiusKm / 111.32;
  const cosLat = Math.max(Math.cos(toRad(lat)), 0.01);
  const lngDelta = radiusKm / (111.32 * cosLat);
  return {
    north: Math.min(90, lat + latDelta),
    south: Math.max(-90, lat - latDelta),
    east: lng + lngDelta,
    west: lng - lngDelta,
  };
}

export function isPointInBounds(lat: number, lng: number, bounds: GeoBounds): boolean {
  if (lat < bounds.south || lat > bounds.north) return false;
  if (bounds.west <= bounds.east) {
    return lng >= bounds.west && lng <= bounds.east;
  }
  // Handles anti-meridian wrap (e.g. Pacific viewports where west > east)
  return lng >= bounds.west || lng <= bounds.east;
}

/**
 * Masks exact coordinates to ~550m precision for reveal-on-RSVP privacy.
 */
export function roundApproximateCoords(lat: number, lng: number): { latitude: number; longitude: number } {
  return {
    latitude: Math.round(lat * 200) / 200,
    longitude: Math.round(lng * 200) / 200,
  };
}
