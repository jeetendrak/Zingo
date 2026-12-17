import * as XLSX from 'xlsx';
import { PRODUCT_PRESET_IMAGES } from '../components/merchant/ProductImageSelector';
import { inferUnitType } from './productUnits';
import type { Category, DietaryType, Product, Shop } from '../types';

export interface ParsedBulkProductRow {
  rowNumber: number;
  action: 'create' | 'update' | 'invalid';
  error?: string;
  productId: string;
  name: string;
  description: string;
  categoryId: string;
  categoryName: string;
  sellingPrice: number;
  mrp: number;
  discountPercent: number;
  packSize: number;
  unit: string;
  unitType: Product['unitType'];
  stockQuantity: number;
  isAvailable: boolean;
  dietaryType: DietaryType;
  imageUrl: string;
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickCell(row: Record<string, unknown>, aliases: string[]): string {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    const match = entries.find(([k]) => normalizeHeader(k) === target);
    if (match && match[1] !== undefined && match[1] !== null && String(match[1]).trim() !== '') {
      return String(match[1]).trim();
    }
  }
  return '';
}

function guessPresetImage(name: string): string {
  const lower = name.toLowerCase();
  const hit = PRODUCT_PRESET_IMAGES.find((p) => {
    const words = p.label.toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
    return words.some((w) => lower.includes(w));
  });
  return hit ? hit.url : PRODUCT_PRESET_IMAGES[0].url;
}

function parseBoolFlag(raw: string, fallback = true): boolean {
  if (!raw) return fallback;
  const s = raw.trim().toLowerCase();
  if (['false', '0', 'no', 'n', 'disabled', 'inactive'].includes(s)) return false;
  if (['true', '1', 'yes', 'y', 'active', 'enabled'].includes(s)) return true;
  return fallback;
}

function parseDietary(raw: string): DietaryType {
  const s = raw.trim().toLowerCase();
  if (s === 'non_veg' || s === 'non-veg' || s === 'nonveg') return 'non_veg';
  if (s === 'na' || s === 'n/a' || s === 'none') return 'na';
  return 'veg';
}

