import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

import { resolveAuthorizedPortals, resolveRoleHomeRoute } from '../lib/auth';
import { calculateOrderTotals, DEFAULT_PLATFORM_SETTINGS } from '../lib/firestore';
import { filterServiceableShopsAndProducts, isShopSubscriptionExpired } from '../utils/locationFilter';
import { buildProductPackFields, formatProductPack, parseLegacyPackUnit } from '../utils/productUnits';
import {
  DEMO_CATEGORIES,
  getProductImageSlugPath,
  PRODUCT_SEEDS,
  PUNE_DEMO_PARTNERS,
  PUNE_DEMO_SHOPS,
} from '../services/seedService';
import type { Product, Shop } from '../types';

const root = process.cwd();
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const draftRules = fs.readFileSync(path.join(root, 'DRAFT_firestore.rules'), 'utf8');
const storageRules = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');

describe('Firestore Security Rules & Secret Hygiene Invariants', () => {
  it('keeps DRAFT_firestore.rules synchronized with deployed firestore.rules', () => {
    expect(rules).toBe(draftRules);
  });

  it('enforces fail-closed default deny at the top of rules', () => {
    expect(rules).toContain('match /{document=**}');
    expect(rules).toContain('allow read, write: if false;');
  });

  it('locks designated Super Admin bootstrap strictly to verified jeetendrakulkarni1@gmail.com and blocks primary demotion/deletion', () => {
    expect(rules).toContain("request.auth.token.email.lower() == 'jeetendrakulkarni1@gmail.com'");
    expect(rules).toContain('request.auth.token.email_verified == true');
    const adminsMatch = rules.match(/match \/admins\/\{userId\}[\s\S]*?match \/adminInvites\//);
    expect(adminsMatch).not.toBeNull();
    const block = adminsMatch![0];
    expect(block).toContain("existing().email.lower() != 'jeetendrakulkarni1@gmail.com'");
    expect(block).toContain("existing().role != 'super_admin'");
    expect(block).toContain('isSuperAdmin()');
  });

  it('prevents self-escalation of roles on /users, /merchants, and /deliveryPartners', () => {
    expect(rules).toContain("incoming().role == 'customer'");
    expect(rules).toContain('incoming().role == existing().role');
    expect(rules).toContain("incoming().approvalStatus == 'pending'");
    expect(rules).toContain('incoming().approvalStatus == existing().approvalStatus');
    expect(rules).toContain('incoming().completedDeliveries == existing().completedDeliveries');
    expect(rules).toContain('incoming().totalEarnings == existing().totalEarnings');
  });

  it('locks immutable order line items, totals, and enforces OTP hash + expiry + deliveryProof via getAfter', () => {
    expect(rules).toContain('incoming().items == existing().items');
    expect(rules).toContain('incoming().total == existing().total');
    expect(rules).toContain("hashing.sha256((incoming().submittedOtp + ':' + existing().otpSalt).toUtf8()).toHexString().lower() == existing().otpHash");
    expect(rules).toContain('request.time < existing().expiresAt');
    expect(rules).toContain('getAfter(/databases/$(database)/documents/orderSecrets/$(orderId)).data.used == true');
    expect(rules).toContain("'deliveryProof' in incoming()");
    expect(rules).toContain('incoming().deliveryProof.storagePath is string');
  });

  it('enforces stage PINs in orderStageSecrets and assignment acceptance lifecycle in rules & storage.rules', () => {
    expect(rules).toContain('match /orderStageSecrets/{orderId}');
    expect(rules).toContain("incoming().assignmentStatus == 'pending_acceptance'");
    expect(rules).toContain("incoming().assignmentStatus in ['rejected', 'timed_out']");
    expect(storageRules).toContain('match /deliveryProofs/{orderId}/{fileName}');
    expect(storageRules).toContain('request.resource.size <= 5 * 1024 * 1024');
    expect(storageRules).toContain("request.resource.contentType.matches('image/(jpeg|jpg|png|webp)')");
    expect(storageRules).toContain('allow update, delete: if false;');
  });

  it('keeps orderSecrets unreadable by delivery partners and listable only by admin', () => {
    const secretMatch = rules.match(/match \/orderSecrets\/\{orderId\}[\s\S]*?allow delete: if isAdmin\(\);/);
    expect(secretMatch).not.toBeNull();
    const block = secretMatch![0];
    expect(block).toContain('allow get: if isValidId(orderId) && isSignedIn() && (isAdmin() || (resource != null && existing().customerId == request.auth.uid));');
    expect(block).toContain('allow list: if isAdmin();');
  });

  it('keeps auditLogs immutable (no update or delete)', () => {
    expect(rules).toMatch(/match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
  });

  it('enforces < 10 stock threshold and owner/admin scoping on /refillAlerts', () => {
    expect(rules).toContain('match /refillAlerts/{alertId}');
    expect(rules).toContain('incoming().currentStock < 10');
    expect(rules).toContain('incoming().threshold == 10');
    expect(rules).toContain('resource.data.merchantOwnerId == request.auth.uid');
    expect(rules).toContain("data.type in ['order', 'delivery', 'promo', 'system', 'low_stock', 'alert', 'security']");
  });

  it('protects platform settings, merchantSubscriptions, and category authorization in rules', () => {
    expect(rules).toContain('isCategoryAuthorizedForMerchant');
    expect(rules).toContain('isShopSubscriptionValid');
    expect(rules).toContain('match /merchantSubscriptions/{subscriptionId}');
    expect(rules).toContain('match /financialLedger/{entryId}');
    expect(rules).toContain('match /categoryRequests/{requestId}');
  });

  it('does not expose any private service account keys or secrets inside src/', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.join(root, 'src'));

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('BEGIN PRIVATE KEY');
      expect(content).not.toContain('service_account');
    }
  });
});

