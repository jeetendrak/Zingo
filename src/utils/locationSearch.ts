import { haversineDistanceKm } from './geo';

export interface ResolvedLocationResult {
  id: string;
  displayName: string;
  street: string;
  area: string;
  city: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  source: 'local' | 'osm';
}

export const KNOWN_INDIA_LOCATIONS: ResolvedLocationResult[] = [
  {
    id: 'loc_pashan_411021',
    displayName: 'Pashan, Pune, Maharashtra 411021',
    street: 'Pashan-Sus Road, Pashan',
    area: 'Pashan',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    lat: 18.5362,
    lng: 73.7927,
    source: 'local',
  },
  {
    id: 'loc_sus_411021',
    displayName: 'Sus Gaon, Pune, Maharashtra 411021',
    street: 'Sus Gaon Main Road, Near Sus Khind',
    area: 'Sus Gaon',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    lat: 18.5468,
    lng: 73.7604,
    source: 'local',
  },
  {
    id: 'loc_sutarwadi_411021',
    displayName: 'Sutarwadi, Pashan, Pune 411021',
    street: 'Sutarwadi Chowk, Pashan-Sus Road',
    area: 'Sutarwadi',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    lat: 18.5458,
    lng: 73.7845,
    source: 'local',
  },
  {
    id: 'loc_baner_pashan_link_411021',
    displayName: 'Baner Pashan Link Road, Pune 411021',
    street: 'Baner Pashan Link Road',
    area: 'Baner Pashan Link Road',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    lat: 18.5503,
    lng: 73.7942,
    source: 'local',
  },
  {
    id: 'loc_baner_411045',
    displayName: 'Baner High Street, Baner, Pune 411045',
    street: 'Baner Road, Near High Street',
    area: 'Baner',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411045',
    lat: 18.559,
    lng: 73.7868,
    source: 'local',
  },
  {
    id: 'loc_balewadi_411045',
    displayName: 'Balewadi Phata, Balewadi, Pune 411045',
    street: 'Balewadi High Street',
    area: 'Balewadi',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411045',
    lat: 18.5724,
    lng: 73.7736,
    source: 'local',
  },
  {
    id: 'loc_bavdhan_411021',
    displayName: 'Bavdhan, NDA Pashan Road, Pune 411021',
    street: 'NDA Pashan Road, Bavdhan',
    area: 'Bavdhan',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    lat: 18.5135,
    lng: 73.7785,
    source: 'local',
  },
  {
    id: 'loc_aundh_411007',
    displayName: 'Aundh, ITI Road, Pune 411007',
    street: 'ITI Road, Parihar Chowk, Aundh',
    area: 'Aundh',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411007',
    lat: 18.5602,
    lng: 73.8037,
    source: 'local',
  },
  {
    id: 'loc_kothrud_411038',
    displayName: 'Kothrud, Paud Road, Pune 411038',
    street: 'Paud Road, Near Karve Statue, Kothrud',
    area: 'Kothrud',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411038',
    lat: 18.5074,
    lng: 73.8077,
    source: 'local',
  },
  {
    id: 'loc_wakad_411057',
    displayName: 'Wakad, Datta Mandir Road, Pune 411057',
    street: 'Datta Mandir Road, Wakad',
    area: 'Wakad',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411057',
    lat: 18.5987,
    lng: 73.7618,
    source: 'local',
  },
  {
    id: 'loc_hinjewadi_411057',
    displayName: 'Hinjewadi Phase 1, Pune 411057',
    street: 'Rajiv Gandhi Infotech Park Phase 1',
    area: 'Hinjewadi',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411057',
    lat: 18.5913,
    lng: 73.7389,
    source: 'local',
  },
  {
    id: 'loc_deccan_411004',
    displayName: 'Deccan Gymkhana, FC Road, Pune 411004',
    street: 'Fergusson College Road, Shivajinagar',
    area: 'Deccan Gymkhana',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411004',
    lat: 18.5167,
    lng: 73.8414,
    source: 'local',
  },
  {
    id: 'loc_viman_nagar_411014',
    displayName: 'Viman Nagar, Pune 411014',
    street: 'Datta Mandir Chowk, Viman Nagar',
    area: 'Viman Nagar',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411014',
    lat: 18.5679,
    lng: 73.9143,
    source: 'local',
  },
  {
    id: 'loc_pimple_saudagar_411017',
    displayName: 'Pimple Saudagar, Pune 411017',
    street: 'Kunal Icon Road, Pimple Saudagar',
    area: 'Pimple Saudagar',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411017',
    lat: 18.5978,
    lng: 73.7978,
    source: 'local',
  },
];

