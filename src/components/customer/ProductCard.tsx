import React from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus, Store } from 'lucide-react';
import { useCart } from '../../contexts/CartContext';
import { formatCurrency } from '../../utils/geo';
import { formatProductPack } from '../../utils/productUnits';
import { ProductImage } from '../common/ProductImage';
import type { Product, Shop } from '../../types';

interface ProductCardProps {
  product: Product;
  shop?: Shop;
  onFindAlternatives?: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product, shop, onFindAlternatives }) => {
  const { cart, addToCart, updateQuantity, markProductViewed } = useCart();
  const cartItem = cart.items.find((i) => i.productId === product.productId);
  const qtyInCart = cartItem?.quantity || 0;
  const outOfStock = !product.isAvailable || product.stockQuantity <= 0;
  const shopClosed = shop ? !shop.isOpen : false;
  const discountPct =
    product.mrp > product.sellingPrice
      ? Math.round(((product.mrp - product.sellingPrice) / product.mrp) * 100)
      : 0;

  return (
    <div className="group flex flex-col justify-between rounded-2xl border border-black/8 bg-white p-3.5 transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-sm">
      <div>
        <Link
          to={`/customer/products/${product.productId}`}
          onClick={() => markProductViewed(product.productId)}
          className="block overflow-hidden rounded-xl bg-[#F8F9F5]"
        >
          <ProductImage
            src={product.imageUrl}
            alt={product.name}
            className="aspect-[4/3] w-full transition-transform duration-200 group-hover:scale-[1.02]"
          />
        </Link>

        <div className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-neutral-500">
          {product.dietaryType !== 'na' && (
            <span
              title={product.dietaryType === 'veg' ? 'Vegetarian' : 'Non-Vegetarian'}
              className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                product.dietaryType === 'veg' ? 'border-[#16A34A]' : 'border-red-600'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  product.dietaryType === 'veg' ? 'bg-[#16A34A]' : 'bg-red-600'
                }`}
              />
            </span>
          )}
          <span className="truncate">{formatProductPack(product)}</span>
          {discountPct > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#16A34A] whitespace-nowrap">{discountPct}% off</span>
            </>
          )}
        </div>

        <Link
          to={`/customer/products/${product.productId}`}
          onClick={() => markProductViewed(product.productId)}
          className="mt-1 block line-clamp-2 font-display text-sm font-bold leading-snug text-[#172019] hover:text-[#16A34A]"
        >
          {product.name}
        </Link>

        {product.description && (
          <p className="mt-1 line-clamp-1 text-[11px] text-neutral-500" title={product.description}>
            {product.description}
          </p>
        )}

        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[#F8F9F5] px-2 py-1 text-[11px]">
          {shop ? (
            <Link
              to={`/customer/shops/${shop.shopId}`}
              className="inline-flex min-w-0 items-center gap-1 font-semibold text-[#172019] hover:text-[#16A34A] hover:underline"
              title={`Pickup from ${shop.name}${shop.area ? ` (${shop.area})` : ''}`}
            >
              <Store className="h-3 w-3 shrink-0 text-[#16A34A]" />
              <span className="truncate">
                {shop.name}
                {shop.area ? ` · ${shop.area}` : ''}
              </span>
            </Link>
          ) : (
            <span />
          )}
          <span
            className={`shrink-0 font-mono font-semibold tabular-nums whitespace-nowrap ${
              outOfStock
                ? 'text-red-600'
                : product.stockQuantity < 10
                ? 'text-amber-700'
                : 'text-[#16A34A]'
            }`}
          >
            {outOfStock ? '0 left' : `${product.stockQuantity} left`}
          </span>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-black/5">
        <div className="min-w-0">
          <div className="font-mono text-sm font-bold text-[#172019] tabular-nums">
            {formatCurrency(product.sellingPrice)}
          </div>
          {product.mrp > product.sellingPrice && (
            <div className="font-mono text-[11px] text-neutral-400 line-through tabular-nums">
              {formatCurrency(product.mrp)}
            </div>
          )}
        </div>

        {outOfStock || shopClosed ? (
          onFindAlternatives ? (
            <button
              type="button"
              onClick={() => onFindAlternatives(product)}
              className="min-h-[34px] rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              Other Shops
            </button>
          ) : (
            <span className="text-[11px] font-semibold text-neutral-400 whitespace-nowrap">
              {shopClosed ? 'Store closed' : 'Sold out'}
            </span>
          )
        ) : qtyInCart > 0 ? (
          <div className="inline-flex h-9 items-center rounded-xl bg-[#16A34A] text-white shadow-xs">
            <button
              type="button"
              aria-label={`Decrease quantity of ${product.name}`}
              onClick={() => updateQuantity(product.productId, qtyInCart - 1, shop?.shopId)}
              className="flex h-9 w-8 items-center justify-center rounded-l-xl hover:bg-[#15803D]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 font-mono text-xs font-bold tabular-nums">{qtyInCart}</span>
            <button
              type="button"
              aria-label={`Increase quantity of ${product.name}`}
              onClick={() => {
                if (shop) addToCart(product, shop);
              }}
              className="flex h-9 w-8 items-center justify-center rounded-r-xl hover:bg-[#15803D]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!shop}
            onClick={() => {
              if (shop) addToCart(product, shop);
            }}
            className="min-h-[36px] rounded-xl border border-[#16A34A] bg-white px-3.5 py-1.5 text-xs font-bold text-[#16A34A] transition-colors hover:bg-[#16A34A] hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            Add
          </button>
        )}
      </div>
    </div>
  );
};
