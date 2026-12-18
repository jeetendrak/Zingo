import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { DEFAULT_PLATFORM_SETTINGS } from '../lib/firestore';
import { useAuth } from '../contexts/AuthContext';
import type {
  AdminInvite,
  AdminRecord,
  AuditLog,
  Category,
  CategoryRequest,
  Coupon,
  DeliveryAssignment,
  DeliveryPartnerProfile,
  FinancialLedgerEntry,
  MerchantProfile,
  MerchantSubscription,
  Order,
  PlatformSettings,
  Product,
  ServiceArea,
  Shop,
  UserProfile,
} from '../types';

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function useAdminPortal() {
  const { isAdmin, isSuperAdmin } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [adminInvites, setAdminInvites] = useState<AdminInvite[]>([]);
  const [merchants, setMerchants] = useState<MerchantProfile[]>([]);
  const [partners, setPartners] = useState<DeliveryPartnerProfile[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryRequests, setCategoryRequests] = useState<CategoryRequest[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [serviceAreas, setServiceAreas] = useState<ServiceArea[]>([]);
  const [assignments, setAssignments] = useState<DeliveryAssignment[]>([]);
  const [merchantSubscriptions, setMerchantSubscriptions] = useState<MerchantSubscription[]>([]);
  const [financialLedger, setFinancialLedger] = useState<FinancialLedgerEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }

    const unsubs = [
      onSnapshot(query(collection(db, 'orders'), limit(200)), (snap) => {
        setOrders(
          snap.docs
            .map((d) => d.data() as Order)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
        setLoading(false);
      }),
      onSnapshot(query(collection(db, 'users'), limit(200)), (snap) => {
        setUsers(
          snap.docs
            .map((d) => d.data() as UserProfile)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }),
      onSnapshot(query(collection(db, 'merchants'), limit(100)), (snap) => {
        setMerchants(
          snap.docs
            .map((d) => d.data() as MerchantProfile)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }),
      onSnapshot(query(collection(db, 'deliveryPartners'), limit(100)), (snap) => {
        setPartners(
          snap.docs
            .map((d) => d.data() as DeliveryPartnerProfile)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }),
      onSnapshot(query(collection(db, 'shops'), limit(100)), (snap) => {
        setShops(snap.docs.map((d) => d.data() as Shop));
      }),
      onSnapshot(query(collection(db, 'categories'), limit(80)), (snap) => {
        setCategories(
          snap.docs
            .map((d) => d.data() as Category)
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        );
      }),
      onSnapshot(
        query(collection(db, 'categoryRequests'), limit(100)),
        (snap) => {
          setCategoryRequests(
            snap.docs
              .map((d) => d.data() as CategoryRequest)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
          );
        },
        () => setCategoryRequests([])
      ),
      onSnapshot(query(collection(db, 'products'), limit(400)), (snap) => {
        setProducts(snap.docs.map((d) => d.data() as Product));
      }),
      onSnapshot(query(collection(db, 'coupons'), limit(50)), (snap) => {
        setCoupons(snap.docs.map((d) => d.data() as Coupon));
      }),
      onSnapshot(query(collection(db, 'serviceAreas'), limit(50)), (snap) => {
        setServiceAreas(snap.docs.map((d) => d.data() as ServiceArea));
      }),
      onSnapshot(query(collection(db, 'deliveryAssignments'), limit(200)), (snap) => {
        setAssignments(snap.docs.map((d) => d.data() as DeliveryAssignment));
      }),
      onSnapshot(
        query(collection(db, 'merchantSubscriptions'), limit(200)),
        (snap) => {
          setMerchantSubscriptions(
            snap.docs
              .map((d) => d.data() as MerchantSubscription)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
          );
        },
        () => setMerchantSubscriptions([])
      ),
      onSnapshot(
        query(collection(db, 'financialLedger'), limit(300)),
        (snap) => {
          setFinancialLedger(
            snap.docs
              .map((d) => d.data() as FinancialLedgerEntry)
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
          );
        },
        () => setFinancialLedger([])
      ),
      onSnapshot(query(collection(db, 'auditLogs'), limit(150)), (snap) => {
        setAuditLogs(
          snap.docs
            .map((d) => d.data() as AuditLog)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }),
      onSnapshot(doc(db, 'settings', 'platform'), (snap) => {
        if (snap.exists()) {
          setSettings({ ...DEFAULT_PLATFORM_SETTINGS, ...(snap.data() as PlatformSettings) });
        }
      }),
    ];

    if (isSuperAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'admins'), limit(50)),
          (snap) => setAdmins(snap.docs.map((d) => d.data() as AdminRecord)),
          () => setAdmins([])
        ),
        onSnapshot(
          query(collection(db, 'adminInvites'), limit(50)),
          (snap) => setAdminInvites(snap.docs.map((d) => d.data() as AdminInvite)),
          () => setAdminInvites([])
        )
      );
    } else {
      setAdmins([]);
      setAdminInvites([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isAdmin, isSuperAdmin]);

  return {
    orders,
    users,
    admins,
    adminInvites,
    merchants,
    partners,
    shops,
    categories,
    categoryRequests,
    products,
    coupons,
    serviceAreas,
    assignments,
    merchantSubscriptions,
    financialLedger,
    auditLogs,
    settings,
    loading,
  };
}
