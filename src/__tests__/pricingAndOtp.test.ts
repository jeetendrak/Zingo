import { describe, expect, it } from 'vitest';
import {
  calculateOrderTotals,
  DEFAULT_PLATFORM_SETTINGS,
  generateFourDigitOtp,
  generateSalt,
  sha256Hex,
} from '../lib/firestore';
import type { Coupon } from '../types';

describe('Order pricing & coupon calculations', () => {
  it('computes subtotal, delivery fee, platform fee, and total below free threshold', () => {
    const totals = calculateOrderTotals(
      [
        { unitPrice: 45, quantity: 2 },
        { unitPrice: 30, quantity: 1 },
      ],
      DEFAULT_PLATFORM_SETTINGS,
      null
    );
    expect(totals.itemSubtotal).toBe(120);
    expect(totals.discount).toBe(0);
    expect(totals.deliveryFee).toBe(25);
    expect(totals.platformFee).toBe(3);
    expect(totals.total).toBe(148);
  });

  it('grants free delivery when after-discount subtotal meets threshold', () => {
    const totals = calculateOrderTotals(
      [{ unitPrice: 110, quantity: 2 }],
      DEFAULT_PLATFORM_SETTINGS,
      null
    );
    expect(totals.itemSubtotal).toBe(220);
    expect(totals.deliveryFee).toBe(0);
    expect(totals.total).toBe(223);
  });

  it('applies flat coupon only when minimum order is met and caps at subtotal', () => {
    const coupon: Coupon = {
      couponId: 'c1',
      code: 'SAVE20',
      discountType: 'flat',
      discountValue: 20,
      minOrderAmount: 99,
      maxDiscount: 20,
      isActive: true,
      createdAt: null,
      updatedAt: null,
    };
    const low = calculateOrderTotals([{ unitPrice: 60, quantity: 1 }], DEFAULT_PLATFORM_SETTINGS, coupon);
    expect(low.discount).toBe(0);

    const eligible = calculateOrderTotals([{ unitPrice: 120, quantity: 1 }], DEFAULT_PLATFORM_SETTINGS, coupon);
    expect(eligible.discount).toBe(20);
    expect(eligible.deliveryFee).toBe(25);
    expect(eligible.total).toBe(128);
  });

  it('applies percentage coupon capped by maxDiscount', () => {
    const coupon: Coupon = {
      couponId: 'c2',
      code: 'ZINGO15',
      discountType: 'percent',
      discountValue: 15,
      minOrderAmount: 149,
      maxDiscount: 60,
      isActive: true,
      createdAt: null,
      updatedAt: null,
    };
    const totals = calculateOrderTotals([{ unitPrice: 500, quantity: 1 }], DEFAULT_PLATFORM_SETTINGS, coupon);
    expect(totals.discount).toBe(60);
    expect(totals.deliveryFee).toBe(0);
    expect(totals.total).toBe(443);
  });
});

describe('4-digit OTP generation & SHA-256 verification', () => {
  it('generates valid 4-digit numeric OTPs and unique salts', () => {
    for (let i = 0; i < 25; i++) {
      const otp = generateFourDigitOtp();
      expect(otp).toMatch(/^[0-9]{4}$/);
    }
    const saltA = generateSalt(16);
    const saltB = generateSalt(16);
    expect(saltA).toHaveLength(16);
    expect(saltA).not.toBe(saltB);
  });

  it('matches salted SHA-256 digest only for the exact OTP', async () => {
    const otp = '4827';
    const salt = 'a1b2c3d4e5f60718';
    const storedHash = await sha256Hex(`${otp}:${salt}`);
    expect(storedHash).toHaveLength(64);

    const validAttempt = await sha256Hex(`4827:${salt}`);
    const wrongAttempt = await sha256Hex(`0000:${salt}`);
    expect(validAttempt).toBe(storedHash);
    expect(wrongAttempt).not.toBe(storedHash);
  });
});
