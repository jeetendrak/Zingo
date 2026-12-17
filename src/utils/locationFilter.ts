import { haversineDistanceKm } from './geo';
import type { Product, ServiceArea, Shop } from '../types';

export interface CustomerLocationInput {
  city?: string;
  pincode?: string;
  lat: number;
  lng: number;
}

export function toTimestampMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function isShopSubscriptionExpired(
  shop?: Pick<Shop, 'subscriptionStatus' | 'trialEndAt'> | null,
  nowMs: number = Date.now()
): boolean {
  if (!shop) {
    return false;
  }
  if (shop.subscriptionStatus === 'expired' || shop.subscriptionStatus === 'payment_failed') {
    return true;
  }
  if (shop.subscriptionStatus === 'active') {
    return false;
  }
  if (shop.subscriptionStatus === 'trial' && shop.trialEndAt) {
    const endMs = toTimestampMillis(shop.trialEndAt);
    if (endMs > 0 && nowMs >= endMs) {
      return true;
    }
  }
  return false;
}

export function normalizeCityName(raw?: string): string {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'bangalore' || s === 'bengaluru' || s.includes('bengaluru') || s.includes('bangalore')) {
    return 'bengaluru';
  }
  if (s === 'pune' || s.includes('pune')) {
    return 'pune';
  }
  return s;
}

export function inferShopCity(shop: Pick<Shop, 'city' | 'area' | 'address' | 'locality'>): string {
  if (shop.city && shop.city.trim()) {
    return normalizeCityName(shop.city);
  }
  const combined = `${shop.area || ''} ${shop.locality || ''} ${shop.address || ''}`.toLowerCase();
  if (
    combined.includes('bengaluru') ||
    combined.includes('bangalore') ||
    combined.includes('koramangala') ||
    combined.includes('indiranagar') ||
    combined.includes('hsr') ||
    combined.includes('jayanagar')
  ) {
    return 'bengaluru';
  }
  if (
    combined.includes('pune') ||
    combined.includes('pashan') ||
    combined.includes('sus gaon') ||
    combined.includes('sutarwadi') ||
    combined.includes('baner') ||
    combined.includes('kothrud') ||
    combined.includes('aundh') ||
    combined.includes('viman nagar')
  ) {
    return 'pune';
  }
  return '';
}

const PUNE_WEST_CLUSTER_PINS = new Set(['411021', '411045', '411007', '411008', '411057', '411038']);

export interface ShopVisibilityDiagnostics {
  visible: boolean;
  distanceKm: number;
  issues: string[];
  hints: string[];
}

export function isShopServiceableForLocation(
  shop: Shop,
  location: CustomerLocationInput,
  serviceAreas: ServiceArea[] = [],
  nowMs: number = Date.now()
): { serviceable: boolean; distanceKm: number; reason?: string } {
  const hasValidCoords =
    Number.isFinite(shop.lat) &&
    Number.isFinite(shop.lng) &&
    (Math.abs(shop.lat) > 0.1 || Math.abs(shop.lng) > 0.1);
  const rawDistanceKm = hasValidCoords
    ? haversineDistanceKm(location.lat, location.lng, shop.lat, shop.lng)
    : 3.5;

  if (shop.approvalStatus !== 'approved') {
    return { serviceable: false, distanceKm: rawDistanceKm, reason: 'Store is pending admin approval.' };
  }
  if (!shop.isOpen) {
    return { serviceable: false, distanceKm: rawDistanceKm, reason: 'Store is currently closed.' };
  }
  if (shop.deliveryAvailable === false) {
    return { serviceable: false, distanceKm: rawDistanceKm, reason: 'Delivery is currently paused by this store.' };
  }
  if (isShopSubscriptionExpired(shop, nowMs)) {
    return { serviceable: false, distanceKm: rawDistanceKm, reason: 'Store subscription expired.' };
  }

  const targetCity = normalizeCityName(location.city);
  const shopCity = inferShopCity(shop);
  if (targetCity && shopCity && targetCity !== shopCity) {
    return {
      serviceable: false,
      distanceKm: rawDistanceKm,
      reason: `Store serves ${shop.city || shopCity}, outside selected city (${location.city}).`,
    };
  }

  const cleanPin = (location.pincode || '').trim();
  const shopPin = (shop.pincode || '').trim();
  const pinList = Array.isArray(shop.serviceablePincodes) ? shop.serviceablePincodes.map((p) => p.trim()).filter(Boolean) : [];
  const hasPincodeMatch =
    Boolean(cleanPin) &&
    (pinList.includes(cleanPin) || (Boolean(shopPin) && shopPin === cleanPin));

  const bothPuneWest =
    shopCity === 'pune' &&
    targetCity === 'pune' &&
    Boolean(cleanPin) &&
    PUNE_WEST_CLUSTER_PINS.has(cleanPin) &&
    (PUNE_WEST_CLUSTER_PINS.has(shopPin) || pinList.some((p) => PUNE_WEST_CLUSTER_PINS.has(p)) || !shopPin);

  const maxRadiusKm = Math.max(0.5, shop.deliveryRadiusKm || 5);
  const effectiveRadiusKm = bothPuneWest ? Math.max(maxRadiusKm, 10) : maxRadiusKm;

  if (
    cleanPin &&
    pinList.length > 0 &&
    !hasPincodeMatch &&
    !bothPuneWest &&
    rawDistanceKm > maxRadiusKm
  ) {
    return {
      serviceable: false,
      distanceKm: rawDistanceKm,
      reason: `PIN ${cleanPin} is outside ${shop.name}'s serviceable area.`,
    };
  }

  if (rawDistanceKm <= effectiveRadiusKm) {
    return { serviceable: true, distanceKm: rawDistanceKm };
  }

  // Also check if both customer and shop sit inside the same active city ServiceArea
  const matchingArea = serviceAreas.find((area) => {
    if (!area.isActive) return false;
    const areaCity = normalizeCityName(area.city);
    if (targetCity && areaCity && targetCity !== areaCity) return false;
    if (shopCity && areaCity && shopCity !== areaCity) return false;
    const custDist = haversineDistanceKm(location.lat, location.lng, area.centerLat, area.centerLng);
    const shopDist = hasValidCoords
      ? haversineDistanceKm(shop.lat, shop.lng, area.centerLat, area.centerLng)
      : 0;
    return custDist <= area.radiusKm && shopDist <= area.radiusKm;
  });

  if (matchingArea || (hasPincodeMatch && rawDistanceKm <= 20)) {
    return { serviceable: true, distanceKm: rawDistanceKm };
  }

  return {
    serviceable: false,
    distanceKm: rawDistanceKm,
    reason: `Store is ${rawDistanceKm.toFixed(1)} km away (delivery radius ${maxRadiusKm} km).`,
  };
}

