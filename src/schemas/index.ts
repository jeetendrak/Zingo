import { z } from 'zod';

export const addressSchema = z.object({
  label: z.string().trim().min(1, 'Label is required').max(40),
  recipientName: z.string().trim().min(2, 'Recipient name is required').max(100),
  phone: z.string().trim().min(6, 'Valid phone number is required').max(20),
  line1: z.string().trim().min(3, 'Street address is required').max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2, 'City is required').max(80),
  pincode: z.string().trim().min(4, 'Postal/PIN code is required').max(12),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  isDefault: z.boolean(),
});

export const merchantRegisterSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required').max(120),
  ownerName: z.string().trim().min(2, 'Owner name is required').max(100),
  phone: z.string().trim().min(6, 'Phone number is required').max(20),
  gstNumber: z.string().trim().max(32).optional(),
  shopName: z.string().trim().min(2, 'Store name is required').max(120),
  shopAddress: z.string().trim().min(5, 'Store address is required').max(300),
  shopArea: z.string().trim().min(2, 'Area is required').max(100),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const deliveryRegisterSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  phone: z.string().trim().min(6, 'Phone number is required').max(20),
  vehicleType: z.enum(['bicycle', 'scooter', 'motorcycle', 'ev_van']),
  vehicleNumber: z.string().trim().min(2, 'Vehicle number is required').max(24),
  licenseNumber: z.string().trim().max(40).optional(),
});

export const productFormSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required').max(140),
  description: z.string().trim().max(600).optional(),
  categoryId: z.string().min(1, 'Category is required').max(128),
  imageUrl: z.string().trim().max(500).optional(),
  sellingPrice: z.number().positive('Price must be greater than 0'),
  mrp: z.number().positive('MRP must be greater than 0'),
  unit: z.string().trim().min(1, 'Unit is required (e.g., 500 g, 1 L)').max(40),
  stockQuantity: z.number().int().min(0, 'Stock cannot be negative'),
  isAvailable: z.boolean(),
  dietaryType: z.enum(['veg', 'non_veg', 'na']),
  searchKeywordsText: z.string().max(300).optional(),
  isPopular: z.boolean(),
  isBestSeller: z.boolean(),
}).refine((val) => val.mrp >= val.sellingPrice, {
  message: 'MRP must be greater than or equal to selling price',
  path: ['mrp'],
});

export const shopProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  address: z.string().trim().min(3).max(300),
  area: z.string().trim().min(2).max(100),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  deliveryRadiusKm: z.number().min(0.5).max(50),
  openTime: z.string().trim().min(3).max(10),
  closeTime: z.string().trim().min(3).max(10),
  prepTimeMins: z.number().int().min(1).max(120),
  isOpen: z.boolean(),
});

export const couponSchema = z.object({
  code: z.string().trim().min(2).max(32).transform((v) => v.toUpperCase()),
  description: z.string().trim().max(200).optional(),
  discountType: z.enum(['flat', 'percent']),
  discountValue: z.number().positive(),
  minOrderAmount: z.number().min(0),
  maxDiscount: z.number().min(0),
  isActive: z.boolean(),
});

export const serviceAreaSchema = z.object({
  name: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(80),
  centerLat: z.number().min(-90).max(90),
  centerLng: z.number().min(-180).max(180),
  radiusKm: z.number().min(0.5).max(100),
  deliveryFeeOverride: z.number().min(0).optional(),
  isActive: z.boolean(),
});

export const platformSettingsSchema = z.object({
  deliveryFee: z.number().min(0),
  freeDeliveryThreshold: z.number().min(0),
  platformFee: z.number().min(0),
  taxRatePercent: z.number().min(0).max(50),
  commissionPercent: z.number().min(0).max(50),
  partnerBaseEarning: z.number().min(0),
  minOrderValue: z.number().min(0),
  announcementBanner: z.string().trim().max(300).optional(),
});

export const otpVerifySchema = z.object({
  otp: z.string().trim().regex(/^[0-9]{4}$/, 'Enter the 4-digit delivery OTP'),
});

export type AddressFormValues = z.infer<typeof addressSchema>;
export type MerchantRegisterValues = z.infer<typeof merchantRegisterSchema>;
export type DeliveryRegisterValues = z.infer<typeof deliveryRegisterSchema>;
export type ProductFormValues = z.infer<typeof productFormSchema>;
export type ShopProfileValues = z.infer<typeof shopProfileSchema>;
export type CouponFormValues = z.infer<typeof couponSchema>;
export type ServiceAreaFormValues = z.infer<typeof serviceAreaSchema>;
export type PlatformSettingsValues = z.infer<typeof platformSettingsSchema>;
