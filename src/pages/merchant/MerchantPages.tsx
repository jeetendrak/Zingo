import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Trash2,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  isLowStockQuantity,
  LOW_STOCK_THRESHOLD,
  resolveLowStockRefillAlerts,
  triggerLowStockRefillAlert,
} from '../../lib/alerts';
import { DEFAULT_PUNE_LOCATION } from '../../constants/locations';
import { updateMerchantOrderStatus } from '../../lib/firestore';
import {
  merchantRegisterSchema,
  productFormSchema,
  shopProfileSchema,
  type MerchantRegisterValues,
  type ProductFormValues,
  type ShopProfileValues,
} from '../../schemas';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { LeafletMap } from '../../components/common/LeafletMap';
import { ProductImage } from '../../components/common/ProductImage';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import type { Category, MerchantProfile, Order, Product, Shop } from '../../types';

const PRESET_IMAGES = [
  { label: 'Hybrid Red Tomatoes', url: '/products/hybrid-red-tomatoes.svg' },
  { label: 'Red Onions (Nasik)', url: '/products/red-onions-nasik.svg' },
  { label: 'Fresh Cooking Potatoes', url: '/products/fresh-cooking-potatoes.svg' },
  { label: 'Full Cream Fresh Milk', url: '/products/full-cream-fresh-milk.svg' },
  { label: 'Fresh Malai Paneer Block', url: '/products/fresh-malai-paneer-block.svg' },
  { label: '100% Whole Wheat Brown Bread', url: '/products/100-whole-wheat-brown-bread.svg' },
  { label: 'Chakki Fresh Whole Wheat Atta', url: '/products/chakki-fresh-whole-wheat-atta.svg' },
  { label: 'Matte Gel Sunscreen SPF 50', url: '/products/matte-gel-sunscreen-spf-50-pa.svg' },
  { label: 'Vitamin C Face Wash', url: '/products/vitamin-c-brightening-gel-face-wash.svg' },
  { label: 'Kettle Sea Salt Chips', url: '/products/kettle-cooked-sea-salt-potato-chips.svg' },
  { label: 'Tender Coconut Water', url: '/products/100-pure-tender-coconut-water.svg' },
  { label: 'Liquid Laundry Detergent', url: '/products/front-top-load-liquid-laundry-detergent.svg' },
];