describe('Role-Based Home Routing, Location Isolation & Subscription Guards', () => {
  it('resolves strict role home routes across portals', () => {
    expect(resolveRoleHomeRoute({ isAdmin: true })).toBe('/admin');
    expect(
      resolveRoleHomeRoute({
        merchantProfile: {
          merchantId: 'mrc_1',
          ownerId: 'u_1',
          businessName: 'Test Mart',
          ownerName: 'Owner',
          email: 'owner@test.com',
          phone: '9999999999',
          approvalStatus: 'approved',
          createdAt: null,
          updatedAt: null,
        },
      })
    ).toBe('/store');
    expect(
      resolveRoleHomeRoute({
        partnerProfile: {
          partnerId: 'dp_1',
          ownerId: 'u_2',
          fullName: 'Rider',
          email: 'rider@test.com',
          phone: '9999999999',
          vehicleType: 'scooter',
          vehicleNumber: 'MH12AB1234',
          approvalStatus: 'approved',
          isOnline: true,
          completedDeliveries: 0,
          totalEarnings: 0,
          createdAt: null,
          updatedAt: null,
        },
      })
    ).toBe('/delivery');
    expect(resolveRoleHomeRoute({})).toBe('/customer');

    const multiPortals = resolveAuthorizedPortals({
      isAdmin: true,
      isSuperAdmin: true,
      merchantProfile: {
        merchantId: 'mrc_1',
        ownerId: 'u_1',
        businessName: 'Test Mart',
        ownerName: 'Owner',
        email: 'owner@test.com',
        phone: '9999999999',
        approvalStatus: 'approved',
        createdAt: null,
        updatedAt: null,
      },
    });
    expect(multiPortals.map((p) => p.path)).toEqual(['/admin', '/store', '/customer']);

    const customerOnly = resolveAuthorizedPortals({});
    expect(customerOnly.map((p) => p.path)).toEqual(['/customer']);
  });

  it('isolates Pune vs Bengaluru stores and filters expired merchant trials', () => {
    const now = Date.now();
    const puneShop: Shop = {
      shopId: 'shop_pune',
      merchantId: 'mrc_pune',
      ownerId: 'o1',
      name: 'M G Mart',
      address: 'Sus Gaon, Pune',
      area: 'Sus Gaon',
      city: 'Pune',
      pincode: '411021',
      serviceablePincodes: ['411021'],
      lat: 18.5468,
      lng: 73.7604,
      deliveryRadiusKm: 6,
      isOpen: true,
      openTime: '07:00',
      closeTime: '22:00',
      prepTimeMins: 5,
      approvalStatus: 'approved',
      subscriptionStatus: 'trial',
      trialEndAt: now + 86400000,
      createdAt: null,
      updatedAt: null,
    };

    const bengaluruShop: Shop = {
      ...puneShop,
      shopId: 'shop_blr',
      merchantId: 'mrc_blr',
      name: 'Bengaluru Green Mart',
      address: 'Koramangala, Bengaluru',
      area: 'Koramangala',
      city: 'Bengaluru',
      pincode: '560034',
      serviceablePincodes: ['560034'],
      lat: 12.9352,
      lng: 77.6245,
    };

    const expiredPuneShop: Shop = {
      ...puneShop,
      shopId: 'shop_expired',
      name: 'Expired Store',
      trialEndAt: now - 10000,
    };

    const sampleProducts: Product[] = [
      {
        productId: 'p_pune',
        shopId: 'shop_pune',
        merchantId: 'mrc_pune',
        ownerId: 'o1',
        categoryId: 'cat_produce',
        name: 'Tomatoes',
        sellingPrice: 30,
        mrp: 40,
        unit: '500 g',
        stockQuantity: 10,
        isAvailable: true,
        dietaryType: 'veg',
        createdAt: null,
        updatedAt: null,
      },
      {
        productId: 'p_blr',
        shopId: 'shop_blr',
        merchantId: 'mrc_blr',
        ownerId: 'o1',
        categoryId: 'cat_produce',
        name: 'BLR Beans',
        sellingPrice: 40,
        mrp: 50,
        unit: '500 g',
        stockQuantity: 10,
        isAvailable: true,
        dietaryType: 'veg',
        createdAt: null,
        updatedAt: null,
      },
    ];

    expect(isShopSubscriptionExpired(null, now)).toBe(false);
    expect(isShopSubscriptionExpired(undefined, now)).toBe(false);
    expect(isShopSubscriptionExpired(expiredPuneShop, now)).toBe(true);
    expect(isShopSubscriptionExpired(puneShop, now)).toBe(false);

    const puneRes = filterServiceableShopsAndProducts({
      shops: [puneShop, bengaluruShop, expiredPuneShop],
      products: sampleProducts,
      selectedLocation: { city: 'Pune', pincode: '411021', lat: 18.5362, lng: 73.7927 },
      nowMs: now,
    });
    expect(puneRes.eligibleShops.map((s) => s.shop.shopId)).toEqual(['shop_pune']);
    expect(puneRes.eligibleProducts.map((p) => p.productId)).toEqual(['p_pune']);

    const blrRes = filterServiceableShopsAndProducts({
      shops: [puneShop, bengaluruShop, expiredPuneShop],
      products: sampleProducts,
      selectedLocation: { city: 'Bengaluru', pincode: '560034', lat: 12.9352, lng: 77.6245 },
      nowMs: now,
    });
    expect(blrRes.eligibleShops.map((s) => s.shop.shopId)).toEqual(['shop_blr']);
    expect(blrRes.eligibleProducts.map((p) => p.productId)).toEqual(['p_blr']);
  });
});

