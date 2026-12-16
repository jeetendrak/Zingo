import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { DEFAULT_PUNE_LOCATION } from '../constants/locations';
import { flattenMerchantGroups, groupCartItemsByShop } from '../utils/multiMerchant';
import type { CartItem, MerchantCartGroup, Product, Shop } from '../types';

export interface SelectedLocation {
  label: string;
  addressText: string;
  city: string;
  pincode?: string;
  lat: number;
  lng: number;
}

export interface SeparateOrderPrompt {
  reason: 'unavailable_alternative' | 'different_shop';
  existingShopNames: string[];
  sourceShopName?: string;
  sourceProductName?: string;
  newShop: Shop;
  pendingProduct: Product;
  matchLabel?: string;
  etaMins?: number;
  distanceKm?: number;
}

interface AddToCartOptions {
  bypassPrompt?: boolean;
  sourceShopName?: string;
  sourceProductName?: string;
  matchLabel?: string;
  etaMins?: number;
  distanceKm?: number;
}

interface CartState {
  shopId: string;
  shopName: string;
  items: CartItem[];
  couponCode: string;
  groups: MerchantCartGroup[];
}

interface CartContextValue {
  cart: CartState;
  merchantGroups: MerchantCartGroup[];
  totalItems: number;
  itemSubtotal: number;
  selectedLocation: SelectedLocation;
  setSelectedLocation: (loc: SelectedLocation) => void;
  recentlyViewedIds: string[];
  markProductViewed: (productId: string) => void;
  addToCart: (product: Product, shop: Shop, options?: AddToCartOptions) => Promise<void>;
  addBatchToShopGroup: (products: Array<{ product: Product; quantity?: number }>, shop: Shop) => Promise<void>;
  updateQuantity: (productId: string, quantity: number, shopId?: string) => Promise<void>;
  applyCouponCode: (code: string, shopId?: string) => Promise<void>;
  removeShopGroup: (shopId: string) => Promise<void>;
  removeShopsFromCart: (shopIds: string[]) => Promise<void>;
  clearCart: () => Promise<void>;
  separateOrderPrompt: SeparateOrderPrompt | null;
  openSeparateOrderPrompt: (prompt: SeparateOrderPrompt) => void;
  confirmSeparateOrder: () => Promise<void>;
  dismissSeparateOrder: () => void;
  isSuggestionDismissed: (productId: string, shopId: string) => boolean;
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
  groups: [],
};

function buildCartStateFromGroups(groups: MerchantCartGroup[]): CartState {
  const cleanGroups = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => i.quantity > 0),
    }))
    .filter((g) => g.items.length > 0);

  if (cleanGroups.length === 0) {
    return EMPTY_CART;
  }

  const primary = cleanGroups[0];
  return {
    shopId: primary.shopId,
    shopName: primary.shopName,
    items: flattenMerchantGroups(cleanGroups),
    couponCode: primary.couponCode || '',
    groups: cleanGroups,
  };
}

function hydrateCartState(raw: Partial<CartState> | null | undefined): CartState {
  if (!raw) return EMPTY_CART;
  if (Array.isArray(raw.groups) && raw.groups.length > 0) {
    return buildCartStateFromGroups(raw.groups);
  }
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  if (rawItems.length === 0) return EMPTY_CART;

  const couponMap: Record<string, string> = {};
  for (const item of rawItems) {
    const withCoupon = item as CartItem & { groupCouponCode?: string };
    if (withCoupon.shopId && withCoupon.groupCouponCode) {
      couponMap[withCoupon.shopId] = withCoupon.groupCouponCode;
    }
  }

  const groups = groupCartItemsByShop({
    items: rawItems.map((i) => {
      const clean = { ...i } as CartItem & { groupCouponCode?: string };
      delete clean.groupCouponCode;
      return clean;
    }),
    fallbackShopId: raw.shopId || '',
    fallbackShopName: raw.shopName || '',
    couponCodesByShop: couponMap,
    legacyCouponCode: raw.couponCode || '',
  });
  return buildCartStateFromGroups(groups);
}

