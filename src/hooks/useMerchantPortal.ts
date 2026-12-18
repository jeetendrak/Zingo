import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { DEFAULT_PLATFORM_SETTINGS, fetchPlatformSettings } from '../lib/firestore';
import { isShopSubscriptionExpired, toTimestampMillis } from '../utils/locationFilter';
import { useAuth } from '../contexts/AuthContext';
import type {
  Category,
  CategoryRequest,
  MerchantProfile,
  MerchantSubscription,
  Order,
  PlatformSettings,
  Product,
  Shop,
} from '../types';

export function useMerchantPortal() {
  const { user } = useAuth();
  const [merchant, setMerchant] = useState<MerchantProfile | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string>('');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryRequests, setCategoryRequests] = useState<CategoryRequest[]>([]);
  const [subscriptions, setSubscriptions] = useState<MerchantSubscription[]>([]);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(
    DEFAULT_PLATFORM_SETTINGS
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchPlatformSettings().then(setPlatformSettings).catch(() => {});
    return onSnapshot(
      query(collection(db, 'categories'), where('isActive', '==', true)),
      (snap) => {
        setCategories(
          snap.docs
            .map((d) => d.data() as Category)
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        );
      },
      () => setCategories([])
    );
  }, []);

  useEffect(() => {
    if (!user) {
      setMerchant(null);
      setShops([]);
      setSelectedShopId('');
      setProducts([]);
      setOrders([]);
      setCategoryRequests([]);
      setSubscriptions([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    let gotMerchant = false;
    let gotShops = false;
    const checkDone = () => {
      if (gotMerchant && gotShops) setLoading(false);
    };

    const unsubMerchant = onSnapshot(
      query(collection(db, 'merchants'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as MerchantProfile);
        const preferred =
          list.find((m) => m.approvalStatus === 'approved' && !m.isDemo) ||
          list.find((m) => m.approvalStatus === 'approved') ||
          list[0] ||
          null;
        setMerchant(preferred);
        gotMerchant = true;
        checkDone();
      },
      () => {
        gotMerchant = true;
        checkDone();
      }
    );

    const unsubShops = onSnapshot(
      query(collection(db, 'shops'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Shop);
        setShops(list);
        setSelectedShopId((prev) =>
          prev && list.some((s) => s.shopId === prev) ? prev : list[0]?.shopId || ''
        );
        gotShops = true;
        checkDone();
      },
      () => {
        gotShops = true;
        checkDone();
      }
    );

    const unsubProducts = onSnapshot(
      query(collection(db, 'products'), where('ownerId', '==', user.uid)),
      (snap) => {
        setProducts(snap.docs.map((d) => d.data() as Product));
      },
      () => setProducts([])
    );

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), where('merchantOwnerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Order)
          .sort((a, b) => toTimestampMillis(b.createdAt) - toTimestampMillis(a.createdAt));
        setOrders(list);
      },
      () => setOrders([])
    );

    const unsubCatReq = onSnapshot(
      query(collection(db, 'categoryRequests'), where('merchantOwnerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CategoryRequest)
          .sort((a, b) => toTimestampMillis(b.createdAt) - toTimestampMillis(a.createdAt));
        setCategoryRequests(list);
      },
      () => setCategoryRequests([])
    );

    const unsubSubs = onSnapshot(
      query(collection(db, 'merchantSubscriptions'), where('merchantOwnerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as MerchantSubscription)
          .sort((a, b) => toTimestampMillis(b.createdAt) - toTimestampMillis(a.createdAt));
        setSubscriptions(list);
      },
      () => setSubscriptions([])
    );

    return () => {
      unsubMerchant();
      unsubShops();
      unsubProducts();
      unsubOrders();
      unsubCatReq();
      unsubSubs();
    };
  }, [user]);

  const activeShop = useMemo(
    () => shops.find((s) => s.shopId === selectedShopId) || shops[0] || null,
    [shops, selectedShopId]
  );

  const [shopScopedProducts, setShopScopedProducts] = useState<Product[]>([]);

  useEffect(() => {
    if (!activeShop?.shopId) {
      setShopScopedProducts([]);
      return;
    }
    return onSnapshot(
      query(collection(db, 'products'), where('shopId', '==', activeShop.shopId)),
      (snap) => {
        setShopScopedProducts(snap.docs.map((d) => d.data() as Product));
      },
      () => setShopScopedProducts([])
    );
  }, [activeShop?.shopId]);

  const shopProducts = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      if (!activeShop || p.shopId === activeShop.shopId) {
        map.set(p.productId, p);
      }
    }
    for (const p of shopScopedProducts) {
      map.set(p.productId, p);
    }
    return Array.from(map.values());
  }, [products, shopScopedProducts, activeShop]);

  const shopOrders = useMemo(
    () => (activeShop && shops.length > 1 ? orders.filter((o) => o.shopId === activeShop.shopId) : orders),
    [orders, activeShop, shops.length]
  );

  const authorizedCategories = useMemo(() => {
    const merchantId = merchant?.merchantId || activeShop?.merchantId || '';
    return categories.filter((c) => {
      if (c.visibility !== 'selected_merchants') return true;
      return Boolean(merchantId && Array.isArray(c.allowedMerchantIds) && c.allowedMerchantIds.includes(merchantId));
    });
  }, [categories, merchant?.merchantId, activeShop?.merchantId]);

  const isSubscriptionExpired = useMemo(
    () => isShopSubscriptionExpired(activeShop || merchant),
    [activeShop, merchant]
  );

  const trialDaysRemaining = useMemo(() => {
    const endMs =
      toTimestampMillis(activeShop?.trialEndAt) || toTimestampMillis(merchant?.trialEndAt);
    if (!endMs) return null;
    const diff = endMs - Date.now();
    return Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)));
  }, [activeShop?.trialEndAt, merchant?.trialEndAt]);

  return {
    merchant,
    shops,
    activeShop,
    selectedShopId,
    setSelectedShopId,
    products: shopProducts,
    allProducts: products,
    orders: shopOrders,
    allOrders: orders,
    categories,
    authorizedCategories,
    categoryRequests,
    subscriptions,
    platformSettings,
    isSubscriptionExpired,
    trialDaysRemaining,
    loading,
  };
}
