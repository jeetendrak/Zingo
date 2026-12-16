import React, { useEffect } from 'react';
import { Clock, Info, Store, X } from 'lucide-react';
import { formatCurrency } from '../../utils/geo';
import { formatProductPack } from '../../utils/productUnits';
import { ProductImage } from '../common/ProductImage';
import type { SeparateOrderPrompt } from '../../contexts/CartContext';

interface SeparateOrderModalProps {
  prompt: SeparateOrderPrompt | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const SeparateOrderModal: React.FC<SeparateOrderModalProps> = ({
  prompt,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!prompt) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prompt, onCancel]);

  if (!prompt) return null;

  const {
    reason,
    existingShopNames,
    sourceShopName,
    sourceProductName,
    newShop,
    pendingProduct,
    matchLabel,
    etaMins,
  } = prompt;

  const existingLabel =
    existingShopNames.length > 0
      ? existingShopNames.join(', ')
      : sourceShopName || 'your current shop';

  const isAltPrompt = reason === 'unavailable_alternative';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="separate-order-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-black/10 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD600]/30 px-2.5 py-1 text-[11px] font-bold text-[#172019]">
              <Store className="h-3.5 w-3.5 text-[#16A34A]" />
              {isAltPrompt ? 'Nearby Shop Suggestion' : 'Separate Store Order'}
            </span>
            <h3
              id="separate-order-title"
              className="mt-2 font-display text-lg font-extrabold text-[#172019]"
            >
              {isAltPrompt
                ? 'Product available at another nearby shop!'
                : 'Product from a different shop'}
            </h3>
            <p className="mt-1 text-xs text-neutral-600">
              {isAltPrompt && sourceShopName ? (
                <>
                  <strong>{sourceProductName || pendingProduct.name}</strong> is currently
                  unavailable at <strong>{sourceShopName}</strong>. However, it is available at:
                </>
              ) : (
                <>
                  Your cart currently has items from <strong>{existingLabel}</strong>. You are
                  adding an item from:
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3.5 rounded-2xl border border-black/8 bg-[#F8F9F5] p-3.5">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-white">
            <ProductImage
              src={pendingProduct.imageUrl}
              alt={pendingProduct.name}
              className="h-full w-full"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#16A34A]">{newShop.name}</span>
              {matchLabel && (
                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#172019] border border-black/10">
                  {matchLabel}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate font-display text-sm font-bold text-[#172019]">
              {pendingProduct.name}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-600">
              <span>Pack: {formatProductPack(pendingProduct)}</span>
              <span>·</span>
              <span className="font-mono font-bold text-[#172019]">
                {formatCurrency(pendingProduct.sellingPrice)}
              </span>
              {typeof etaMins === 'number' && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
                    <Clock className="h-3 w-3" />
                    {etaMins} mins
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
          <p className="flex items-center gap-1.5 font-bold">
            <Info className="h-4 w-4 shrink-0 text-amber-700" />
            IMPORTANT NOTICE
          </p>
          <p className="mt-1">
            This product is available from a different shop. Adding it will create a separate order
            with a separate delivery.{' '}
            {existingShopNames.length > 0
              ? `Your existing order from ${existingLabel} will remain unchanged.`
              : 'Your current store items will remain unchanged.'}
          </p>
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-black/15 bg-white px-4 py-2.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
          >
            Continue with Existing Order
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D]"
          >
            Add to Separate Order
          </button>
        </div>
      </div>
    </div>
  );
};
