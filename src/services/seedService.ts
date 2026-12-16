import { collection, doc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { logAdminAudit } from '../lib/firestore';

const DEMO_CATEGORIES = [
  { categoryId: 'cat_produce', name: 'Fruits & Veg', slug: 'fruits-veg', description: 'Farm-fresh greens, tomatoes, avocados, and seasonal fruits', iconName: 'Apple', sortOrder: 1 },
  { categoryId: 'cat_dairy', name: 'Dairy & Eggs', slug: 'dairy-eggs', description: 'Fresh milk, artisanal butter, curd, paneer, and farm eggs', iconName: 'Milk', sortOrder: 2 },
  { categoryId: 'cat_bakery', name: 'Bakery & Bread', slug: 'bakery-bread', description: 'Sourdough loaves, croissants, pav, and morning bakes', iconName: 'Croissant', sortOrder: 3 },
  { categoryId: 'cat_snacks', name: 'Snacks & Chips', slug: 'snacks-chips', description: 'Kettle chips, roasted nuts, namkeen, and evening munchies', iconName: 'Cookie', sortOrder: 4 },
  { categoryId: 'cat_drinks', name: 'Cold Drinks', slug: 'cold-drinks', description: 'Sparkling sodas, cold-pressed juices, and coconut water', iconName: 'CupSoda', sortOrder: 5 },
  { categoryId: 'cat_instant', name: 'Instant Food', slug: 'instant-food', description: '2-minute masala noodles, pasta cups, and ready meals', iconName: 'Soup', sortOrder: 6 },
  { categoryId: 'cat_staples', name: 'Atta & Staples', slug: 'atta-staples', description: 'Stone-ground atta, basmati rice, dals, and cooking oils', iconName: 'Wheat', sortOrder: 7 },
  { categoryId: 'cat_beverages', name: 'Tea & Coffee', slug: 'tea-coffee', description: 'Filter coffee, Assam tea, matcha, and cocoa', iconName: 'Coffee', sortOrder: 8 },
  { categoryId: 'cat_personal', name: 'Personal Care', slug: 'personal-care', description: 'Daily hygiene, skincare, and grooming essentials', iconName: 'Sparkles', sortOrder: 9 },
  { categoryId: 'cat_home', name: 'Home Needs', slug: 'home-needs', description: 'Cleaning sprays, tissues, dishwash, and kitchen foil', iconName: 'Home', sortOrder: 10 },
];

const DEMO_SHOPS = [
  {
    shopId: 'shop_zingo_greenpark',
    merchantId: 'mrc_demo_ramesh',
    name: 'ZINGO Fresh Mart · Indiranagar',
    description: '24/7 hyperlocal dark store delivering farm produce, dairy, and pantry staples in under 10 minutes.',
    address: '100 Feet Road, HAL 2nd Stage, Indiranagar',
    area: 'Indiranagar',
    lat: 12.9784,
    lng: 77.6408,
    deliveryRadiusKm: 6,
    isOpen: true,
    openTime: '06:00',
    closeTime: '23:59',
    prepTimeMins: 4,
    rating: 4.8,
    reviewCount: 214,
    imageUrl: '/src/assets/images/zingo_dark_store_1797390403501.jpg',
  },
  {
    shopId: 'shop_zingo_koramangala',
    merchantId: 'mrc_demo_ramesh',
    name: 'Koramangala Daily Needs',
    description: 'Neighborhood kirana & express dark store for snacks, cold beverages, and late-night cravings.',
    address: '80 Feet Road, 4th Block, Koramangala',
    area: 'Koramangala',
    lat: 12.9352,
    lng: 77.6245,
    deliveryRadiusKm: 6,
    isOpen: true,
    openTime: '07:00',
    closeTime: '23:30',
    prepTimeMins: 5,
    rating: 4.7,
    reviewCount: 168,
    imageUrl: '/src/assets/images/zingo_branded_hero_1797391935013.jpg',
  },
  {
    shopId: 'shop_zingo_hsr',
    merchantId: 'mrc_demo_ananya',
    name: 'HSR Organic Pantry',
    description: 'Curated organic produce, artisan bakery, and farm-direct dairy products.',
    address: '27th Main Road, Sector 1, HSR Layout',
    area: 'HSR Layout',
    lat: 12.9121,
    lng: 77.6446,
    deliveryRadiusKm: 5,
    isOpen: true,
    openTime: '06:30',
    closeTime: '22:30',
    prepTimeMins: 5,
    rating: 4.9,
    reviewCount: 142,
    imageUrl: '/src/assets/images/zingo_fresh_produce_1797390403624.jpg',
  },
  {
    shopId: 'shop_zingo_mgroad',
    merchantId: 'mrc_demo_ananya',
    name: 'City Center Express · MG Road',
    description: 'Central Bengaluru express store stocked with beverages, bakery, and workday essentials.',
    address: 'Church Street Cross, MG Road',
    area: 'MG Road',
    lat: 12.9756,
    lng: 77.6066,
    deliveryRadiusKm: 6,
    isOpen: true,
    openTime: '07:00',
    closeTime: '23:00',
    prepTimeMins: 4,
    rating: 4.6,
    reviewCount: 95,
    imageUrl: '/src/assets/images/zingo_dairy_bakery_1797390404561.jpg',
  },
];

const PRODUCT_SEEDS: Array<{
  name: string;
  cat: string;
  catName: string;
  price: number;
  mrp: number;
  unit: string;
  diet: 'veg' | 'non_veg' | 'na';
  img: string;
  popular?: boolean;
  best?: boolean;
}> = [
  { name: 'Heirloom Vine Tomatoes', cat: 'cat_produce', catName: 'Fruits & Veg', price: 42, mrp: 55, unit: '500 g', diet: 'veg', img: '/src/assets/images/zingo_fresh_produce_1797390403624.jpg', popular: true, best: true },
  { name: 'Hass Avocados (Ripe)', cat: 'cat_produce', catName: 'Fruits & Veg', price: 149, mrp: 190, unit: '2 pcs', diet: 'veg', img: '/src/assets/images/zingo_fresh_produce_1797390403624.jpg', popular: true },
  { name: 'Baby Spinach Leaves', cat: 'cat_produce', catName: 'Fruits & Veg', price: 35, mrp: 45, unit: '200 g', diet: 'veg', img: '/src/assets/images/zingo_fresh_produce_1797390403624.jpg' },
  { name: 'Alphonso Golden Mangoes', cat: 'cat_produce', catName: 'Fruits & Veg', price: 185, mrp: 220, unit: '1 kg', diet: 'veg', img: '/src/assets/images/zingo_fresh_produce_1797390403624.jpg', best: true },
  { name: 'Farm Fresh Glass Milk', cat: 'cat_dairy', catName: 'Dairy & Eggs', price: 68, mrp: 75, unit: '1 L', diet: 'veg', img: '/src/assets/images/zingo_dairy_bakery_1797390404561.jpg', popular: true, best: true },
  { name: 'Artisanal Salted Butter', cat: 'cat_dairy', catName: 'Dairy & Eggs', price: 115, mrp: 130, unit: '200 g', diet: 'veg', img: '/src/assets/images/zingo_dairy_bakery_1797390404561.jpg', popular: true },
  { name: 'Free-Range Brown Eggs', cat: 'cat_dairy', catName: 'Dairy & Eggs', price: 84, mrp: 96, unit: '6 pcs', diet: 'non_veg', img: '/src/assets/images/zingo_dairy_bakery_1797390404561.jpg', best: true },
  { name: 'Fresh Malai Paneer', cat: 'cat_dairy', catName: 'Dairy & Eggs', price: 92, mrp: 105, unit: '200 g', diet: 'veg', img: '/src/assets/images/zingo_dairy_bakery_1797390404561.jpg' },
  { name: 'Butter Croissants (Pack of 2)', cat: 'cat_bakery', catName: 'Bakery & Bread', price: 110, mrp: 130, unit: '2 pcs', diet: 'veg', img: '/src/assets/images/zingo_dairy_bakery_1797390404561.jpg', popular: true },
  { name: 'Country Sourdough Loaf', cat: 'cat_bakery', catName: 'Bakery & Bread', price: 145, mrp: 165, unit: '400 g', diet: 'veg', img: '/src/assets/images/zingo_branded_hero_1797391935013.jpg', best: true },
  { name: 'Whole Wheat Sandwich Bread', cat: 'cat_bakery', catName: 'Bakery & Bread', price: 48, mrp: 55, unit: '400 g', diet: 'veg', img: '/src/assets/images/zingo_branded_hero_1797391935013.jpg' },
  { name: 'Kettle Sea Salt Chips', cat: 'cat_snacks', catName: 'Snacks & Chips', price: 45, mrp: 50, unit: '90 g', diet: 'veg', img: '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg', popular: true, best: true },
  { name: '70% Citrus Dark Chocolate', cat: 'cat_snacks', catName: 'Snacks & Chips', price: 160, mrp: 195, unit: '80 g', diet: 'veg', img: '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg' },
  { name: 'Roasted Unsalted Almonds', cat: 'cat_snacks', catName: 'Snacks & Chips', price: 210, mrp: 260, unit: '200 g', diet: 'veg', img: '/src/assets/images/zingo_branded_hero_1797391935013.jpg', best: true },
  { name: 'Dried Alphonso Mango Strips', cat: 'cat_snacks', catName: 'Snacks & Chips', price: 129, mrp: 150, unit: '100 g', diet: 'veg', img: '/src/assets/images/zingo_branded_hero_1797391935013.jpg' },
  { name: 'Sparkling Yuzu & Lime Soda', cat: 'cat_drinks', catName: 'Cold Drinks', price: 65, mrp: 75, unit: '330 ml', diet: 'veg', img: '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg', popular: true, best: true },
  { name: 'Blood Orange Craft Soda', cat: 'cat_drinks', catName: 'Cold Drinks', price: 65, mrp: 75, unit: '330 ml', diet: 'veg', img: '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg' },
  { name: 'Tender Coconut Water', cat: 'cat_drinks', catName: 'Cold Drinks', price: 55, mrp: 65, unit: '300 ml', diet: 'veg', img: '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg', popular: true },
  { name: 'Spiced Masala Instant Noodles', cat: 'cat_instant', catName: 'Instant Food', price: 28, mrp: 32, unit: '140 g', diet: 'veg', img: '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg', popular: true, best: true },
  { name: 'Atta Veggie Noodles Cup', cat: 'cat_instant', catName: 'Instant Food', price: 35, mrp: 40, unit: '75 g', diet: 'veg', img: '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg' },
  { name: 'Chakki Fresh Whole Wheat Atta', cat: 'cat_staples', catName: 'Atta & Staples', price: 245, mrp: 290, unit: '5 kg', diet: 'veg', img: '/src/assets/images/zingo_dark_store_1797390403501.jpg', best: true },
  { name: 'Aged Basmati Rice', cat: 'cat_staples', catName: 'Atta & Staples', price: 165, mrp: 195, unit: '1 kg', diet: 'veg', img: '/src/assets/images/zingo_dark_store_1797390403501.jpg' },
  { name: 'Cold-Pressed Groundnut Oil', cat: 'cat_staples', catName: 'Atta & Staples', price: 295, mrp: 340, unit: '1 L', diet: 'veg', img: '/src/assets/images/zingo_dark_store_1797390403501.jpg' },
  { name: 'South Indian Filter Coffee', cat: 'cat_beverages', catName: 'Tea & Coffee', price: 155, mrp: 180, unit: '250 g', diet: 'veg', img: '/src/assets/images/zingo_branded_hero_1797391935013.jpg', popular: true },
  { name: 'Single-Estate Assam Leaf Tea', cat: 'cat_beverages', catName: 'Tea & Coffee', price: 140, mrp: 165, unit: '250 g', diet: 'veg', img: '/src/assets/images/zingo_branded_hero_1797391935013.jpg' },
  { name: 'Honey Almond Granola Crunch', cat: 'cat_bakery', catName: 'Bakery & Bread', price: 225, mrp: 265, unit: '350 g', diet: 'veg', img: '/src/assets/images/zingo_branded_hero_1797391935013.jpg', popular: true },
  { name: 'Botanical Aloe Handwash', cat: 'cat_personal', catName: 'Personal Care', price: 99, mrp: 120, unit: '250 ml', diet: 'na', img: '/src/assets/images/zingo_dark_store_1797390403501.jpg' },
  { name: 'Ultra-Soft Bamboo Tissues', cat: 'cat_home', catName: 'Home Needs', price: 75, mrp: 90, unit: '100 pulls', diet: 'na', img: '/src/assets/images/zingo_dark_store_1797390403501.jpg' },
  { name: 'Citrus Dishwash Gel', cat: 'cat_home', catName: 'Home Needs', price: 105, mrp: 125, unit: '500 ml', diet: 'na', img: '/src/assets/images/zingo_dark_store_1797390403501.jpg' },
  { name: 'Fresh Red Bell Peppers', cat: 'cat_produce', catName: 'Fruits & Veg', price: 64, mrp: 80, unit: '250 g', diet: 'veg', img: '/src/assets/images/zingo_fresh_produce_1797390403624.jpg' },
];

export async function seedDemoEcosystem(): Promise<{ counts: Record<string, number> }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin sign-in required to seed demo data.');

  try {
    const batch = writeBatch(db);

    // 1. Platform Settings
    batch.set(doc(db, 'settings', 'platform'), {
      settingId: 'platform',
      deliveryFee: 25,
      freeDeliveryThreshold: 199,
      platformFee: 3,
      taxRatePercent: 0,
      commissionPercent: 12,
      partnerBaseEarning: 40,
      minOrderValue: 49,
      announcementBanner: '10-minute delivery across active ZINGO zones · Use code SAVE20 on orders ₹99+',
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });

    // 2. Service Areas
    const areas = [
      { areaId: 'area_bengaluru_east', name: 'Indiranagar & Koramangala Zone', city: 'Bengaluru', centerLat: 12.956, centerLng: 77.632, radiusKm: 8, isActive: true },
      { areaId: 'area_bengaluru_central', name: 'MG Road & HSR Express Zone', city: 'Bengaluru', centerLat: 12.944, centerLng: 77.625, radiusKm: 10, isActive: true },
    ];
    for (const area of areas) {
      batch.set(doc(db, 'serviceAreas', area.areaId), {
        ...area,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 3. Categories (10)
    for (const cat of DEMO_CATEGORIES) {
      batch.set(doc(db, 'categories', cat.categoryId), {
        ...cat,
        isActive: true,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Demo Merchants (2) & Demo Delivery Partners (2)
    batch.set(doc(db, 'merchants', 'mrc_demo_ramesh'), {
      merchantId: 'mrc_demo_ramesh',
      ownerId: user.uid,
      businessName: 'Ramesh Fresh Enterprises (Demo)',
      ownerName: 'Ramesh Sharma',
      email: 'demo-merchant-1@zingo.local',
      phone: '+91 98000 11223',
      gstNumber: '29DEMO0001A1Z5',
      approvalStatus: 'approved',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'merchants', 'mrc_demo_ananya'), {
      merchantId: 'mrc_demo_ananya',
      ownerId: user.uid,
      businessName: 'Ananya Organic Foods (Demo)',
      ownerName: 'Ananya Rao',
      email: 'demo-merchant-2@zingo.local',
      phone: '+91 98000 44556',
      gstNumber: '29DEMO0002B1Z8',
      approvalStatus: 'approved',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'deliveryPartners', 'dp_demo_sonu'), {
      partnerId: 'dp_demo_sonu',
      ownerId: user.uid,
      fullName: 'Sonu Verma (Demo)',
      email: 'demo-rider-1@zingo.local',
      phone: '+91 98000 77889',
      vehicleType: 'scooter',
      vehicleNumber: 'KA-01-ZNG-4827',
      licenseNumber: 'KA0120230004827',
      approvalStatus: 'approved',
      isOnline: true,
      currentLat: 12.976,
      currentLng: 77.638,
      completedDeliveries: 15,
      totalEarnings: 640,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'deliveryPartners', 'dp_demo_vikram'), {
      partnerId: 'dp_demo_vikram',
      ownerId: user.uid,
      fullName: 'Vikram Nair (Demo)',
      email: 'demo-rider-2@zingo.local',
      phone: '+91 98000 99001',
      vehicleType: 'motorcycle',
      vehicleNumber: 'KA-03-ZNG-7781',
      licenseNumber: 'KA0320220007781',
      approvalStatus: 'approved',
      isOnline: false,
      currentLat: 12.934,
      currentLng: 77.621,
      completedDeliveries: 12,
      totalEarnings: 480,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 5. Demo Shops (4)
    for (const shop of DEMO_SHOPS) {
      batch.set(doc(db, 'shops', shop.shopId), {
        ...shop,
        ownerId: user.uid,
        approvalStatus: 'approved',
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 6. Demo Coupons (3)
    const coupons = [
      { couponId: 'cpn_save20', code: 'SAVE20', description: 'Flat ₹20 off on orders ₹99+', discountType: 'flat', discountValue: 20, minOrderAmount: 99, maxDiscount: 20, isActive: true },
      { couponId: 'cpn_zingo15', code: 'ZINGO15', description: '15% off up to ₹60 on ₹149+', discountType: 'percent', discountValue: 15, minOrderAmount: 149, maxDiscount: 60, isActive: true },
      { couponId: 'cpn_first50', code: 'FIRST50', description: 'Flat ₹50 off on orders ₹249+', discountType: 'flat', discountValue: 50, minOrderAmount: 249, maxDiscount: 50, isActive: true },
    ];
    for (const c of coupons) {
      batch.set(doc(db, 'coupons', c.couponId), {
        ...c,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 7. Demo Products (40 across 4 shops: 30 primary + 10 extra distributed across shops 2-4)
    let productCount = 0;
    for (let i = 0; i < 40; i++) {
      const template = PRODUCT_SEEDS[i % PRODUCT_SEEDS.length];
      const shop = DEMO_SHOPS[i % DEMO_SHOPS.length];
      const productId = `prd_demo_${String(i + 1).padStart(2, '0')}`;
      const discountPercent = Math.round(((template.mrp - template.price) / template.mrp) * 100);
      batch.set(doc(db, 'products', productId), {
        productId,
        shopId: shop.shopId,
        merchantId: shop.merchantId,
        ownerId: user.uid,
        categoryId: template.cat,
        categoryName: template.catName,
        name: i >= PRODUCT_SEEDS.length ? `${template.name} (Value Pack)` : template.name,
        description: `Freshly stocked at ${shop.name}. Delivered in ${shop.prepTimeMins + 5} minutes with ZINGO cold-chain care.`,
        imageUrl: template.img,
        sellingPrice: i >= PRODUCT_SEEDS.length ? template.price + 10 : template.price,
        mrp: i >= PRODUCT_SEEDS.length ? template.mrp + 15 : template.mrp,
        discountPercent,
        unit: template.unit,
        stockQuantity: 24 + (i % 15),
        isAvailable: true,
        dietaryType: template.diet,
        searchKeywords: [
          template.name.toLowerCase(),
          template.catName.toLowerCase(),
          shop.area.toLowerCase(),
        ],
        isPopular: Boolean(template.popular),
        isBestSeller: Boolean(template.best),
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      productCount++;
    }

    await batch.commit();

    await logAdminAudit({
      action: 'SEED_DEMO_DATA',
      targetCollection: 'ecosystem',
      targetId: 'demo_seed_v1',
      details: `Seeded 4 demo shops, 10 categories, ${productCount} products, 2 merchants, 2 delivery partners, 3 coupons, and 2 service areas.`,
    });

    return {
      counts: {
        shops: DEMO_SHOPS.length,
        categories: DEMO_CATEGORIES.length,
        products: productCount,
        merchants: 2,
        deliveryPartners: 2,
        coupons: coupons.length,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'demo_seed');
  }
}

export async function clearDemoEcosystem(): Promise<number> {
  const collectionsToClean = [
    'products',
    'shops',
    'categories',
    'merchants',
    'deliveryPartners',
    'coupons',
  ];
  let deleted = 0;

  try {
    const batch = writeBatch(db);
    for (const colName of collectionsToClean) {
      const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true)));
      for (const docSnap of snap.docs) {
        batch.delete(docSnap.ref);
        deleted++;
      }
    }
    await batch.commit();

    await logAdminAudit({
      action: 'CLEAR_DEMO_DATA',
      targetCollection: 'ecosystem',
      targetId: 'demo_seed_v1',
      details: `Cleared ${deleted} demo records without modifying live business documents.`,
    });
    return deleted;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'demo_seed');
  }
}
