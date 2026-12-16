import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildRefillEmailPayload,
  DEFAULT_SUPER_ADMIN_EMAIL,
  LOW_STOCK_THRESHOLD,
} from '../lib/alerts';
import { logAdminAudit } from '../lib/firestore';
import { buildProductPackFields, parseLegacyPackUnit } from '../utils/productUnits';
import type { CategoryVisibility, DeliveryMode, DietaryType, VehicleType } from '../types';

import storeImg from '../assets/images/zingo_dark_store_1797390403501.jpg';
import heroImg from '../assets/images/zingo_branded_hero_1797391935013.jpg';
import produceImg from '../assets/images/zingo_fresh_produce_1797390403624.jpg';
import dairyImg from '../assets/images/zingo_dairy_bakery_1797390404561.jpg';
import snacksImg from '../assets/images/zingo_snacks_drinks_1797390407019.jpg';

export interface DemoCategorySeed {
  categoryId: string;
  name: string;
  slug: string;
  description: string;
  iconName: string;
  sortOrder: number;
  visibility: CategoryVisibility;
  allowedMerchantIds: string[];
  parentCategoryId?: string;
  requestedByMerchantId?: string;
}

export const DEMO_CATEGORIES: DemoCategorySeed[] = [
  { categoryId: 'cat_produce', name: 'Fruits & Veg', slug: 'fruits-veg', description: 'Farm-fresh greens, tomatoes, onions, herbs, and seasonal fruits', iconName: 'Apple', sortOrder: 1, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_dairy', name: 'Dairy & Eggs', slug: 'dairy-eggs', description: 'Fresh milk, curd, paneer, butter, ghee, cheese, and farm eggs', iconName: 'Milk', sortOrder: 2, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_bakery', name: 'Bakery & Bread', slug: 'bakery-bread', description: 'Whole wheat bread, pav, sourdough loaves, croissants, and granola', iconName: 'Croissant', sortOrder: 3, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_staples', name: 'Atta, Rice & Dal', slug: 'atta-rice-dal', description: 'Chakki atta, basmati rice, pulses, poha, besan, salt, and sugar', iconName: 'Wheat', sortOrder: 4, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_spices', name: 'Oil, Masala & Sauces', slug: 'oil-masala-sauces', description: 'Cold-pressed cooking oils, pure spices, ketchup, and raw honey', iconName: 'Flame', sortOrder: 5, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_snacks', name: 'Snacks & Biscuits', slug: 'snacks-biscuits', description: 'Kettle chips, bhujia, digestive biscuits, dry fruits, and chocolate', iconName: 'Cookie', sortOrder: 6, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_drinks', name: 'Cold Drinks & Juices', slug: 'cold-drinks-juices', description: 'Tender coconut water, fruit juices, chaas, and sparkling sodas', iconName: 'CupSoda', sortOrder: 7, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_beverages', name: 'Tea & Coffee', slug: 'tea-coffee', description: 'South Indian filter coffee, instant gold, Assam tea, and green tea', iconName: 'Coffee', sortOrder: 8, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_instant', name: 'Instant & Breakfast', slug: 'instant-breakfast', description: '2-minute noodles, rolled oats, cornflakes, peanut butter, and jam', iconName: 'Soup', sortOrder: 9, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_cosmetics', name: 'Beauty & Cosmetics', slug: 'beauty-cosmetics', description: 'Face wash, SPF 50 sunscreen, glow serum, lip balm, rose toner, and kajal', iconName: 'Sparkles', sortOrder: 10, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_personal', name: 'Personal & Bath Care', slug: 'personal-bath-care', description: 'Body lotion, herbal shampoo, bathing soaps, toothpaste, and deodorants', iconName: 'Heart', sortOrder: 11, visibility: 'all_merchants', allowedMerchantIds: [] },
  { categoryId: 'cat_home', name: 'Home & Cleaning', slug: 'home-cleaning', description: 'Dishwash gel, laundry detergent, floor cleaner, tissues, and foil', iconName: 'Home', sortOrder: 12, visibility: 'all_merchants', allowedMerchantIds: [] },
  {
    categoryId: 'cat_stationery',
    name: 'Stationery & Office',
    slug: 'stationery-office',
    description: 'Long notebooks, ball & gel pens, pencils, geometry boxes, rulers, and files',
    iconName: 'BookOpen',
    sortOrder: 13,
    visibility: 'selected_merchants',
    allowedMerchantIds: ['mrc_demo_mamta'],
    requestedByMerchantId: 'mrc_demo_mamta',
  },
  {
    categoryId: 'cat_stationery_art',
    name: 'Art, Craft & School',
    slug: 'art-craft-school',
    description: 'Drawing books, wax crayons, sketch pens, sticky notes, and craft essentials',
    iconName: 'Palette',
    sortOrder: 14,
    parentCategoryId: 'cat_stationery',
    visibility: 'selected_merchants',
    allowedMerchantIds: ['mrc_demo_mamta'],
    requestedByMerchantId: 'mrc_demo_mamta',
  },
];

export interface PuneDemoMerchantSeed {
  merchantId: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  gstNumber: string;
}

export const PUNE_DEMO_MERCHANTS: PuneDemoMerchantSeed[] = [
  {
    merchantId: 'mrc_demo_mg_mart',
    businessName: 'M G Mart Enterprises (Demo)',
    ownerName: 'Mahesh Kulkarni',
    email: 'demo-mgmart@zingo.local',
    phone: '+91 98220 11001',
    gstNumber: '27DEMO1001A1Z5',
  },
  {
    merchantId: 'mrc_demo_dhanashree',
    businessName: 'Dhanashree Super Market (Demo)',
    ownerName: 'Dhanashree Joshi',
    email: 'demo-dhanashree@zingo.local',
    phone: '+91 98220 11002',
    gstNumber: '27DEMO1002B1Z8',
  },
  {
    merchantId: 'mrc_demo_mamta',
    businessName: 'Mamta Stationary & Books (Demo)',
    ownerName: 'Mamta Deshmukh',
    email: 'demo-mamta@zingo.local',
    phone: '+91 98220 11003',
    gstNumber: '27DEMO1003C1Z1',
  },
  {
    merchantId: 'mrc_demo_prasanna',
    businessName: 'Prasanna Market Stores (Demo)',
    ownerName: 'Prasanna Patil',
    email: 'demo-prasanna@zingo.local',
    phone: '+91 98220 11004',
    gstNumber: '27DEMO1004D1Z4',
  },
  {
    merchantId: 'mrc_demo_balaji',
    businessName: 'Balaji Store & Pantry (Demo)',
    ownerName: 'Suresh Shinde',
    email: 'demo-balaji@zingo.local',
    phone: '+91 98220 11005',
    gstNumber: '27DEMO1005E1Z7',
  },
];

export interface PuneDemoShopSeed {
  shopId: string;
  merchantId: string;
  name: string;
  description: string;
  address: string;
  area: string;
  locality: string;
  city: string;
  state: string;
  pincode: string;
  serviceablePincodes: string[];
  addressVerificationStatus: 'verified_locality';
  preciseAddressPending: boolean;
  lat: number;
  lng: number;
  deliveryRadiusKm: number;
  deliveryMode: DeliveryMode;
  deliveryAvailable: boolean;
  selfDeliveryFee: number;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
  prepTimeMins: number;
  rating: number;
  reviewCount: number;
  imageUrl: string;
}

