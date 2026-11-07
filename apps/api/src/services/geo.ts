/** Geographic helpers. Distances in metres, coordinates in degrees (WGS84). */

const EARTH_RADIUS_M = 6_371_000;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance (Haversine). Accurate to well under a metre at city scale. */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/** Bounding box around a point; used to pre-filter with the (latitude, longitude) index before exact distances. */
export function boundingBox(lat: number, lng: number, radiusMeters: number) {
  const dLat = (radiusMeters / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLng = dLat / Math.max(Math.cos(toRad(lat)), 0.01);
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}

/**
 * Public position: snapped to a grid of about `meters` so the exact spot (a tent, a house) is never published.
 * Snapping (not random noise) keeps the same place stable across reports.
 */
export function roundForPublic(lat: number, lng: number, meters = 100) {
  const step = meters / 111_320; // degrees of latitude per `meters`
  const snappedLat = Math.round(lat / step) * step;
  // Longitude step from the snapped latitude, so every point in the same cell gets the same grid.
  const lngStep = step / Math.max(Math.cos(toRad(snappedLat)), 0.01);
  return { lat: snappedLat, lng: Math.round(lng / lngStep) * lngStep };
}

type Ring = [number, number][]; // [lng, lat] as in GeoJSON

/** Ray-casting point-in-polygon for a GeoJSON Polygon or MultiPolygon (holes respected). */
export function pointInGeoJson(lat: number, lng: number, geometry: unknown): boolean {
  const g = geometry as { type?: string; coordinates?: unknown };
  const polygons: Ring[][] =
    g?.type === 'Polygon' ? [g.coordinates as Ring[]] : g?.type === 'MultiPolygon' ? (g.coordinates as Ring[][]) : [];
  return polygons.some(([outer, ...holes]) => inRing(lat, lng, outer) && !holes.some((h) => inRing(lat, lng, h)));
}

function inRing(lat: number, lng: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
