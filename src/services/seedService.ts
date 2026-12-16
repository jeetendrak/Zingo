import { collection, doc, getDocs, query, serverTimestamp, where, writeBatch, type DocumentReference } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildRefillEmailPayload, DEFAULT_SUPER_ADMIN_EMAIL, LOW_STOCK_THRESHOLD } from '../lib/alerts';
import { logAdminAudit } from '../lib/firestore';
import type { DietaryType } from '../types';

const DEMO_CATEGORIES = [
  { categoryId: 'cat_produce', name: 'Fruits & Veg', slug: 'fruits-veg', description: 'Farm-fresh greens, tomatoes, onions, herbs, and seasonal fruits', iconName: 'Apple', sortOrder: 1 },
  { categoryId: 'cat_dairy', name: 'Dairy & Eggs', slug: 'dairy-eggs', description: 'Fresh milk, curd, paneer, butter, ghee, cheese, and farm eggs', iconName: 'Milk', sortOrder: 2 },
  { categoryId: 'cat_bakery', name: 'Bakery & Bread', slug: 'bakery-bread', description: 'Whole wheat bread, pav, sourdough loaves, croissants, and granola', iconName: 'Croissant', sortOrder: 3 },
  { categoryId: 'cat_staples', name: 'Atta, Rice & Dal', slug: 'atta-rice-dal', description: 'Chakki atta, basmati rice, pulses, poha, besan, salt, and sugar', iconName: 'Wheat', sortOrder: 4 },
  { categoryId: 'cat_spices', name: 'Oil, Masala & Sauces', slug: 'oil-masala-sauces', description: 'Cold-pressed cooking oils, pure spices, ketchup, and raw honey', iconName: 'Flame', sortOrder: 5 },
  { categoryId: 'cat_snacks', name: 'Snacks & Biscuits', slug: 'snacks-biscuits', description: 'Kettle chips, bhujia, digestive biscuits, dry fruits, and chocolate', iconName: 'Cookie', sortOrder: 6 },
  { categoryId: 'cat_drinks', name: 'Cold Drinks & Juices', slug: 'cold-drinks-juices', description: 'Tender coconut water, fruit juices, chaas, and sparkling sodas', iconName: 'CupSoda', sortOrder: 7 },
  { categoryId: 'cat_beverages', name: 'Tea & Coffee', slug: 'tea-coffee', description: 'South Indian filter coffee, instant gold, Assam tea, and green tea', iconName: 'Coffee', sortOrder: 8 },
  { categoryId: 'cat_instant', name: 'Instant & Breakfast', slug: 'instant-breakfast', description: '2-minute noodles, rolled oats, cornflakes, peanut butter, and jam', iconName: 'Soup', sortOrder: 9 },
  { categoryId: 'cat_cosmetics', name: 'Beauty & Cosmetics', slug: 'beauty-cosmetics', description: 'Face wash, SPF 50 sunscreen, glow serum, lip balm, rose toner, and kajal', iconName: 'Sparkles', sortOrder: 10 },
  { categoryId: 'cat_personal', name: 'Personal & Bath Care', slug: 'personal-bath-care', description: 'Body lotion, herbal shampoo, bathing soaps, toothpaste, and deodorants', iconName: 'Heart', sortOrder: 11 },
  { categoryId: 'cat_home', name: 'Home & Cleaning', slug: 'home-cleaning', description: 'Dishwash gel, laundry detergent, floor cleaner, tissues, and foil', iconName: 'Home', sortOrder: 12 },
];