const CartContext = createContext<CartContextValue | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authReady } = useAuth();
  const { showToast } = useToast();

  const [cart, setCart] = useState<CartState>(() => {
    try {
      const saved = localStorage.getItem(GUEST_CART_KEY);
      return saved ? hydrateCartState(JSON.parse(saved) as Partial<CartState>) : EMPTY_CART;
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

  const [separateOrderPrompt, setSeparateOrderPrompt] = useState<SeparateOrderPrompt | null>(null);
  const [dismissedKeys, setDismissedKeys] = useState<string[]>([]);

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

  const persistGroups = useCallback(
    async (groups: MerchantCartGroup[]) => {
      const next = buildCartStateFromGroups(groups);
      setCart(next);
      try {
        localStorage.setItem(GUEST_CART_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }

      if (user && user.emailVerified) {
        try {
          // Encode per-group coupon safely on the first item of each group so Firestore carts/{userId}
          // stays 100% compliant with existing security rules without requiring schema changes.
          const encodedItems = next.groups.flatMap((group) =>
            group.items.map((item, idx) => ({
              ...item,
              shopId: group.shopId,
              shopName: group.shopName,
              ...(idx === 0 && group.couponCode ? { groupCouponCode: group.couponCode } : {}),
            }))
          );

          const payload: Record<string, unknown> = {
            userId: user.uid,
            items: encodedItems.slice(0, 50),
            updatedAt: serverTimestamp(),
          };
          if (next.shopId) payload.shopId = next.shopId;
          if (next.shopName) payload.shopName = next.shopName.slice(0, 120);
          if (next.couponCode) payload.couponCode = next.couponCode.slice(0, 40);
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
          setCart((prev) => {
            // Merge local group coupons if Firestore doc doesn't specify them yet
            const hydrated = hydrateCartState({
              shopId: (data.shopId as string) || '',
              shopName: (data.shopName as string) || '',
              items: remoteItems,
              couponCode: (data.couponCode as string) || '',
            });
            if (hydrated.groups.length === 0) return EMPTY_CART;
            const mergedGroups = hydrated.groups.map((g) => {
              if (g.couponCode) return g;
              const prevMatch = prev.groups.find((pg) => pg.shopId === g.shopId);
              return prevMatch?.couponCode ? { ...g, couponCode: prevMatch.couponCode } : g;
            });
            return buildCartStateFromGroups(mergedGroups);
          });
        }
      },
      () => {
        // Listener fallback
      }
    );

    return unsub;
  }, [authReady, user]);

  const addItemIntoGroup = useCallback(
    async (product: Product, shop: Shop, qtyDelta = 1) => {
      const existingGroup = cart.groups.find((g) => g.shopId === shop.shopId);
      const existingItem = existingGroup?.items.find((i) => i.productId === product.productId);
      const nextQty = (existingItem?.quantity || 0) + qtyDelta;

      if (nextQty > product.stockQuantity) {
        showToast('error', 'Stock limit reached', `Only ${product.stockQuantity} units available.`);
        return;
      }

      const newItem: CartItem = {
        productId: product.productId,
        shopId: shop.shopId,
        shopName: shop.name,
        name: product.name,
        unit: product.unit,
        ...(product.packSize ? { packSize: product.packSize } : {}),
        ...(product.unitType ? { unitType: product.unitType } : {}),
        sellingPrice: product.sellingPrice,
        mrp: product.mrp,
        imageUrl: product.imageUrl || '',
        quantity: nextQty,
      };

      let nextGroups: MerchantCartGroup[];
      if (existingGroup) {
        const nextItems = existingItem
          ? existingGroup.items.map((i) => (i.productId === product.productId ? newItem : i))
          : [...existingGroup.items, newItem];
        nextGroups = cart.groups.map((g) =>
          g.shopId === shop.shopId ? { ...g, shopName: shop.name, items: nextItems } : g
        );
      } else {
        nextGroups = [
          ...cart.groups,
          {
            shopId: shop.shopId,
            shopName: shop.name,
            items: [newItem],
            couponCode: '',
          },
        ];
      }

      await persistGroups(nextGroups);
      showToast(
        'success',
        existingGroup ? 'Added to cart' : 'Separate store order started',
        `${product.name} · ${shop.name}`
      );
    },
    [cart.groups, persistGroups, showToast]
  );

  const addToCart = useCallback(
    async (product: Product, shop: Shop, options?: AddToCartOptions) => {
      if (!product.isAvailable || product.stockQuantity <= 0) {
        showToast('error', 'Out of stock', `${product.name} is currently unavailable.`);
        return;
      }
      if (!shop.isOpen || shop.deliveryAvailable === false) {
        showToast('error', 'Store unavailable', `${shop.name} is currently closed or delivery is paused.`);
        return;
      }

      const alreadyInCartFromThisShop = cart.groups.some((g) => g.shopId === shop.shopId);
      const hasOtherShops = cart.groups.some((g) => g.shopId !== shop.shopId);

      // If cart already has items from other merchant(s) and this shop does not yet have a group,
      // ask the customer explicitly before creating a separate order group.
      if (hasOtherShops && !alreadyInCartFromThisShop && !options?.bypassPrompt) {
        setSeparateOrderPrompt({
          reason: options?.sourceShopName ? 'unavailable_alternative' : 'different_shop',
          existingShopNames: cart.groups.map((g) => g.shopName),
          sourceShopName: options?.sourceShopName,
          sourceProductName: options?.sourceProductName,
          newShop: shop,
          pendingProduct: product,
          matchLabel: options?.matchLabel,
          etaMins: options?.etaMins,
          distanceKm: options?.distanceKm,
        });
        return;
      }

      await addItemIntoGroup(product, shop, 1);
    },
    [cart.groups, addItemIntoGroup, showToast]
  );

  const addBatchToShopGroup = useCallback(
    async (itemsToAdd: Array<{ product: Product; quantity?: number }>, shop: Shop) => {
      if (itemsToAdd.length === 0) return;
      const existingGroup = cart.groups.find((g) => g.shopId === shop.shopId);
      const nextGroupItems: CartItem[] = existingGroup ? [...existingGroup.items] : [];

      for (const { product, quantity = 1 } of itemsToAdd) {
        if (!product.isAvailable || product.stockQuantity <= 0) continue;
        const safeQty = Math.min(Math.max(1, quantity), product.stockQuantity);
        const idx = nextGroupItems.findIndex((i) => i.productId === product.productId);
        const itemPayload: CartItem = {
          productId: product.productId,
          shopId: shop.shopId,
          shopName: shop.name,
          name: product.name,
          unit: product.unit,
          ...(product.packSize ? { packSize: product.packSize } : {}),
          ...(product.unitType ? { unitType: product.unitType } : {}),
          sellingPrice: product.sellingPrice,
          mrp: product.mrp,
          imageUrl: product.imageUrl || '',
          quantity: safeQty,
        };
        if (idx >= 0) {
          nextGroupItems[idx] = {
            ...itemPayload,
            quantity: Math.min(nextGroupItems[idx].quantity + safeQty, product.stockQuantity),
          };
        } else {
          nextGroupItems.push(itemPayload);
        }
      }

      if (nextGroupItems.length === 0) return;

      const nextGroups = existingGroup
        ? cart.groups.map((g) =>
            g.shopId === shop.shopId ? { ...g, shopName: shop.name, items: nextGroupItems } : g
          )
        : [
            ...cart.groups,
            {
              shopId: shop.shopId,
              shopName: shop.name,
              items: nextGroupItems,
              couponCode: '',
            },
          ];

      await persistGroups(nextGroups);
    },
    [cart.groups, persistGroups]
  );

  const updateQuantity = useCallback(
    async (productId: string, quantity: number, shopId?: string) => {
      const nextGroups = cart.groups.map((group) => {
        if (shopId && group.shopId !== shopId) return group;
        const hasItem = group.items.some((i) => i.productId === productId);
        if (!hasItem) return group;

        const nextItems =
          quantity <= 0
            ? group.items.filter((i) => i.productId !== productId)
            : group.items.map((i) => (i.productId === productId ? { ...i, quantity } : i));

        return {
          ...group,
          items: nextItems,
          couponCode: nextItems.length === 0 ? '' : group.couponCode,
        };
      });

      await persistGroups(nextGroups);
    },
    [cart.groups, persistGroups]
  );

  const applyCouponCode = useCallback(
    async (code: string, shopId?: string) => {
      const cleanCode = code.trim().toUpperCase();
      const targetShopId = shopId || cart.groups[0]?.shopId;
      if (!targetShopId) return;

      const nextGroups = cart.groups.map((g) =>
        g.shopId === targetShopId ? { ...g, couponCode: cleanCode } : g
      );
      await persistGroups(nextGroups);
    },
    [cart.groups, persistGroups]
  );

  const removeShopGroup = useCallback(
    async (shopId: string) => {
      const nextGroups = cart.groups.filter((g) => g.shopId !== shopId);
      await persistGroups(nextGroups);
    },
    [cart.groups, persistGroups]
  );

  const removeShopsFromCart = useCallback(
    async (shopIds: string[]) => {
      if (shopIds.length === 0) return;
      const removeSet = new Set(shopIds);
      const nextGroups = cart.groups.filter((g) => !removeSet.has(g.shopId));
      await persistGroups(nextGroups);
    },
    [cart.groups, persistGroups]
  );

  const clearCart = useCallback(async () => {
    await persistGroups([]);
  }, [persistGroups]);

  const openSeparateOrderPrompt = useCallback((prompt: SeparateOrderPrompt) => {
    setSeparateOrderPrompt(prompt);
  }, []);

  const confirmSeparateOrder = useCallback(async () => {
    if (!separateOrderPrompt) return;
    const { newShop, pendingProduct } = separateOrderPrompt;
    setSeparateOrderPrompt(null);
    await addItemIntoGroup(pendingProduct, newShop, 1);
  }, [separateOrderPrompt, addItemIntoGroup]);

  const dismissSeparateOrder = useCallback(() => {
    if (separateOrderPrompt) {
      const key = `${separateOrderPrompt.pendingProduct.productId}::${separateOrderPrompt.newShop.shopId}`;
      setDismissedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
    }
    setSeparateOrderPrompt(null);
  }, [separateOrderPrompt]);

  const isSuggestionDismissed = useCallback(
    (productId: string, shopId: string) => dismissedKeys.includes(`${productId}::${shopId}`),
    [dismissedKeys]
  );

  const totalItems = useMemo(
    () => cart.items.reduce((sum, i) => sum + i.quantity, 0),
    [cart.items]
  );

  const itemSubtotal = useMemo(
    () =>
      Math.round(cart.items.reduce((sum, i) => sum + i.sellingPrice * i.quantity, 0) * 100) / 100,
    [cart.items]
  );

  return (
    <CartContext.Provider
      value={{
        cart,
        merchantGroups: cart.groups,
        totalItems,
        itemSubtotal,
        selectedLocation,
        setSelectedLocation,
        recentlyViewedIds,
        markProductViewed,
        addToCart,
        addBatchToShopGroup,
        updateQuantity,
        applyCouponCode,
        removeShopGroup,
        removeShopsFromCart,
        clearCart,
        separateOrderPrompt,
        openSeparateOrderPrompt,
        confirmSeparateOrder,
        dismissSeparateOrder,
        isSuggestionDismissed,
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