export const PUNE_DEMO_SHOPS: PuneDemoShopSeed[] = [
  {
    shopId: 'shop_demo_mg_mart',
    merchantId: 'mrc_demo_mg_mart',
    name: 'M G Mart',
    description: 'Neighborhood grocery mart in Sus Gaon for daily vegetables, milk, bread, atta, and morning chai staples.',
    address: 'Sus Gaon Main Road, Near Sus Khind, Pune, Maharashtra 411021',
    area: 'Sus Gaon',
    locality: 'Sus Gaon',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    serviceablePincodes: ['411021', '411045'],
    addressVerificationStatus: 'verified_locality',
    preciseAddressPending: true,
    lat: 18.5468,
    lng: 73.7604,
    deliveryRadiusKm: 7,
    deliveryMode: 'zingo_partner',
    deliveryAvailable: true,
    selfDeliveryFee: 0,
    isOpen: true,
    openTime: '06:30',
    closeTime: '23:00',
    prepTimeMins: 5,
    rating: 4.8,
    reviewCount: 214,
    imageUrl: storeImg,
  },
  {
    shopId: 'shop_demo_dhanashree',
    merchantId: 'mrc_demo_dhanashree',
    name: 'Dhanashree Super Market',
    description: 'Full-aisle Pashan supermarket offering bulk rice, dals, cold-pressed oils, spices, and home care with store delivery.',
    address: 'Pashan-Sus Road, Near Balaji Chowk, Pashan, Pune, Maharashtra 411021',
    area: 'Pashan',
    locality: 'Pashan',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    serviceablePincodes: ['411021', '411045'],
    addressVerificationStatus: 'verified_locality',
    preciseAddressPending: true,
    lat: 18.5362,
    lng: 73.7927,
    deliveryRadiusKm: 7,
    deliveryMode: 'store_self_delivery',
    deliveryAvailable: true,
    selfDeliveryFee: 20,
    isOpen: true,
    openTime: '07:00',
    closeTime: '22:30',
    prepTimeMins: 6,
    rating: 4.7,
    reviewCount: 168,
    imageUrl: heroImg,
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    merchantId: 'mrc_demo_mamta',
    name: 'Mamta Stationary',
    description: 'Sus Gaon stationery, school notebooks, geometry instruments, office folders, and art supplies delivered fast.',
    address: 'Near Vidya Valley Road, Sus Gaon, Pune, Maharashtra 411021',
    area: 'Sus Gaon',
    locality: 'Sus Gaon',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    serviceablePincodes: ['411021', '411045'],
    addressVerificationStatus: 'verified_locality',
    preciseAddressPending: true,
    lat: 18.5482,
    lng: 73.7638,
    deliveryRadiusKm: 7,
    deliveryMode: 'zingo_partner',
    deliveryAvailable: true,
    selfDeliveryFee: 0,
    isOpen: true,
    openTime: '08:00',
    closeTime: '22:00',
    prepTimeMins: 4,
    rating: 4.9,
    reviewCount: 132,
    imageUrl: dairyImg,
  },
  {
    shopId: 'shop_demo_prasanna',
    merchantId: 'mrc_demo_prasanna',
    name: 'Prasanna Market',
    description: 'Pashan express store stocked with orchard fruits, daily dairy, skincare, cosmetics, and bath essentials.',
    address: 'Baner-Pashan Link Crossing, Pashan, Pune, Maharashtra 411021',
    area: 'Pashan',
    locality: 'Pashan',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    serviceablePincodes: ['411021', '411045'],
    addressVerificationStatus: 'verified_locality',
    preciseAddressPending: true,
    lat: 18.5414,
    lng: 73.7885,
    deliveryRadiusKm: 6,
    deliveryMode: 'store_self_delivery',
    deliveryAvailable: true,
    selfDeliveryFee: 15,
    isOpen: true,
    openTime: '07:00',
    closeTime: '23:00',
    prepTimeMins: 5,
    rating: 4.7,
    reviewCount: 149,
    imageUrl: produceImg,
  },
  {
    shopId: 'shop_demo_balaji',
    merchantId: 'mrc_demo_balaji',
    name: 'Balaji Store',
    description: 'Sutarwadi neighborhood pantry for snacks, chilled drinks, instant breakfast bowls, dry fruits, and honey.',
    address: 'Sutarwadi Chowk, Pashan-Sus Road, Sutarwadi, Pune, Maharashtra 411021',
    area: 'Sutarwadi',
    locality: 'Sutarwadi',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411021',
    serviceablePincodes: ['411021', '411045'],
    addressVerificationStatus: 'verified_locality',
    preciseAddressPending: true,
    lat: 18.5458,
    lng: 73.7845,
    deliveryRadiusKm: 7,
    deliveryMode: 'zingo_partner',
    deliveryAvailable: true,
    selfDeliveryFee: 0,
    isOpen: true,
    openTime: '06:30',
    closeTime: '23:30',
    prepTimeMins: 4,
    rating: 4.8,
    reviewCount: 185,
    imageUrl: snacksImg,
  },
];

export interface PuneDemoPartnerSeed {
  partnerId: string;
  fullName: string;
  email: string;
  phone: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  licenseNumber: string;
  isOnline: boolean;
  currentLat: number;
  currentLng: number;
  zoneName: string;
  city: string;
  isSimulatedLocation: true;
  completedDeliveries: number;
  totalEarnings: number;
}

export const PUNE_DEMO_PARTNERS: PuneDemoPartnerSeed[] = [
  {
    partnerId: 'dp_demo_pune_01',
    fullName: 'Zingo Rider 01 – Baner Zone',
    email: 'rider01.baner@zingo.local',
    phone: '+91 90000 00101',
    vehicleType: 'scooter',
    vehicleNumber: 'MH-12-DM-0101',
    licenseNumber: 'MH12DEMO20260101',
    isOnline: true,
    currentLat: 18.559,
    currentLng: 73.7868,
    zoneName: 'Baner Zone',
    city: 'Pune',
    isSimulatedLocation: true,
    completedDeliveries: 18,
    totalEarnings: 760,
  },
  {
    partnerId: 'dp_demo_pune_02',
    fullName: 'Zingo Rider 02 – Hinjawadi Zone',
    email: 'rider02.hinjawadi@zingo.local',
    phone: '+91 90000 00102',
    vehicleType: 'motorcycle',
    vehicleNumber: 'MH-12-DM-0102',
    licenseNumber: 'MH12DEMO20260102',
    isOnline: true,
    currentLat: 18.5913,
    currentLng: 73.7389,
    zoneName: 'Hinjawadi Zone',
    city: 'Pune',
    isSimulatedLocation: true,
    completedDeliveries: 14,
    totalEarnings: 590,
  },
  {
    partnerId: 'dp_demo_pune_03',
    fullName: 'Zingo Rider 03 – Wakad Zone',
    email: 'rider03.wakad@zingo.local',
    phone: '+91 90000 00103',
    vehicleType: 'scooter',
    vehicleNumber: 'MH-12-DM-0103',
    licenseNumber: 'MH12DEMO20260103',
    isOnline: true,
    currentLat: 18.5987,
    currentLng: 73.7688,
    zoneName: 'Wakad Zone',
    city: 'Pune',
    isSimulatedLocation: true,
    completedDeliveries: 21,
    totalEarnings: 880,
  },
  {
    partnerId: 'dp_demo_pune_04',
    fullName: 'Zingo Rider 04 – Kothrud Zone',
    email: 'rider04.kothrud@zingo.local',
    phone: '+91 90000 00104',
    vehicleType: 'bicycle',
    vehicleNumber: 'MH-12-DM-0104',
    licenseNumber: 'MH12DEMO20260104',
    isOnline: false,
    currentLat: 18.5074,
    currentLng: 73.8077,
    zoneName: 'Kothrud Zone',
    city: 'Pune',
    isSimulatedLocation: true,
    completedDeliveries: 9,
    totalEarnings: 360,
  },
  {
    partnerId: 'dp_demo_pune_05',
    fullName: 'Zingo Rider 05 – Viman Nagar Zone',
    email: 'rider05.vimannagar@zingo.local',
    phone: '+91 90000 00105',
    vehicleType: 'ev_van',
    vehicleNumber: 'MH-12-DM-0105',
    licenseNumber: 'MH12DEMO20260105',
    isOnline: true,
    currentLat: 18.5679,
    currentLng: 73.9143,
    zoneName: 'Viman Nagar Zone',
    city: 'Pune',
    isSimulatedLocation: true,
    completedDeliveries: 16,
    totalEarnings: 720,
  },
];

export interface ProductSeed {
  shopId: string;
  name: string;
  cat: string;
  catName: string;
  price: number;
  mrp: number;
  unit: string;
  stockQty: number;
  diet: DietaryType;
  details: string;
  keywords: string[];
  popular?: boolean;
  best?: boolean;
}

export function getProductImageSlugPath(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `/products/${slug}.svg`;
}

