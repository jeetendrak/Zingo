import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { DEFAULT_PLATFORM_SETTINGS, fetchPlatformSettings } from '../lib/firestore';
import type { Category, Coupon, PlatformSettings, Product, ServiceArea, Shop } from '../types';

interface CatalogState {
  shops: Shop[];
  categories: Category[];
  products: Product[];
  coupons: Coupon[];
  serviceAreas: ServiceArea[];
  settings: PlatformSettings;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
}

export function useCustomerCatalog(): CatalogState {
  const [shops, setShops] = useState<Shop[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [serviceAreas, setServiceAreas] = useState<ServiceArea[]>([]);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [shopsSnap, catsSnap, prodsSnap, couponsSnap, areasSnap, platSettings] =
        await Promise.all([
          getDocs(query(collection(db, 'shops'), where('approvalStatus', '==', 'approved'), limit(100))),
          getDocs(query(collection(db, 'categories'), where('isActive', '==', true), limit(60))),
          getDocs(query(collection(db, 'products'), where('isAvailable', '==', true), limit(600))),
          getDocs(query(collection(db, 'coupons'), where('isActive', '==', true), limit(40))),
          getDocs(query(collection(db, 'serviceAreas'), where('isActive', '==', true), limit(60))),
          fetchPlatformSettings(),
        ]);

      setShops(shopsSnap.docs.map((d) => d.data() as Shop));
      setCategories(
        catsSnap.docs
          .map((d) => d.data() as Category)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      );
      setProducts(prodsSnap.docs.map((d) => d.data() as Product));
      setCoupons(couponsSnap.docs.map((d) => d.data() as Coupon));
      setServiceAreas(areasSnap.docs.map((d) => d.data() as ServiceArea));
      setSettings(platSettings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load store catalogue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { shops, categories, products, coupons, serviceAreas, settings, loading, error, reload: load };
}
