import { describe, expect, it } from 'vitest';
import {
  diagnoseShopVisibility,
  isShopServiceableForLocation,
} from '../utils/locationFilter';
import { parseBulkProductRows } from '../utils/bulkProductImport';
import { mapNominatimToResolved, matchLocalLocations } from '../utils/locationSearch';
import {
  canCustomerCancelOrder,
  DEFAULT_PLATFORM_SETTINGS,
  resolveAllowedPaymentMethods,
} from '../lib/firestore';
import type { Category, Product, Shop } from '../types';

function makeShop(overrides: Partial<Shop> = {}): Shop {
  return {
    shopId: 'shop_eisora',
    merchantId: 'mrc_eisora',
    ownerId: 'owner_eisora',
    name: 'EISORA - Daily Needs',
    description: 'Fresh daily groceries & staples in Sus Gaon.',
    area: 'SUS GAON - PUNE',
    locality: 'Sus Gaon',
    city: 'Pune',
    pincode: '411021',
    serviceablePincodes: ['411021'],
    address: 'C-202, Onella Nest Phase-2, Sus Gaon, Pune',
    lat: 18.5468,
    lng: 73.7604,
    deliveryRadiusKm: 5,
    openTime: '07:00',
    closeTime: '23:00',
    prepTimeMins: 15,
    isOpen: true,
    deliveryAvailable: true,
    deliveryMode: 'zingo_partner',
    subscriptionStatus: 'active',
    trialEndAt: null,
    approvalStatus: 'approved',
    rating: 4.8,
    reviewCount: 12,
    allowedPaymentMethods: ['COD', 'UPI'],
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('EISORA Pune West visibility & diagnostics', () => {
  it('makes EISORA - Daily Needs in Sus Gaon (411021) visible to customers in Pashan (411021)', () => {
    const eisora = makeShop();
    const pashan = { city: 'Pune', pincode: '411021', lat: 18.5362, lng: 73.7927 };

    const check = isShopServiceableForLocation(eisora, pashan, []);
    expect(check.serviceable).toBe(true);

    const diag = diagnoseShopVisibility(eisora, pashan, []);
    expect(diag.visible).toBe(true);
    expect(diag.issues).toEqual([]);
  });

  it('reports actionable diagnostics when subscription is expired or store is closed', () => {
    const expiredEisora = makeShop({
      isOpen: false,
      subscriptionStatus: 'expired',
    });
    const pashan = { city: 'Pune', pincode: '411021', lat: 18.5362, lng: 73.7927 };
    const diag = diagnoseShopVisibility(expiredEisora, pashan, []);

    expect(diag.visible).toBe(false);
    expect(diag.issues).toContain('Store toggle is currently Closed.');
    expect(diag.issues).toContain('Trial or subscription has expired.');
    expect(diag.hints.some((h) => h.includes('subscription') || h.includes('trial'))).toBe(true);
  });
});

describe('Bulk Excel/CSV product parsing & low-stock detection', () => {
  const categories: Category[] = [
    {
      categoryId: 'cat_produce',
      name: 'Fruits & Veg',
      slug: 'fruits-veg',
      sortOrder: 1,
      isActive: true,
      createdAt: null,
      updatedAt: null,
    },
    {
      categoryId: 'cat_dairy',
      name: 'Dairy & Bakery',
      slug: 'dairy-bakery',
      sortOrder: 2,
      isActive: true,
      createdAt: null,
      updatedAt: null,
    },
  ];

  const existingProducts: Product[] = [
    {
      productId: 'prd_tomato_1',
      shopId: 'shop_eisora',
      merchantId: 'mrc_eisora',
      ownerId: 'owner_eisora',
      categoryId: 'cat_produce',
      name: 'Hybrid Red Tomatoes',
      description: 'Farm fresh tomatoes',
      imageUrl: '/products/hybrid-red-tomatoes.svg',
      sellingPrice: 35,
      mrp: 45,
      discountPercent: 22,
      packSize: 500,
      unit: '500 g',
      unitType: 'weight',
      stockQuantity: 18,
      isAvailable: true,
      isPopular: true,
      isBestSeller: false,
      dietaryType: 'veg',
      createdAt: null,
      updatedAt: null,
    },
  ];

  it('classifies existing updates, new creates, invalid rows, and preserves < 10 stock count', () => {
    const parsed = parseBulkProductRows({
      rawRows: [
        {
          name: 'Hybrid Red Tomatoes',
          category: 'Fruits & Veg',
          sellingPrice: 32,
          mrp: 45,
          unit: '500 g',
          stockQuantity: 6,
          isAvailable: 'true',
        },
        {
          name: 'A2 Gir Cow Milk',
          category: 'Dairy',
          sellingPrice: 75,
          mrp: 80,
          unit: '1 L',
          stockQuantity: 24,
        },
        {
          name: 'X',
          category: 'Dairy',
          sellingPrice: -5,
        },
      ],
      categories,
      existingShopProducts: existingProducts,
    });

    expect(parsed).toHaveLength(3);

    expect(parsed[0].action).toBe('update');
    expect(parsed[0].productId).toBe('prd_tomato_1');
    expect(parsed[0].stockQuantity).toBe(6);
    expect(parsed[0].stockQuantity < 10).toBe(true);

    expect(parsed[1].action).toBe('create');
    expect(parsed[1].categoryId).toBe('cat_dairy');
    expect(parsed[1].unitType).toBe('volume');
    expect(parsed[1].stockQuantity).toBe(24);

    expect(parsed[2].action).toBe('invalid');
    expect(parsed[2].error).toBeTruthy();
  });
});

describe('Location autocomplete & Nominatim mapping', () => {
  it('matches Pune PIN 411021 and area queries smoothly', () => {
    const pinHits = matchLocalLocations('411021');
    expect(pinHits.length).toBeGreaterThanOrEqual(4);
    expect(pinHits.some((l) => l.area === 'Sus Gaon')).toBe(true);
    expect(pinHits.some((l) => l.area === 'Pashan')).toBe(true);

    const streetHits = matchLocalLocations('baner pashan link');
    expect(streetHits.some((l) => l.area.includes('Baner Pashan Link Road'))).toBe(true);
  });

  it('maps OSM Nominatim response into structured address coordinates', () => {
    const mapped = mapNominatimToResolved({
      place_id: 99812,
      display_name: 'Sus Gaon Road, Pashan, Pune, Maharashtra, 411021, India',
      lat: '18.5468123',
      lon: '73.7604567',
      address: {
        road: 'Sus Gaon Road',
        suburb: 'Sus Gaon',
        city: 'Pune',
        state: 'Maharashtra',
        postcode: '411021',
      },
    });

    expect(mapped).not.toBeNull();
    expect(mapped?.pincode).toBe('411021');
    expect(mapped?.city).toBe('Pune');
    expect(mapped?.area).toBe('Sus Gaon');
    expect(mapped?.lat).toBe(18.54681);
    expect(mapped?.lng).toBe(73.76046);
  });
});

describe('Admin-only COD/UPI rules & post-payment cancellation lock', () => {
  it('intersects global platform settings with merchant-wise allowedPaymentMethods', () => {
    expect(
      resolveAllowedPaymentMethods(DEFAULT_PLATFORM_SETTINGS, { allowedPaymentMethods: ['UPI'] })
    ).toEqual(['UPI']);

    expect(
      resolveAllowedPaymentMethods(
        { ...DEFAULT_PLATFORM_SETTINGS, globalUpiEnabled: false },
        { allowedPaymentMethods: ['COD', 'UPI'] }
      )
    ).toEqual(['COD']);

    expect(
      resolveAllowedPaymentMethods(
        { ...DEFAULT_PLATFORM_SETTINGS, globalCodEnabled: false },
        { allowedPaymentMethods: ['COD'] }
      )
    ).toEqual([]);
  });

  it('locks order cancellation as soon as paymentStatus is paid or collected', () => {
    expect(canCustomerCancelOrder({ orderStatus: 'pending', paymentStatus: 'pending' })).toBe(true);
    expect(canCustomerCancelOrder({ orderStatus: 'accepted', paymentStatus: 'pending' })).toBe(true);
    expect(canCustomerCancelOrder({ orderStatus: 'pending', paymentStatus: 'paid' })).toBe(false);
    expect(canCustomerCancelOrder({ orderStatus: 'accepted', paymentStatus: 'paid' })).toBe(false);
    expect(canCustomerCancelOrder({ orderStatus: 'delivered', paymentStatus: 'collected' })).toBe(false);
  });
});
