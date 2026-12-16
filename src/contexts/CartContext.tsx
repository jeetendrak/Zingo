import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { DEFAULT_PUNE_LOCATION } from '../constants/locations';
import type { CartItem, Product, Shop } from '../types';

export interface SelectedLocation {
  label: string;
  addressText: string;
  city: string;
  pincode?: string;
  lat: number;
  lng: number;
}

interface SwitchShopPrompt {
  currentShopName: string;
  newShop: Shop;
  pendingProduct: Product;
}

interface CartState {
  shopId: string;
  shopName: string;
  items: CartItem[];
  couponCode: string;
}

interface CartContextValue {
  cart: CartState;
  totalItems: number;
  itemSubtotal: number;
  selectedLocation: SelectedLocation;
  setSelectedLocation: (loc: SelectedLocation) => void;
  recentlyViewedIds: string[];
  markProductViewed: (productId: string) => void;
  addToCart: (product: Product, shop: Shop) => Promise<void>;
  updateQuantity: (productId: string, quantity: number) => Promise<void>;
  applyCouponCode: (code: string) => Promise<void>;
  clearCart: () => Promise<void>;
  switchShopPrompt: SwitchShopPrompt | null;
  confirmSwitchShop: () => Promise<void>;
  cancelSwitchShop: () => void;
}

const GUEST_CART_KEY = 'zingo_guest_cart_v1';
const LOCATION_KEY = 'zingo_selected_location_v2';
const RECENT_KEY = 'zingo_recent_products_v1';

const DEFAULT_LOCATION: SelectedLocation = DEFAULT_PUNE_LOCATION;

const EMPTY_CART: CartState = {
  shopId: '',
  shopName: '',
  items: [],
  couponCode: '',
};