export function matchLocalLocations(queryStr: string): ResolvedLocationResult[] {
  const q = queryStr.trim().toLowerCase();
  if (!q) return KNOWN_INDIA_LOCATIONS.slice(0, 5);
  return KNOWN_INDIA_LOCATIONS.filter((loc) => {
    const hay = `${loc.pincode} ${loc.area} ${loc.street} ${loc.city} ${loc.displayName}`.toLowerCase();
    return q
      .split(/\s+/)
      .filter(Boolean)
      .every((part) => hay.includes(part));
  });
}

interface NominatimAddress {
  road?: string;
  suburb?: string;
  neighbourhood?: string;
  quarter?: string;
  village?: string;
  town?: string;
  city?: string;
  county?: string;
  state_district?: string;
  state?: string;
  postcode?: string;
}

interface NominatimItem {
  place_id?: number;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: NominatimAddress;
}

export function mapNominatimToResolved(item: NominatimItem, fallbackQuery = ''): ResolvedLocationResult | null {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const addr = item.address || {};
  const area =
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.village ||
    addr.town ||
    addr.city ||
    'Pune';
  const city = addr.city || addr.town || addr.state_district || addr.county || 'Pune';
  const state = addr.state || 'Maharashtra';
  const pincodeMatch = (addr.postcode || fallbackQuery).match(/\b([1-9][0-9]{5})\b/);
  const pincode = pincodeMatch ? pincodeMatch[1] : addr.postcode || '';
  const streetParts = [addr.road, area].filter(Boolean);
  const street =
    streetParts.length > 0
      ? streetParts.join(', ')
      : (item.display_name || '').split(',').slice(0, 2).join(',').trim();

  return {
    id: `osm_${item.place_id || `${lat}_${lng}`}`,
    displayName: item.display_name || `${street}, ${city} ${pincode}`.trim(),
    street: street || area,
    area,
    city,
    state,
    pincode,
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
    source: 'osm',
  };
}

export async function searchLocations(
  queryStr: string,
  signal?: AbortSignal
): Promise<ResolvedLocationResult[]> {
  const trimmed = queryStr.trim();
  const localMatches = matchLocalLocations(trimmed);

  if (trimmed.length < 3) {
    return localMatches.slice(0, 6);
  }

  try {
    const isPin = /^[1-9][0-9]{5}$/.test(trimmed);
    const searchQ = isPin
      ? `${trimmed}, India`
      : trimmed.toLowerCase().includes('india')
      ? trimmed
      : `${trimmed}, India`;

    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&limit=6&q=${encodeURIComponent(
      searchQ
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) {
      return localMatches.slice(0, 6);
    }
    const raw = (await res.json()) as NominatimItem[];
    const osmResults = raw
      .map((item) => mapNominatimToResolved(item, trimmed))
      .filter((x): x is ResolvedLocationResult => x !== null);

    // Deduplicate local matches first (more curated street/PIN labels), then append OSM hits
    const combined: ResolvedLocationResult[] = [...localMatches];
    for (const r of osmResults) {
      const tooClose = combined.some(
        (existing) => haversineDistanceKm(existing.lat, existing.lng, r.lat, r.lng) < 0.25 &&
          existing.pincode === r.pincode
      );
      if (!tooClose) {
        combined.push(r);
      }
    }
    return combined.slice(0, 7);
  } catch {
    return localMatches.slice(0, 6);
  }
}

export async function reverseGeocodeCoords(lat: number, lng: number): Promise<ResolvedLocationResult> {
  let nearestLocal = KNOWN_INDIA_LOCATIONS[0];
  let bestDist = Infinity;
  for (const loc of KNOWN_INDIA_LOCATIONS) {
    const d = haversineDistanceKm(lat, lng, loc.lat, loc.lng);
    if (d < bestDist) {
      bestDist = d;
      nearestLocal = loc;
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const item = (await res.json()) as NominatimItem;
      const mapped = mapNominatimToResolved({ ...item, lat: String(lat), lon: String(lng) });
      if (mapped) {
        return {
          ...mapped,
          pincode: mapped.pincode || nearestLocal.pincode,
        };
      }
    }
  } catch {
    // Fallback cleanly to nearest curated locality below
  }

  return {
    ...nearestLocal,
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
  };
}
