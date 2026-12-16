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
  it('computes realistic Haversine distance between Indiranagar and Koramangala', () => {
    const km = haversineDistanceKm(12.9784, 77.6408, 12.9352, 77.6245);
    expect(km).toBeGreaterThan(4);
    expect(km).toBeLessThan(6.5);
  });

  it('bounds delivery ETA sensibly by distance and prep time', () => {
    expect(estimateDeliveryMins(0.5, 4)).toBe(8);
    expect(estimateDeliveryMins(5, 5)).toBe(23);
  });

  it('detects active service area coverage accurately', () => {
    const areas: ServiceArea[] = [
      {
        areaId: 'a1',
        name: 'Indiranagar Zone',
        city: 'Bengaluru',
        centerLat: 12.9784,
        centerLng: 77.6408,
        radiusKm: 5,
        isActive: true,
        createdAt: null,
        updatedAt: null,
      },
      {
        areaId: 'a2',
        name: 'Inactive Zone',
        city: 'Bengaluru',
        centerLat: 13.1,
        centerLng: 77.7,
        radiusKm: 10,
        isActive: false,
        createdAt: null,
        updatedAt: null,
      },
    ];
    const inside = isWithinServiceAreas(12.975, 77.638, areas);
    expect(inside.serviceable).toBe(true);
    expect(inside.matchedArea?.areaId).toBe('a1');

    const outside = isWithinServiceAreas(13.1, 77.7, areas);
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
    const badPrice = productFormSchema.safeParse({
      name: 'Fresh Milk',
      categoryId: 'cat_dairy',
      sellingPrice: 80,
      mrp: 60,
      unit: '1 L',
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
      unit: '1 L',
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
        shopName: 'ZINGO Indiranagar',
        shopAddress: '100 Feet Road, Indiranagar',
        shopArea: 'Indiranagar',
        lat: 12.9784,
        lng: 77.6408,
      }).success
    ).toBe(true);

    expect(
      deliveryRegisterSchema.safeParse({
        fullName: 'Sonu Verma',
        phone: '+91 9800077889',
        vehicleType: 'scooter',
        vehicleNumber: 'KA-01-ZNG-1010',
      }).success
    ).toBe(true);

    expect(
      addressSchema.safeParse({
        label: 'Home',
        recipientName: 'Aarav',
        phone: '+91 9876543210',
        line1: '24 Main Road',
        city: 'Bengaluru',
        pincode: '560038',
        lat: 12.97,
        lng: 77.64,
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
