import type { UnitType } from '../types';

export const PACK_SIZE_PRESETS = ['1', '25', '50', '100', 'custom'] as const;
export type PackSizeChoice = (typeof PACK_SIZE_PRESETS)[number];

export const UNIT_PRESETS = ['mg', 'gms', 'kg', 'Ml', 'Ltr', 'custom'] as const;
export type UnitChoice = (typeof UNIT_PRESETS)[number];

export function inferUnitType(unitLabel: string): UnitType {
  const u = unitLabel.trim().toLowerCase();
  if (u === 'mg' || u === 'g' || u === 'gm' || u === 'gms' || u === 'gram' || u === 'grams' || u === 'kg' || u === 'kgs') {
    return 'weight';
  }
  if (u === 'ml' || u === 'ltr' || u === 'l' || u === 'litre' || u === 'litres' || u === 'liter' || u === 'liters') {
    return 'volume';
  }
  if (
    u === 'pc' ||
    u === 'pcs' ||
    u === 'piece' ||
    u === 'pieces' ||
    u === 'pack' ||
    u === 'packs' ||
    u === 'box' ||
    u === 'set' ||
    u === 'pair' ||
    u === 'unit' ||
    u === 'book' ||
    u === 'bottle' ||
    u === 'jar' ||
    u === 'pouch' ||
    u === 'tube' ||
    u === 'dozen'
  ) {
    return 'count';
  }
  return 'other';
}

export function buildProductPackFields(input: {
  packSizeChoice: PackSizeChoice;
  customPackSize?: number;
  unitChoice: UnitChoice;
  customUnitLabel?: string;
}): {
  packSize: number;
  unit: string;
  unitType: UnitType;
  isCustomPackSize: boolean;
  customUnitLabel?: string;
} {
  const isCustomPackSize = input.packSizeChoice === 'custom';
  const rawPackSize = isCustomPackSize ? Number(input.customPackSize || 0) : Number(input.packSizeChoice);
  const packSize = Number.isFinite(rawPackSize) && rawPackSize > 0 ? rawPackSize : 1;

  const isCustomUnit = input.unitChoice === 'custom';
  const cleanUnitLabel = isCustomUnit
    ? (input.customUnitLabel || '').trim() || 'unit'
    : input.unitChoice;

  const formattedUnit = `${packSize} ${cleanUnitLabel}`.trim();
  const unitType = inferUnitType(cleanUnitLabel);

  return {
    packSize,
    unit: formattedUnit,
    unitType,
    isCustomPackSize,
    ...(isCustomUnit ? { customUnitLabel: cleanUnitLabel } : {}),
  };
}

export function parseLegacyPackUnit(
  unitStr?: string,
  existingPackSize?: number,
  existingCustomUnit?: string
): {
  packSizeChoice: PackSizeChoice;
  customPackSize?: number;
  unitChoice: UnitChoice;
  customUnitLabel?: string;
} {
  const raw = (unitStr || '').trim();
  const match = raw.match(/^([0-9]+(?:\.[0-9]+)?)\s*(.+)$/);

  const parsedNumber = existingPackSize && existingPackSize > 0
    ? existingPackSize
    : match
    ? Number(match[1])
    : 1;

  let packSizeChoice: PackSizeChoice = 'custom';
  if (parsedNumber === 1) packSizeChoice = '1';
  else if (parsedNumber === 25) packSizeChoice = '25';
  else if (parsedNumber === 50) packSizeChoice = '50';
  else if (parsedNumber === 100) packSizeChoice = '100';

  const rawUnitPart = (existingCustomUnit || (match ? match[2] : raw) || 'pcs').trim();
  const lower = rawUnitPart.toLowerCase();

  let unitChoice: UnitChoice = 'custom';
  if (lower === 'mg') unitChoice = 'mg';
  else if (lower === 'gms' || lower === 'gm' || lower === 'g') unitChoice = 'gms';
  else if (lower === 'kg' || lower === 'kgs') unitChoice = 'kg';
  else if (lower === 'ml') unitChoice = 'Ml';
  else if (lower === 'ltr' || lower === 'l' || lower === 'litre' || lower === 'liter') unitChoice = 'Ltr';

  return {
    packSizeChoice,
    customPackSize: packSizeChoice === 'custom' ? parsedNumber : undefined,
    unitChoice,
    customUnitLabel: unitChoice === 'custom' ? rawUnitPart : undefined,
  };
}

export function formatProductPack(item: {
  unit?: string;
  packSize?: number;
  customUnitLabel?: string;
}): string {
  const unit = (item.unit || '').trim();
  if (unit) {
    // If legacy unit already has numeric prefix like "500 g" or "1 kg", return directly
    if (/^[0-9]/.test(unit)) return unit;
    if (item.packSize && item.packSize > 0) {
      return `${item.packSize} ${unit}`;
    }
    return unit;
  }
  if (item.packSize && item.customUnitLabel) {
    return `${item.packSize} ${item.customUnitLabel}`;
  }
  if (item.packSize) {
    return `${item.packSize} unit`;
  }
  return '1 unit';
}