// 5 Pune Demo Stores × 14–15 unique SKUs each = 74 completely unique SKUs (zero duplicates across stores)
export const PRODUCT_SEEDS: ProductSeed[] = [
  // =========================================================================
  // 1. M G Mart (shop_demo_mg_mart — Sus Gaon, 15 unique SKUs)
  // =========================================================================
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Hybrid Red Tomatoes',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 32,
    mrp: 45,
    unit: '500 g',
    stockQty: 64,
    diet: 'veg',
    details: 'Firm, vine-ripened red tomatoes ideal for everyday curries, rasam, chutneys, and salads.',
    keywords: ['tomato', 'tamatar', 'sabzi', 'vegetables'],
    popular: true,
    best: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Red Onions (Nasik)',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 44,
    mrp: 58,
    unit: '1 kg',
    stockQty: 85,
    diet: 'veg',
    details: 'Dry-cured, crisp medium Nasik onions graded for everyday tadka, gravies, and raw salads.',
    keywords: ['onion', 'pyaz', 'kanda', 'vegetables'],
    popular: true,
    best: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Fresh Cooking Potatoes',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 38,
    mrp: 48,
    unit: '1 kg',
    stockQty: 90,
    diet: 'veg',
    details: 'Low-sugar farm potatoes that hold shape in sabzis, parathas, fries, and mashed dishes.',
    keywords: ['potato', 'aloo', 'batata', 'vegetables'],
    popular: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Baby Spinach Leaves (Palak)',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 28,
    mrp: 36,
    unit: '200 g',
    stockQty: 34,
    diet: 'veg',
    details: 'Hydroponically cleaned tender green spinach bunches rich in iron and ready to cook.',
    keywords: ['spinach', 'palak', 'greens', 'leafy'],
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Full Cream Fresh Milk',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 72,
    mrp: 76,
    unit: '1 L',
    stockQty: 75,
    diet: 'veg',
    details: 'Rich, creamy 6% fat pasteurised cow and buffalo blend milk ideal for tea, coffee, and homemade curd.',
    keywords: ['milk', 'doodh', 'full cream', 'dairy'],
    popular: true,
    best: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Classic Thick Set Curd (Dahi)',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 42,
    mrp: 48,
    unit: '400 g',
    stockQty: 62,
    diet: 'veg',
    details: 'Naturally cultured probiotic thick curd with mild tanginess for raita, lassi, and meals.',
    keywords: ['curd', 'dahi', 'yogurt', 'dairy'],
    popular: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Fresh Malai Paneer Block',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 89,
    mrp: 105,
    unit: '200 g',
    stockQty: 45,
    diet: 'veg',
    details: 'Soft, melt-in-mouth cottage cheese made from fresh whole milk with zero preservatives.',
    keywords: ['paneer', 'cottage cheese', 'malai paneer'],
    best: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Pure A2 Cultured Cow Ghee',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 545,
    mrp: 620,
    unit: '500 ml',
    stockQty: 7,
    diet: 'veg',
    details: 'Slow-simmered bilona-style granular cow ghee with rich nutty aroma for rotis, dal, and sweets.',
    keywords: ['ghee', 'cow ghee', 'clarified butter'],
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: '100% Whole Wheat Brown Bread',
    cat: 'cat_bakery',
    catName: 'Bakery & Bread',
    price: 52,
    mrp: 60,
    unit: '400 g',
    stockQty: 42,
    diet: 'veg',
    details: 'Soft stone-milled whole wheat sliced loaf with zero maida and high dietary fibre.',
    keywords: ['bread', 'brown bread', 'atta bread', 'toast'],
    popular: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Soft Mumbai Ladi Pav',
    cat: 'cat_bakery',
    catName: 'Bakery & Bread',
    price: 38,
    mrp: 45,
    unit: '6 pcs',
    stockQty: 35,
    diet: 'veg',
    details: 'Fluffy, golden-topped pull-apart pav buns ideal for pav bhaji, vada pav, and keema.',
    keywords: ['pav', 'ladi pav', 'bun', 'bakery'],
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'All-Butter Flaky Croissants',
    cat: 'cat_bakery',
    catName: 'Bakery & Bread',
    price: 110,
    mrp: 130,
    unit: '2 pcs',
    stockQty: 18,
    diet: 'veg',
    details: 'Laminated French-style croissants baked with pure cultured butter for crisp golden layers.',
    keywords: ['croissant', 'pastry', 'breakfast'],
    popular: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Chakki Fresh Whole Wheat Atta',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 245,
    mrp: 295,
    unit: '5 kg',
    stockQty: 48,
    diet: 'veg',
    details: '100% MP Sharbati wheat milled in traditional chakki stones for soft, fluffy phulkas and rotis.',
    keywords: ['atta', 'wheat flour', 'roti', 'chapati'],
    popular: true,
    best: true,
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Unpolished Farm Toor Dal',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 178,
    mrp: 210,
    unit: '1 kg',
    stockQty: 44,
    diet: 'veg',
    details: 'Protein-rich unpolished arhar/toor dal free of artificial water or oil polish for daily dal tadka.',
    keywords: ['toor dal', 'arhar dal', 'pulses', 'lentils'],
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Single-Estate Assam CTC Leaf Tea',
    cat: 'cat_beverages',
    catName: 'Tea & Coffee',
    price: 140,
    mrp: 165,
    unit: '250 g',
    stockQty: 52,
    diet: 'veg',
    details: 'Strong malty second-flush Assam CTC tea granules for brisk, aromatic morning kadak chai.',
    keywords: ['tea', 'chai', 'assam tea', 'chai patti'],
  },
  {
    shopId: 'shop_demo_mg_mart',
    name: 'Chikmagalur South Indian Filter Coffee',
    cat: 'cat_beverages',
    catName: 'Tea & Coffee',
    price: 155,
    mrp: 180,
    unit: '250 g',
    stockQty: 36,
    diet: 'veg',
    details: '80:20 Arabica coffee and roasted chicory blend roasted dark for rich frothy decoction.',
    keywords: ['filter coffee', 'coffee', 'chikmagalur'],
    popular: true,
  },

  // =========================================================================
  // 2. Dhanashree Super Market (shop_demo_dhanashree — Pashan, 15 unique SKUs)
  // =========================================================================
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Aged Long-Grain Basmati Rice',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 165,
    mrp: 195,
    unit: '1 kg',
    stockQty: 52,
    diet: 'veg',
    details: 'Two-year aged extra-long slender basmati grains that cook fluffy and aromatic for biryani and pulao.',
    keywords: ['basmati', 'rice', 'chawal', 'biryani'],
    best: true,
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Daily Sona Masoori Raw Rice',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 340,
    mrp: 395,
    unit: '5 kg',
    stockQty: 36,
    diet: 'veg',
    details: 'Lightweight, non-sticky everyday medium-grain rice ideal for steamed rice, curd rice, and pongal.',
    keywords: ['sona masoori', 'rice', 'chawal'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Split Yellow Moong Dal',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 82,
    mrp: 98,
    unit: '500 g',
    stockQty: 40,
    diet: 'veg',
    details: 'Quick-cooking, easy-to-digest yellow moong lentils for khichdi, chilla, and comforting soups.',
    keywords: ['moong dal', 'pulses', 'khichdi'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Thick Breakfast Poha',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 46,
    mrp: 58,
    unit: '500 g',
    stockQty: 55,
    diet: 'veg',
    details: 'Dust-free thick flattened rice flakes that stay separate and fluffy for kanda poha and chivda.',
    keywords: ['poha', 'flattened rice', 'breakfast'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Vacuum Evaporated Iodized Salt',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 26,
    mrp: 30,
    unit: '1 kg',
    stockQty: 95,
    diet: 'veg',
    details: 'Free-flowing triple-refined iodized crystal salt sealed to stay lump-free in humid kitchens.',
    keywords: ['salt', 'namak', 'iodized salt'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Cold-Pressed Groundnut Oil',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 285,
    mrp: 340,
    unit: '1 L',
    stockQty: 34,
    diet: 'veg',
    details: 'Wood-pressed unrefined peanut oil with natural antioxidants and high smoke point for Indian cooking.',
    keywords: ['groundnut oil', 'peanut oil', 'cooking oil'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Light Refined Sunflower Cooking Oil',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 148,
    mrp: 175,
    unit: '1 L',
    stockQty: 60,
    diet: 'veg',
    details: 'Vitamin A & D fortified light sunflower oil that lets natural spice flavours shine without heaviness.',
    keywords: ['sunflower oil', 'refined oil', 'cooking oil'],
    popular: true,
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Salem Pure Turmeric Powder (Haldi)',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 68,
    mrp: 82,
    unit: '200 g',
    stockQty: 50,
    diet: 'veg',
    details: 'High-curcumin single-origin Salem turmeric ground at low temperatures to preserve golden colour.',
    keywords: ['turmeric', 'haldi', 'masala', 'spices'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Kashmiri Red Chilli Powder',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 76,
    mrp: 92,
    unit: '100 g',
    stockQty: 48,
    diet: 'veg',
    details: 'Vibrant crimson chilli powder delivering rich natural colour and mild warmth without overpowering heat.',
    keywords: ['chilli powder', 'lal mirch', 'kashmiri mirch', 'spices'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Aromatic Royal Garam Masala',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 88,
    mrp: 105,
    unit: '100 g',
    stockQty: 42,
    diet: 'veg',
    details: 'Slow-roasted blend of green cardamom, cloves, cinnamon, black pepper, and bay leaf.',
    keywords: ['garam masala', 'spices', 'masala'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Concentrated Lemon Citrus Dishwash Gel',
    cat: 'cat_home',
    catName: 'Home & Cleaning',
    price: 105,
    mrp: 125,
    unit: '500 ml',
    stockQty: 58,
    diet: 'na',
    details: 'Power-degreasing lemon gel tough on burnt kadhai oil while leaving zero residue on stainless steel.',
    keywords: ['dishwash', 'utensil cleaner', 'vim', 'kitchen'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Front & Top Load Liquid Laundry Detergent',
    cat: 'cat_home',
    catName: 'Home & Cleaning',
    price: 215,
    mrp: 255,
    unit: '1 L',
    stockQty: 42,
    diet: 'na',
    details: 'Low-foam bio-enzyme liquid detergent tough on collar stains while protecting garment colours.',
    keywords: ['detergent', 'laundry', 'surf', 'washing liquid'],
    popular: true,
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Pine Fresh Surface Disinfectant Cleaner',
    cat: 'cat_home',
    catName: 'Home & Cleaning',
    price: 168,
    mrp: 199,
    unit: '1 L',
    stockQty: 46,
    diet: 'na',
    details: 'Hospital-grade multipurpose floor and tile cleaner eliminating 99.9% germs with crisp pine fragrance.',
    keywords: ['floor cleaner', 'disinfectant', 'lizol', 'cleaning'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Heavy-Duty Fresh Lock Aluminium Foil',
    cat: 'cat_home',
    catName: 'Home & Cleaning',
    price: 85,
    mrp: 105,
    unit: '9 m',
    stockQty: 50,
    diet: 'na',
    details: 'Food-grade 18-micron thick wrapping foil keeping rotis, tiffins, and baked trays warm and hygienic.',
    keywords: ['aluminium foil', 'wrap', 'kitchen', 'tiffin'],
  },
  {
    shopId: 'shop_demo_dhanashree',
    name: 'Biodegradable Medium Garbage Bags',
    cat: 'cat_home',
    catName: 'Home & Cleaning',
    price: 92,
    mrp: 115,
    unit: '30 pcs',
    stockQty: 8,
    diet: 'na',
    details: 'Leak-proof 19x21 inch compostable dustbin liners with easy tie-flap handles.',
    keywords: ['garbage bag', 'trash bag', 'bin liner', 'home'],
  },

  // =========================================================================
  // 3. Mamta Stationary (shop_demo_mamta_stationary — Sus Gaon, 14 unique Stationery SKUs)
  // =========================================================================
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'A4 Long Notebook',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 55,
    mrp: 68,
    unit: '1 pcs',
    stockQty: 45,
    diet: 'na',
    details: '172-page bright 70 GSM single-line ruled A4 notebook with laminated soft cover.',
    keywords: ['notebook', 'copy', 'a4 register', 'stationery'],
    popular: true,
    best: true,
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Ball Pen Pack',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 95,
    mrp: 120,
    unit: '10 pcs',
    stockQty: 60,
    diet: 'na',
    details: 'Smooth 0.7mm tip blue and black ballpoint pens with smudge-free quick-dry ink.',
    keywords: ['pen', 'ball pen', 'blue pen', 'stationery'],
    popular: true,
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Gel Pen Set',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 75,
    mrp: 90,
    unit: '5 pcs',
    stockQty: 38,
    diet: 'na',
    details: 'Waterproof archival-grade 0.5mm roller gel pens with soft cushioned grip.',
    keywords: ['gel pen', 'roller pen', 'exam pen', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'HB Pencils Box',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 65,
    mrp: 80,
    unit: '10 pcs',
    stockQty: 52,
    diet: 'na',
    details: 'Extra-dark bonded lead wooden HB pencils packed with a dust-free eraser and sharpener.',
    keywords: ['pencil', 'hb pencil', 'school', 'stationery'],
    best: true,
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Dust-Free Eraser Pack',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 35,
    mrp: 45,
    unit: '5 pcs',
    stockQty: 70,
    diet: 'na',
    details: 'Phthalate-free soft white erasers that lift graphite cleanly without tearing paper.',
    keywords: ['eraser', 'rubber', 'school', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Pencil Sharpener Pack',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 32,
    mrp: 40,
    unit: '4 pcs',
    stockQty: 64,
    diet: 'na',
    details: 'Anti-break rust-resistant high-carbon steel blade pencil sharpeners for clean points.',
    keywords: ['sharpener', 'pencil cutter', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Geometry Box',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 165,
    mrp: 210,
    unit: '1 box',
    stockQty: 7,
    diet: 'na',
    details: 'Self-centering die-cast metal compass, divider, 180-degree protractor, set squares, and ruler in metal tin.',
    keywords: ['geometry box', 'compass', 'maths kit', 'stationery'],
    popular: true,
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Stainless Steel Ruler',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 48,
    mrp: 60,
    unit: '1 pcs',
    stockQty: 40,
    diet: 'na',
    details: '30 cm (12 inch) laser-etched metric & imperial stainless steel straight-edge scale.',
    keywords: ['scale', 'ruler', 'steel scale', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Document Display Folder',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 110,
    mrp: 135,
    unit: '1 pcs',
    stockQty: 32,
    diet: 'na',
    details: '20-pocket A4 crystal-clear certificate and office report display file.',
    keywords: ['folder', 'display file', 'office file', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Spiral Study Register',
    cat: 'cat_stationery',
    catName: 'Stationery & Office',
    price: 135,
    mrp: 160,
    unit: '1 pcs',
    stockQty: 44,
    diet: 'na',
    details: '300-page twin-wire spiral A4 college register laying flat for effortless note-taking.',
    keywords: ['spiral notebook', 'register', 'college notebook', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Drawing Book A4',
    cat: 'cat_stationery_art',
    catName: 'Art, Craft & School',
    price: 85,
    mrp: 105,
    unit: '1 book',
    stockQty: 36,
    diet: 'na',
    details: '40 unruled 140 GSM heavy cartridge drawing sheets ideal for crayons, pencils, and posters.',
    keywords: ['drawing book', 'sketchbook', 'art', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Wax Crayons Pack',
    cat: 'cat_stationery_art',
    catName: 'Art, Craft & School',
    price: 60,
    mrp: 75,
    unit: '12 pcs',
    stockQty: 48,
    diet: 'na',
    details: '12 vibrant smooth non-toxic wax colouring crayons certified safe for children.',
    keywords: ['crayons', 'colours', 'art', 'stationery'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Sketch Pens Set',
    cat: 'cat_stationery_art',
    catName: 'Art, Craft & School',
    price: 78,
    mrp: 95,
    unit: '12 pcs',
    stockQty: 42,
    diet: 'na',
    details: '12 bright washable water-based fibre-tip colour marker pens for school projects.',
    keywords: ['sketch pens', 'markers', 'colours', 'art'],
  },
  {
    shopId: 'shop_demo_mamta_stationary',
    name: 'Sticky Notes Cube',
    cat: 'cat_stationery_art',
    catName: 'Art, Craft & School',
    price: 90,
    mrp: 115,
    unit: '400 pcs',
    stockQty: 50,
    diet: 'na',
    details: '3x3 inch multi-colour neon repositionable memo cube with strong clean-peel adhesive.',
    keywords: ['sticky notes', 'post it', 'memo pad', 'office'],
  },

  // =========================================================================
  // 4. Prasanna Market (shop_demo_prasanna — Pashan, 15 unique SKUs)
  // =========================================================================
  {
    shopId: 'shop_demo_prasanna',
    name: 'Fresh Coriander Bunch (Dhania)',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 18,
    mrp: 25,
    unit: '100 g',
    stockQty: 46,
    diet: 'veg',
    details: 'Fragrant morning-harvested coriander leaves with crisp stems for garnishing and green chutneys.',
    keywords: ['coriander', 'dhania', 'cilantro', 'herbs'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Green Chillies & Fresh Ginger Combo',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 34,
    mrp: 42,
    unit: '200 g',
    stockQty: 52,
    diet: 'veg',
    details: 'Balanced kitchen pack of spicy G4 green chillies (100 g) and fibrous aromatic ginger (100 g).',
    keywords: ['chilli', 'mirchi', 'ginger', 'adrak'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Ooty Red Carrots',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 42,
    mrp: 55,
    unit: '500 g',
    stockQty: 38,
    diet: 'veg',
    details: 'Sweet, crunchy hill-grown carrots perfect for stir-fries, sambar, halwa, and fresh juices.',
    keywords: ['carrot', 'gajar', 'salad'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Robusta Yellow Bananas',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 48,
    mrp: 60,
    unit: '6 pcs',
    stockQty: 58,
    diet: 'veg',
    details: 'Naturally ripened potassium-rich bananas with creamy sweetness for breakfast and smoothies.',
    keywords: ['banana', 'kela', 'fruits'],
    popular: true,
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Royal Gala Red Apples',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 145,
    mrp: 180,
    unit: '4 pcs',
    stockQty: 30,
    diet: 'veg',
    details: 'Crisp, juicy aromatic apples cold-stored from orchard to store for healthy daily snacking.',
    keywords: ['apple', 'seb', 'fruits'],
    best: true,
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Toned Daily Homogenized Milk',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 28,
    mrp: 30,
    unit: '500 ml',
    stockQty: 96,
    diet: 'veg',
    details: 'Light 3% fat homogenized daily milk fortified with Vitamins A & D for cereals and shakes.',
    keywords: ['milk', 'toned milk', 'doodh', 'dairy'],
    popular: true,
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Pasteurised Salted Table Butter',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 58,
    mrp: 62,
    unit: '100 g',
    stockQty: 54,
    diet: 'veg',
    details: 'Classic golden salted creamery butter for morning toast, parathas, pav bhaji, and baking.',
    keywords: ['butter', 'makkhan', 'dairy'],
    popular: true,
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Vitamin C Brightening Gel Face Wash',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 215,
    mrp: 249,
    unit: '100 ml',
    stockQty: 28,
    diet: 'na',
    details: 'Sulphate-free foaming cleanser with Kakadu plum Vitamin C & turmeric to gently lift dullness and oil.',
    keywords: ['face wash', 'cleanser', 'vitamin c', 'cosmetics', 'skincare'],
    popular: true,
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Matte Gel Sunscreen SPF 50 PA+++',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 329,
    mrp: 399,
    unit: '50 g',
    stockQty: 24,
    diet: 'na',
    details: 'Zero-white-cast broad-spectrum UVA/UVB gel sunscreen formulated with hyaluronic acid.',
    keywords: ['sunscreen', 'spf 50', 'sunblock', 'cosmetics', 'skincare'],
    best: true,
  },
  {
    shopId: 'shop_demo_prasanna',
    name: '10% Niacinamide & Zinc Glow Serum',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 449,
    mrp: 549,
    unit: '30 ml',
    stockQty: 18,
    diet: 'na',
    details: 'Lightweight dermatologist-tested facial serum that refines pores, balances sebum, and fades blemishes.',
    keywords: ['serum', 'niacinamide', 'face serum', 'cosmetics'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Steam-Distilled Pure Rose Water Toner',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 135,
    mrp: 160,
    unit: '120 ml',
    stockQty: 30,
    diet: 'na',
    details: 'Alcohol-free Kannauj rose mist that refreshes skin pH, tightens pores, and mixes cleanly with face packs.',
    keywords: ['rose water', 'gulab jal', 'toner', 'cosmetics'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Hydrating Ceramide Barrier Face Cream',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 289,
    mrp: 349,
    unit: '50 g',
    stockQty: 9,
    diet: 'na',
    details: 'Non-comedogenic daily moisturizer with 5 essential ceramides and squalane to lock in 24-hour hydration.',
    keywords: ['moisturizer', 'face cream', 'ceramide', 'cosmetics'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Shea Butter & Aloe Moisturizing Lotion',
    cat: 'cat_personal',
    catName: 'Personal & Bath Care',
    price: 210,
    mrp: 255,
    unit: '250 ml',
    stockQty: 31,
    diet: 'na',
    details: 'Fast-absorbing daily body lotion with pure shea butter and soothing aloe vera for dry skin.',
    keywords: ['body lotion', 'moisturizer', 'personal care'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Botanical Anti-Dandruff Herbal Shampoo',
    cat: 'cat_personal',
    catName: 'Personal & Bath Care',
    price: 245,
    mrp: 295,
    unit: '340 ml',
    stockQty: 27,
    diet: 'na',
    details: 'Paraben-free tea tree and rosemary shampoo formulated to clear flakes while keeping hair soft.',
    keywords: ['shampoo', 'hair care', 'anti dandruff'],
  },
  {
    shopId: 'shop_demo_prasanna',
    name: 'Herbal Clove & Fresh Mint Toothpaste',
    cat: 'cat_personal',
    catName: 'Personal & Bath Care',
    price: 95,
    mrp: 115,
    unit: '150 g',
    stockQty: 62,
    diet: 'na',
    details: 'Fluoride herbal toothpaste with clove oil, neem, and spearmint for cavity protection and fresh breath.',
    keywords: ['toothpaste', 'oral care', 'paste'],
  },

  // =========================================================================
  // 5. Balaji Store (shop_demo_balaji — Sutarwadi, 15 unique SKUs)
  // =========================================================================
  {
    shopId: 'shop_demo_balaji',
    name: 'Kettle-Cooked Sea Salt Potato Chips',
    cat: 'cat_snacks',
    catName: 'Snacks & Biscuits',
    price: 45,
    mrp: 50,
    unit: '90 g',
    stockQty: 65,
    diet: 'veg',
    details: 'Small-batch extra-crunchy skin-on potato chips dusted lightly with flaky sea salt.',
    keywords: ['chips', 'potato chips', 'snacks', 'namkeen'],
    popular: true,
    best: true,
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Crispy Bikaneri Masala Bhujia',
    cat: 'cat_snacks',
    catName: 'Snacks & Biscuits',
    price: 58,
    mrp: 70,
    unit: '200 g',
    stockQty: 54,
    diet: 'veg',
    details: 'Authentic spiced moth-bean sev crunchy namkeen ideal for chai-time munching and chaat toppings.',
    keywords: ['bhujia', 'sev', 'namkeen', 'snacks'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Whole-Wheat Digestive Biscuits',
    cat: 'cat_snacks',
    catName: 'Snacks & Biscuits',
    price: 52,
    mrp: 60,
    unit: '250 g',
    stockQty: 68,
    diet: 'veg',
    details: 'High-fibre crisp wheatmeal biscuits baked without trans fats for tea and guilt-free snacking.',
    keywords: ['biscuits', 'cookies', 'digestive', 'chai'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Roasted Unsalted California Almonds',
    cat: 'cat_snacks',
    catName: 'Snacks & Biscuits',
    price: 215,
    mrp: 265,
    unit: '200 g',
    stockQty: 32,
    diet: 'veg',
    details: 'Crunchy dry-roasted whole badam packed with Vitamin E and healthy plant protein.',
    keywords: ['almonds', 'badam', 'dry fruits', 'nuts'],
    best: true,
  },
  {
    shopId: 'shop_demo_balaji',
    name: '70% Single-Origin Dark Chocolate',
    cat: 'cat_snacks',
    catName: 'Snacks & Biscuits',
    price: 160,
    mrp: 195,
    unit: '80 g',
    stockQty: 35,
    diet: 'veg',
    details: 'Velvety bean-to-bar dark chocolate crafted with South Indian cacao nibs and organic cane sugar.',
    keywords: ['chocolate', 'dark chocolate', 'sweet'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: '100% Pure Tender Coconut Water',
    cat: 'cat_drinks',
    catName: 'Cold Drinks & Juices',
    price: 55,
    mrp: 65,
    unit: '300 ml',
    stockQty: 56,
    diet: 'veg',
    details: 'Naturally hydrating isotonic tender coconut water with zero added sugar or preservatives.',
    keywords: ['coconut water', 'nariyal pani', 'drinks'],
    popular: true,
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Cold-Pressed Valencia Orange Juice',
    cat: 'cat_drinks',
    catName: 'Cold Drinks & Juices',
    price: 125,
    mrp: 150,
    unit: '1 L',
    stockQty: 30,
    diet: 'veg',
    details: '100% squeezed Valencia oranges rich in Vitamin C with pulp and zero artificial sweeteners.',
    keywords: ['orange juice', 'juice', 'breakfast drink'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Spiced Mint Masala Chaas',
    cat: 'cat_drinks',
    catName: 'Cold Drinks & Juices',
    price: 22,
    mrp: 25,
    unit: '200 ml',
    stockQty: 72,
    diet: 'veg',
    details: 'Chilled probiotic buttermilk seasoned with roasted jeera, ginger, curry leaves, and rock salt.',
    keywords: ['chaas', 'buttermilk', 'lassi', 'drink'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Chilled Classic Cola Can',
    cat: 'cat_drinks',
    catName: 'Cold Drinks & Juices',
    price: 38,
    mrp: 40,
    unit: '300 ml',
    stockQty: 88,
    diet: 'veg',
    details: 'Ice-cold fizzy cola refreshment delivered chilled straight from our cold-zone shelves.',
    keywords: ['cola', 'soft drink', 'cold drink'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Spiced Masala 2-Min Instant Noodles',
    cat: 'cat_instant',
    catName: 'Instant & Breakfast',
    price: 28,
    mrp: 32,
    unit: '140 g',
    stockQty: 92,
    diet: 'veg',
    details: 'Quick family double-pack noodles with classic roasted spice tastemaker ready in two minutes.',
    keywords: ['noodles', 'maggi', 'instant food', 'snacks'],
    popular: true,
    best: true,
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'High-Fibre Rolled Breakfast Oats',
    cat: 'cat_instant',
    catName: 'Instant & Breakfast',
    price: 115,
    mrp: 138,
    unit: '500 g',
    stockQty: 45,
    diet: 'veg',
    details: '100% wholegrain heart-healthy rolled oats for overnight oats, porridge, or masala oats.',
    keywords: ['oats', 'breakfast', 'rolled oats', 'healthy'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Creamy Unsweetened Peanut Butter',
    cat: 'cat_instant',
    catName: 'Instant & Breakfast',
    price: 189,
    mrp: 225,
    unit: '340 g',
    stockQty: 38,
    diet: 'veg',
    details: '100% roasted peanuts stone-ground into silky high-protein spread with zero hydrogenated oil or sugar.',
    keywords: ['peanut butter', 'protein', 'spread'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Real Mixed Fruit Breakfast Jam',
    cat: 'cat_instant',
    catName: 'Instant & Breakfast',
    price: 142,
    mrp: 165,
    unit: '500 g',
    stockQty: 40,
    diet: 'veg',
    details: 'Fruity spread blended from pineapple, papaya, apple, and mango pulps for bread and parathas.',
    keywords: ['jam', 'fruit jam', 'spread', 'breakfast'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Forest Wildflower Raw Honey',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 185,
    mrp: 225,
    unit: '250 g',
    stockQty: 29,
    diet: 'veg',
    details: 'NMR-tested pure raw multiflora honey with zero added sugar syrup for warm lemon water and toast.',
    keywords: ['honey', 'shahad', 'natural sweetener'],
  },
  {
    shopId: 'shop_demo_balaji',
    name: 'Hass Avocados (Ready-to-Eat)',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 149,
    mrp: 195,
    unit: '2 pcs',
    stockQty: 6,
    diet: 'veg',
    details: 'Creamy, buttery imported Hass avocados hand-sorted for toast, guacamole, and protein bowls.',
    keywords: ['avocado', 'guacamole', 'superfood'],
  },
];

const DEMO_COUPONS = [
  { couponId: 'cpn_save20', code: 'SAVE20', description: 'Flat ₹20 off on orders ₹99+', discountType: 'flat', discountValue: 20, minOrderAmount: 99, maxDiscount: 20, isActive: true },
  { couponId: 'cpn_zingo15', code: 'ZINGO15', description: '15% off up to ₹60 on ₹149+', discountType: 'percent', discountValue: 15, minOrderAmount: 149, maxDiscount: 60, isActive: true },
  { couponId: 'cpn_first50', code: 'FIRST50', description: 'Flat ₹50 off on orders ₹249+', discountType: 'flat', discountValue: 50, minOrderAmount: 249, maxDiscount: 50, isActive: true },
];

const DEMO_AREAS = [
  { areaId: 'area_pune_pashan_sus', name: 'Pashan, Sus Gaon & Sutarwadi Zone', city: 'Pune', centerLat: 18.543, centerLng: 73.779, radiusKm: 8, isActive: true },
  { areaId: 'area_pune_baner_link', name: 'Baner Pashan Link & West Pune Zone', city: 'Pune', centerLat: 18.548, centerLng: 73.791, radiusKm: 10, isActive: true },
];

const LEGACY_DEMO_IDS = {
  shops: [
    'shop_zingo_greenpark',
    'shop_zingo_koramangala',
    'shop_zingo_hsr',
    'shop_zingo_mgroad',
    'shop_zingo_pashan',
    'shop_zingo_susgaon',
    'shop_zingo_sutarwadi',
    'shop_zingo_baner_link',
  ],
  areas: ['area_bengaluru_east', 'area_bengaluru_central'],
  merchants: ['mrc_demo_ramesh', 'mrc_demo_ananya'],
  partners: ['dp_demo_sonu', 'dp_demo_vikram'],
};

type BatchOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown>; merge?: boolean }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocumentReference };

function rethrowOrHandleFirestoreError(
  error: unknown,
  op: OperationType,
  fallbackPath: string
): never {
  if (error instanceof Error && error.message.startsWith('{"error":')) {
    throw error;
  }
  handleFirestoreError(error, op, fallbackPath);
}

async function commitChunkedOps(ops: BatchOp[], stepLabel: string): Promise<void> {
  const CHUNK_SIZE = 10;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const op of slice) {
      if (op.type === 'set') {
        if (op.merge) {
          batch.set(op.ref, op.data, { merge: true });
        } else {
          batch.set(op.ref, op.data);
        }
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${stepLabel}/chunk_${Math.floor(i / CHUNK_SIZE) + 1}`);
    }
  }
}

function buildSeededPackMetadata(unitStr: string) {
  const parsed = parseLegacyPackUnit(unitStr);
  const pack = buildProductPackFields(parsed);
  return {
    packSize: pack.packSize,
    unit: unitStr,
    unitType: pack.unitType,
    isCustomPackSize: pack.isCustomPackSize,
    ...(pack.customUnitLabel ? { customUnitLabel: pack.customUnitLabel } : {}),
  };
}

function buildDemoAlertsAndNotifsForProducts(params: {
  ownerUid: string;
  recipientEmail: string;
  items: Array<{ seed: ProductSeed; productId: string; imageUrl: string; shop: PuneDemoShopSeed }>;
}): { alertOps: BatchOp[]; notifOps: BatchOp[] } {
  const alertOps: BatchOp[] = [];
  const notifOps: BatchOp[] = [];

  for (const entry of params.items) {
    const { seed, productId, imageUrl, shop } = entry;
    if (seed.stockQty >= LOW_STOCK_THRESHOLD) continue;

    const alertId = `alr_demo_${productId}`;
    const built = buildRefillEmailPayload({
      alertId,
      productId,
      productName: seed.name,
      categoryId: seed.cat,
      categoryName: seed.catName,
      unit: seed.unit,
      imageUrl,
      shopId: shop.shopId,
      shopName: shop.name,
      shopArea: shop.area,
      merchantId: shop.merchantId,
      merchantOwnerId: params.ownerUid,
      recipientEmail: params.recipientEmail,
      currentStock: seed.stockQty,
      sellingPrice: seed.price,
      mrp: seed.mrp,
    });

    alertOps.push({
      type: 'set',
      ref: doc(db, 'refillAlerts', alertId),
      data: {
        alertId,
        productId,
        productName: seed.name,
        categoryId: seed.cat,
        categoryName: seed.catName,
        unit: seed.unit,
        imageUrl,
        shopId: shop.shopId,
        shopName: shop.name,
        shopArea: shop.area,
        merchantId: shop.merchantId,
        merchantOwnerId: params.ownerUid,
        recipientEmail: built.recipientEmail,
        currentStock: seed.stockQty,
        threshold: LOW_STOCK_THRESHOLD,
        suggestedRefillQty: built.suggestedRefillQty,
        sellingPrice: seed.price,
        mrp: seed.mrp,
        emailStatus: 'manual_ready',
        emailSubject: built.emailSubject,
        emailBody: built.emailBody,
        isResolved: false,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });

    const notificationId = `ntf_demo_${productId}`;
    notifOps.push({
      type: 'set',
      ref: doc(db, 'notifications', notificationId),
      data: {
        notificationId,
        userId: params.ownerUid,
        title: `Refill Needed: ${seed.name} (${seed.stockQty} left)`,
        message: built.notificationMessage,
        type: 'low_stock',
        relatedProductId: productId,
        alertId,
        isDemo: true,
        isRead: false,
        createdAt: serverTimestamp(),
      },
    });
  }

  return { alertOps, notifOps };
}

async function collectAllDemoDeleteRefs(): Promise<Map<string, DocumentReference>> {
  const deleteRefs = new Map<string, DocumentReference>();
  const demoCollections = [
    'products',
    'shops',
    'categories',
    'categoryRequests',
    'merchants',
    'merchantSubscriptions',
    'deliveryPartners',
    'coupons',
    'orders',
    'deliveryAssignments',
    'financialLedger',
    'refillAlerts',
    'notifications',
  ];

  const demoOrderIds: string[] = [];
  for (const colName of demoCollections) {
    try {
      const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true)));
      for (const docSnap of snap.docs) {
        deleteRefs.set(`${colName}/${docSnap.id}`, docSnap.ref);
        if (colName === 'orders') {
          demoOrderIds.push(docSnap.id);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `demo_seed/cleanup_list_${colName}`);
    }
  }

  for (const ordId of demoOrderIds) {
    deleteRefs.set(`orderSecrets/${ordId}`, doc(db, 'orderSecrets', ordId));
  }

  return deleteRefs;
}

export async function seedDemoEcosystem(): Promise<{ counts: Record<string, number> }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Super Admin sign-in required to seed Pune demo data.');

  try {
    // 0. Remove pre-existing demo docs (never touches live records or settings/platform)
    const deleteRefs = await collectAllDemoDeleteRefs();

    const deterministicIds: Record<string, Set<string>> = {
      categories: new Set(DEMO_CATEGORIES.map((c) => c.categoryId)),
      categoryRequests: new Set(['creq_demo_puja_balaji']),
      shops: new Set([...PUNE_DEMO_SHOPS.map((s) => s.shopId), ...LEGACY_DEMO_IDS.shops]),
      merchants: new Set([...PUNE_DEMO_MERCHANTS.map((m) => m.merchantId), ...LEGACY_DEMO_IDS.merchants]),
      merchantSubscriptions: new Set(PUNE_DEMO_MERCHANTS.map((m) => `sub_demo_${m.merchantId}`)),
      deliveryPartners: new Set([...PUNE_DEMO_PARTNERS.map((p) => p.partnerId), ...LEGACY_DEMO_IDS.partners]),
      coupons: new Set(DEMO_COUPONS.map((c) => c.couponId)),
      serviceAreas: new Set([...DEMO_AREAS.map((a) => a.areaId), ...LEGACY_DEMO_IDS.areas]),
    };

    for (const [colName, idSet] of Object.entries(deterministicIds)) {
      try {
        const snap = await getDocs(collection(db, colName));
        for (const docSnap of snap.docs) {
          if (idSet.has(docSnap.id)) {
            deleteRefs.set(`${colName}/${docSnap.id}`, docSnap.ref);
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `demo_seed/cleanup_scan_${colName}`);
      }
    }

    try {
      const legacyAndCurrentShopIds = [...PUNE_DEMO_SHOPS.map((s) => s.shopId), ...LEGACY_DEMO_IDS.shops];
      for (let i = 0; i < legacyAndCurrentShopIds.length; i += 10) {
        const chunk = legacyAndCurrentShopIds.slice(i, i + 10);
        const snap = await getDocs(query(collection(db, 'products'), where('shopId', 'in', chunk)));
        for (const docSnap of snap.docs) {
          deleteRefs.set(`products/${docSnap.id}`, docSnap.ref);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'demo_seed/cleanup_scan_products');
    }

    const cleanupOps: BatchOp[] = Array.from(deleteRefs.values()).map((ref) => ({ type: 'delete', ref }));
    if (cleanupOps.length > 0) {
      await commitChunkedOps(cleanupOps, 'demo_seed/cleanup_delete');
    }

    // 1. Platform Settings (preserve existing upiConfig if already configured by Admin)
    const existingPlatformSnap = await getDoc(doc(db, 'settings', 'platform'));
    const existingPlatform = existingPlatformSnap.exists() ? existingPlatformSnap.data() : null;
    await commitChunkedOps(
      [
        {
          type: 'set',
          ref: doc(db, 'settings', 'platform'),
          merge: true,
          data: {
            settingId: 'platform',
            deliveryFee: existingPlatform?.deliveryFee ?? 25,
            freeDeliveryThreshold: existingPlatform?.freeDeliveryThreshold ?? 199,
            platformFee: existingPlatform?.platformFee ?? 3,
            taxRatePercent: existingPlatform?.taxRatePercent ?? 0,
            commissionPercent: existingPlatform?.commissionPercent ?? 12,
            partnerBaseEarning: existingPlatform?.partnerBaseEarning ?? 40,
            minOrderValue: existingPlatform?.minOrderValue ?? 49,
            monthlySubscriptionPrice: existingPlatform?.monthlySubscriptionPrice ?? 500,
            trialDurationDays: existingPlatform?.trialDurationDays ?? 7,
            onlinePaymentsEnabled: existingPlatform?.onlinePaymentsEnabled ?? false,
            autoSettlementsEnabled: existingPlatform?.autoSettlementsEnabled ?? false,
            announcementBanner:
              existingPlatform?.announcementBanner ??
              '10-minute delivery across Pashan, Sus Gaon, Sutarwadi & Baner-Pashan Link Road · Code SAVE20',
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
          },
        },
      ],
      'demo_seed/settings'
    );

    // 2. Service Areas (Pune)
    await commitChunkedOps(
      DEMO_AREAS.map((area) => ({
        type: 'set' as const,
        ref: doc(db, 'serviceAreas', area.areaId),
        data: {
          ...area,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      })),
      'demo_seed/serviceAreas'
    );

    // 3. Categories (14: 12 all_merchants + 2 Stationery scoped strictly to Mamta Stationary)
    await commitChunkedOps(
      DEMO_CATEGORIES.map((cat) => ({
        type: 'set' as const,
        ref: doc(db, 'categories', cat.categoryId),
        data: {
          categoryId: cat.categoryId,
          name: cat.name,
          slug: cat.slug,
          description: cat.description,
          iconName: cat.iconName,
          visibility: cat.visibility,
          allowedMerchantIds: cat.allowedMerchantIds,
          ...(cat.parentCategoryId ? { parentCategoryId: cat.parentCategoryId } : {}),
          ...(cat.requestedByMerchantId ? { requestedByMerchantId: cat.requestedByMerchantId } : {}),
          sortOrder: cat.sortOrder,
          isActive: true,
          isDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      })),
      'demo_seed/categories'
    );

    // 4. 5 Demo Merchants (with 7-day trial) & 5 Fictional Pune Demo Riders
    const nowMs = Date.now();
    const trialStartTs = Timestamp.fromMillis(nowMs);
    const trialEndTs = Timestamp.fromMillis(nowMs + 7 * 24 * 60 * 60 * 1000);

    const merchantOps: BatchOp[] = PUNE_DEMO_MERCHANTS.map((m) => ({
      type: 'set',
      ref: doc(db, 'merchants', m.merchantId),
      data: {
        merchantId: m.merchantId,
        ownerId: user.uid,
        businessName: m.businessName,
        ownerName: m.ownerName,
        email: m.email,
        phone: m.phone,
        gstNumber: m.gstNumber,
        approvalStatus: 'approved',
        approvedAt: serverTimestamp(),
        trialStartAt: trialStartTs,
        trialEndAt: trialEndTs,
        subscriptionStatus: 'trial',
        currentPlan: 'monthly_500',
        latestSubscriptionId: `sub_demo_${m.merchantId}`,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    }));

    const subscriptionOps: BatchOp[] = PUNE_DEMO_MERCHANTS.map((m) => ({
      type: 'set',
      ref: doc(db, 'merchantSubscriptions', `sub_demo_${m.merchantId}`),
      data: {
        subscriptionId: `sub_demo_${m.merchantId}`,
        merchantId: m.merchantId,
        merchantOwnerId: user.uid,
        merchantName: m.businessName,
        planCode: 'trial_7_days',
        planPriceInr: 0,
        status: 'trial',
        trialStartAt: trialStartTs,
        trialEndAt: trialEndTs,
        verifiedByAdmin: true,
        notes: 'Complimentary 7-day demo merchant trial.',
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    }));

    const partnerOps: BatchOp[] = PUNE_DEMO_PARTNERS.map((p) => ({
      type: 'set',
      ref: doc(db, 'deliveryPartners', p.partnerId),
      data: {
        ...p,
        ownerId: user.uid,
        approvalStatus: 'approved',
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    }));

    await commitChunkedOps([...merchantOps, ...subscriptionOps, ...partnerOps], 'demo_seed/merchants_partners');

    // 4b. Seed 1 pending demo Category Request so Admin Category Requests tab has an actionable demo item
    await commitChunkedOps(
      [
        {
          type: 'set',
          ref: doc(db, 'categoryRequests', 'creq_demo_puja_balaji'),
          data: {
            requestId: 'creq_demo_puja_balaji',
            merchantId: 'mrc_demo_balaji',
            merchantOwnerId: user.uid,
            merchantName: 'Balaji Store & Pantry (Demo)',
            shopId: 'shop_demo_balaji',
            requestedName: 'Puja & Festive Needs',
            description: 'Agarbatti, camphor, cotton wicks, diyas, and daily puja samagri for Sutarwadi households.',
            iconName: 'Sparkles',
            status: 'pending',
            visibility: 'selected_merchants',
            allowedMerchantIds: ['mrc_demo_balaji'],
            isDemo: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        },
      ],
      'demo_seed/categoryRequests'
    );

    // 5. 5 Fictional Pune Demo Shops (strictly Pune, active 7-day trial, verified_locality)
    await commitChunkedOps(
      PUNE_DEMO_SHOPS.map((shop) => ({
        type: 'set' as const,
        ref: doc(db, 'shops', shop.shopId),
        data: {
          ...shop,
          ownerId: user.uid,
          approvalStatus: 'approved',
          trialEndAt: trialEndTs,
          subscriptionStatus: 'trial',
          isDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      })),
      'demo_seed/shops'
    );

    // 6. Demo Coupons
    await commitChunkedOps(
      DEMO_COUPONS.map((c) => ({
        type: 'set' as const,
        ref: doc(db, 'coupons', c.couponId),
        data: {
          ...c,
          isDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      })),
      'demo_seed/coupons'
    );

    // 7. 74 Unique Pune Store SKUs (14–15 per shop, zero repeats, item-specific SVG + packSize/unitType)
    const shopById = new Map(PUNE_DEMO_SHOPS.map((s) => [s.shopId, s]));
    const productEntries = PRODUCT_SEEDS.map((seed, i) => {
      const shop = shopById.get(seed.shopId) || PUNE_DEMO_SHOPS[0];
      const productId = `prd_demo_${String(i + 1).padStart(2, '0')}`;
      const imageUrl = getProductImageSlugPath(seed.name);
      return { seed, productId, imageUrl, shop };
    });

    const productOps: BatchOp[] = productEntries.map(({ seed, productId, imageUrl, shop }) => {
      const discountPercent = seed.mrp > seed.price ? Math.round(((seed.mrp - seed.price) / seed.mrp) * 100) : 0;
      const packFields = buildSeededPackMetadata(seed.unit);

      return {
        type: 'set',
        ref: doc(db, 'products', productId),
        data: {
          productId,
          shopId: shop.shopId,
          merchantId: shop.merchantId,
          ownerId: user.uid,
          categoryId: seed.cat,
          categoryName: seed.catName,
          name: seed.name,
          description: seed.details,
          imageUrl,
          imageSourceType: 'preset',
          sellingPrice: seed.price,
          mrp: seed.mrp,
          discountPercent,
          ...packFields,
          stockQuantity: seed.stockQty,
          isAvailable: seed.stockQty > 0,
          dietaryType: seed.diet,
          searchKeywords: Array.from(
            new Set([
              seed.name.toLowerCase(),
              seed.catName.toLowerCase(),
              seed.unit.toLowerCase(),
              shop.name.toLowerCase(),
              shop.area.toLowerCase(),
              ...seed.keywords.map((k) => k.toLowerCase()),
            ])
          ),
          isPopular: Boolean(seed.popular),
          isBestSeller: Boolean(seed.best),
          isDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      };
    });

    await commitChunkedOps(productOps, 'demo_seed/products');

    const { alertOps, notifOps } = buildDemoAlertsAndNotifsForProducts({
      ownerUid: user.uid,
      recipientEmail: user.email || DEFAULT_SUPER_ADMIN_EMAIL,
      items: productEntries,
    });

    if (alertOps.length > 0) {
      await commitChunkedOps(alertOps, 'demo_seed/refillAlerts');
    }
    if (notifOps.length > 0) {
      await commitChunkedOps(notifOps, 'demo_seed/notifications');
    }

    await logAdminAudit({
      action: 'SEED_DEMO_DATA',
      targetCollection: 'ecosystem',
      targetId: 'demo_seed_pune_v4',
      details: `Seeded ${PUNE_DEMO_SHOPS.length} Pune demo stores, ${PUNE_DEMO_PARTNERS.length} fictional Pune riders, ${DEMO_CATEGORIES.length} categories (with Mamta Stationary scoped stationery), ${productOps.length} unique SKUs, and ${alertOps.length} low-stock (<10) alerts.`,
    });

    return {
      counts: {
        shops: PUNE_DEMO_SHOPS.length,
        categories: DEMO_CATEGORIES.length,
        products: productOps.length,
        merchants: PUNE_DEMO_MERCHANTS.length,
        deliveryPartners: PUNE_DEMO_PARTNERS.length,
        coupons: DEMO_COUPONS.length,
        refillAlerts: alertOps.length,
      },
    };
  } catch (error) {
    rethrowOrHandleFirestoreError(error, OperationType.WRITE, 'demo_seed');
  }
}

export async function resetDemoInventory(): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Super Admin sign-in required.');

  try {
    const prodSnap = await getDocs(query(collection(db, 'products'), where('isDemo', '==', true)));
    const seedByName = new Map(PRODUCT_SEEDS.map((s) => [s.name, s]));
    const shopById = new Map(PUNE_DEMO_SHOPS.map((s) => [s.shopId, s]));

    const updateOps: BatchOp[] = [];
    const lowStockEntries: Array<{ seed: ProductSeed; productId: string; imageUrl: string; shop: PuneDemoShopSeed }> = [];

    for (const docSnap of prodSnap.docs) {
      const data = docSnap.data() as { name?: string; shopId?: string };
      const seed = data.name ? seedByName.get(data.name) : undefined;
      if (!seed) continue;

      updateOps.push({
        type: 'update',
        ref: docSnap.ref,
        data: {
          stockQuantity: seed.stockQty,
          isAvailable: seed.stockQty > 0,
          updatedAt: serverTimestamp(),
        },
      });

      if (seed.stockQty < LOW_STOCK_THRESHOLD) {
        lowStockEntries.push({
          seed,
          productId: docSnap.id,
          imageUrl: getProductImageSlugPath(seed.name),
          shop: shopById.get(seed.shopId) || PUNE_DEMO_SHOPS[0],
        });
      }
    }

    if (updateOps.length > 0) {
      await commitChunkedOps(updateOps, 'demo_seed/reset_inventory');
    }

    // Clear old demo alerts/notifs and restore initial demo low-stock alerts
    const deleteOps: BatchOp[] = [];
    for (const colName of ['refillAlerts', 'notifications']) {
      const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true)));
      for (const d of snap.docs) {
        deleteOps.push({ type: 'delete', ref: d.ref });
      }
    }
    if (deleteOps.length > 0) {
      await commitChunkedOps(deleteOps, 'demo_seed/reset_inventory_alerts_clean');
    }

    const { alertOps, notifOps } = buildDemoAlertsAndNotifsForProducts({
      ownerUid: user.uid,
      recipientEmail: user.email || DEFAULT_SUPER_ADMIN_EMAIL,
      items: lowStockEntries,
    });
    if (alertOps.length > 0) {
      await commitChunkedOps(alertOps, 'demo_seed/reset_inventory_alerts');
    }
    if (notifOps.length > 0) {
      await commitChunkedOps(notifOps, 'demo_seed/reset_inventory_notifs');
    }

    await logAdminAudit({
      action: 'RESET_DEMO_INVENTORY',
      targetCollection: 'products',
      targetId: 'demo_inventory',
      details: `Reset stock levels for ${updateOps.length} demo SKUs to initial quantities.`,
    });

    return updateOps.length;
  } catch (error) {
    rethrowOrHandleFirestoreError(error, OperationType.UPDATE, 'demo_seed/reset_inventory');
  }
}

export async function resetDemoOrders(): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Super Admin sign-in required.');

  try {
    const deleteRefs = new Map<string, DocumentReference>();
    const demoOrderIds: string[] = [];

    for (const colName of ['orders', 'deliveryAssignments', 'financialLedger']) {
      const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true)));
      for (const docSnap of snap.docs) {
        deleteRefs.set(`${colName}/${docSnap.id}`, docSnap.ref);
        if (colName === 'orders') {
          demoOrderIds.push(docSnap.id);
        }
      }
    }

    for (const ordId of demoOrderIds) {
      deleteRefs.set(`orderSecrets/${ordId}`, doc(db, 'orderSecrets', ordId));
    }

    const ops: BatchOp[] = Array.from(deleteRefs.values()).map((ref) => ({ type: 'delete', ref }));
    if (ops.length > 0) {
      await commitChunkedOps(ops, 'demo_seed/reset_orders');
    }

    await logAdminAudit({
      action: 'RESET_DEMO_ORDERS',
      targetCollection: 'orders',
      targetId: 'demo_orders',
      details: `Cleared ${ops.length} demo order, assignment, secret, and ledger records.`,
    });

    return ops.length;
  } catch (error) {
    rethrowOrHandleFirestoreError(error, OperationType.DELETE, 'demo_seed/reset_orders');
  }
}

export async function clearDemoEcosystem(): Promise<number> {
  try {
    const deleteRefs = await collectAllDemoDeleteRefs();

    // Also remove demo service areas explicitly
    for (const area of DEMO_AREAS) {
      const snap = await getDoc(doc(db, 'serviceAreas', area.areaId));
      if (snap.exists()) {
        deleteRefs.set(`serviceAreas/${area.areaId}`, snap.ref);
      }
    }

    const ops: BatchOp[] = Array.from(deleteRefs.values()).map((ref) => ({ type: 'delete', ref }));
    if (ops.length > 0) {
      await commitChunkedOps(ops, 'demo_seed/clear_delete');
    }

    await logAdminAudit({
      action: 'CLEAR_DEMO_DATA',
      targetCollection: 'ecosystem',
      targetId: 'demo_seed_pune_v4',
      details: `Cleared ${ops.length} demo records (isDemo: true) without modifying live business documents.`,
    });
    return ops.length;
  } catch (error) {
    rethrowOrHandleFirestoreError(error, OperationType.DELETE, 'demo_seed/clear');
  }
}
