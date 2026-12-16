import type { ServiceArea } from '../types';

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function estimateDeliveryMins(distanceKm: number, prepTimeMins = 5): number {
  const travelMins = Math.max(4, Math.ceil(distanceKm * 3.5));
  return Math.min(45, prepTimeMins + travelMins);
}

export function isWithinServiceAreas(
  lat: number,
  lng: number,
  areas: ServiceArea[]
): { serviceable: boolean; matchedArea: ServiceArea | null } {
  const activeAreas = areas.filter((a) => a.isActive);
  if (activeAreas.length === 0) {
    return { serviceable: true, matchedArea: null };
  }
  for (const area of activeAreas) {
    const dist = haversineDistanceKm(lat, lng, area.centerLat, area.centerLng);
    if (dist <= area.radiusKm) {
      return { serviceable: true, matchedArea: area };
    }
  }
  return { serviceable: false, matchedArea: null };
}

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
  }).format(safe);
}

export function formatDateTime(ts: unknown): string {
  if (!ts) return 'Just now';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    date = new Date(ts);
  }
  if (!date || Number.isNaN(date.getTime())) return 'Just now';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
