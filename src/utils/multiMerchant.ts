import { estimateDeliveryMins } from './geo';
import { isShopServiceableForLocation, type CustomerLocationInput } from './locationFilter';
import type { CartItem, MerchantCartGroup, Product, ServiceArea, Shop } from '../types';

export type AlternativeMatchType = 'exact' | 'same_brand_pack' | 'equivalent';

export interface AlternativeProductMatch {
  product: Product;
  shop: Shop;
  matchType: AlternativeMatchType;
  matchLabel: string;
  distanceKm: number;
  etaMins: number;
  score: number;
}

const STOP_WORDS = new Set([
  'fresh',
  'organic',
  'pack',
  'packet',
  'pouch',
  'bottle',
  'box',
  'premium',
  'classic',
  'the',
  'and',
  'with',
  'for',
  'of',
]);

export function normalizeTextForMatch(raw?: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeProductName(raw?: string): string[] {
  const normalized = normalizeTextForMatch(raw);
  if (!normalized) return [];
  return normalized
    .split(' ')
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function normalizeUnitKey(product: Pick<Product, 'unit' | 'packSize' | 'unitType'>): string {
  if (typeof product.packSize === 'number' && product.unitType) {
    return `${product.packSize}:${product.unitType}`;
  }
  return normalizeTextForMatch(product.unit).replace(/\s+/g, '');
}

function scoreProductMatch(
  targetName: string,
  targetProduct: Product | undefined,
  candidate: Product
): { matchType: AlternativeMatchType; matchLabel: string; score: number } | null {
  const normTarget = normalizeTextForMatch(targetName);
  const normCandidate = normalizeTextForMatch(candidate.name);
  if (!normTarget || !normCandidate) return null;

  const sameCategory = targetProduct ? candidate.categoryId === targetProduct.categoryId : false;
  const targetTokens = tokenizeProductName(targetName);
  const candidateTokens = tokenizeProductName(candidate.name);
  const candidateKeywords = (candidate.searchKeywords || []).map((k) => normalizeTextForMatch(k));

  const sharedTokens = targetTokens.filter((t) =>
    candidateTokens.some((ct) => ct === t || ct.includes(t) || t.includes(ct))
  );
  const queryMatchesKeyword =
    candidateKeywords.some((k) => k.includes(normTarget) || normTarget.includes(k)) ||
    targetTokens.some((t) => candidateKeywords.some((k) => k.includes(t)));

  const samePack = targetProduct
    ? normalizeUnitKey(targetProduct) === normalizeUnitKey(candidate)
    : false;

  // 1. Exact product match
  if (
    normTarget === normCandidate ||
    (targetTokens.length > 0 &&
      sharedTokens.length === targetTokens.length &&
      candidateTokens.length === targetTokens.length &&
      (!targetProduct || samePack))
  ) {
    return {
      matchType: 'exact',
      matchLabel: 'Exact Match',
      score: 100 + (samePack ? 10 : 0),
    };
  }

  // 2. Same brand & pack size (or full phrase match with matching pack/tokens)
  const targetBrand = targetTokens[0];
  const candidateBrand = candidateTokens[0];
  const sameBrand = Boolean(targetBrand && candidateBrand && targetBrand === candidateBrand);
  const overlapRatio =
    targetTokens.length > 0 ? sharedTokens.length / targetTokens.length : 0;

  if (
    (normCandidate.includes(normTarget) || normTarget.includes(normCandidate)) &&
    (samePack || overlapRatio >= 0.7)
  ) {
    return {
      matchType: 'same_brand_pack',
      matchLabel: samePack ? 'Same Brand & Pack' : 'Direct Match',
      score: 85 + (samePack ? 8 : 0),
    };
  }

  if (sameBrand && sharedTokens.length >= 2 && samePack) {
    return {
      matchType: 'same_brand_pack',
      matchLabel: 'Same Brand & Pack',
      score: 82,
    };
  }

  // 3. Equivalent product alternative
  if (
    sharedTokens.length > 0 ||
    normCandidate.includes(normTarget) ||
    queryMatchesKeyword
  ) {
    let score = 40 + sharedTokens.length * 12;
    if (sameCategory) score += 10;
    if (samePack) score += 8;
    if (queryMatchesKeyword) score += 6;
    return {
      matchType: 'equivalent',
      matchLabel: 'Equivalent Alternative',
      score,
    };
  }

  return null;
}

/**
 * Searches other approved, open, delivery-enabled, active-subscription nearby shops
 * that serve the customer's selected delivery address for matching in-stock products.
 */
export function findAlternativeMerchantProducts(params: {
  queryOrProduct: string | Product;
  excludedShopId?: string;
  shops: Shop[];
  products: Product[];
  selectedLocation: CustomerLocationInput;
  serviceAreas?: ServiceArea[];
  nowMs?: number;
  limitResults?: number;
}): AlternativeProductMatch[] {
  const {
    queryOrProduct,
    excludedShopId,
    shops,
    products,
    selectedLocation,
    serviceAreas = [],
    nowMs = Date.now(),
    limitResults = 6,
  } = params;

  const targetProduct = typeof queryOrProduct === 'string' ? undefined : queryOrProduct;
  const targetName = typeof queryOrProduct === 'string' ? queryOrProduct : queryOrProduct.name;
  const trimmed = targetName.trim();
  if (trimmed.length < 2) return [];

  const serviceableShopMap = new Map<string, { shop: Shop; distanceKm: number }>();
  for (const shop of shops) {
    if (excludedShopId && shop.shopId === excludedShopId) continue;
    const check = isShopServiceableForLocation(shop, selectedLocation, serviceAreas, nowMs);
    if (check.serviceable) {
      serviceableShopMap.set(shop.shopId, { shop, distanceKm: check.distanceKm });
    }
  }

  if (serviceableShopMap.size === 0) return [];

  const matches: AlternativeProductMatch[] = [];

  for (const candidate of products) {
    if (!candidate.isAvailable || candidate.stockQuantity <= 0) continue;
    if (targetProduct && candidate.productId === targetProduct.productId) continue;
    const shopEntry = serviceableShopMap.get(candidate.shopId);
    if (!shopEntry) continue;

    const scored = scoreProductMatch(trimmed, targetProduct, candidate);
    if (!scored) continue;

    matches.push({
      product: candidate,
      shop: shopEntry.shop,
      matchType: scored.matchType,
      matchLabel: scored.matchLabel,
      distanceKm: shopEntry.distanceKm,
      etaMins: estimateDeliveryMins(shopEntry.distanceKm, shopEntry.shop.prepTimeMins),
      score: scored.score,
    });
  }

  const priorityOrder: Record<AlternativeMatchType, number> = {
    exact: 0,
    same_brand_pack: 1,
    equivalent: 2,
  };

  matches.sort((a, b) => {
    const pDiff = priorityOrder[a.matchType] - priorityOrder[b.matchType];
    if (pDiff !== 0) return pDiff;
    if (b.score !== a.score) return b.score - a.score;
    const dDiff = a.distanceKm - b.distanceKm;
    if (Math.abs(dDiff) > 0.25) return dDiff;
    return a.product.sellingPrice - b.product.sellingPrice;
  });

  return matches.slice(0, limitResults);
}

/**
 * Groups flat cart items into shop-wise order groups without duplicating any merchant.
 * Supports legacy single-shop carts where items may omit `shopId`.
 */
export function groupCartItemsByShop(params: {
  items: CartItem[];
  fallbackShopId?: string;
  fallbackShopName?: string;
  couponCodesByShop?: Record<string, string>;
  legacyCouponCode?: string;
}): MerchantCartGroup[] {
  const {
    items,
    fallbackShopId = '',
    fallbackShopName = '',
    couponCodesByShop = {},
    legacyCouponCode = '',
  } = params;

  const groupMap = new Map<string, MerchantCartGroup>();

  for (const rawItem of items) {
    if (rawItem.quantity <= 0) continue;
    const resolvedShopId = rawItem.shopId || fallbackShopId || 'default_shop';
    const resolvedShopName = rawItem.shopName || fallbackShopName || 'ZINGO Store';

    const existingGroup = groupMap.get(resolvedShopId);
    if (existingGroup) {
      const existingItem = existingGroup.items.find((i) => i.productId === rawItem.productId);
      if (existingItem) {
        existingItem.quantity += rawItem.quantity;
        existingItem.sellingPrice = rawItem.sellingPrice;
        existingItem.mrp = rawItem.mrp;
      } else {
        existingGroup.items.push({
          ...rawItem,
          shopId: resolvedShopId,
          shopName: resolvedShopName,
        });
      }
    } else {
      groupMap.set(resolvedShopId, {
        shopId: resolvedShopId,
        shopName: resolvedShopName,
        items: [
          {
            ...rawItem,
            shopId: resolvedShopId,
            shopName: resolvedShopName,
          },
        ],
        couponCode:
          couponCodesByShop[resolvedShopId] ??
          (resolvedShopId === fallbackShopId ? legacyCouponCode : ''),
      });
    }
  }

  return Array.from(groupMap.values());
}

export function flattenMerchantGroups(groups: MerchantCartGroup[]): CartItem[] {
  const result: CartItem[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      if (item.quantity <= 0) continue;
      result.push({
        ...item,
        shopId: group.shopId,
        shopName: group.shopName,
      });
    }
  }
  return result;
}

export function buildShopOrderIdempotencyKey(baseKey: string, shopId: string): string {
  const cleanBase = baseKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'idem';
  const cleanShop = shopId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'shop';
  return `${cleanBase}_${cleanShop}`.slice(0, 110);
}
