import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildRefillEmailPayload,
  buildRefillMailtoUrl,
  isLowStockQuantity,
  LOW_STOCK_THRESHOLD,
} from '../lib/alerts';
import {
  DEFAULT_PUNE_LOCATION,
  PUNE_DEFAULT_PINCODE,
  PUNE_QUICK_LOCATIONS,
} from '../constants/locations';
import { getProductImageSlugPath, PRODUCT_SEEDS } from '../services/seedService';

describe('Low-stock refill alert threshold and email payload', () => {
  it('enforces threshold < 10 for triggering refill alerts', () => {
    expect(LOW_STOCK_THRESHOLD).toBe(10);
    expect(isLowStockQuantity(9)).toBe(true);
    expect(isLowStockQuantity(0)).toBe(true);
    expect(isLowStockQuantity(10)).toBe(false);
    expect(isLowStockQuantity(25)).toBe(false);
  });

  it('builds a refill email payload and mailto link with complete product details', () => {
    const payload = buildRefillEmailPayload({
      alertId: 'alr_test_1',
      productId: 'prd_tomato_1',
      productName: 'Hybrid Red Tomatoes',
      categoryId: 'cat_produce',
      categoryName: 'Fruits & Veg',
      unit: '500 g',
      shopId: 'shop_zingo_pashan',
      shopName: 'ZINGO Express Mart - Pashan',
      shopArea: 'Pashan',
      merchantId: 'mrc_zingo_1',
      merchantOwnerId: 'owner_1',
      recipientEmail: 'store@zingopune.example',
      currentStock: 6,
      sellingPrice: 32,
      mrp: 45,
    });

    expect(payload.recipientEmail).toBe('store@zingopune.example');
    expect(payload.suggestedRefillQty).toBeGreaterThanOrEqual(24);
    expect(payload.emailSubject).toContain('Hybrid Red Tomatoes');
    expect(payload.emailSubject).toContain('Only 6 left');
    expect(payload.emailBody).toContain('prd_tomato_1');
    expect(payload.emailBody).toContain('Fruits & Veg');
    expect(payload.emailBody).toContain('500 g');
    expect(payload.emailBody).toContain('Rs.32 (MRP Rs.45)');
    expect(payload.emailBody).toContain('ZINGO Express Mart - Pashan');
    expect(payload.emailBody).toContain('Pashan');
    expect(payload.notificationMessage).toContain('Hybrid Red Tomatoes');

    const mailto = buildRefillMailtoUrl({
      recipientEmail: payload.recipientEmail,
      emailSubject: payload.emailSubject,
      emailBody: payload.emailBody,
    });
    expect(mailto.startsWith('mailto:store%40zingopune.example?subject=')).toBe(true);
    expect(mailto).toContain('&body=');
  });
});

describe('Pune default delivery location and nearby coverage', () => {
  it('defaults to Pashan, Pune (411021) and includes Sus Gaon, Sutarwadi, and Baner Pashan Link Road', () => {
    expect(PUNE_DEFAULT_PINCODE).toBe('411021');
    expect(DEFAULT_PUNE_LOCATION.label).toBe('Pashan');
    expect(DEFAULT_PUNE_LOCATION.city).toBe('Pune');

    const labels = PUNE_QUICK_LOCATIONS.map((loc) => loc.label);
    expect(labels).toEqual([
      'Pashan',
      'Sus Gaon',
      'Sutarwadi',
      'Baner Pashan Link Road',
    ]);
    for (const loc of PUNE_QUICK_LOCATIONS) {
      expect(loc.city).toBe('Pune');
      expect(loc.pincode).toBe('411021');
    }
  });
});

describe('Individual product image coverage for all seeded SKUs', () => {
  it('maps every seeded product to a unique existing SVG asset in public/products/', () => {
    const publicRoot = path.resolve(process.cwd(), 'public');
    const seenPaths = new Set<string>();

    for (const item of PRODUCT_SEEDS) {
      const imgPath = getProductImageSlugPath(item.name);
      expect(imgPath.startsWith('/products/')).toBe(true);
      expect(imgPath.endsWith('.svg')).toBe(true);
      expect(seenPaths.has(imgPath)).toBe(false);
      seenPaths.add(imgPath);

      const diskPath = path.join(publicRoot, imgPath.replace(/^\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
    }
  });
});
