import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  isLowStockQuantity,
  resolveLowStockRefillAlerts,
  triggerLowStockRefillAlert,
} from '../../lib/alerts';
import { logAdminAudit } from '../../lib/firestore';
import {
  downloadBulkProductTemplate,
  parseBulkProductFile,
  type ParsedBulkProductRow,
} from '../../utils/bulkProductImport';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency } from '../../utils/geo';
import type { Category, Product, Shop } from '../../types';

interface BulkProductUploadModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'merchant' | 'admin';
  shops: Shop[];
  defaultShopId?: string;
  categories: Category[];
  products: Product[];
  onCompleted?: () => void;
}

export const BulkProductUploadModal: React.FC<BulkProductUploadModalProps> = ({
  open,
  onClose,
  mode,
  shops,
  defaultShopId = '',
  categories,
  products,
  onCompleted,
}) => {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedShopId, setSelectedShopId] = useState(
    defaultShopId || shops[0]?.shopId || ''
  );
  const [parsedRows, setParsedRows] = useState<ParsedBulkProductRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);

  const activeShop = useMemo(
    () => shops.find((s) => s.shopId === selectedShopId) || shops[0] || null,
    [shops, selectedShopId]
  );

  const shopProducts = useMemo(
    () => (activeShop ? products.filter((p) => p.shopId === activeShop.shopId) : []),
    [products, activeShop]
  );

  const authorizedCategories = useMemo(() => {
    if (!activeShop || mode === 'admin') return categories.filter((c) => c.isActive);
    return categories.filter(
      (c) =>
        c.isActive &&
        (c.visibility !== 'selected_merchants' ||
          (c.allowedMerchantIds || []).includes(activeShop.merchantId))
    );
  }, [categories, activeShop, mode]);

  if (!open) return null;

  const validRows = parsedRows.filter((r) => r.action !== 'invalid');
  const invalidRows = parsedRows.filter((r) => r.action === 'invalid');
  const createCount = parsedRows.filter((r) => r.action === 'create').length;
  const updateCount = parsedRows.filter((r) => r.action === 'update').length;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeShop) return;
    setParsing(true);
    setFileName(file.name);
    try {
      const rows = await parseBulkProductFile({
        file,
        categories: authorizedCategories.length > 0 ? authorizedCategories : categories,
        existingShopProducts: shopProducts,
      });
      setParsedRows(rows);
    } catch (err) {
      showToast(
        'error',
        'Could not parse file',
        err instanceof Error ? err.message : 'Ensure file is .xlsx, .xls, or .csv.'
      );
      setParsedRows([]);
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCommit = async () => {
    if (!activeShop || validRows.length === 0) return;
    setCommitting(true);
    try {
      const existingMap = new Map(shopProducts.map((p) => [p.productId, p]));
      const chunkSize = 250;
      const alertTasks: Array<{ row: ParsedBulkProductRow; isCreate: boolean }> = [];

      for (let i = 0; i < validRows.length; i += chunkSize) {
        const chunk = validRows.slice(i, i + chunkSize);
        const batch = writeBatch(db);

        for (const row of chunk) {
          const ref = doc(db, 'products', row.productId);
          const keywords = Array.from(
            new Set([
              ...row.name.toLowerCase().split(/\s+/).filter(Boolean),
              ...row.categoryName.toLowerCase().split(/\s+/).filter(Boolean),
              row.unit.toLowerCase(),
            ])
          ).slice(0, 15);

          const prev = existingMap.get(row.productId);
          const payload: Record<string, unknown> = {
            productId: row.productId,
            shopId: activeShop.shopId,
            merchantId: activeShop.merchantId,
            ownerId: activeShop.ownerId,
            categoryId: row.categoryId,
            categoryName: row.categoryName,
            name: row.name,
            description: row.description,
            imageUrl: row.imageUrl,
            imageSourceType: row.imageUrl.startsWith('/products/') ? 'preset' : 'url',
            sellingPrice: row.sellingPrice,
            mrp: row.mrp,
            discountPercent: row.discountPercent,
            unit: row.unit,
            packSize: row.packSize,
            unitType: row.unitType,
            isCustomPackSize: ![1, 25, 50, 100].includes(row.packSize),
            stockQuantity: row.stockQuantity,
            isAvailable: row.isAvailable,
            dietaryType: row.dietaryType,
            searchKeywords: keywords,
            isPopular: prev?.isPopular ?? false,
            isBestSeller: prev?.isBestSeller ?? false,
            updatedAt: serverTimestamp(),
          };

          if (prev) {
            payload.createdAt = prev.createdAt || serverTimestamp();
            if (prev.isDemo) payload.isDemo = true;
            batch.set(ref, payload, { merge: true });
          } else {
            payload.createdAt = serverTimestamp();
            if (activeShop.isDemo) payload.isDemo = true;
            batch.set(ref, payload);
          }

          alertTasks.push({ row, isCreate: !prev });
        }

        await batch.commit();
      }

      // Process refill alerts & audit log outside batch
      for (const { row } of alertTasks) {
        if (isLowStockQuantity(row.stockQuantity)) {
          try {
            await triggerLowStockRefillAlert({
              product: {
                productId: row.productId,
                shopId: activeShop.shopId,
                name: row.name,
                categoryId: row.categoryId,
                categoryName: row.categoryName,
                unit: row.unit,
                imageUrl: row.imageUrl,
                sellingPrice: row.sellingPrice,
                mrp: row.mrp,
                stockQuantity: row.stockQuantity,
                isAvailable: row.isAvailable,
                dietaryType: row.dietaryType,
                merchantId: activeShop.merchantId,
                ownerId: activeShop.ownerId,
                createdAt: null,
                updatedAt: null,
              },
              nextStock: row.stockQuantity,
              shop: activeShop,
              recipientEmail: '',
            });
          } catch {
            // Best-effort alert notification
          }
        } else {
          try {
            await resolveLowStockRefillAlerts(row.productId, row.stockQuantity);
          } catch {
            // Ignore cleanup failure
          }
        }
      }

      if (mode === 'admin') {
        await logAdminAudit({
          action: 'BULK_INVENTORY_UPLOAD',
          targetCollection: 'products',
          targetId: activeShop.shopId,
          details: `Bulk uploaded ${createCount} new and ${updateCount} updated SKUs to ${activeShop.name}`,
        });
      }

      showToast(
        'success',
        'Bulk upload complete',
        `${createCount} created, ${updateCount} updated in ${activeShop.name}.`
      );
      setParsedRows([]);
      setFileName('');
      onCompleted?.();
      onClose();
    } catch (err) {
      showToast(
        'error',
        'Bulk upload failed',
        err instanceof Error ? err.message : 'Unable to save rows to Firestore.'
      );
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bulk Excel and CSV Inventory Upload"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-black/8 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#16A34A]/10 text-[#16A34A]">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#172019]">
                Bulk Upload Products &amp; Stock (.xlsx, .xls, .csv)
              </h2>
              <p className="text-xs text-neutral-500">
                Add new SKUs or update stock &amp; prices in bulk. SKUs under 10 units automatically trigger refill alerts.
              </p>
            </div>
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

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#172019]">
                Target Dark Store
              </label>
              <select
                value={activeShop?.shopId || ''}
                disabled={mode === 'merchant' && shops.length <= 1}
                onChange={(e) => {
                  setSelectedShopId(e.target.value);
                  setParsedRows([]);
                }}
                className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-sm font-medium focus:border-[#16A34A] focus:outline-none disabled:bg-neutral-100"
              >
                {shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} ({s.area})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#172019]">
                1. Download Sample / Current Store Sheet
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadBulkProductTemplate({
                      format: 'xlsx',
                      shop: activeShop,
                      categories: authorizedCategories,
                      existingProducts: shopProducts,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 bg-[#F8F9F5] px-3.5 py-2.5 text-xs font-bold text-[#172019] hover:bg-neutral-100"
                >
                  <Download className="h-3.5 w-3.5 text-[#16A34A]" />
                  Download .xlsx Template
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadBulkProductTemplate({
                      format: 'csv',
                      shop: activeShop,
                      categories: authorizedCategories,
                      existingProducts: shopProducts,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 bg-[#F8F9F5] px-3.5 py-2.5 text-xs font-bold text-[#172019] hover:bg-neutral-100"
                >
                  <Download className="h-3.5 w-3.5 text-[#16A34A]" />
                  Download .csv Template
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border-2 border-dashed border-[#16A34A]/35 bg-[#F8F9F5] p-6 text-center">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <Upload className="mx-auto h-7 w-7 text-[#16A34A]" />
            <p className="mt-2 text-sm font-bold text-[#172019]">
              {fileName ? `Selected: ${fileName}` : '2. Choose an .xlsx, .xls, or .csv spreadsheet'}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              Columns: name, category, sellingPrice, mrp, unit, stockQuantity, dietaryType, isAvailable, productId (optional for updates)
            </p>
            <button
              type="button"
              disabled={!activeShop || parsing}
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 rounded-xl bg-[#172019] px-5 py-2.5 text-xs font-bold text-white hover:bg-black disabled:opacity-50"
            >
              {parsing ? 'Reading spreadsheet…' : 'Choose Excel / CSV File'}
            </button>
          </div>

          {parsedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded-lg bg-[#16A34A]/10 px-3 py-1.5 font-bold text-[#16A34A]">
                  New SKUs: {createCount}
                </span>
                <span className="rounded-lg bg-blue-50 px-3 py-1.5 font-bold text-blue-700">
                  Updates: {updateCount}
                </span>
                {invalidRows.length > 0 && (
                  <span className="rounded-lg bg-red-50 px-3 py-1.5 font-bold text-red-700">
                    Invalid / Skipped: {invalidRows.length}
                  </span>
                )}
              </div>

              <div className="max-h-64 overflow-auto rounded-2xl border border-black/8">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-black/8 bg-[#F8F9F5] text-neutral-500">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Price / MRP</th>
                      <th className="px-3 py-2">Unit</th>
                      <th className="px-3 py-2">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/6">
                    {parsedRows.map((row) => (
                      <tr key={`${row.rowNumber}_${row.name}`} className={row.action === 'invalid' ? 'bg-red-50/40' : ''}>
                        <td className="px-3 py-2 font-mono">{row.rowNumber}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              row.action === 'create'
                                ? 'bg-[#16A34A]/10 text-[#16A34A]'
                                : row.action === 'update'
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {row.action}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-[#172019]">{row.name}</p>
                          {row.error && <p className="text-[11px] text-red-600">{row.error}</p>}
                        </td>
                        <td className="px-3 py-2 text-neutral-600">{row.categoryName || '—'}</td>
                        <td className="px-3 py-2 font-mono">
                          {formatCurrency(row.sellingPrice)} / {formatCurrency(row.mrp)}
                        </td>
                        <td className="px-3 py-2">{row.unit}</td>
                        <td className="px-3 py-2 font-mono font-bold">
                          {row.stockQuantity}
                          {row.stockQuantity < 10 && row.action !== 'invalid' && (
                            <span className="ml-1 text-[10px] text-amber-600">(&lt;10 alert)</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-black/8 bg-[#F8F9F5] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-black/12 bg-white px-4 py-2.5 text-xs font-bold text-[#172019]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={committing || validRows.length === 0 || !activeShop}
            onClick={handleCommit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {committing
              ? 'Importing rows…'
              : `Commit ${validRows.length} Valid Row${validRows.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