const CartContext = createContext<CartContextValue | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authReady } = useAuth();
  const { showToast } = useToast();

  const [cart, setCart] = useState<CartState>(() => {
    try {
      const saved = localStorage.getItem(GUEST_CART_KEY);
      return saved ? (JSON.parse(saved) as CartState) : EMPTY_CART;
    } catch {
      return EMPTY_CART;
    }
  });

  const [selectedLocation, setSelectedLocationState] = useState<SelectedLocation>(() => {
    try {
      const saved = localStorage.getItem(LOCATION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as SelectedLocation;
        return {
          ...DEFAULT_LOCATION,
          ...parsed,
        };
      }
      return DEFAULT_LOCATION;
    } catch {
      return DEFAULT_LOCATION;
    }
  });

  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [switchShopPrompt, setSwitchShopPrompt] = useState<SwitchShopPrompt | null>(null);

  const setSelectedLocation = useCallback((loc: SelectedLocation) => {
    setSelectedLocationState(loc);
    try {
      localStorage.setItem(LOCATION_KEY, JSON.stringify(loc));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const markProductViewed = useCallback((productId: string) => {
    setRecentlyViewedIds((prev) => {
      const next = [productId, ...prev.filter((id) => id !== productId)].slice(0, 10);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const persistCart = useCallback(
    async (next: CartState) => {
      setCart(next);
      try {
        localStorage.setItem(GUEST_CART_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }

      if (user && user.emailVerified) {
        try {
          const payload: Record<string, unknown> = {
            userId: user.uid,
            items: next.items,
            updatedAt: serverTimestamp(),
          };
          if (next.shopId) payload.shopId = next.shopId;
          if (next.shopName) payload.shopName = next.shopName;
          if (next.couponCode) payload.couponCode = next.couponCode;
          await setDoc(doc(db, 'carts', user.uid), payload);
        } catch {
          // Handled silently if offline; local state preserved
        }
      }
    },
    [user]
  );

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;

    const unsub = onSnapshot(
      doc(db, 'carts', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const remoteItems = Array.isArray(data.items) ? (data.items as CartItem[]) : [];
          setCart({
            shopId: (data.shopId as string) || '',
            shopName: (data.shopName as string) || '',
            items: remoteItems,
            couponCode: (data.couponCode as string) || '',
          });
        }
      },
      () => {
        // Listener fallback
      }
    );

    return unsub;
  }, [authReady, user]);

  const addToCart = useCallback(
    async (product: Product, shop: Shop) => {
      if (!product.isAvailable || product.stockQuantity <= 0) {
        showToast('error', 'Out of stock', `${product.name} is currently unavailable.`);
        return;
      }
      if (!shop.isOpen || shop.deliveryAvailable === false) {
        showToast('error', 'Store unavailable', `${shop.name} is currently closed or delivery is paused.`);
        return;
      }

      if (cart.items.length > 0 && cart.shopId && cart.shopId !== shop.shopId) {
        setSwitchShopPrompt({
          currentShopName: cart.shopName || 'another store',
          newShop: shop,
          pendingProduct: product,
        });
        return;
      }

      const existing = cart.items.find((i) => i.productId === product.productId);
      const nextQty = (existing?.quantity || 0) + 1;
      if (nextQty > product.stockQuantity) {
        showToast('error', 'Stock limit reached', `Only ${product.stockQuantity} units available.`);
        return;
      }

      const nextItems = existing
        ? cart.items.map((i) =>
            i.productId === product.productId
              ? { ...i, quantity: nextQty, sellingPrice: product.sellingPrice, mrp: product.mrp }
              : i
          )
        : [
            ...cart.items,
            {
              productId: product.productId,
              name: product.name,
              unit: product.unit,
              ...(product.packSize ? { packSize: product.packSize } : {}),
              ...(product.unitType ? { unitType: product.unitType } : {}),
              sellingPrice: product.sellingPrice,
              mrp: product.mrp,
              imageUrl: product.imageUrl || '',
              quantity: 1,
            },
          ];

      await persistCart({
        shopId: shop.shopId,
        shopName: shop.name,
        items: nextItems,
        couponCode: cart.couponCode,
      });
      showToast('success', 'Added to cart', `${product.name} · ${shop.name}`);
    },
    [cart, persistCart, showToast]
  );

  const updateQuantity = useCallback(
    async (productId: string, quantity: number) => {
      const nextItems =
        quantity <= 0
          ? cart.items.filter((i) => i.productId !== productId)
          : cart.items.map((i) => (i.productId === productId ? { ...i, quantity } : i));

      await persistCart({
        shopId: nextItems.length === 0 ? '' : cart.shopId,
        shopName: nextItems.length === 0 ? '' : cart.shopName,
        items: nextItems,
        couponCode: nextItems.length === 0 ? '' : cart.couponCode,
      });
    },
    [cart, persistCart]
  );

  const applyCouponCode = useCallback(
    async (code: string) => {
      await persistCart({
        ...cart,
        couponCode: code.trim().toUpperCase(),
      });
    },
    [cart, persistCart]
  );

  const clearCart = useCallback(async () => {
    await persistCart(EMPTY_CART);
  }, [persistCart]);

  const confirmSwitchShop = useCallback(async () => {
    if (!switchShopPrompt) return;
    const { newShop, pendingProduct } = switchShopPrompt;
    setSwitchShopPrompt(null);
    await persistCart({
      shopId: newShop.shopId,
      shopName: newShop.name,
      items: [
        {
          productId: pendingProduct.productId,
          name: pendingProduct.name,
          unit: pendingProduct.unit,
          ...(pendingProduct.packSize ? { packSize: pendingProduct.packSize } : {}),
          ...(pendingProduct.unitType ? { unitType: pendingProduct.unitType } : {}),
          sellingPrice: pendingProduct.sellingPrice,
          mrp: pendingProduct.mrp,
          imageUrl: pendingProduct.imageUrl || '',
          quantity: 1,
        },
      ],
      couponCode: '',
    });
    showToast('success', 'Switched store', `Started a new cart at ${newShop.name}.`);
  }, [switchShopPrompt, persistCart, showToast]);

  const cancelSwitchShop = useCallback(() => {
    setSwitchShopPrompt(null);
  }, []);

  const totalItems = cart.items.reduce((sum, i) => sum + i.quantity, 0);
  const itemSubtotal =
    Math.round(cart.items.reduce((sum, i) => sum + i.sellingPrice * i.quantity, 0) * 100) / 100;

  return (
    <CartContext.Provider
      value={{
        cart,
        totalItems,
        itemSubtotal,
        selectedLocation,
        setSelectedLocation,
        recentlyViewedIds,
        markProductViewed,
        addToCart,
        updateQuantity,
        applyCouponCode,
        clearCart,
        switchShopPrompt,
        confirmSwitchShop,
        cancelSwitchShop,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