describe('Unit/Pack Fields, Option A vs B Settlement Totals & Pune Demo Data', () => {
  it('parses, builds, and formats preset and custom pack sizes + units', () => {
    const presetPack = buildProductPackFields({
      packSizeChoice: '100',
      unitChoice: 'gms',
    });
    expect(presetPack.packSize).toBe(100);
    expect(presetPack.unit).toBe('100 gms');
    expect(presetPack.unitType).toBe('weight');
    expect(presetPack.isCustomPackSize).toBe(false);

    const customPack = buildProductPackFields({
      packSizeChoice: 'custom',
      customPackSize: 250,
      unitChoice: 'Ml',
    });
    expect(customPack.packSize).toBe(250);
    expect(customPack.unit).toBe('250 Ml');
    expect(customPack.unitType).toBe('volume');
    expect(customPack.isCustomPackSize).toBe(true);

    const parsedLegacy = parseLegacyPackUnit('12 pcs');
    expect(parsedLegacy.packSizeChoice).toBe('custom');
    expect(parsedLegacy.customPackSize).toBe(12);
    expect(parsedLegacy.unitChoice).toBe('custom');
    expect(parsedLegacy.customUnitLabel).toBe('pcs');
    expect(formatProductPack({ unit: '12 pcs', packSize: 12 })).toBe('12 pcs');
  });

  it('computes Option A (store_self_delivery) vs Option B (zingo_partner) totals and merchantPayable', () => {
    const partnerOrder = calculateOrderTotals(
      [{ unitPrice: 100, quantity: 1 }],
      DEFAULT_PLATFORM_SETTINGS,
      null,
      { deliveryMode: 'zingo_partner', selfDeliveryFee: 0 }
    );
    expect(partnerOrder.deliveryFee).toBe(25);
    expect(partnerOrder.platformCommission).toBe(12);
    expect(partnerOrder.merchantPayable).toBe(88);

    const selfOrder = calculateOrderTotals(
      [{ unitPrice: 100, quantity: 1 }],
      DEFAULT_PLATFORM_SETTINGS,
      null,
      { deliveryMode: 'store_self_delivery', selfDeliveryFee: 20 }
    );
    expect(selfOrder.deliveryFee).toBe(20);
    expect(selfOrder.platformCommission).toBe(12);
    expect(selfOrder.merchantPayable).toBe(108);
  });

  it('maintains 5 Pune stores, 5 fictional Pune riders, scoped stationery, and zero duplicate SKUs', () => {
    expect(PUNE_DEMO_SHOPS).toHaveLength(5);
    expect(PUNE_DEMO_PARTNERS).toHaveLength(5);

    const shopNames = PUNE_DEMO_SHOPS.map((s) => s.name);
    expect(shopNames).toEqual([
      'M G Mart',
      'Dhanashree Super Market',
      'Mamta Stationary',
      'Prasanna Market',
      'Balaji Store',
    ]);
    for (const shop of PUNE_DEMO_SHOPS) {
      expect(shop.city).toBe('Pune');
      expect(shop.state).toBe('Maharashtra');
      expect(shop.pincode).toBe('411021');
      expect(shop.addressVerificationStatus).toBe('verified_locality');
    }

    for (const rider of PUNE_DEMO_PARTNERS) {
      expect(rider.email.endsWith('@zingo.local')).toBe(true);
      expect(rider.isSimulatedLocation).toBe(true);
      expect(rider.city).toBe('Pune');
    }

    const stationeryCategories = DEMO_CATEGORIES.filter((c) => c.categoryId.startsWith('cat_stationery'));
    expect(stationeryCategories.length).toBe(2);
    for (const cat of stationeryCategories) {
      expect(cat.visibility).toBe('selected_merchants');
      expect(cat.allowedMerchantIds).toEqual(['mrc_demo_mamta']);
    }

    const skuNames = new Set<string>();
    const countsByShop = new Map<string, number>();
    for (const sku of PRODUCT_SEEDS) {
      expect(skuNames.has(sku.name)).toBe(false);
      skuNames.add(sku.name);
      countsByShop.set(sku.shopId, (countsByShop.get(sku.shopId) || 0) + 1);
      if (sku.shopId === 'shop_demo_mamta_stationary') {
        expect(sku.cat.startsWith('cat_stationery')).toBe(true);
      } else {
        expect(sku.cat.startsWith('cat_stationery')).toBe(false);
      }
      expect(getProductImageSlugPath(sku.name)).toMatch(/^\/products\/[a-z0-9-]+\.svg$/);
    }

    for (const shop of PUNE_DEMO_SHOPS) {
      const count = countsByShop.get(shop.shopId) || 0;
      expect(count).toBeGreaterThanOrEqual(12);
      expect(count).toBeLessThanOrEqual(15);
    }
  });
});