export function diagnoseShopVisibility(
  shop: Shop,
  location: CustomerLocationInput,
  serviceAreas: ServiceArea[] = [],
  nowMs: number = Date.now()
): ShopVisibilityDiagnostics {
  const issues: string[] = [];
  const hints: string[] = [];

  if (shop.approvalStatus !== 'approved') {
    issues.push(`Approval status is "${shop.approvalStatus}" (must be "approved").`);
  }
  if (!shop.isOpen) {
    issues.push('Store toggle is currently Closed.');
  }
  if (shop.deliveryAvailable === false) {
    issues.push('Delivery toggle is currently paused.');
  }
  if (isShopSubscriptionExpired(shop, nowMs)) {
    issues.push('Trial or subscription has expired.');
    hints.push('Activate 30-day subscription or extend trial for this merchant.');
  }

  const serviceCheck = isShopServiceableForLocation(shop, location, serviceAreas, nowMs);
  if (!serviceCheck.serviceable && serviceCheck.reason && !issues.some((i) => i === serviceCheck.reason)) {
    issues.push(serviceCheck.reason);
    if (serviceCheck.distanceKm > (shop.deliveryRadiusKm || 5)) {
      hints.push(`Increase delivery radius to at least ${Math.ceil(serviceCheck.distanceKm)} km or verify store pin.`);
    }
    if (location.pincode && !(shop.serviceablePincodes || []).includes(location.pincode)) {
      hints.push(`Add PIN ${location.pincode} to serviceable pincodes.`);
    }
  }

  return {
    visible: serviceCheck.serviceable && issues.length === 0,
    distanceKm: serviceCheck.distanceKm,
    issues,
    hints,
  };
}

export function filterServiceableShopsAndProducts(params: {
  shops: Shop[];
  products: Product[];
  selectedLocation: CustomerLocationInput;
  serviceAreas?: ServiceArea[];
  nowMs?: number;
}): {
  eligibleShops: Array<{ shop: Shop; distanceKm: number }>;
  eligibleProducts: Product[];
  eligibleShopMap: Map<string, Shop>;
} {
  const { shops, products, selectedLocation, serviceAreas = [], nowMs = Date.now() } = params;
  const eligibleShops: Array<{ shop: Shop; distanceKm: number }> = [];

  for (const shop of shops) {
    const check = isShopServiceableForLocation(shop, selectedLocation, serviceAreas, nowMs);
    if (check.serviceable) {
      eligibleShops.push({ shop, distanceKm: check.distanceKm });
    }
  }

  eligibleShops.sort((a, b) => a.distanceKm - b.distanceKm);
  const eligibleShopMap = new Map(eligibleShops.map((entry) => [entry.shop.shopId, entry.shop]));

  const eligibleProducts = products.filter(
    (prod) =>
      prod.isAvailable &&
      prod.stockQuantity > 0 &&
      eligibleShopMap.has(prod.shopId)
  );

  return { eligibleShops, eligibleProducts, eligibleShopMap };
}
