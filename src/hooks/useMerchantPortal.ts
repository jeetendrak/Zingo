import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import type { Category, MerchantProfile, Order, Product, Shop } from '../types';

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function useMerchantPortal() {
  const { user } = useAuth();
  const [merchant, setMerchant] = useState<MerchantProfile | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string>('');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getDocs(query(collection(db, 'categories'), where('isActive', '==', true)))
      .then((snap) => {
        setCategories(
          snap.docs
            .map((d) => d.data() as Category)
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        );
      })
      .catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let gotMerchant = false;
    let gotShops = false;
    const checkDone = () => {
      if (gotMerchant && gotShops) setLoading(false);
    };

    const unsubMerchant = onSnapshot(
      query(collection(db, 'merchants'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as MerchantProfile);
        setMerchant(list[0] || null);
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
        setSelectedShopId((prev) => (prev && list.some((s) => s.shopId === prev) ? prev : list[0]?.shopId || ''));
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
      }
    );

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), where('merchantOwnerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Order)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setOrders(list);
      }
    );

    return () => {
      unsubMerchant();
      unsubShops();
      unsubProducts();
      unsubOrders();
    };
  }, [user]);

  const activeShop = useMemo(
    () => shops.find((s) => s.shopId === selectedShopId) || shops[0] || null,
    [shops, selectedShopId]
  );

  const shopProducts = useMemo(
    () => (activeShop ? products.filter((p) => p.shopId === activeShop.shopId) : products),
    [products, activeShop]
  );

  const shopOrders = useMemo(
    () => (activeShop && shops.length > 1 ? orders.filter((o) => o.shopId === activeShop.shopId) : orders),
    [orders, activeShop, shops.length]
  );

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
    loading,
  };
}
