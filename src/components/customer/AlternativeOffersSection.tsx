import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, Store } from 'lucide-react';
import { formatCurrency } from '../../utils/geo';
import { formatProductPack } from '../../utils/productUnits';
import { ProductImage } from '../common/ProductImage';
import type { AlternativeProductMatch } from '../../utils/multiMerchant';

interface AlternativeOffersSectionProps {
  title: string;
  subtitle?: string;
  matches: AlternativeProductMatch[];
  onSelectMatch: (match: AlternativeProductMatch) => void;
  activeCartShopIds?: string[];
}

export const AlternativeOffersSection: React.FC<AlternativeOffersSectionProps> = ({
  title,
  subtitle,
  matches,
  onSelectMatch,
  activeCartShopIds = [],
}) => {
  if (matches.length === 0) return null;

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#172019]">
            <Store className="h-4 w-4 text-[#16A34A]" />
            <span>{title}</span>
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-neutral-600">{subtitle}</p>}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {matches.map((match) => {
          const alreadyInShopGroup = activeCartShopIds.includes(match.shop.shopId);
          return (
            <div
              key={`${match.shop.shopId}_${match.product.productId}`}
              className="flex flex-col justify-between rounded-2xl border border-black/8 bg-white p-3.5"
            >
              <div className="flex gap-3">
                <Link
                  to={`/customer/products/${match.product.productId}`}
                  className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[#F8F9F5]"
                >
                  <ProductImage
                    src={match.product.imageUrl}
                    alt={match.product.name}
                    className="h-full w-full"
                  />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        match.matchType === 'exact'
                          ? 'bg-[#16A34A]/12 text-[#16A34A]'
                          : match.matchType === 'same_brand_pack'
                          ? 'bg-[#FFD600]/30 text-[#172019]'
                          : 'bg-neutral-100 text-neutral-700'
                      }`}
                    >
                      {match.matchLabel}
                    </span>
                    <span className="truncate text-[11px] font-semibold text-neutral-600">
                      {match.shop.name}
                    </span>
                  </div>
                  <Link
                    to={`/customer/products/${match.product.productId}`}
                    className="mt-1 block truncate font-display text-sm font-bold text-[#172019] hover:text-[#16A34A]"
                  >
                    {match.product.name}
                  </Link>
                  <p className="text-[11px] text-neutral-500">
                    {formatProductPack(match.product)} ·{' '}
                    <span className="font-semibold text-[#16A34A]">
                      {match.product.stockQuantity} in stock
                    </span>
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-black/6 pt-2.5">
                <div>
                  <p className="font-mono text-sm font-bold text-[#172019] tabular-nums">
                    {formatCurrency(match.product.sellingPrice)}
                  </p>
                  <p className="inline-flex items-center gap-1 text-[11px] text-neutral-500">
                    <Clock className="h-3 w-3 text-[#16A34A]" />
                    <span>
                      {match.etaMins} mins · {match.distanceKm.toFixed(1)} km
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectMatch(match)}
                  className="min-h-[36px] rounded-xl bg-[#16A34A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#15803D] whitespace-nowrap"
                >
                  {alreadyInShopGroup ? 'Add to Shop Order' : 'Add to Separate Order'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