const DEMO_SHOPS = [
  {
    shopId: 'shop_zingo_pashan',
    merchantId: 'mrc_demo_ramesh',
    name: 'ZINGO Fresh Mart · Pashan',
    description: '24/7 hyperlocal dark store in Pashan delivering farm produce, dairy, cosmetics, and staples in under 10 minutes.',
    address: 'Pashan-Sus Road, Near Balaji Chowk, Pashan, Pune 411021',
    area: 'Pashan',
    lat: 18.5362,
    lng: 73.7927,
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
    shopId: 'shop_zingo_susgaon',
    merchantId: 'mrc_demo_ramesh',
    name: 'Sus Gaon Daily Needs',
    description: 'Neighborhood kirana & express dark store serving Sus Gaon and Sus Khind with fresh dairy, snacks, and cold drinks.',
    address: 'Sus Gaon Main Road, Near Vidya Valley, Sus Gaon, Pune 411021',
    area: 'Sus Gaon',
    lat: 18.5468,
    lng: 73.7604,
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
    shopId: 'shop_zingo_sutarwadi',
    merchantId: 'mrc_demo_ananya',
    name: 'Sutarwadi Organic Pantry',
    description: 'Curated organic produce, artisan bakery, cold-pressed oils, and clean beauty essentials for Sutarwadi & Pashan.',
    address: 'Sutarwadi Chowk, Pashan-Sus Road, Sutarwadi, Pune 411021',
    area: 'Sutarwadi',
    lat: 18.5458,
    lng: 73.7845,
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
    shopId: 'shop_zingo_baner_link',
    merchantId: 'mrc_demo_ananya',
    name: 'Baner Pashan Link Express',
    description: 'West Pune express store on Baner Pashan Link Road stocked with beverages, bakery, cosmetics, and daily groceries.',
    address: 'Baner Pashan Link Road, Near Rolling Hills, Pune 411021',
    area: 'Baner Pashan Link Road',
    lat: 18.5503,
    lng: 73.7942,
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

interface ProductSeed {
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
  img?: string;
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

const IMG_PRODUCE = '/src/assets/images/zingo_fresh_produce_1797390403624.jpg';
const IMG_DAIRY = '/src/assets/images/zingo_dairy_bakery_1797390404561.jpg';
const IMG_SNACKS = '/src/assets/images/zingo_snacks_drinks_1797390407019.jpg';
const IMG_STORE = '/src/assets/images/zingo_dark_store_1797390403501.jpg';
const IMG_HERO = '/src/assets/images/zingo_branded_hero_1797391935013.jpg';

export const PRODUCT_SEEDS: ProductSeed[] = [
  // 1. Fruits & Veg (14)
  {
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
    img: IMG_PRODUCE,
    popular: true,
    best: true,
  },
  {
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
    img: IMG_PRODUCE,
    popular: true,
    best: true,
  },
  {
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
    img: IMG_PRODUCE,
    popular: true,
  },
  {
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
    img: IMG_PRODUCE,
  },
  {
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
    img: IMG_PRODUCE,
  },
  {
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
    img: IMG_PRODUCE,
  },
  {
    name: 'Dry Garlic Bulbs (Lehsun)',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 68,
    mrp: 85,
    unit: '250 g',
    stockQty: 40,
    diet: 'veg',
    details: 'Plump, pungent white garlic pods cured for longer shelf life and strong everyday tempering.',
    keywords: ['garlic', 'lehsun', 'tadka'],
    img: IMG_PRODUCE,
  },
  {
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
    img: IMG_PRODUCE,
  },
  {
    name: 'English Green Cucumber',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 36,
    mrp: 46,
    unit: '500 g',
    stockQty: 44,
    diet: 'veg',
    details: 'Seedless, thin-skinned crisp cucumbers ideal for raita, sandwiches, and cooling detox bowls.',
    keywords: ['cucumber', 'kheera', 'kakdi'],
    img: IMG_PRODUCE,
  },
  {
    name: 'Coloured Bell Peppers (Red & Yellow)',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 78,
    mrp: 98,
    unit: '300 g',
    stockQty: 22,
    diet: 'veg',
    details: 'Sweet greenhouse-grown red and yellow capsicum peppers for pastas, stir-fries, and grilling.',
    keywords: ['capsicum', 'bell pepper', 'shimla mirch'],
    img: IMG_PRODUCE,
  },
  {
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
    img: IMG_PRODUCE,
    popular: true,
  },
  {
    name: 'Royal Gala Red Apples',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 145,
    mrp: 180,
    unit: '4 pcs',
    stockQty: 30,
    diet: 'veg',
    details: 'Crisp, juicy aromatic apples cold-stored from orchard to dark store for snacking and pies.',
    keywords: ['apple', 'seb', 'fruits'],
    img: IMG_PRODUCE,
    best: true,
  },
  {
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
    img: IMG_PRODUCE,
  },
  {
    name: 'Juicy Fresh Lemons (Nimbu)',
    cat: 'cat_produce',
    catName: 'Fruits & Veg',
    price: 30,
    mrp: 40,
    unit: '6 pcs',
    stockQty: 70,
    diet: 'veg',
    details: 'Thin-skinned, high-juice yellow lemons for nimbu pani, dal tempering, and marinades.',
    keywords: ['lemon', 'nimbu', 'lime', 'citrus'],
    img: IMG_PRODUCE,
  },

  // 2. Dairy & Eggs (10)
  {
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
    img: IMG_DAIRY,
    popular: true,
    best: true,
  },
  {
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
    img: IMG_DAIRY,
    popular: true,
  },
  {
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
    img: IMG_DAIRY,
    popular: true,
  },
  {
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
    img: IMG_DAIRY,
    best: true,
  },
  {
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
    img: IMG_DAIRY,
    popular: true,
  },
  {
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
    img: IMG_DAIRY,
  },
  {
    name: 'Cheddar Cheese Slices (10 Slices)',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 135,
    mrp: 155,
    unit: '200 g',
    stockQty: 36,
    diet: 'veg',
    details: 'Individually wrapped creamy cheese slices that melt smoothly in grilled sandwiches and burgers.',
    keywords: ['cheese', 'slices', 'cheddar'],
    img: IMG_DAIRY,
  },
  {
    name: 'Mozzarella Pizza Grated Cheese',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 128,
    mrp: 148,
    unit: '200 g',
    stockQty: 28,
    diet: 'veg',
    details: 'Pre-shredded stretchy mozzarella blend ready for homemade pizzas, garlic bread, and pasta bakes.',
    keywords: ['mozzarella', 'pizza cheese', 'shredded cheese'],
    img: IMG_DAIRY,
  },
  {
    name: 'Free-Range Brown Eggs',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 84,
    mrp: 96,
    unit: '6 pcs',
    stockQty: 48,
    diet: 'non_veg',
    details: 'Farm-fresh high-protein brown eggs UV-sanitized and packed in cushioned pulp trays.',
    keywords: ['eggs', 'brown eggs', 'anda', 'protein'],
    img: IMG_DAIRY,
    best: true,
  },
  {
    name: 'Farm Fresh White Eggs',
    cat: 'cat_dairy',
    catName: 'Dairy & Eggs',
    price: 108,
    mrp: 125,
    unit: '12 pcs',
    stockQty: 60,
    diet: 'non_veg',
    details: 'Daily value dozen pack of clean, grade-A white table eggs for omelettes, bhurji, and baking.',
    keywords: ['eggs', 'white eggs', 'anda', 'dozen'],
    img: IMG_DAIRY,
  },

  // 3. Bakery & Bread (6)
  {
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
    img: IMG_HERO,
    popular: true,
  },
  {
    name: 'Soft White Milk Sandwich Bread',
    cat: 'cat_bakery',
    catName: 'Bakery & Bread',
    price: 44,
    mrp: 50,
    unit: '400 g',
    stockQty: 50,
    diet: 'veg',
    details: 'Pillow-soft milk bread slices baked fresh every morning for club sandwiches and butter toast.',
    keywords: ['white bread', 'sandwich bread', 'loaf'],
    img: IMG_DAIRY,
  },
  {
    name: 'Country Crust Sourdough Loaf',
    cat: 'cat_bakery',
    catName: 'Bakery & Bread',
    price: 145,
    mrp: 170,
    unit: '400 g',
    stockQty: 16,
    diet: 'veg',
    details: '24-hour wild-fermented artisan sourdough with caramelized blistered crust and open airy crumb.',
    keywords: ['sourdough', 'artisan bread', 'bakery'],
    img: IMG_HERO,
    best: true,
  },
  {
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
    img: IMG_DAIRY,
  },
  {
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
    img: IMG_DAIRY,
    popular: true,
  },
  {
    name: 'Roasted Honey Almond Granola',
    cat: 'cat_bakery',
    catName: 'Bakery & Bread',
    price: 225,
    mrp: 265,
    unit: '350 g',
    stockQty: 24,
    diet: 'veg',
    details: 'Crunchy oven-toasted rolled oats glazed with wildflower honey, sliced almonds, and raisins.',
    keywords: ['granola', 'muesli', 'breakfast', 'oats'],
    img: IMG_HERO,
  },

  // 4. Atta, Rice & Dal (9)
  {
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
    img: IMG_STORE,
    popular: true,
    best: true,
  },
  {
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
    img: IMG_STORE,
    best: true,
  },
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Fine Chana Besan (Gram Flour)',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 64,
    mrp: 78,
    unit: '500 g',
    stockQty: 46,
    diet: 'veg',
    details: 'Pure roasted Bengal gram flour finely ground for crispy pakoras, kadhi, chilla, and laddoos.',
    keywords: ['besan', 'gram flour', 'pakora'],
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Refined Pure Cane Sugar',
    cat: 'cat_staples',
    catName: 'Atta, Rice & Dal',
    price: 52,
    mrp: 60,
    unit: '1 kg',
    stockQty: 82,
    diet: 'veg',
    details: 'Sulphur-free sparkling white cane sugar crystals dissolving fast in tea, coffee, and desserts.',
    keywords: ['sugar', 'cheeni', 'shakkar'],
    img: IMG_STORE,
  },

  // 5. Oil, Masala & Sauces (8)
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
    popular: true,
  },
  {
    name: 'Kachi Ghani Pure Mustard Oil',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 182,
    mrp: 215,
    unit: '1 L',
    stockQty: 38,
    diet: 'veg',
    details: 'Traditional cold-pressed pungent sarson oil ideal for North Indian curries, tadka, and pickles.',
    keywords: ['mustard oil', 'sarson oil', 'cooking oil'],
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Rich Tomato Ketchup Bottle',
    cat: 'cat_spices',
    catName: 'Oil, Masala & Sauces',
    price: 112,
    mrp: 135,
    unit: '500 g',
    stockQty: 46,
    diet: 'veg',
    details: 'Thick tangy-sweet ketchup crafted from sun-ripened tomatoes for fries, pakoras, and sandwiches.',
    keywords: ['ketchup', 'tomato sauce', 'condiment'],
    img: IMG_SNACKS,
  },
  {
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
    img: IMG_HERO,
  },

  // 6. Snacks & Biscuits (7)
  {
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
    img: IMG_SNACKS,
    popular: true,
    best: true,
  },
  {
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
    img: IMG_SNACKS,
  },
  {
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
    img: IMG_SNACKS,
  },
  {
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
    img: IMG_HERO,
    best: true,
  },
  {
    name: 'Whole W320 Jumbo Cashew Nuts',
    cat: 'cat_snacks',
    catName: 'Snacks & Biscuits',
    price: 235,
    mrp: 285,
    unit: '200 g',
    stockQty: 28,
    diet: 'veg',
    details: 'Creamy whole Goan-grade W320 kaju kernels sorted for snacking, kheer, and rich gravies.',
    keywords: ['cashew', 'kaju', 'dry fruits', 'nuts'],
    img: IMG_HERO,
  },
  {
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
    img: IMG_SNACKS,
  },
  {
    name: 'Sun-Dried Alphonso Mango Strips',
    cat: 'cat_snacks',
    catName: 'Snacks & Biscuits',
    price: 129,
    mrp: 150,
    unit: '100 g',
    stockQty: 24,
    diet: 'veg',
    details: 'Chewy naturally sweet Ratnagiri mango slices dried gently with zero added sulphites.',
    keywords: ['mango', 'dried fruit', 'snack'],
    img: IMG_HERO,
  },

  // 7. Cold Drinks & Juices (5)
  {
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
    img: IMG_SNACKS,
    popular: true,
  },
  {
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
    img: IMG_SNACKS,
  },
  {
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
    img: IMG_DAIRY,
  },
  {
    name: 'Sparkling Yuzu & Lime Craft Soda',
    cat: 'cat_drinks',
    catName: 'Cold Drinks & Juices',
    price: 65,
    mrp: 75,
    unit: '330 ml',
    stockQty: 44,
    diet: 'veg',
    details: 'Crisp low-calorie sparkling citrus refresher crafted with real yuzu peel and zesty lime.',
    keywords: ['soda', 'sparkling', 'cold drink'],
    img: IMG_SNACKS,
    popular: true,
  },
  {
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
    img: IMG_SNACKS,
  },

  // 8. Tea & Coffee (4)
  {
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
    img: IMG_HERO,
    popular: true,
  },
  {
    name: 'Freeze-Dried Gold Instant Coffee Jar',
    cat: 'cat_beverages',
    catName: 'Tea & Coffee',
    price: 295,
    mrp: 350,
    unit: '100 g',
    stockQty: 25,
    diet: 'veg',
    details: 'Smooth 100% pure Arabica freeze-dried granules dissolving instantly in hot or iced milk.',
    keywords: ['instant coffee', 'coffee', 'gold coffee'],
    img: IMG_HERO,
  },
  {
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
    img: IMG_HERO,
  },
  {
    name: 'Pure Tulsi & Lemon Green Tea',
    cat: 'cat_beverages',
    catName: 'Tea & Coffee',
    price: 155,
    mrp: 185,
    unit: '25 bags',
    stockQty: 34,
    diet: 'veg',
    details: 'Antioxidant-rich whole-leaf green tea infused with Rama tulsi and soothing lemon peel.',
    keywords: ['green tea', 'tulsi tea', 'herbal tea'],
    img: IMG_HERO,
  },

  // 9. Instant & Breakfast (5)
  {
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
    img: IMG_SNACKS,
    popular: true,
    best: true,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Crispy Golden Corn Flakes',
    cat: 'cat_instant',
    catName: 'Instant & Breakfast',
    price: 175,
    mrp: 205,
    unit: '475 g',
    stockQty: 32,
    diet: 'veg',
    details: 'Toasted golden corn flakes enriched with iron and B-vitamins for crisp quick breakfasts.',
    keywords: ['corn flakes', 'cereal', 'breakfast'],
    img: IMG_SNACKS,
  },
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_SNACKS,
  },

  // 10. Beauty & Cosmetics (8)
  {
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
    img: IMG_STORE,
    popular: true,
  },
  {
    name: 'Matte Gel Sunscreen SPF 50 PA+++',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 329,
    mrp: 399,
    unit: '50 g',
    stockQty: 24,
    diet: 'na',
    details: 'Zero-white-cast broad-spectrum UVA/UVB gel sunscreen formulated with hyaluronic acid for humid weather.',
    keywords: ['sunscreen', 'spf 50', 'sunblock', 'cosmetics', 'skincare'],
    img: IMG_STORE,
    best: true,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Berry Tinted Shea Butter Lip Balm',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 149,
    mrp: 175,
    unit: '4.5 g',
    stockQty: 34,
    diet: 'na',
    details: 'Nourishing SPF 15 lip balm enriched with shea butter and almond oil leaving a subtle berry tint.',
    keywords: ['lip balm', 'lipstick', 'lip care', 'cosmetics'],
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Waterproof Smudge-Free Matte Kajal',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 179,
    mrp: 210,
    unit: '0.35 g',
    stockQty: 26,
    diet: 'na',
    details: 'Intense jet-black retractable eye kajal infused with chamomile and Vitamin E for 16-hour wear.',
    keywords: ['kajal', 'eyeliner', 'makeup', 'cosmetics'],
    img: IMG_STORE,
  },
  {
    name: 'Gentle Micellar Makeup Cleansing Water',
    cat: 'cat_cosmetics',
    catName: 'Beauty & Cosmetics',
    price: 199,
    mrp: 235,
    unit: '125 ml',
    stockQty: 22,
    diet: 'na',
    details: 'Fragrance-free micellar cleanser that dissolves waterproof sunscreen and makeup in one cotton swipe.',
    keywords: ['micellar water', 'makeup remover', 'cosmetics'],
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },

  // 11. Personal & Bath Care (6)
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Creamy Almond & Milk Bathing Soap',
    cat: 'cat_personal',
    catName: 'Personal & Bath Care',
    price: 132,
    mrp: 156,
    unit: '3 x 100 g',
    stockQty: 48,
    diet: 'na',
    details: 'Grade-1 76% TFM moisturizing bath soap bars enriched with sweet almond oil and milk cream.',
    keywords: ['soap', 'bathing bar', 'personal care'],
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Activated Charcoal Soft Toothbrush',
    cat: 'cat_personal',
    catName: 'Personal & Bath Care',
    price: 89,
    mrp: 110,
    unit: '2 pcs',
    stockQty: 44,
    diet: 'na',
    details: 'Slim-tip charcoal-infused soft bristles gentle on gums with built-in tongue cleaner.',
    keywords: ['toothbrush', 'brush', 'oral care'],
    img: IMG_STORE,
  },
  {
    name: '48H Fresh Citrus Roll-On Deodorant',
    cat: 'cat_personal',
    catName: 'Personal & Bath Care',
    price: 165,
    mrp: 199,
    unit: '50 ml',
    stockQty: 33,
    diet: 'na',
    details: 'Alcohol-free quick-dry underarm roll-on offering all-day odour protection with crisp bergamot scent.',
    keywords: ['deodorant', 'roll on', 'deo', 'fragrance'],
    img: IMG_STORE,
  },

  // 12. Home & Cleaning (6)
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
    popular: true,
  },
  {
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
    img: IMG_STORE,
  },
  {
    name: 'Ultra-Soft 2-Ply Bamboo Facial Tissues',
    cat: 'cat_home',
    catName: 'Home & Cleaning',
    price: 75,
    mrp: 90,
    unit: '100 pulls',
    stockQty: 64,
    diet: 'na',
    details: 'Unbleached sustainable bamboo-pulp facial tissues gentle on sensitive skin and lint-free.',
    keywords: ['tissue', 'napkin', 'paper', 'home'],
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
  {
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
    img: IMG_STORE,
  },
];

type BatchOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown> }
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
        batch.set(op.ref, op.data);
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

const DEMO_COUPONS = [
  { couponId: 'cpn_save20', code: 'SAVE20', description: 'Flat ₹20 off on orders ₹99+', discountType: 'flat', discountValue: 20, minOrderAmount: 99, maxDiscount: 20, isActive: true },
  { couponId: 'cpn_zingo15', code: 'ZINGO15', description: '15% off up to ₹60 on ₹149+', discountType: 'percent', discountValue: 15, minOrderAmount: 149, maxDiscount: 60, isActive: true },
  { couponId: 'cpn_first50', code: 'FIRST50', description: 'Flat ₹50 off on orders ₹249+', discountType: 'flat', discountValue: 50, minOrderAmount: 249, maxDiscount: 50, isActive: true },
];

const DEMO_AREAS = [
  { areaId: 'area_pune_pashan_sus', name: 'Pashan, Sus Gaon & Sutarwadi Zone', city: 'Pune', centerLat: 18.543, centerLng: 73.779, radiusKm: 8, isActive: true },
  { areaId: 'area_pune_baner_link', name: 'Baner Pashan Link & West Pune Zone', city: 'Pune', centerLat: 18.548, centerLng: 73.791, radiusKm: 10, isActive: true },
];

