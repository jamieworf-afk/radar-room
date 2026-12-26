// Data sources — see README "Data sources & terms" before changing these.
// Aircraft: adsb.lol (free, no key, ODbL). Browsers can't call it directly
// (no CORS headers), so requests go through /adsb — the Vite dev proxy
// locally, proxy/adsb-proxy.mjs (or a host rewrite) in production.
// ISS: wheretheiss.at (free, no key). Place search: OpenStreetMap Nominatim.

export interface Centre {
  lat: number;
  lon: number;
  label: string;
}

export interface Aircraft {
  hex: string;
  flight?: string;
  r?: string; // registration
  t?: string; // ICAO type designator
  lat?: number;
  lon?: number;
  alt_baro?: number | 'ground';
  gs?: number; // ground speed, knots
  track?: number; // heading, degrees
  squawk?: string;
  dbFlags?: number; // bit 1 = military, 2 = interesting, 4 = PIA, 8 = LADD
  seen?: number;
}

export const isMilitary = (a: Aircraft) => ((a.dbFlags ?? 0) & 1) === 1;
export const onGround = (a: Aircraft) => a.alt_baro === 'ground';

const ADSB_BASE = import.meta.env.VITE_ADSB_BASE ?? '/adsb';
const ISS_BASE = import.meta.env.VITE_ISS_BASE ?? '/iss';

export async function fetchAircraft(
  centre: Centre,
  rangeNm: number,
  signal?: AbortSignal,
): Promise<Aircraft[]> {
  const url = `${ADSB_BASE}/lat/${centre.lat.toFixed(4)}/lon/${centre.lon.toFixed(4)}/dist/${Math.min(rangeNm, 250)}`;
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`ADS-B feed returned ${res.status}`);
  const data = (await res.json()) as { ac?: Aircraft[] };
  return (data.ac ?? []).filter((a) => a.lat != null && a.lon != null);
}

export interface IssFix {
  lat: number;
  lon: number;
  altitudeKm: number;
  velocityKmh: number;
}

export async function fetchIss(signal?: AbortSignal): Promise<IssFix> {
  const res = await fetch(`${ISS_BASE}/satellites/25544`, { signal });
  if (!res.ok) throw new Error(`ISS feed returned ${res.status}`);
  const d = (await res.json()) as {
    latitude: number;
    longitude: number;
    altitude: number;
    velocity: number;
  };
  return {
    lat: d.latitude,
    lon: d.longitude,
    altitudeKm: d.altitude,
    velocityKmh: d.velocity,
  };
}

export async function searchPlace(query: string): Promise<Centre[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Place search returned ${res.status}`);
  const rows = (await res.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
  }>;
  return rows.map((r) => ({
    lat: parseFloat(r.lat),
    lon: parseFloat(r.lon),
    label: r.display_name.split(',').slice(0, 2).join(','),
  }));
}

export function distanceNm(a: Centre, lat: number, lon: number): number {
  const R = 3440.065; // Earth radius, nautical miles
  const dLat = ((lat - a.lat) * Math.PI) / 180;
  const dLon = ((lon - a.lon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((lat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// VesselFinder's official embed needs the full parameter set — a bare
// /aismap?zoom&lat&lon returns 400 "Bad request". `ra` (referrer) is required.
export function vesselFinderUrl(centre: Centre, zoom = 10): string {
  const params = new URLSearchParams({
    zoom: String(zoom),
    lat: centre.lat.toFixed(5),
    lon: centre.lon.toFixed(5),
    width: '100%',
    height: '100%',
    names: 'true',
    track: 'false',
    fleet: 'false',
    fleet_name: 'false',
    fleet_hide_old_positions: 'false',
    clicktoact: 'false',
    store_pos: 'false',
    ra: window.location.href,
  });
  return `https://www.vesselfinder.com/aismap?${params.toString()}`;
}

export type WindyLayer = 'wind' | 'rain' | 'temp' | 'pressure' | 'waves' | 'clouds';

export function windyUrl(centre: Centre, layer: WindyLayer, zoom = 8): string {
  const params = new URLSearchParams({
    lat: centre.lat.toFixed(3),
    lon: centre.lon.toFixed(3),
    detailLat: centre.lat.toFixed(3),
    detailLon: centre.lon.toFixed(3),
    zoom: String(zoom),
    level: 'surface',
    overlay: layer,
    product: 'ecmwf',
    menu: '',
    message: 'true',
    marker: 'true',
    calendar: 'now',
    pressure: layer === 'pressure' ? 'true' : '',
    type: 'map',
    location: 'coordinates',
    detail: '',
    metricWind: 'kt',
    metricTemp: '°C',
    radarRange: '-1',
  });
  return `https://embed.windy.com/embed2.html?${params.toString()}`;
}
