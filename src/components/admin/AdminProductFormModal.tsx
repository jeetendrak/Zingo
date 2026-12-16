import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  isLowStockQuantity,
  resolveLowStockRefillAlerts,
  triggerLowStockRefillAlert,
} from '../../lib/alerts';
import { logAdminAudit } from '../../lib/firestore';
import { productFormSchema, type ProductFormValues } from '../../schemas';
import {
  buildProductPackFields,
  PACK_SIZE_PRESETS,
  parseLegacyPackUnit,
  UNIT_PRESETS,
} from '../../utils/productUnits';
import { useToast } from '../../contexts/ToastContext';
import {
  PRODUCT_PRESET_IMAGES,
  ProductImageSelector,
} from '../merchant/ProductImageSelector';
import type { Category, Product, Shop } from '../../types';

interface AdminProductFormModalProps {
  open: boolean;
  existing?: Product | null;
  shops: Shop[];
  categories: Category[];
  defaultShopId?: string;
  onClose: () => void;
}

export const AdminProductFormModal: React.FC<AdminProductFormModalProps> = ({
  open,
  existing = null,
  shops,
  categories,
  defaultShopId = '',
  onClose,
}) => {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const [selectedShopId, setSelectedShopId] = useState<string>(
    existing?.shopId || defaultShopId || shops[0]?.shopId || ''
  );

  const draftId = useMemo(
    () =>
      existing?.productId ||
      `prd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    [existing?.productId, open]
  );

  const initialPack = useMemo(() => {
    if (existing?.unit || existing?.packSize) {
      return parseLegacyPackUnit(existing.unit, existing.packSize, existing.customUnitLabel);
    }
    return {
      packSizeChoice: 'custom' as const,
      customPackSize: 500,
      unitChoice: 'gms' as const,
      customUnitLabel: undefined,
    };
  }, [existing]);

  const [galleryUrls, setGalleryUrls] = useState<string[]>(existing?.galleryImages || []);

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: existing?.name || '',
      description: existing?.description || '',
      categoryId: existing?.categoryId || categories[0]?.categoryId || '',
      imageUrl: existing?.imageUrl || PRODUCT_PRESET_IMAGES[0].url,
      imageSourceType: existing?.imageSourceType || 'preset',
      sellingPrice: existing?.sellingPrice || 45,
      mrp: existing?.mrp || 55,
      packSizeChoice: initialPack.packSizeChoice,
      customPackSize: initialPack.customPackSize,
      unitChoice: initialPack.unitChoice,
      customUnitLabel: initialPack.customUnitLabel || '',
      stockQuantity: existing?.stockQuantity ?? 20,
      isAvailable: existing?.isAvailable ?? true,
      dietaryType: existing?.dietaryType || 'veg',
      searchKeywordsText: existing?.searchKeywords?.join(', ') || '',
      isPopular: existing?.isPopular ?? false,
      isBestSeller: existing?.isBestSeller ?? false,
    },
  });

  useEffect(() => {
    if (!open) return;
    setSelectedShopId(existing?.shopId || defaultShopId || shops[0]?.shopId || '');
    setGalleryUrls(existing?.galleryImages || []);

    if (existing) {
      const parsed = parseLegacyPackUnit(existing.unit, existing.packSize, existing.customUnitLabel);
      form.reset({
        name: existing.name,
        description: existing.description || '',
        categoryId: existing.categoryId,
        imageUrl: existing.imageUrl || PRODUCT_PRESET_IMAGES[0].url,
        imageSourceType: existing.imageSourceType || 'preset',
        sellingPrice: existing.sellingPrice,
        mrp: existing.mrp,
        packSizeChoice: parsed.packSizeChoice,
        customPackSize: parsed.customPackSize,
        unitChoice: parsed.unitChoice,
        customUnitLabel: parsed.customUnitLabel || '',
        stockQuantity: existing.stockQuantity,
        isAvailable: existing.isAvailable,
        dietaryType: existing.dietaryType,
        searchKeywordsText: existing.searchKeywords?.join(', ') || '',
        isPopular: Boolean(existing.isPopular),
        isBestSeller: Boolean(existing.isBestSeller),
      });
    } else {
      form.reset({
        name: '',
        description: '',
        categoryId: categories[0]?.categoryId || '',
        imageUrl: PRODUCT_PRESET_IMAGES[0].url,
        imageSourceType: 'preset',
        sellingPrice: 45,
        mrp: 55,
        packSizeChoice: 'custom',
        customPackSize: 500,
        unitChoice: 'gms',
        customUnitLabel: '',
        stockQuantity: 20,
        isAvailable: true,
        dietaryType: 'veg',
        searchKeywordsText: '',
        isPopular: false,
        isBestSeller: false,
      });
    }
  }, [open, existing, shops, categories, defaultShopId, form]);

  if (!open) return null;

  const targetShop =
    shops.find((s) => s.shopId === (existing ? existing.shopId : selectedShopId)) || null;

  const watchedPackSizeChoice = form.watch('packSizeChoice');
  const watchedCustomPackSize = form.watch('customPackSize');
  const watchedUnitChoice = form.watch('unitChoice');
  const watchedCustomUnit = form.watch('customUnitLabel');

  const formattedPreview = buildProductPackFields({
    packSizeChoice: watchedPackSizeChoice || '1',
    customPackSize: watchedCustomPackSize,
    unitChoice: watchedUnitChoice || 'gms',
    customUnitLabel: watchedCustomUnit,
  }).unit;

  const onSubmit = async (values: ProductFormValues) => {
    const shopId = existing ? existing.shopId : targetShop?.shopId;
    const merchantId = existing ? existing.merchantId : targetShop?.merchantId;
    const ownerId = existing ? existing.ownerId : targetShop?.ownerId;

    if (!shopId || !merchantId || !ownerId) {
      showToast('error', 'Store required', 'Select a valid store before saving this product.');
      return;
    }

    const cat = categories.find((c) => c.categoryId === values.categoryId);
    if (!cat) {
      showToast('error', 'Category required', 'Select a product category.');
      return;
    }

    setSaving(true);
    try {
      const packFields = buildProductPackFields({
        packSizeChoice: values.packSizeChoice,
        customPackSize: values.customPackSize,
        unitChoice: values.unitChoice,
        customUnitLabel: values.customUnitLabel,
      });

      const discountPercent =
        values.mrp > values.sellingPrice
          ? Math.round(((values.mrp - values.sellingPrice) / values.mrp) * 100)
          : 0;

      const keywords = (values.searchKeywordsText || '')
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 15);
      if (keywords.length === 0) {
        keywords.push(values.name.toLowerCase(), cat.name.toLowerCase());
      }

      const resolvedImageUrl = values.imageUrl || PRODUCT_PRESET_IMAGES[0].url;
      const resolvedSourceType = resolvedImageUrl.startsWith('/products/')
        ? 'preset'
        : resolvedImageUrl.includes('firebasestorage')
        ? 'upload'
        : 'url';

      const cleanGallery = Array.from(
        new Set([resolvedImageUrl, ...galleryUrls].filter(Boolean))
      ).slice(0, 6);

      const savedProduct: Product = {
        productId: draftId,
        shopId,
        merchantId,
        ownerId,
        categoryId: values.categoryId,
        categoryName: cat.name,
        name: values.name,
        description: values.description || '',
        imageUrl: resolvedImageUrl,
        imageSourceType: resolvedSourceType,
        galleryImages: cleanGallery,
        sellingPrice: values.sellingPrice,
        mrp: values.mrp,
        discountPercent,
        ...packFields,
        stockQuantity: values.stockQuantity,
        isAvailable: values.isAvailable,
        dietaryType: values.dietaryType,
        searchKeywords: keywords,
        isPopular: values.isPopular,
        isBestSeller: values.isBestSeller,
        createdAt: existing?.createdAt || null,
        updatedAt: null,
      };

      if (existing) {
        await updateDoc(doc(db, 'products', draftId), {
          categoryId: values.categoryId,
          categoryName: cat.name,
          name: values.name,
          description: values.description || '',
          imageUrl: resolvedImageUrl,
          imageSourceType: resolvedSourceType,
          galleryImages: cleanGallery,
          sellingPrice: values.sellingPrice,
          mrp: values.mrp,
          discountPercent,
          ...packFields,
          stockQuantity: values.stockQuantity,
          isAvailable: values.isAvailable,
          dietaryType: values.dietaryType,
          searchKeywords: keywords,
          isPopular: values.isPopular,
          isBestSeller: values.isBestSeller,
          updatedAt: serverTimestamp(),
        });

        if (isLowStockQuantity(values.stockQuantity)) {
          await triggerLowStockRefillAlert({
            product: savedProduct,
            nextStock: values.stockQuantity,
            shop: targetShop,
          });
        } else if (isLowStockQuantity(existing.stockQuantity)) {
          await resolveLowStockRefillAlerts(draftId, values.stockQuantity);
        }

        await logAdminAudit({
          action: 'ADMIN_UPDATE_PRODUCT',
          targetCollection: 'products',
          targetId: draftId,
          details: `Admin updated ${values.name} (${packFields.unit}) · ₹${values.sellingPrice} · stock=${values.stockQuantity}.`,
        });
        showToast('success', 'Product updated', `${values.name} saved.`);
      } else {
        await setDoc(doc(db, 'products', draftId), {
          ...savedProduct,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (isLowStockQuantity(values.stockQuantity)) {
          await triggerLowStockRefillAlert({
            product: savedProduct,
            nextStock: values.stockQuantity,
            shop: targetShop,
          });
        }

        await logAdminAudit({
          action: 'ADMIN_CREATE_PRODUCT',
          targetCollection: 'products',
          targetId: draftId,
          details: `Admin added ${values.name} (${packFields.unit}) to ${targetShop?.name || shopId} · ₹${values.sellingPrice} · stock=${values.stockQuantity}.`,
        });
        showToast('success', 'Product created', `${values.name} added to ${targetShop?.name || 'store'}.`);
      }

      onClose();
    } catch (err) {
      showToast('error', 'Save failed', err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={existing ? `Edit ${existing.name}` : 'Add New Product'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-black/8 pb-4">
          <div>
            <h2 className="font-display text-xl font-extrabold text-[#172019]">
              {existing ? `Edit Product · ${existing.name}` : 'Add New Product (Admin)'}
            </h2>
            <p className="text-xs text-neutral-500">
              Manage catalogue details, pricing, unit size, imagery, and live inventory count.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} className="mt-5 space-y-5">
          {/* Target Store Assignment */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172019]">
              Assigned Store / Merchant
            </label>
            {existing ? (
              <div className="rounded-xl border border-black/10 bg-[#F8F9F5] px-3.5 py-2.5 text-xs font-semibold text-[#172019]">
                {targetShop ? `${targetShop.name} · ${targetShop.area} (${targetShop.city || 'Pune'})` : existing.shopId}
                <span className="ml-2 text-[11px] font-normal text-neutral-500">(Store assignment locked on edit)</span>
              </div>
            ) : shops.length === 0 ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                No stores found. Approve a merchant or seed demo stores before adding products.
              </p>
            ) : (
              <select
                value={selectedShopId}
                onChange={(e) => setSelectedShopId(e.target.value)}
                className="w-full rounded-xl border border-black/12 bg-white px-3.5 py-2.5 text-sm font-medium text-[#172019]"
              >
                {shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} · {s.area} ({s.city || 'Pune'})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Product Name</label>
              <input
                {...form.register('name')}
                placeholder="e.g., Hybrid Red Tomatoes"
                className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
              />
              {form.formState.errors.name && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.name.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Category</label>
              <select
                {...form.register('categoryId')}
                className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
              >
                {categories.length === 0 ? (
                  <option value="">No categories available</option>
                ) : (
                  categories.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.name}{!c.isActive ? ' (Hidden)' : ''}
                    </option>
                  ))
                )}
              </select>
              {form.formState.errors.categoryId && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.categoryId.message}</p>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Description</label>
            <textarea
              {...form.register('description')}
              rows={2}
              placeholder="Product details, origin, ingredients, or highlights"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Selling Price (₹)</label>
              <input
                type="number"
                step="0.5"
                {...form.register('sellingPrice', { valueAsNumber: true })}
                className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm"
              />
              {form.formState.errors.sellingPrice && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.sellingPrice.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">MRP (₹)</label>
              <input
                type="number"
                step="0.5"
                {...form.register('mrp', { valueAsNumber: true })}
                className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm"
              />
              {form.formState.errors.mrp && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.mrp.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Inventory Stock Qty</label>
              <input
                type="number"
                min="0"
                {...form.register('stockQuantity', { valueAsNumber: true })}
                className="w-full rounded-xl border border-black/12 px-3 py-2 font-mono text-sm font-bold"
              />
              {form.formState.errors.stockQuantity && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.stockQuantity.message}</p>
              )}
            </div>
          </div>

          {/* Field A: Pack Size & Field B: Measurement Unit */}
          <div className="grid gap-4 rounded-2xl border border-black/10 bg-[#F8F9F5] p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#172019]">
                Field A · Pack Size
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PACK_SIZE_PRESETS.map((preset) => {
                  const active = watchedPackSizeChoice === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        form.setValue('packSizeChoice', preset, { shouldValidate: true });
                        if (preset !== 'custom') {
                          form.setValue('customPackSize', undefined, { shouldValidate: true });
                        }
                      }}
                      className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold ${
                        active ? 'bg-[#172019] text-white' : 'border border-black/12 bg-white text-[#172019]'
                      }`}
                    >
                      {preset === 'custom' ? 'Custom' : preset}
                    </button>
                  );
                })}
              </div>
              {watchedPackSizeChoice === 'custom' && (
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  {...form.register('customPackSize', { valueAsNumber: true })}
                  placeholder="Enter numeric pack size (e.g. 500)"
                  className="mt-2 w-full rounded-xl border border-black/12 bg-white px-3 py-2 font-mono text-sm"
                />
              )}
              {form.formState.errors.customPackSize && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.customPackSize.message}</p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#172019]">
                Field B · Measurement Unit
              </label>
              <div className="flex flex-wrap gap-1.5">
                {UNIT_PRESETS.map((u) => {
                  const active = watchedUnitChoice === u;
                  return (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        form.setValue('unitChoice', u, { shouldValidate: true });
                        if (u !== 'custom') {
                          form.setValue('customUnitLabel', '');
                        }
                      }}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                        active ? 'bg-[#16A34A] text-white' : 'border border-black/12 bg-white text-[#172019]'
                      }`}
                    >
                      {u === 'custom' ? 'Custom' : u}
                    </button>
                  );
                })}
              </div>
              {watchedUnitChoice === 'custom' && (
                <input
                  type="text"
                  {...form.register('customUnitLabel')}
                  placeholder="e.g., pcs, pack, box, bottle, dozen"
                  className="mt-2 w-full rounded-xl border border-black/12 bg-white px-3 py-2 text-sm"
                />
              )}
              {form.formState.errors.customUnitLabel && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.customUnitLabel.message}</p>
              )}
              <p className="mt-2 text-[11px] text-neutral-500">
                Customer display preview: <strong className="text-[#172019]">{formattedPreview}</strong>
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Dietary Preference</label>
              <select
                {...form.register('dietaryType')}
                className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
              >
                <option value="veg">Vegetarian</option>
                <option value="non_veg">Non-Vegetarian</option>
                <option value="na">Non-Food / Stationery / N/A</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Search Keywords (Comma-separated)</label>
              <input
                {...form.register('searchKeywordsText')}
                placeholder="e.g., tomato, fresh, vegetable"
                className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <ProductImageSelector
            merchantId={targetShop?.merchantId || existing?.merchantId || 'admin'}
            productId={draftId}
            primaryUrl={form.watch('imageUrl') || PRODUCT_PRESET_IMAGES[0].url}
            galleryUrls={galleryUrls}
            onChangePrimary={(url) => form.setValue('imageUrl', url)}
            onChangeGallery={setGalleryUrls}
          />

          <div className="flex flex-wrap gap-5 pt-1 text-xs font-semibold">
            <label className="flex items-center gap-2">
              <input type="checkbox" {...form.register('isAvailable')} className="h-4 w-4 accent-[#16A34A]" />
              Available for purchase
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" {...form.register('isPopular')} className="h-4 w-4 accent-[#16A34A]" />
              Popular item
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" {...form.register('isBestSeller')} className="h-4 w-4 accent-[#16A34A]" />
              Best seller
            </label>
          </div>

          <div className="flex justify-end gap-3 border-t border-black/8 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-black/12 px-5 py-2.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || (!existing && shops.length === 0) || categories.length === 0}
              className="rounded-xl bg-[#16A34A] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
            >
              {saving ? 'Saving...' : existing ? 'Save Product Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