export function parseBulkProductRows(params: {
  rawRows: Array<Record<string, unknown>>;
  categories: Category[];
  existingShopProducts: Product[];
  defaultCategoryId?: string;
}): ParsedBulkProductRow[] {
  const { rawRows, categories, existingShopProducts, defaultCategoryId } = params;
  const fallbackCategory =
    categories.find((c) => c.categoryId === defaultCategoryId) || categories[0];

  const byIdMap = new Map(existingShopProducts.map((p) => [p.productId.toLowerCase(), p]));
  const byNameUnitMap = new Map(
    existingShopProducts.map((p) => [`${p.name.trim().toLowerCase()}::${p.unit.trim().toLowerCase()}`, p])
  );
  const byNameMap = new Map(existingShopProducts.map((p) => [p.name.trim().toLowerCase(), p]));

  return rawRows
    .filter((row) => Object.values(row).some((v) => String(v ?? '').trim() !== ''))
    .map((row, index) => {
      const rowNumber = index + 2; // Header is row 1
      const explicitId = pickCell(row, ['productId', 'product_id', 'sku', 'id']);
      const name = pickCell(row, ['name', 'productName', 'product_name', 'item', 'title']);
      const catInput = pickCell(row, ['category', 'categoryName', 'category_name', 'categoryId', 'category_id']);
      const description = pickCell(row, ['description', 'desc', 'details']);
      const rawSelling = pickCell(row, ['sellingPrice', 'selling_price', 'price', 'rate']);
      const rawMrp = pickCell(row, ['mrp', 'listPrice', 'list_price']);
      const rawPack = pickCell(row, ['packSize', 'pack_size', 'size']);
      const rawUnit = pickCell(row, ['unit', 'packUnit', 'pack_unit', 'uom']);
      const rawStock = pickCell(row, ['stockQuantity', 'stock_quantity', 'stock', 'qty', 'quantity']);
      const rawAvailable = pickCell(row, ['isAvailable', 'is_available', 'available', 'active']);
      const rawDietary = pickCell(row, ['dietaryType', 'dietary_type', 'dietary']);
      const rawImage = pickCell(row, ['imageUrl', 'image_url', 'image']);

      if (!name || name.length < 2) {
        return {
          rowNumber,
          action: 'invalid',
          error: 'Product name must be at least 2 characters.',
          productId: explicitId || '',
          name: name || '(missing)',
          description: '',
          categoryId: fallbackCategory?.categoryId || '',
          categoryName: fallbackCategory?.name || '',
          sellingPrice: 0,
          mrp: 0,
          discountPercent: 0,
          packSize: 1,
          unit: '1 unit',
          unitType: 'count',
          stockQuantity: 0,
          isAvailable: true,
          dietaryType: 'veg',
          imageUrl: PRODUCT_PRESET_IMAGES[0].url,
        };
      }

      const sellingPrice = Number(rawSelling);
      if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
        return {
          rowNumber,
          action: 'invalid',
          error: 'Selling price must be a positive number.',
          productId: explicitId || '',
          name,
          description,
          categoryId: fallbackCategory?.categoryId || '',
          categoryName: fallbackCategory?.name || '',
          sellingPrice: 0,
          mrp: 0,
          discountPercent: 0,
          packSize: 1,
          unit: '1 unit',
          unitType: 'count',
          stockQuantity: 0,
          isAvailable: true,
          dietaryType: parseDietary(rawDietary),
          imageUrl: rawImage || guessPresetImage(name),
        };
      }

      const parsedMrp = rawMrp ? Number(rawMrp) : sellingPrice;
      const mrp = Number.isFinite(parsedMrp) && parsedMrp >= sellingPrice ? parsedMrp : sellingPrice;
      const discountPercent = mrp > sellingPrice ? Math.round(((mrp - sellingPrice) / mrp) * 100) : 0;

      const parsedStock = rawStock === '' ? 25 : Number(rawStock);
      if (!Number.isFinite(parsedStock) || parsedStock < 0) {
        return {
          rowNumber,
          action: 'invalid',
          error: 'Stock quantity must be 0 or greater.',
          productId: explicitId || '',
          name,
          description,
          categoryId: fallbackCategory?.categoryId || '',
          categoryName: fallbackCategory?.name || '',
          sellingPrice,
          mrp,
          discountPercent,
          packSize: 1,
          unit: '1 unit',
          unitType: 'count',
          stockQuantity: 0,
          isAvailable: true,
          dietaryType: parseDietary(rawDietary),
          imageUrl: rawImage || guessPresetImage(name),
        };
      }
      const stockQuantity = Math.floor(parsedStock);

      // Build unit & pack size cleanly
      let unit = rawUnit || '1 unit';
      let packSize = Number(rawPack);
      const unitMatch = unit.match(/^([0-9]+(?:\.[0-9]+)?)\s*(.+)$/);
      if (unitMatch) {
        if (!Number.isFinite(packSize) || packSize <= 0) {
          packSize = Number(unitMatch[1]);
        }
      } else {
        if (!Number.isFinite(packSize) || packSize <= 0) {
          packSize = 1;
        }
        unit = `${packSize} ${unit}`.trim();
      }
      const unitPart = unitMatch ? unitMatch[2] : unit.replace(/^[0-9.]+\s*/, '');
      const unitType = inferUnitType(unitPart);

      // Match category
      const normalizedCat = catInput.trim().toLowerCase();
      const matchedCat =
        categories.find(
          (c) =>
            c.categoryId.toLowerCase() === normalizedCat ||
            c.slug.toLowerCase() === normalizedCat ||
            c.name.toLowerCase() === normalizedCat ||
            (normalizedCat && c.name.toLowerCase().includes(normalizedCat))
        ) || fallbackCategory;

      if (!matchedCat) {
        return {
          rowNumber,
          action: 'invalid',
          error: 'No matching authorized category found.',
          productId: explicitId || '',
          name,
          description,
          categoryId: '',
          categoryName: '',
          sellingPrice,
          mrp,
          discountPercent,
          packSize,
          unit,
          unitType,
          stockQuantity,
          isAvailable: parseBoolFlag(rawAvailable, true),
          dietaryType: parseDietary(rawDietary),
          imageUrl: rawImage || guessPresetImage(name),
        };
      }

      const existing =
        (explicitId && byIdMap.get(explicitId.toLowerCase())) ||
        byNameUnitMap.get(`${name.trim().toLowerCase()}::${unit.trim().toLowerCase()}`) ||
        byNameMap.get(name.trim().toLowerCase());

      const safeGeneratedId = `prd_${Date.now().toString(36)}_${index}_${Math.random()
        .toString(36)
        .slice(2, 6)}`;

      return {
        rowNumber,
        action: existing ? 'update' : 'create',
        productId: existing ? existing.productId : explicitId || safeGeneratedId,
        name: name.slice(0, 140),
        description: (description || existing?.description || `${name} (${unit})`).slice(0, 600),
        categoryId: matchedCat.categoryId,
        categoryName: matchedCat.name,
        sellingPrice,
        mrp,
        discountPercent,
        packSize,
        unit: unit.slice(0, 40),
        unitType,
        stockQuantity,
        isAvailable: parseBoolFlag(rawAvailable, existing ? existing.isAvailable : true),
        dietaryType: parseDietary(rawDietary || existing?.dietaryType || 'veg'),
        imageUrl: (rawImage || existing?.imageUrl || guessPresetImage(name)).slice(0, 1000),
      };
    });
}