export const MerchantOnboardingOrApproval: React.FC<{
  merchant: MerchantProfile | null;
  shop: Shop | null;
}> = ({ merchant, shop }) => {
  const { user, profile, refreshProfiles } = useAuth();
  const { showToast } = useToast();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<MerchantRegisterValues>({
    resolver: zodResolver(merchantRegisterSchema),
    defaultValues: {
      businessName: '',
      ownerName: profile?.displayName || user?.displayName || '',
      phone: profile?.phone || '',
      gstNumber: '',
      shopName: '',
      shopAddress: '',
      shopArea: DEFAULT_PUNE_LOCATION.label,
      lat: DEFAULT_PUNE_LOCATION.lat,
      lng: DEFAULT_PUNE_LOCATION.lng,
    },
  });

  const lat = form.watch('lat');
  const lng = form.watch('lng');

  const onSubmit = async (values: MerchantRegisterValues) => {
    if (!user) return;
    setSubmitting(true);
    try {
      const merchantId = `mrc_${user.uid}`;
      const shopId = `shop_${user.uid}`;

      await setDoc(doc(db, 'merchants', merchantId), {
        merchantId,
        ownerId: user.uid,
        businessName: values.businessName,
        ownerName: values.ownerName,
        email: user.email || '',
        phone: values.phone,
        gstNumber: values.gstNumber || '',
        approvalStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'shops', shopId), {
        shopId,
        merchantId,
        ownerId: user.uid,
        name: values.shopName,
        description: `${values.shopName} hyperlocal express store on ZINGO.`,
        address: values.shopAddress,
        area: values.shopArea,
        lat: values.lat,
        lng: values.lng,
        deliveryRadiusKm: 5,
        isOpen: false,
        openTime: '07:00',
        closeTime: '23:00',
        prepTimeMins: 5,
        imageUrl: '/src/assets/images/zingo_dark_store_1797390403501.jpg',
        approvalStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await refreshProfiles();
      showToast('success', 'Application Submitted', 'Your store is pending Super Admin approval.');
    } catch (err) {
      showToast('error', 'Registration failed', err instanceof Error ? err.message : 'Unable to submit.');
    } finally {
      setSubmitting(false);
    }
  };

  if (merchant && merchant.approvalStatus !== 'approved') {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-black/10 bg-white p-8 text-center">
        <span
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
            merchant.approvalStatus === 'pending'
              ? 'bg-[#FFD600]/25 text-[#172019]'
              : 'bg-red-50 text-red-600'
          }`}
        >
          {merchant.approvalStatus === 'pending' ? (
            <Clock className="h-7 w-7" />
          ) : (
            <AlertTriangle className="h-7 w-7" />
          )}
        </span>
        <h1 className="mt-4 font-display text-2xl font-extrabold text-[#172019]">
          {merchant.approvalStatus === 'pending'
            ? 'Store Application Under Review'
            : merchant.approvalStatus === 'rejected'
            ? 'Store Application Rejected'
            : 'Store Account Suspended'}
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          Business: <strong>{merchant.businessName}</strong> ({shop?.name || 'Pending Storefront'})
        </p>
        {merchant.rejectionReason && (
          <p className="mt-3 rounded-xl bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            Reason: {merchant.rejectionReason}
          </p>
        )}
        <p className="mt-4 text-xs text-neutral-500">
          An administrator must approve your merchant account before your storefront appears to ZINGO customers.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl rounded-3xl border border-black/8 bg-white p-6 sm:p-8">
      <h1 className="font-display text-2xl font-extrabold text-[#172019]">
        Register Your ZINGO Dark Store
      </h1>
      <p className="mt-1 text-sm text-neutral-600">
        Submit your merchant business details and drop a map pin for your pickup location.
      </p>

      <form onSubmit={form.handleSubmit(onSubmit)} className="mt-6 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Legal Business Name</label>
            <input
              {...form.register('businessName')}
              placeholder="e.g., FreshBasket Enterprises"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
            {form.formState.errors.businessName && (
              <p className="mt-1 text-xs text-red-600">{form.formState.errors.businessName.message}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Owner Full Name</label>
            <input
              {...form.register('ownerName')}
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Business Phone</label>
            <input
              {...form.register('phone')}
              placeholder="+91 98..."
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">GSTIN (Optional)</label>
            <input
              {...form.register('gstNumber')}
              placeholder="29ABCDE1234F1Z5"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <hr className="border-black/8" />

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Storefront Display Name</label>
            <input
              {...form.register('shopName')}
              placeholder="e.g., ZINGO Fresh · Pashan"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Neighborhood / Area</label>
            <input
              {...form.register('shopArea')}
              placeholder="e.g., Pashan, Sus Gaon, Sutarwadi"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">Full Store Pickup Address</label>
          <input
            {...form.register('shopAddress')}
            placeholder="Building, street, floor, landmark"
            className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-xs font-semibold">Click Map to Pin Store Location</label>
            <span className="font-mono text-[11px] text-neutral-500">
              {lat.toFixed(4)}, {lng.toFixed(4)}
            </span>
          </div>
          <LeafletMap
            center={[lat, lng]}
            zoom={13}
            markers={[{ id: 'store', lat, lng, label: 'Store Location', color: 'green' }]}
            onPickLocation={(newLat, newLng) => {
              form.setValue('lat', newLat);
              form.setValue('lng', newLng);
            }}
            heightClass="h-56"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="rounded-xl bg-[#16A34A] px-6 py-3 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {submitting ? 'Submitting Application...' : 'Submit Merchant Application'}
        </button>
      </form>
    </div>
  );
};

export const MerchantDashboardPage: React.FC<{
  merchant: MerchantProfile | null;
  shop: Shop | null;
  products: Product[];
  orders: Order[];
  loading: boolean;
}> = ({ merchant, shop, products, orders, loading }) => {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (!merchant || merchant.approvalStatus !== 'approved' || !shop) {
    return <MerchantOnboardingOrApproval merchant={merchant} shop={shop} />;
  }

  const incoming = orders.filter((o) => o.orderStatus === 'pending');
  const active = orders.filter((o) =>
    ['accepted', 'preparing', 'ready_for_pickup', 'assigned', 'picked_up', 'out_for_delivery'].includes(
      o.orderStatus
    )
  );
  const delivered = orders.filter((o) => o.orderStatus === 'delivered');
  const revenue = delivered.reduce((sum, o) => sum + o.itemSubtotal, 0);
  const lowStock = products.filter((p) => isLowStockQuantity(p.stockQuantity));

  const handleAction = async (
    order: Order,
    next: 'accepted' | 'preparing' | 'ready_for_pickup'
  ) => {
    setBusyId(order.orderId);
    try {
      await updateMerchantOrderStatus(order, next);
      showToast('success', `Order #${order.orderId.slice(-6).toUpperCase()}`, `Updated to ${next.replace(/_/g, ' ')}`);
    } catch (err) {
      showToast('error', 'Action failed', err instanceof Error ? err.message : 'Unable to update order.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Incoming Orders</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {incoming.length}
          </p>
          <p className="mt-1 text-xs text-amber-700">Needs store acceptance</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Active Pipeline</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {active.length}
          </p>
          <p className="mt-1 text-xs text-neutral-500">Packing or out for delivery</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Delivered Sales</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#16A34A] tabular-nums">
            {formatCurrency(revenue)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">{delivered.length} completed order(s)</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Low Stock SKUs</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {lowStock.length}
          </p>
          <p className="mt-1 text-xs text-neutral-500">{products.length} total catalogue items</p>
        </div>
      </div>

      <section className="rounded-2xl border border-black/8 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-[#172019]">Live Order Queue</h2>
          <Link to="/merchant/orders" className="text-xs font-bold text-[#16A34A] hover:underline">
            View All Orders
          </Link>
        </div>

        {incoming.length === 0 && active.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No active orders right now"
              description="New customer orders for your store appear here automatically in real time."
            />
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {[...incoming, ...active].slice(0, 8).map((order) => (
              <div
                key={order.orderId}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-black/8 bg-[#F8F9F5] p-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[#172019]">
                      #{order.orderId.slice(-6).toUpperCase()}
                    </span>
                    <span>·</span>
                    <span className="font-semibold capitalize text-[#16A34A]">
                      {order.orderStatus.replace(/_/g, ' ')}
                    </span>
                    <span>·</span>
                    <span className="text-neutral-500">{formatDateTime(order.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm font-bold text-[#172019]">
                    {order.customerName} · {order.items.length} item(s) ·{' '}
                    <span className="font-mono">{formatCurrency(order.total)}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {order.orderStatus === 'pending' && (
                    <button
                      type="button"
                      disabled={busyId === order.orderId}
                      onClick={() => handleAction(order, 'accepted')}
                      className="rounded-xl bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                    >
                      Accept Order
                    </button>
                  )}
                  {order.orderStatus === 'accepted' && (
                    <button
                      type="button"
                      disabled={busyId === order.orderId}
                      onClick={() => handleAction(order, 'preparing')}
                      className="rounded-xl bg-[#FFD600] px-3.5 py-2 text-xs font-bold text-[#172019] disabled:opacity-50"
                    >
                      Start Packing
                    </button>
                  )}
                  {order.orderStatus === 'preparing' && (
                    <button
                      type="button"
                      disabled={busyId === order.orderId}
                      onClick={() => handleAction(order, 'ready_for_pickup')}
                      className="rounded-xl bg-[#172019] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                    >
                      Ready for Pickup
                    </button>
                  )}
                  <Link
                    to={`/merchant/orders/${order.orderId}`}
                    className="rounded-xl border border-black/12 bg-white px-3.5 py-2 text-xs font-semibold text-[#172019]"
                  >
                    Manage
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export const MerchantStoreProfilePage: React.FC<{ shop: Shop | null }> = ({ shop }) => {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const form = useForm<ShopProfileValues>({
    resolver: zodResolver(shopProfileSchema),
    defaultValues: {
      name: shop?.name || '',
      description: shop?.description || '',
      address: shop?.address || '',
      area: shop?.area || '',
      lat: shop?.lat || DEFAULT_PUNE_LOCATION.lat,
      lng: shop?.lng || DEFAULT_PUNE_LOCATION.lng,
      deliveryRadiusKm: shop?.deliveryRadiusKm || 5,
      openTime: shop?.openTime || '07:00',
      closeTime: shop?.closeTime || '23:00',
      prepTimeMins: shop?.prepTimeMins || 5,
      isOpen: shop?.isOpen ?? true,
    },
  });

  useEffect(() => {
    if (shop) {
      form.reset({
        name: shop.name,
        description: shop.description || '',
        address: shop.address,
        area: shop.area,
        lat: shop.lat,
        lng: shop.lng,
        deliveryRadiusKm: shop.deliveryRadiusKm,
        openTime: shop.openTime,
        closeTime: shop.closeTime,
        prepTimeMins: shop.prepTimeMins,
        isOpen: shop.isOpen,
      });
    }
  }, [shop, form]);

  if (!shop) {
    return (
      <EmptyState
        title="No store profile yet"
        description="Complete your merchant onboarding first to configure store profile and hours."
      />
    );
  }

  const lat = form.watch('lat');
  const lng = form.watch('lng');

  const onSubmit = async (values: ShopProfileValues) => {
    setSaving(true);
    try {
      await updateDoc(doc(db, 'shops', shop.shopId), {
        ...values,
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Store profile saved');
    } catch (err) {
      showToast('error', 'Save failed', err instanceof Error ? err.message : 'Unable to save store.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Store Profile & Operating Hours</h1>

      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 rounded-2xl border border-black/8 bg-white p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Store Name</label>
            <input {...form.register('name')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Neighborhood Area</label>
            <input {...form.register('area')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">Store Description</label>
          <textarea {...form.register('description')} rows={2} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">Pickup Address</label>
          <input {...form.register('address')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">Opens At</label>
            <input type="time" {...form.register('openTime')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Closes At</label>
            <input type="time" {...form.register('closeTime')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Prep Time (mins)</label>
            <input type="number" {...form.register('prepTimeMins', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Radius (km)</label>
            <input type="number" step="0.5" {...form.register('deliveryRadiusKm', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm font-semibold text-[#172019]">
          <input type="checkbox" {...form.register('isOpen')} className="h-4 w-4 accent-[#16A34A]" />
          Store is currently Open & accepting customer orders
        </label>

        <div>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold">Store Pickup Coordinates (Click map to adjust)</span>
            <span className="font-mono text-neutral-500">{lat.toFixed(4)}, {lng.toFixed(4)}</span>
          </div>
          <LeafletMap
            center={[lat, lng]}
            zoom={14}
            markers={[{ id: shop.shopId, lat, lng, label: shop.name, color: 'green' }]}
            circles={[{ lat, lng, radiusMeters: (form.watch('deliveryRadiusKm') || 5) * 1000 }]}
            onPickLocation={(newLat, newLng) => {
              form.setValue('lat', newLat);
              form.setValue('lng', newLng);
            }}
            heightClass="h-56"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-[#16A34A] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Store Profile'}
        </button>
      </form>
    </div>
  );
};

export const MerchantCataloguePage: React.FC<{
  shop: Shop | null;
  products: Product[];
  categories: Category[];
}> = ({ shop, products, categories }) => {
  const { showToast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  if (!shop) {
    return (
      <EmptyState
        title="Store required"
        description="Approve and activate your store profile before adding products."
      />
    );
  }

  const filtered = products.filter((p) => {
    const matchesSearch =
      !searchTerm ||
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.unit.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCat = catFilter === 'all' || p.categoryId === catFilter;
    return matchesSearch && matchesCat;
  });

  const adjustStock = async (prod: Product, delta: number) => {
    const next = Math.max(0, prod.stockQuantity + delta);
    try {
      await updateDoc(doc(db, 'products', prod.productId), {
        stockQuantity: next,
        updatedAt: serverTimestamp(),
      });
      if (isLowStockQuantity(next) && (prod.stockQuantity >= LOW_STOCK_THRESHOLD || next === 0)) {
        await triggerLowStockRefillAlert({ product: prod, nextStock: next, shop });
        showToast('info', 'Refill alert sent', `${prod.name} dropped to ${next} qty (< ${LOW_STOCK_THRESHOLD}). Refill email & alert created.`);
      } else if (!isLowStockQuantity(next) && isLowStockQuantity(prod.stockQuantity)) {
        await resolveLowStockRefillAlerts(prod.productId, next);
      }
    } catch (err) {
      showToast('error', 'Stock update failed', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const toggleAvailable = async (prod: Product) => {
    try {
      await updateDoc(doc(db, 'products', prod.productId), {
        isAvailable: !prod.isAvailable,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      showToast('error', 'Availability update failed', err instanceof Error ? err.message : 'Try again.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Catalogue & Inventory</h1>
          <p className="text-xs text-neutral-500">{products.length} products in {shop.name}</p>
        </div>
        <Link
          to="/merchant/products/new"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD600] px-4 py-2.5 text-xs font-bold text-[#172019] hover:bg-[#f2cb00]"
        >
          <Plus className="h-4 w-4" />
          Add Product
        </Link>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search SKUs by name or unit..."
            className="w-full rounded-xl border border-black/10 bg-white py-2.5 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="rounded-xl border border-black/10 bg-white px-3.5 py-2.5 text-sm font-medium"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching products"
          description="Add fresh items or adjust your category filter."
          action={
            <Link to="/merchant/products/new" className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white">
              Add First Product
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-black/8 bg-white">
          <div className="divide-y divide-black/6">
            {filtered.map((prod) => (
              <div key={prod.productId} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <ProductImage src={prod.imageUrl} alt={prod.name} className="h-14 w-14 shrink-0 rounded-xl" />
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-bold text-[#172019]">{prod.name}</p>
                    <p className="text-xs text-neutral-500">
                      {prod.unit} · {prod.categoryName || 'General'} ·{' '}
                      <span className="font-mono font-semibold text-[#172019]">
                        {formatCurrency(prod.sellingPrice)}
                      </span>{' '}
                      <span className="line-through text-neutral-400">{formatCurrency(prod.mrp)}</span>
                    </p>
                    {prod.description && (
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-neutral-400">{prod.description}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5 rounded-xl border border-black/10 bg-[#F8F9F5] p-1">
                    <button
                      type="button"
                      onClick={() => adjustStock(prod, -1)}
                      aria-label={`Decrease stock for ${prod.name}`}
                      className="rounded-lg p-1.5 hover:bg-white"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span
                      className={`min-w-[44px] text-center font-mono text-xs font-bold tabular-nums ${
                        isLowStockQuantity(prod.stockQuantity) ? 'text-red-600' : 'text-[#172019]'
                      }`}
                    >
                      {prod.stockQuantity} qty
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustStock(prod, 1)}
                      aria-label={`Increase stock for ${prod.name}`}
                      className="rounded-lg p-1.5 hover:bg-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleAvailable(prod)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                      prod.isAvailable && prod.stockQuantity > 0
                        ? 'bg-[#16A34A]/10 text-[#16A34A]'
                        : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {prod.isAvailable ? 'In Stock' : 'Out of Stock'}
                  </button>

                  <Link
                    to={`/merchant/products/${prod.productId}/edit`}
                    className="rounded-xl border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
                  >
                    Edit
                  </Link>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(prod)}
                    aria-label={`Delete ${prod.name}`}
                    className="rounded-lg p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete product?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.name}" permanently from ${shop.name}? Existing customer orders remain intact.`
            : ''
        }
        confirmLabel="Delete Product"
        tone="danger"
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteDoc(doc(db, 'products', deleteTarget.productId));
          showToast('info', 'Product deleted');
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export const MerchantProductFormPage: React.FC<{
  shop: Shop | null;
  products: Product[];
  categories: Category[];
}> = ({ shop, products, categories }) => {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const existing = productId ? products.find((p) => p.productId === productId) : undefined;

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: existing?.name || '',
      description: existing?.description || '',
      categoryId: existing?.categoryId || categories[0]?.categoryId || 'cat_produce',
      imageUrl: existing?.imageUrl || PRESET_IMAGES[0].url,
      sellingPrice: existing?.sellingPrice || 45,
      mrp: existing?.mrp || 55,
      unit: existing?.unit || '500 g',
      stockQuantity: existing?.stockQuantity ?? 20,
      isAvailable: existing?.isAvailable ?? true,
      dietaryType: existing?.dietaryType || 'veg',
      searchKeywordsText: existing?.searchKeywords?.join(', ') || '',
      isPopular: existing?.isPopular ?? false,
      isBestSeller: existing?.isBestSeller ?? false,
    },
  });

  useEffect(() => {
    if (existing) {
      form.reset({
        name: existing.name,
        description: existing.description || '',
        categoryId: existing.categoryId,
        imageUrl: existing.imageUrl || PRESET_IMAGES[0].url,
        sellingPrice: existing.sellingPrice,
        mrp: existing.mrp,
        unit: existing.unit,
        stockQuantity: existing.stockQuantity,
        isAvailable: existing.isAvailable,
        dietaryType: existing.dietaryType,
        searchKeywordsText: existing.searchKeywords?.join(', ') || '',
        isPopular: Boolean(existing.isPopular),
        isBestSeller: Boolean(existing.isBestSeller),
      });
    }
  }, [existing, form]);

  if (!shop || !user) {
    return <EmptyState title="Store required" description="Please set up your store first." />;
  }

  const onSubmit = async (values: ProductFormValues) => {
    setSaving(true);
    try {
      const id = existing?.productId || `prd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const cat = categories.find((c) => c.categoryId === values.categoryId);
      const discountPercent =
        values.mrp > values.sellingPrice
          ? Math.round(((values.mrp - values.sellingPrice) / values.mrp) * 100)
          : 0;
      const keywords = (values.searchKeywordsText || '')
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 15);
      if (keywords.length === 0) {
        keywords.push(values.name.toLowerCase(), (cat?.name || '').toLowerCase());
      }

      const savedProduct: Product = {
        productId: id,
        shopId: shop.shopId,
        merchantId: shop.merchantId,
        ownerId: user.uid,
        categoryId: values.categoryId,
        categoryName: cat?.name || existing?.categoryName || 'General',
        name: values.name,
        description: values.description || '',
        imageUrl: values.imageUrl || PRESET_IMAGES[0].url,
        sellingPrice: values.sellingPrice,
        mrp: values.mrp,
        discountPercent,
        unit: values.unit,
        stockQuantity: values.stockQuantity,
        isAvailable: values.isAvailable,
        dietaryType: values.dietaryType,
        searchKeywords: keywords,
        isPopular: values.isPopular,
        isBestSeller: values.isBestSeller,
        createdAt: existing?.createdAt || null,
        updatedAt: null,
      };

      if (existing) {
        await updateDoc(doc(db, 'products', id), {
          categoryId: values.categoryId,
          categoryName: savedProduct.categoryName,
          name: values.name,
          description: values.description || '',
          imageUrl: savedProduct.imageUrl,
          sellingPrice: values.sellingPrice,
          mrp: values.mrp,
          discountPercent,
          unit: values.unit,
          stockQuantity: values.stockQuantity,
          isAvailable: values.isAvailable,
          dietaryType: values.dietaryType,
          searchKeywords: keywords,
          isPopular: values.isPopular,
          isBestSeller: values.isBestSeller,
          updatedAt: serverTimestamp(),
        });
        if (isLowStockQuantity(values.stockQuantity)) {
          await triggerLowStockRefillAlert({
            product: savedProduct,
            nextStock: values.stockQuantity,
            shop,
          });
        } else if (isLowStockQuantity(existing.stockQuantity)) {
          await resolveLowStockRefillAlerts(id, values.stockQuantity);
        }
        showToast('success', 'Product updated');
      } else {
        await setDoc(doc(db, 'products', id), {
          ...savedProduct,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (isLowStockQuantity(values.stockQuantity)) {
          await triggerLowStockRefillAlert({
            product: savedProduct,
            nextStock: values.stockQuantity,
            shop,
          });
        }
        showToast('success', 'Product added to catalogue');
      }
      navigate('/merchant/products');
    } catch (err) {
      showToast('error', 'Save failed', err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link to="/merchant/products" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Catalogue
      </Link>

      <h1 className="font-display text-2xl font-bold text-[#172019]">
        {existing ? `Edit ${existing.name}` : 'Add New Product'}
      </h1>

      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 rounded-2xl border border-black/8 bg-white p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Product Name</label>
            <input {...form.register('name')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
            {form.formState.errors.name && (
              <p className="mt-1 text-xs text-red-600">{form.formState.errors.name.message}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Category</label>
            <select {...form.register('categoryId')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm">
              {categories.length === 0 ? (
                <option value="cat_produce">Fruits & Veg</option>
              ) : (
                categories.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">Description</label>
          <textarea {...form.register('description')} rows={2} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">Selling Price (₹)</label>
            <input type="number" step="0.5" {...form.register('sellingPrice', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">MRP (₹)</label>
            <input type="number" step="0.5" {...form.register('mrp', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            {form.formState.errors.mrp && (
              <p className="mt-1 text-xs text-red-600">{form.formState.errors.mrp.message}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Pack / Unit</label>
            <input {...form.register('unit')} placeholder="500 g, 1 L" className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Stock Qty</label>
            <input type="number" {...form.register('stockQuantity', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Dietary Preference</label>
            <select {...form.register('dietaryType')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm">
              <option value="veg">Vegetarian</option>
              <option value="non_veg">Non-Vegetarian</option>
              <option value="na">Non-Food / N/A</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Image Preset or URL</label>
            <select
              value={form.watch('imageUrl')}
              onChange={(e) => form.setValue('imageUrl', e.target.value)}
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            >
              {PRESET_IMAGES.map((img) => (
                <option key={img.url} value={img.url}>
                  {img.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-1 text-xs font-semibold">
          <label className="flex items-center gap-2">
            <input type="checkbox" {...form.register('isAvailable')} className="h-4 w-4 accent-[#16A34A]" />
            Available for purchase
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" {...form.register('isPopular')} className="h-4 w-4 accent-[#16A34A]" />
            Popular item
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" {...form.register('isBestSeller')} className="h-4 w-4 accent-[#16A34A]" />
            Best seller
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-[#16A34A] px-6 py-3 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {saving ? 'Saving...' : existing ? 'Update Product' : 'Publish Product'}
        </button>
      </form>
    </div>
  );
};
