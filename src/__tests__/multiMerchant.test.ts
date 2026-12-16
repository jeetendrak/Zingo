import { describe, expect, it } from 'vitest';
import {
  buildShopOrderIdempotencyKey,
  findAlternativeMerchantProducts,
  flattenMerchantGroups,
  groupCartItemsByShop,
} from '../utils/multiMerchant';
import { calculateOrderTotals, DEFAULT_PLATFORM_SETTINGS } from '../lib/firestore';
import type { CartItem, Product, Shop } from '../types';

function makeShop(overrides: Partial<Shop> & { shopId: string; name: string }): Shop {
  return {
    merchantId: `mrc_${overrides.shopId}`,
    ownerId: `owner_${overrides.shopId}`,
    address: 'Pashan, Pune',
    area: 'Pashan',
    city: 'Pune',
    pincode: '411021',
    serviceablePincodes: ['411021'],
    lat: 18.5415,
    lng: 73.7925,
    deliveryRadiusKm: 6,
    deliveryMode: 'zingo_partner',
    deliveryAvailable: true,
    isOpen: true,
    openTime: '07:00',
    closeTime: '23:00',
    prepTimeMins: 10,
    approvalStatus: 'approved',
    subscriptionStatus: 'active',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function makeProduct(
  overrides: Partial<Product> & { productId: string; shopId: string; name: string }
): Product {
  return {
    merchantId: `mrc_${overrides.shopId}`,
    ownerId: `owner_${overrides.shopId}`,
    categoryId: 'cat_dairy',
    categoryName: 'Dairy',
    sellingPrice: 35,
    mrp: 40,
    unit: '500 ml',
    packSize: 500,
    unitType: 'volume',
    stockQuantity: 20,
    isAvailable: true,
    dietaryType: 'veg',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const PUNE_PIN = {
  city: 'Pune',
  pincode: '411021',
  lat: 18.5415,
  lng: 73.7925,
};

describe('Multi-merchant cart grouping & idempotency', () => {
  it('groups items from the same merchant into one order without duplication', () => {
    const items: CartItem[] = [
      { productId: 'p1', shopId: 'shop_mg', shopName: 'M G Mart', name: 'Rice', unit: '1 kg', sellingPrice: 100, mrp: 120, quantity: 1 },
      { productId: 'p2', shopId: 'shop_mg', shopName: 'M G Mart', name: 'Sugar', unit: '1 kg', sellingPrice: 50, mrp: 60, quantity: 1 },
      { productId: 'p3', shopId: 'shop_mg', shopName: 'M G Mart', name: 'Milk', unit: '500 ml', sellingPrice: 60, mrp: 65, quantity: 1 },
    ];
    const groups = groupCartItemsByShop({ items });
    expect(groups).toHaveLength(1);
    expect(groups[0].shopId).toBe('shop_mg');
    expect(groups[0].items).toHaveLength(3);
  });

  it('keeps items from different merchants in separate order groups with independent totals and coupons', () => {
    const items: CartItem[] = [
      { productId: 'p1', shopId: 'shop_mg', shopName: 'M G Mart', name: 'Rice', unit: '1 kg', sellingPrice: 100, mrp: 120, quantity: 2 },
      { productId: 'p4', shopId: 'shop_dh', shopName: 'Dhanashree Super Market', name: 'Amul Milk', unit: '500 ml', sellingPrice: 35, mrp: 38, quantity: 1 },
      { productId: 'p5', shopId: 'shop_dh', shopName: 'Dhanashree Super Market', name: 'Bread', unit: '1 pack', sellingPrice: 40, mrp: 45, quantity: 1 },
    ];
    const groups = groupCartItemsByShop({
      items,
      couponCodesByShop: { shop_mg: 'SAVE20' },
    });

    expect(groups).toHaveLength(2);
    expect(groups[0].shopName).toBe('M G Mart');
    expect(groups[0].couponCode).toBe('SAVE20');
    expect(groups[1].shopName).toBe('Dhanashree Super Market');
    expect(groups[1].couponCode).toBe('');

    const mgTotals = calculateOrderTotals(
      groups[0].items.map((i) => ({ unitPrice: i.sellingPrice, quantity: i.quantity })),
      DEFAULT_PLATFORM_SETTINGS
    );
    const dhTotals = calculateOrderTotals(
      groups[1].items.map((i) => ({ unitPrice: i.sellingPrice, quantity: i.quantity })),
      DEFAULT_PLATFORM_SETTINGS
    );
    expect(mgTotals.itemSubtotal).toBe(200);
    expect(dhTotals.itemSubtotal).toBe(75);
    expect(flattenMerchantGroups(groups)).toHaveLength(3);
  });

  it('hydrates legacy single-shop cart items cleanly', () => {
    const groups = groupCartItemsByShop({
      items: [{ productId: 'p1', name: 'Rice', unit: '1 kg', sellingPrice: 100, mrp: 110, quantity: 1 }],
      fallbackShopId: 'shop_mg',
      fallbackShopName: 'M G Mart',
      legacyCouponCode: 'WELCOME10',
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].shopId).toBe('shop_mg');
    expect(groups[0].couponCode).toBe('WELCOME10');
  });

  it('builds unique deterministic per-shop idempotency keys from a shared base key', () => {
    const k1 = buildShopOrderIdempotencyKey('idem_abc123', 'shop_mg_mart');
    const k2 = buildShopOrderIdempotencyKey('idem_abc123', 'shop_dhanashree');
    expect(k1).not.toBe(k2);
    expect(k1).toBe(buildShopOrderIdempotencyKey('idem_abc123', 'shop_mg_mart'));
    expect(k1.length).toBeLessThanOrEqual(110);
  });
});

describe('Nearby serviceable merchant alternative matching', () => {
  const mgMart = makeShop({ shopId: 'shop_mg', name: 'M G Mart' });
  const dhanashree = makeShop({ shopId: 'shop_dh', name: 'Dhanashree Super Market', lat: 18.543, lng: 73.794 });
  const closedShop = makeShop({ shopId: 'shop_closed', name: 'Closed Mart', isOpen: false });
  const pendingShop = makeShop({ shopId: 'shop_pending', name: 'Pending Mart', approvalStatus: 'pending' });
  const farBengaluruShop = makeShop({
    shopId: 'shop_blr',
    name: 'Bengaluru Mart',
    city: 'Bengaluru',
    pincode: '560034',
    serviceablePincodes: ['560034'],
    lat: 12.9352,
    lng: 77.6245,
  });

  const targetOutOfStock = makeProduct({
    productId: 'p_mg_milk',
    shopId: 'shop_mg',
    name: 'Amul Milk',
    stockQuantity: 0,
  });

  const exactMatch = makeProduct({
    productId: 'p_dh_milk',
    shopId: 'shop_dh',
    name: 'Amul Milk',
    sellingPrice: 35,
    stockQuantity: 15,
  });

  const equivMatch = makeProduct({
    productId: 'p_dh_toned_milk',
    shopId: 'shop_dh',
    name: 'Chitale Full Cream Milk',
    unit: '1 L',
    packSize: 1000,
    sellingPrice: 68,
    stockQuantity: 12,
  });

  const closedMatch = makeProduct({
    productId: 'p_closed_milk',
    shopId: 'shop_closed',
    name: 'Amul Milk',
    stockQuantity: 25,
  });

  const outOfStockOther = makeProduct({
    productId: 'p_dh_oos',
    shopId: 'shop_dh',
    name: 'Amul Gold Milk',
    stockQuantity: 0,
  });

  const blrMatch = makeProduct({
    productId: 'p_blr_milk',
    shopId: 'shop_blr',
    name: 'Amul Milk',
    stockQuantity: 30,
  });

  it('finds exact and equivalent alternatives only from approved, open, serviceable stores in stock', () => {
    const results = findAlternativeMerchantProducts({
      queryOrProduct: targetOutOfStock,
      excludedShopId: 'shop_mg',
      shops: [mgMart, dhanashree, closedShop, pendingShop, farBengaluruShop],
      products: [targetOutOfStock, equivMatch, exactMatch, closedMatch, outOfStockOther, blrMatch],
      selectedLocation: PUNE_PIN,
    });

    expect(results.map((r) => r.product.productId)).toEqual(['p_dh_milk', 'p_dh_toned_milk']);
    expect(results[0].matchType).toBe('exact');
    expect(results[0].shop.name).toBe('Dhanashree Super Market');
    expect(results[1].matchType).toBe('equivalent');
  });

  it('finds matching alternatives when searching an unlisted item inside a merchant store', () => {
    const results = findAlternativeMerchantProducts({
      queryOrProduct: 'Amul Milk',
      excludedShopId: 'shop_mg',
      shops: [mgMart, dhanashree, closedShop],
      products: [exactMatch, closedMatch],
      selectedLocation: PUNE_PIN,
    });

    expect(results).toHaveLength(1);
    expect(results[0].shop.shopId).toBe('shop_dh');
    expect(results[0].product.sellingPrice).toBe(35);
    expect(results[0].etaMins).toBeGreaterThanOrEqual(8);
  });
});