export async function parseBulkProductFile(params: {
  file: File;
  categories: Category[];
  existingShopProducts: Product[];
  defaultCategoryId?: string;
}): Promise<ParsedBulkProductRow[]> {
  const buffer = await params.file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) {
    throw new Error('The uploaded spreadsheet has no sheets.');
  }
  const sheet = workbook.Sheets[firstSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rawRows.length === 0) {
    throw new Error('The uploaded spreadsheet contains no product rows.');
  }
  return parseBulkProductRows({
    rawRows,
    categories: params.categories,
    existingShopProducts: params.existingShopProducts,
    defaultCategoryId: params.defaultCategoryId,
  });
}

export function downloadBulkProductTemplate(params: {
  format: 'xlsx' | 'csv';
  shop?: Pick<Shop, 'shopId' | 'name'> | null;
  categories: Category[];
  existingProducts: Product[];
}): void {
  const { format, shop, categories, existingProducts } = params;
  const fallbackCat = categories[0]?.name || 'Fruits & Veg';

  const rows =
    existingProducts.length > 0
      ? existingProducts.slice(0, 25).map((p) => ({
          productId: p.productId,
          name: p.name,
          category: p.categoryName || categories.find((c) => c.categoryId === p.categoryId)?.name || fallbackCat,
          sellingPrice: p.sellingPrice,
          mrp: p.mrp,
          unit: p.unit,
          stockQuantity: p.stockQuantity,
          dietaryType: p.dietaryType,
          isAvailable: p.isAvailable ? 'true' : 'false',
          description: p.description || '',
          imageUrl: p.imageUrl || '',
        }))
      : [
          {
            productId: '',
            name: 'Hybrid Red Tomatoes',
            category: fallbackCat,
            sellingPrice: 32,
            mrp: 40,
            unit: '500 gms',
            stockQuantity: 35,
            dietaryType: 'veg',
            isAvailable: 'true',
            description: 'Fresh farm hybrid red tomatoes',
            imageUrl: '/products/hybrid-red-tomatoes.svg',
          },
          {
            productId: '',
            name: 'Full Cream Fresh Milk',
            category: categories.find((c) => c.name.toLowerCase().includes('dairy'))?.name || fallbackCat,
            sellingPrice: 34,
            mrp: 34,
            unit: '500 Ml',
            stockQuantity: 28,
            dietaryType: 'veg',
            isAvailable: 'true',
            description: 'Pasteurized full cream fresh milk pouch',
            imageUrl: '/products/full-cream-fresh-milk.svg',
          },
        ];

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');

  const safeShopSlug = (shop?.name || 'zingo').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const filename = `${safeShopSlug}_inventory_template.${format}`;
  XLSX.writeFile(wb, filename, { bookType: format === 'csv' ? 'csv' : 'xlsx' });
}
