import { describe, expect, it } from 'vitest';
import {
  estimateDeliveryMins,
  formatCurrency,
  haversineDistanceKm,
  isWithinServiceAreas,
} from '../utils/geo';
import {
  addressSchema,
  couponSchema,
  deliveryRegisterSchema,
  merchantRegisterSchema,
  otpVerifySchema,
  platformSettingsSchema,
  productFormSchema,
} from '../schemas';
import type { ServiceArea } from '../types';

describe('Geo distance, ETA, and service area coverage', () => {
  it('computes realistic Haversine distance between Pashan and Sus Gaon in Pune', () => {
    const km = haversineDistanceKm(18.5362, 73.7927, 18.5468, 73.7604);
    expect(km).toBeGreaterThan(2.5);
    expect(km).toBeLessThan(5);
  });

  it('bounds delivery ETA sensibly by distance and prep time', () => {
    expect(estimateDeliveryMins(0.5, 4)).toBe(8);
    expect(estimateDeliveryMins(5, 5)).toBe(23);
  });

  it('detects active service area coverage accurately across Pashan & Sus Gaon', () => {
    const areas: ServiceArea[] = [
      {
        areaId: 'a1',
        name: 'Pashan, Sus Gaon & Sutarwadi Zone',
        city: 'Pune',
        centerLat: 18.543,
        centerLng: 73.779,
        radiusKm: 6,
        isActive: true,
        createdAt: null,
        updatedAt: null,
      },
      {
        areaId: 'a2',
        name: 'Inactive Zone',
        city: 'Pune',
        centerLat: 18.68,
        centerLng: 73.92,
        radiusKm: 10,
        isActive: false,
        createdAt: null,
        updatedAt: null,
      },
    ];
    const inside = isWithinServiceAreas(18.5503, 73.7942, areas);
    expect(inside.serviceable).toBe(true);
    expect(inside.matchedArea?.areaId).toBe('a1');

    const outside = isWithinServiceAreas(18.68, 73.92, areas);
    expect(outside.serviceable).toBe(false);
    expect(outside.matchedArea).toBeNull();
  });

  it('formats INR currency consistently', () => {
    expect(formatCurrency(149)).toBe('₹149');
    expect(formatCurrency(149.5)).toBe('₹149.50');
  });
});

describe('Zod validation schemas across all 4 portals', () => {
  it('rejects product when MRP is lower than selling price or stock is negative', () => {
    const validProduct = productFormSchema.safeParse({
      name: 'Fresh Milk',
      categoryId: 'cat_dairy',
      sellingPrice: 60,
      mrp: 70,
      packSizeChoice: '1',
      unitChoice: 'Ltr',
      stockQuantity: 10,
      isAvailable: true,
      dietaryType: 'veg',
      isPopular: false,
      isBestSeller: false,
    });
    expect(validProduct.success).toBe(true);

    const badPrice = productFormSchema.safeParse({
      name: 'Fresh Milk',
      categoryId: 'cat_dairy',
      sellingPrice: 80,
      mrp: 60,
      packSizeChoice: '1',
      unitChoice: 'Ltr',
      stockQuantity: 10,
      isAvailable: true,
      dietaryType: 'veg',
      isPopular: false,
      isBestSeller: false,
    });
    expect(badPrice.success).toBe(false);

    const negativeStock = productFormSchema.safeParse({
      name: 'Fresh Milk',
      categoryId: 'cat_dairy',
      sellingPrice: 60,
      mrp: 70,
      packSizeChoice: '1',
      unitChoice: 'Ltr',
      stockQuantity: -2,
      isAvailable: true,
      dietaryType: 'veg',
      isPopular: false,
      isBestSeller: false,
    });
    expect(negativeStock.success).toBe(false);
  });

  it('validates merchant, delivery partner, address, coupon, settings, and OTP payloads', () => {
    expect(
      merchantRegisterSchema.safeParse({
        businessName: 'FreshBasket Mart',
        ownerName: 'Ramesh',
        phone: '+91 9800011223',
        shopName: 'ZINGO Pashan',
        shopAddress: 'Pashan-Sus Road, Pashan, Pune',
        shopArea: 'Pashan',
        shopCity: 'Pune',
        shopPincode: '411021',
        deliveryMode: 'zingo_partner',
        lat: 18.5362,
        lng: 73.7927,
      }).success
    ).toBe(true);

    expect(
      deliveryRegisterSchema.safeParse({
        fullName: 'Sonu Verma',
        phone: '+91 9800077889',
        vehicleType: 'scooter',
        vehicleNumber: 'MH-12-ZNG-1010',
      }).success
    ).toBe(true);

    expect(
      addressSchema.safeParse({
        label: 'Home',
        recipientName: 'Aarav',
        phone: '+91 9876543210',
        line1: 'Sus Gaon Main Road',
        city: 'Pune',
        pincode: '411021',
        lat: 18.5468,
        lng: 73.7604,
        isDefault: true,
      }).success
    ).toBe(true);

    const parsedCoupon = couponSchema.parse({
      code: 'save20',
      discountType: 'flat',
      discountValue: 20,
      minOrderAmount: 99,
      maxDiscount: 20,
      isActive: true,
    });
    expect(parsedCoupon.code).toBe('SAVE20');

    expect(
      platformSettingsSchema.safeParse({
        deliveryFee: 25,
        freeDeliveryThreshold: 199,
        platformFee: 3,
        taxRatePercent: 0,
        commissionPercent: 12,
        partnerBaseEarning: 40,
        minOrderValue: 49,
      }).success
    ).toBe(true);

    expect(otpVerifySchema.safeParse({ otp: '1234' }).success).toBe(true);
    expect(otpVerifySchema.safeParse({ otp: '12ab' }).success).toBe(false);
    expect(otpVerifySchema.safeParse({ otp: '123' }).success).toBe(false);
  });
});