const LEGACY_BENGALURU_IDS = {
  shops: ['shop_zingo_greenpark', 'shop_zingo_koramangala', 'shop_zingo_hsr', 'shop_zingo_mgroad'],
  areas: ['area_bengaluru_east', 'area_bengaluru_central'],
};

export async function seedDemoEcosystem(): Promise<{ counts: Record<string, number> }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin sign-in required to seed demo data.');

  try {
    // 0. Clean up any pre-existing demo records & deterministic IDs first so every write is a clean create
    const deleteRefs = new Map<string, DocumentReference>();
    const demoCollections = ['products', 'shops', 'categories', 'merchants', 'deliveryPartners', 'coupons', 'refillAlerts', 'notifications'];
    for (const colName of demoCollections) {
      try {
        const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true)));
        for (const docSnap of snap.docs) {
          deleteRefs.set(`${colName}/${docSnap.id}`, docSnap.ref);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `demo_seed/cleanup_list_${colName}`);
      }
    }

    // Also clear any legacy demo docs that match deterministic IDs even if isDemo wasn't set
    const deterministicIds: Record<string, Set<string>> = {
      categories: new Set(DEMO_CATEGORIES.map((c) => c.categoryId)),
      shops: new Set([...DEMO_SHOPS.map((s) => s.shopId), ...LEGACY_BENGALURU_IDS.shops]),
      merchants: new Set(['mrc_demo_ramesh', 'mrc_demo_ananya']),
      deliveryPartners: new Set(['dp_demo_sonu', 'dp_demo_vikram']),
      coupons: new Set(DEMO_COUPONS.map((c) => c.couponId)),
      serviceAreas: new Set([...DEMO_AREAS.map((a) => a.areaId), ...LEGACY_BENGALURU_IDS.areas]),
      settings: new Set(['platform']),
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
      const demoShopIds = [...DEMO_SHOPS.map((s) => s.shopId), ...LEGACY_BENGALURU_IDS.shops];
      const demoShopProductsSnap = await getDocs(
        query(collection(db, 'products'), where('shopId', 'in', demoShopIds))
      );
      for (const docSnap of demoShopProductsSnap.docs) {
        deleteRefs.set(`products/${docSnap.id}`, docSnap.ref);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'demo_seed/cleanup_scan_products');
    }

    const cleanupOps: BatchOp[] = Array.from(deleteRefs.values()).map((ref) => ({ type: 'delete', ref }));
    if (cleanupOps.length > 0) {
      await commitChunkedOps(cleanupOps, 'demo_seed/cleanup_delete');
    }

    // 1. Platform Settings
    await commitChunkedOps(
      [
        {
          type: 'set',
          ref: doc(db, 'settings', 'platform'),
          data: {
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
          },
        },
      ],
      'demo_seed/settings'
    );

    // 2. Service Areas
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

    // 3. Categories (12)
    await commitChunkedOps(
      DEMO_CATEGORIES.map((cat) => ({
        type: 'set' as const,
        ref: doc(db, 'categories', cat.categoryId),
        data: {
          ...cat,
          isActive: true,
          isDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      })),
      'demo_seed/categories'
    );

    // 4. Demo Merchants (2) & Demo Delivery Partners (2)
    await commitChunkedOps(
      [
        {
          type: 'set',
          ref: doc(db, 'merchants', 'mrc_demo_ramesh'),
          data: {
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
          },
        },
        {
          type: 'set',
          ref: doc(db, 'merchants', 'mrc_demo_ananya'),
          data: {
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
          },
        },
        {
          type: 'set',
          ref: doc(db, 'deliveryPartners', 'dp_demo_sonu'),
          data: {
            partnerId: 'dp_demo_sonu',
            ownerId: user.uid,
            fullName: 'Sonu Verma (Demo)',
            email: 'demo-rider-1@zingo.local',
            phone: '+91 98000 77889',
            vehicleType: 'scooter',
            vehicleNumber: 'MH-12-ZNG-4827',
            licenseNumber: 'MH1220230004827',
            approvalStatus: 'approved',
            isOnline: true,
            currentLat: 18.538,
            currentLng: 73.79,
            completedDeliveries: 15,
            totalEarnings: 640,
            isDemo: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        },
        {
          type: 'set',
          ref: doc(db, 'deliveryPartners', 'dp_demo_vikram'),
          data: {
            partnerId: 'dp_demo_vikram',
            ownerId: user.uid,
            fullName: 'Vikram Nair (Demo)',
            email: 'demo-rider-2@zingo.local',
            phone: '+91 98000 99001',
            vehicleType: 'motorcycle',
            vehicleNumber: 'MH-12-ZNG-7781',
            licenseNumber: 'MH1220220007781',
            approvalStatus: 'approved',
            isOnline: false,
            currentLat: 18.547,
            currentLng: 73.765,
            completedDeliveries: 12,
            totalEarnings: 480,
            isDemo: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        },
      ],
      'demo_seed/merchants_partners'
    );

    // 5. Demo Shops (4)
    await commitChunkedOps(
      DEMO_SHOPS.map((shop) => ({
        type: 'set' as const,
        ref: doc(db, 'shops', shop.shopId),
        data: {
          ...shop,
          ownerId: user.uid,
          approvalStatus: 'approved',
          isDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      })),
      'demo_seed/shops'
    );

    // 6. Demo Coupons (3)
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

    // 7. Full Everyday Grocery, Dairy, Veg, Cosmetics & Household Catalogue (88 unique SKUs)
    const alertOps: BatchOp[] = [];
    const notifOps: BatchOp[] = [];

    const productOps: BatchOp[] = PRODUCT_SEEDS.map((item, i) => {
      const shop = DEMO_SHOPS[i % DEMO_SHOPS.length];
      const productId = `prd_demo_${String(i + 1).padStart(2, '0')}`;
      const imageUrl = getProductImageSlugPath(item.name);
      const discountPercent = item.mrp > item.price ? Math.round(((item.mrp - item.price) / item.mrp) * 100) : 0;

      if (item.stockQty < LOW_STOCK_THRESHOLD) {
        const alertId = `alr_demo_${productId}`;
        const built = buildRefillEmailPayload({
          alertId,
          productId,
          productName: item.name,
          categoryId: item.cat,
          categoryName: item.catName,
          unit: item.unit,
          imageUrl,
          shopId: shop.shopId,
          shopName: shop.name,
          shopArea: shop.area,
          merchantId: shop.merchantId,
          merchantOwnerId: user.uid,
          recipientEmail: user.email || DEFAULT_SUPER_ADMIN_EMAIL,
          currentStock: item.stockQty,
          sellingPrice: item.price,
          mrp: item.mrp,
        });

        alertOps.push({
          type: 'set',
          ref: doc(db, 'refillAlerts', alertId),
          data: {
            alertId,
            productId,
            productName: item.name,
            categoryId: item.cat,
            categoryName: item.catName,
            unit: item.unit,
            imageUrl,
            shopId: shop.shopId,
            shopName: shop.name,
            shopArea: shop.area,
            merchantId: shop.merchantId,
            merchantOwnerId: user.uid,
            recipientEmail: built.recipientEmail,
            currentStock: item.stockQty,
            threshold: LOW_STOCK_THRESHOLD,
            suggestedRefillQty: built.suggestedRefillQty,
            sellingPrice: item.price,
            mrp: item.mrp,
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
            userId: user.uid,
            title: `Refill Needed: ${item.name} (${item.stockQty} left)`,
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

      return {
        type: 'set',
        ref: doc(db, 'products', productId),
        data: {
          productId,
          shopId: shop.shopId,
          merchantId: shop.merchantId,
          ownerId: user.uid,
          categoryId: item.cat,
          categoryName: item.catName,
          name: item.name,
          description: item.details,
          imageUrl,
          sellingPrice: item.price,
          mrp: item.mrp,
          discountPercent,
          unit: item.unit,
          stockQuantity: item.stockQty,
          isAvailable: true,
          dietaryType: item.diet,
          searchKeywords: Array.from(
            new Set([
              item.name.toLowerCase(),
              item.catName.toLowerCase(),
              item.unit.toLowerCase(),
              shop.area.toLowerCase(),
              ...item.keywords.map((k) => k.toLowerCase()),
            ])
          ),
          isPopular: Boolean(item.popular),
          isBestSeller: Boolean(item.best),
          isDemo: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      };
    });

    await commitChunkedOps(productOps, 'demo_seed/products');

    if (alertOps.length > 0) {
      await commitChunkedOps(alertOps, 'demo_seed/refillAlerts');
    }
    if (notifOps.length > 0) {
      await commitChunkedOps(notifOps, 'demo_seed/notifications');
    }

    await logAdminAudit({
      action: 'SEED_DEMO_DATA',
      targetCollection: 'ecosystem',
      targetId: 'demo_seed_pune_v3',
      details: `Seeded 4 Pune dark stores (Pashan, Sus Gaon, Sutarwadi, Baner Pashan Link Road), ${DEMO_CATEGORIES.length} categories, ${productOps.length} products with item-specific images, ${alertOps.length} low-stock (<10) refill alerts, 2 merchants, 2 delivery partners, 3 coupons, and 2 service areas.`,
    });

    return {
      counts: {
        shops: DEMO_SHOPS.length,
        categories: DEMO_CATEGORIES.length,
        products: productOps.length,
        merchants: 2,
        deliveryPartners: 2,
        coupons: DEMO_COUPONS.length,
        refillAlerts: alertOps.length,
      },
    };
  } catch (error) {
    rethrowOrHandleFirestoreError(error, OperationType.WRITE, 'demo_seed');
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
    'refillAlerts',
    'notifications',
  ];

  try {
    const ops: BatchOp[] = [];
    for (const colName of collectionsToClean) {
      const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true)));
      for (const docSnap of snap.docs) {
        ops.push({ type: 'delete', ref: docSnap.ref });
      }
    }
    if (ops.length > 0) {
      await commitChunkedOps(ops, 'demo_seed/clear_delete');
    }

    await logAdminAudit({
      action: 'CLEAR_DEMO_DATA',
      targetCollection: 'ecosystem',
      targetId: 'demo_seed_pune_v3',
      details: `Cleared ${ops.length} demo records without modifying live business documents.`,
    });
    return ops.length;
  } catch (error) {
    rethrowOrHandleFirestoreError(error, OperationType.DELETE, 'demo_seed/clear');
  }
}
