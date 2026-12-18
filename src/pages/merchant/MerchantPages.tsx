import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FileSpreadsheet,
  FolderPlus,
  Minus,
  Plus,
  Search,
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
import { DEFAULT_PUNE_LOCATION, PUNE_DEFAULT_PINCODE } from '../../constants/locations';
import { createId, updateMerchantOrderStatus } from '../../lib/firestore';
import {
  categoryRequestSchema,
  merchantRegisterSchema,
  productFormSchema,
  shopProfileSchema,
  type MerchantRegisterValues,
  type ProductFormValues,
  type ShopProfileValues,
} from '../../schemas';
import {
  buildProductPackFields,
  formatProductPack,
  PACK_SIZE_PRESETS,
  parseLegacyPackUnit,
  UNIT_PRESETS,
} from '../../utils/productUnits';
import { reverseGeocodeCoords } from '../../utils/locationSearch';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { BulkProductUploadModal } from '../../components/common/BulkProductUploadModal';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { LeafletMap } from '../../components/common/LeafletMap';
import { LocationSearchBox } from '../../components/common/LocationSearchBox';
import { ProductImage } from '../../components/common/ProductImage';
import {
  PRODUCT_PRESET_IMAGES,
  ProductImageSelector,
} from '../../components/merchant/ProductImageSelector';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import type {
  Category,
  CategoryRequest,
  DeliveryMode,
  MerchantProfile,
  MerchantSubscription,
  Order,
  PlatformSettings,
  Product,
  Shop,
} from '../../types';

export const MerchantOnboardingOrApproval: React.FC<{
  merchant: MerchantProfile | null;
  shop: Shop | null;
  subscriptions?: MerchantSubscription[];
  platformSettings?: PlatformSettings;
}> = ({ merchant, shop, subscriptions = [], platformSettings }) => {
  const { user, profile, isAdmin, refreshProfiles } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const [submitting, setSubmitting] = useState(false);
  const [txRef, setTxRef] = useState('');
  const [payingSubscription, setPayingSubscription] = useState(false);

  if (merchant?.approvalStatus === 'approved' && location.pathname.startsWith('/merchant/register')) {
    return <Navigate to="/store" replace />;
  }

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
      shopCity: DEFAULT_PUNE_LOCATION.city,
      shopPincode: DEFAULT_PUNE_LOCATION.pincode || PUNE_DEFAULT_PINCODE,
      deliveryMode: 'zingo_partner',
      lat: DEFAULT_PUNE_LOCATION.lat,
      lng: DEFAULT_PUNE_LOCATION.lng,
    },
  });

  const lat = form.watch('lat');
  const lng = form.watch('lng');

  const onboardingFee = platformSettings?.monthlySubscriptionPrice ?? 500;
  const subUpi = platformSettings?.upiConfig?.subscriptionUpi;
  const hasSubmittedSubscription = subscriptions.some((s) =>
    ['pending_verification', 'active', 'trial'].includes(s.status)
  );
  const mustPaySubscriptionFirst =
    !merchant &&
    !isAdmin &&
    profile?.role !== 'merchant' &&
    !hasSubmittedSubscription;

  const handlePayOnboardingSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanRef = txRef.trim();
    if (cleanRef.length < 4) {
      showToast('error', 'Enter valid UTR / Reference', 'Enter at least 4 characters from your UPI receipt.');
      return;
    }
    setPayingSubscription(true);
    try {
      const subId = `sub_onb_${user.uid}`;
      await setDoc(doc(db, 'merchantSubscriptions', subId), {
        subscriptionId: subId,
        merchantId: `pre_${user.uid}`,
        merchantOwnerId: user.uid,
        merchantName: profile?.displayName || user.email || 'Merchant Applicant',
        planCode: 'monthly_500',
        planPriceInr: onboardingFee,
        status: 'pending_verification',
        verifiedByAdmin: false,
        paymentReference: cleanRef.slice(0, 128),
        notes: 'Initial merchant onboarding subscription payment.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(
        'success',
        'Subscription payment recorded',
        'You can now complete your merchant and dark store registration details.'
      );
    } catch (err) {
      showToast(
        'error',
        'Subscription submission failed',
        err instanceof Error ? err.message : 'Unable to record subscription payment.'
      );
    } finally {
      setPayingSubscription(false);
    }
  };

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
        subscriptionStatus: 'trial',
        currentPlan: 'monthly_500',
        ...(subscriptions[0]?.subscriptionId
          ? { latestSubscriptionId: subscriptions[0].subscriptionId }
          : {}),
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
        city: values.shopCity,
        state: 'Maharashtra',
        pincode: values.shopPincode,
        serviceablePincodes: [values.shopPincode],
        lat: values.lat,
        lng: values.lng,
        deliveryRadiusKm: 5,
        deliveryMode: values.deliveryMode,
        deliveryAvailable: true,
        selfDeliveryFee: 25,
        isOpen: false,
        openTime: '07:00',
        closeTime: '23:00',
        prepTimeMins: 5,
        imageUrl: '/src/assets/images/zingo_dark_store_1797390403501.jpg',
        approvalStatus: 'pending',
        subscriptionStatus: 'trial',
        addressVerificationStatus: 'verified',
        preciseAddressPending: false,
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
        <Link
          to="/customer"
          className="mt-5 inline-block rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold text-[#172019]"
        >
          Go to Customer Store
        </Link>
      </div>
    );
  }

  if (mustPaySubscriptionFirst) {
    const upiId = subUpi?.upiId || 'zingo.subscriptions@okicici';
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-black/10 bg-white p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FFD600]/25 text-[#172019]">
            <CreditCard className="h-6 w-6" />
          </div>
          <div>
            <p className="font-mono text-[11px] font-bold uppercase tracking-wide text-[#16A34A]">
              Step 1 of 2 · Merchant Plan Required
            </p>
            <h1 className="mt-0.5 font-display text-2xl font-extrabold text-[#172019]">
              Activate Merchant Subscription
            </h1>
            <p className="mt-1 text-xs text-neutral-600">
              Only registered merchants can onboard a ZINGO dark store. Complete the{' '}
              <strong>{formatCurrency(onboardingFee)}/month</strong> merchant subscription payment first to unlock store registration.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-black/10 bg-[#F8F9F5] p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold text-[#172019]">
                Pay {formatCurrency(onboardingFee)} via UPI
              </p>
              <p className="mt-0.5 text-neutral-600">
                Payee: <strong>{subUpi?.displayName || 'ZINGO Merchant Subscriptions'}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(upiId);
                  showToast('success', 'UPI ID copied', upiId);
                } catch {
                  showToast('info', 'Copy UPI ID', upiId);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 bg-white px-3 py-1.5 font-mono text-xs font-bold text-[#172019]"
            >
              <Copy className="h-3.5 w-3.5 text-[#16A34A]" />
              {upiId}
            </button>
          </div>
          {subUpi?.notes && <p className="text-[11px] text-neutral-500">{subUpi.notes}</p>}
        </div>

        <form onSubmit={handlePayOnboardingSubscription} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#172019]">
              UPI Transaction / UTR Reference Number
            </label>
            <input
              type="text"
              required
              minLength={4}
              value={txRef}
              onChange={(e) => setTxRef(e.target.value)}
              placeholder="e.g., 435612908765"
              className="w-full rounded-xl border border-black/15 px-3.5 py-2.5 font-mono text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={payingSubscription || txRef.trim().length < 4}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-5 py-3 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {payingSubscription ? 'Submitting Payment...' : 'Submit Subscription Payment & Continue'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl rounded-3xl border border-black/8 bg-white p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#172019]">
            Register Your ZINGO Dark Store
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Step 2 of 2 · Complete your store profile for Super Admin verification.
          </p>
        </div>
        {hasSubmittedSubscription && (
          <span className="rounded-xl bg-[#16A34A]/10 px-3 py-1.5 text-xs font-bold text-[#16A34A]">
            Subscription Payment Submitted
          </span>
        )}
      </div>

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
              placeholder="27ABCDE1234F1Z5"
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
          <div>
            <label className="mb-1 block text-xs font-semibold">City</label>
            <input
              {...form.register('shopCity')}
              placeholder="Pune"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">PIN Code</label>
            <input
              {...form.register('shopPincode')}
              placeholder="411021"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 font-mono text-sm"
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
          <label className="mb-1.5 block text-xs font-semibold">Order Delivery Fulfilment Mode</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-black/12 p-3 text-xs">
              <input
                type="radio"
                value="zingo_partner"
                {...form.register('deliveryMode')}
                className="mt-0.5 accent-[#16A34A]"
              />
              <div>
                <p className="font-bold text-[#172019]">Option B: ZINGO Delivery Partner</p>
                <p className="text-neutral-500">Dispatch orders to verified ZINGO fleet riders.</p>
              </div>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-black/12 p-3 text-xs">
              <input
                type="radio"
                value="store_self_delivery"
                {...form.register('deliveryMode')}
                className="mt-0.5 accent-[#16A34A]"
              />
              <div>
                <p className="font-bold text-[#172019]">Option A: Store Self Delivery</p>
                <p className="text-neutral-500">Fulfil directly with your own store delivery staff.</p>
              </div>
            </label>
          </div>
        </div>

        <div className="rounded-2xl border border-black/8 bg-[#F8F9F5] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="text-xs font-bold text-[#172019]">
                Quick Store Location Lookup (Type PIN Code or Street / Area)
              </label>
              <p className="text-[11px] text-neutral-500">
                Type a Pune PIN (e.g. 411021) or area (e.g. Sus Gaon) to auto-pin the map and fill details.
              </p>
            </div>
            <span className="font-mono text-[11px] text-neutral-500">
              {lat.toFixed(4)}, {lng.toFixed(4)}
            </span>
          </div>
          <LocationSearchBox
            onSelect={(loc) => {
              form.setValue('lat', loc.lat);
              form.setValue('lng', loc.lng);
              if (loc.area) form.setValue('shopArea', loc.area);
              if (loc.city) form.setValue('shopCity', loc.city);
              if (loc.pincode) form.setValue('shopPincode', loc.pincode);
              if (loc.street) form.setValue('shopAddress', loc.street);
            }}
          />
          <LeafletMap
            center={[lat, lng]}
            zoom={14}
            markers={[{ id: 'store', lat, lng, label: 'Store Location', color: 'green' }]}
            onPickLocation={async (newLat, newLng) => {
              form.setValue('lat', newLat);
              form.setValue('lng', newLng);
              const rev = await reverseGeocodeCoords(newLat, newLng);
              if (rev.area) form.setValue('shopArea', rev.area);
              if (rev.city) form.setValue('shopCity', rev.city);
              if (rev.pincode) form.setValue('shopPincode', rev.pincode);
              if (!form.getValues('shopAddress') && rev.street) {
                form.setValue('shopAddress', rev.street);
              }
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
  subscriptions?: MerchantSubscription[];
  platformSettings?: PlatformSettings;
  loading: boolean;
  isSubscriptionExpired?: boolean;
  trialDaysRemaining?: number | null;
}> = ({
  merchant,
  shop,
  products,
  orders,
  subscriptions = [],
  platformSettings,
  loading,
  isSubscriptionExpired = false,
}) => {
  const { showToast } = useToast();
  const location = useLocation();
  const basePath = location.pathname.startsWith('/store') ? '/store' : '/merchant';
  const [busyId, setBusyId] = useState<string | null>(null);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (!merchant || merchant.approvalStatus !== 'approved' || !shop) {
    return (
      <MerchantOnboardingOrApproval
        merchant={merchant}
        shop={shop}
        subscriptions={subscriptions}
        platformSettings={platformSettings}
      />
    );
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
    if (next === 'accepted' && isSubscriptionExpired) {
      showToast('error', 'Subscription expired', 'Renew your store plan before accepting new orders.');
      return;
    }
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
          <p className="mt-1 text-xs text-neutral-500">
            {shop.deliveryMode === 'store_self_delivery' ? 'Store self-delivery' : 'ZINGO rider fleet'}
          </p>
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
          <Link to={`${basePath}/orders`} className="text-xs font-bold text-[#16A34A] hover:underline">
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
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[#172019]">
                      #{order.orderId.slice(-6).toUpperCase()}
                    </span>
                    <span>·</span>
                    <span className="font-semibold capitalize text-[#16A34A]">
                      {order.orderStatus.replace(/_/g, ' ')}
                    </span>
                    <span>·</span>
                    <span className="text-neutral-600">
                      {order.deliveryMode === 'store_self_delivery' ? 'Self Delivery' : 'ZINGO Rider'}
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
                      disabled={busyId === order.orderId || isSubscriptionExpired}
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
                      {order.deliveryMode === 'store_self_delivery'
                        ? 'Ready for Store Dispatch'
                        : 'Ready for Pickup'}
                    </button>
                  )}
                  <Link
                    to={`${basePath}/orders/${order.orderId}`}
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

export const MerchantStoreProfilePage: React.FC<{
  shop: Shop | null;
  orders?: Order[];
}> = ({ shop, orders = [] }) => {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const hasConflictingActiveOrders = useMemo(
    () =>
      orders.some((o) =>
        [
          'accepted',
          'preparing',
          'ready_for_pickup',
          'assigned',
          'picked_up',
          'out_for_delivery',
        ].includes(o.orderStatus)
      ),
    [orders]
  );

  const form = useForm<ShopProfileValues>({
    resolver: zodResolver(shopProfileSchema),
    defaultValues: {
      name: shop?.name || '',
      description: shop?.description || '',
      address: shop?.address || '',
      area: shop?.area || '',
      city: shop?.city || 'Pune',
      pincode: shop?.pincode || PUNE_DEFAULT_PINCODE,
      lat: shop?.lat || DEFAULT_PUNE_LOCATION.lat,
      lng: shop?.lng || DEFAULT_PUNE_LOCATION.lng,
      deliveryRadiusKm: shop?.deliveryRadiusKm || 5,
      openTime: shop?.openTime || '07:00',
      closeTime: shop?.closeTime || '23:00',
      prepTimeMins: shop?.prepTimeMins || 5,
      isOpen: shop?.isOpen ?? true,
      deliveryMode: shop?.deliveryMode || 'zingo_partner',
      deliveryAvailable: shop?.deliveryAvailable ?? true,
      selfDeliveryFee: shop?.selfDeliveryFee ?? 25,
    },
  });

  useEffect(() => {
    if (shop) {
      form.reset({
        name: shop.name,
        description: shop.description || '',
        address: shop.address,
        area: shop.area,
        city: shop.city || 'Pune',
        pincode: shop.pincode || PUNE_DEFAULT_PINCODE,
        lat: shop.lat,
        lng: shop.lng,
        deliveryRadiusKm: shop.deliveryRadiusKm,
        openTime: shop.openTime,
        closeTime: shop.closeTime,
        prepTimeMins: shop.prepTimeMins,
        isOpen: shop.isOpen,
        deliveryMode: shop.deliveryMode || 'zingo_partner',
        deliveryAvailable: shop.deliveryAvailable ?? true,
        selfDeliveryFee: shop.selfDeliveryFee ?? 25,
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
  const selectedDeliveryMode = form.watch('deliveryMode');

  const onSubmit = async (values: ShopProfileValues) => {
    if (
      hasConflictingActiveOrders &&
      values.deliveryMode !== (shop.deliveryMode || 'zingo_partner')
    ) {
      showToast(
        'error',
        'Fulfilment mode locked',
        'Complete all active deliveries before switching between Store Self Delivery and ZINGO Partner.'
      );
      return;
    }

    setSaving(true);
    try {
      const existingPins = Array.isArray(shop.serviceablePincodes) ? shop.serviceablePincodes : [];
      const serviceablePincodes = Array.from(
        new Set([...existingPins, values.pincode.trim()].filter(Boolean))
      );

      await updateDoc(doc(db, 'shops', shop.shopId), {
        ...values,
        serviceablePincodes,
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-[#172019]">
          Store Profile, Hours & Delivery Mode
        </h1>
        {shop.preciseAddressPending && (
          <span className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
            Address Status: Locality Verified (Precise Street Address Pending)
          </span>
        )}
      </div>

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
          <div>
            <label className="mb-1 block text-xs font-semibold">City</label>
            <input {...form.register('city')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Primary PIN Code</label>
            <input {...form.register('pincode')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 font-mono text-sm" />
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

        <div className="rounded-2xl border border-black/10 bg-[#F8F9F5] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wide text-[#172019]">
              Fulfilment Mode Configuration
            </h2>
            {hasConflictingActiveOrders && (
              <span className="text-[11px] font-semibold text-amber-800">
                Locked while active deliveries are in progress
              </span>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                selectedDeliveryMode === 'zingo_partner'
                  ? 'border-[#16A34A] bg-white'
                  : 'border-black/10 bg-white/60'
              } ${hasConflictingActiveOrders ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <input
                type="radio"
                value="zingo_partner"
                disabled={hasConflictingActiveOrders}
                {...form.register('deliveryMode')}
                className="mt-0.5 accent-[#16A34A]"
              />
              <div>
                <p className="font-bold text-[#172019]">Option B: ZINGO Delivery Partner</p>
                <p className="text-neutral-500">
                  Orders marked Ready for Pickup enter the ZINGO rider queue.
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                selectedDeliveryMode === 'store_self_delivery'
                  ? 'border-[#16A34A] bg-white'
                  : 'border-black/10 bg-white/60'
              } ${hasConflictingActiveOrders ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <input
                type="radio"
                value="store_self_delivery"
                disabled={hasConflictingActiveOrders}
                {...form.register('deliveryMode')}
                className="mt-0.5 accent-[#16A34A]"
              />
              <div>
                <p className="font-bold text-[#172019]">Option A: Store Self Delivery</p>
                <p className="text-neutral-500">
                  Store assigns its own runner and verifies customer OTP directly. Excluded from ZINGO rider queue.
                </p>
              </div>
            </label>
          </div>

          {selectedDeliveryMode === 'store_self_delivery' && (
            <div className="max-w-xs">
              <label className="mb-1 block text-xs font-semibold">
                Store Self-Delivery Fee (₹)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                {...form.register('selfDeliveryFee', { valueAsNumber: true })}
                className="w-full rounded-xl border border-black/12 bg-white px-3 py-2 text-sm font-mono"
              />
            </div>
          )}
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

        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2.5 text-sm font-semibold text-[#172019]">
            <input type="checkbox" {...form.register('isOpen')} className="h-4 w-4 accent-[#16A34A]" />
            Store is currently Open & accepting orders
          </label>
          <label className="flex items-center gap-2.5 text-sm font-semibold text-[#172019]">
            <input type="checkbox" {...form.register('deliveryAvailable')} className="h-4 w-4 accent-[#16A34A]" />
            Delivery service available
          </label>
        </div>

        <div className="rounded-2xl border border-black/8 bg-[#F8F9F5] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#172019]">
              Find by PIN / Street or Tap Map to Auto-Pin Store
            </span>
            <span className="font-mono text-neutral-500">{lat.toFixed(4)}, {lng.toFixed(4)}</span>
          </div>
          <LocationSearchBox
            onSelect={(loc) => {
              form.setValue('lat', loc.lat);
              form.setValue('lng', loc.lng);
              if (loc.area) form.setValue('area', loc.area);
              if (loc.city) form.setValue('city', loc.city);
              if (loc.pincode) form.setValue('pincode', loc.pincode);
              if (loc.street) form.setValue('address', loc.street);
            }}
          />
          <LeafletMap
            center={[lat, lng]}
            zoom={14}
            markers={[{ id: shop.shopId, lat, lng, label: shop.name, color: 'green' }]}
            circles={[{ lat, lng, radiusMeters: (form.watch('deliveryRadiusKm') || 5) * 1000 }]}
            onPickLocation={async (newLat, newLng) => {
              form.setValue('lat', newLat);
              form.setValue('lng', newLng);
              const rev = await reverseGeocodeCoords(newLat, newLng);
              if (rev.area) form.setValue('area', rev.area);
              if (rev.city) form.setValue('city', rev.city);
              if (rev.pincode) form.setValue('pincode', rev.pincode);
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
  const location = useLocation();
  const basePath = location.pathname.startsWith('/store') ? '/store' : '/merchant';
  const [searchTerm, setSearchTerm] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  if (!shop) {
    return (
      <EmptyState
        title="Store required"
        description="Approve and activate your store profile before adding products."
      />
    );
  }

  const filtered = products.filter((p) => {
    const packStr = formatProductPack(p).toLowerCase();
    const matchesSearch =
      !searchTerm ||
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      packStr.includes(searchTerm.toLowerCase());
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 bg-white px-4 py-2.5 text-xs font-bold text-[#172019] hover:bg-neutral-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#16A34A]" />
            Bulk Excel / CSV Upload
          </button>
          <Link
            to={`${basePath}/products/new`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD600] px-4 py-2.5 text-xs font-bold text-[#172019] hover:bg-[#f2cb00]"
          >
            <Plus className="h-4 w-4" />
            Add Product
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search SKUs by name or pack size..."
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
            <Link to={`${basePath}/products/new`} className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white">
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
                      {formatProductPack(prod)} · {prod.categoryName || 'General'} ·{' '}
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
                    to={`${basePath}/products/${prod.productId}/edit`}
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

      <BulkProductUploadModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        mode="merchant"
        shops={[shop]}
        defaultShopId={shop.shopId}
        categories={categories}
        products={products}
      />
    </div>
  );
};

export const MerchantProductFormPage: React.FC<{
  merchant?: MerchantProfile | null;
  shop: Shop | null;
  products: Product[];
  categories: Category[];
  allCategories?: Category[];
  categoryRequests?: CategoryRequest[];
  isSubscriptionExpired?: boolean;
}> = ({
  merchant,
  shop,
  products,
  categories,
  allCategories = [],
  categoryRequests = [],
  isSubscriptionExpired = false,
}) => {
  const { productId } = useParams<{ productId: string }>();
  const location = useLocation();
  const basePath = location.pathname.startsWith('/store') ? '/store' : '/merchant';
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const existing = productId ? products.find((p) => p.productId === productId) : undefined;
  const draftId = useMemo(
    () => existing?.productId || `prd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    [existing?.productId]
  );

  const initialPack = useMemo(() => {
    if (existing?.unit || existing?.packSize) {
      return parseLegacyPackUnit(existing.unit, existing.packSize, existing.customUnitLabel);
    }
    return {
      packSizeChoice: 'custom' as const,
      customPackSize: 500,
      unitChoice: 'gms' as const,
      customUnitLabel: undefined,
    };
  }, [existing]);

  const [galleryUrls, setGalleryUrls] = useState<string[]>(existing?.galleryImages || []);

  // Category Request modal state
  const [showCatRequest, setShowCatRequest] = useState(false);
  const [reqName, setReqName] = useState('');
  const [reqParentId, setReqParentId] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [requestingCat, setRequestingCat] = useState(false);

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: existing?.name || '',
      description: existing?.description || '',
      categoryId: existing?.categoryId || categories[0]?.categoryId || '',
      imageUrl: existing?.imageUrl || PRODUCT_PRESET_IMAGES[0].url,
      imageSourceType: existing?.imageSourceType || 'preset',
      sellingPrice: existing?.sellingPrice || 45,
      mrp: existing?.mrp || 55,
      packSizeChoice: initialPack.packSizeChoice,
      customPackSize: initialPack.customPackSize,
      unitChoice: initialPack.unitChoice,
      customUnitLabel: initialPack.customUnitLabel || '',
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
      const parsed = parseLegacyPackUnit(existing.unit, existing.packSize, existing.customUnitLabel);
      setGalleryUrls(existing.galleryImages || []);
      form.reset({
        name: existing.name,
        description: existing.description || '',
        categoryId: existing.categoryId,
        imageUrl: existing.imageUrl || PRODUCT_PRESET_IMAGES[0].url,
        imageSourceType: existing.imageSourceType || 'preset',
        sellingPrice: existing.sellingPrice,
        mrp: existing.mrp,
        packSizeChoice: parsed.packSizeChoice,
        customPackSize: parsed.customPackSize,
        unitChoice: parsed.unitChoice,
        customUnitLabel: parsed.customUnitLabel || '',
        stockQuantity: existing.stockQuantity,
        isAvailable: existing.isAvailable,
        dietaryType: existing.dietaryType,
        searchKeywordsText: existing.searchKeywords?.join(', ') || '',
        isPopular: Boolean(existing.isPopular),
        isBestSeller: Boolean(existing.isBestSeller),
      });
    } else if (categories.length > 0 && !form.getValues('categoryId')) {
      form.setValue('categoryId', categories[0].categoryId);
    }
  }, [existing, categories, form]);

  if (!shop || !user) {
    return <EmptyState title="Store required" description="Please set up your store first." />;
  }

  const watchedPackSizeChoice = form.watch('packSizeChoice');
  const watchedCustomPackSize = form.watch('customPackSize');
  const watchedUnitChoice = form.watch('unitChoice');
  const watchedCustomUnit = form.watch('customUnitLabel');

  const handleRequestCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const combinedDesc = [reqDesc.trim(), reqNotes.trim()].filter(Boolean).join(' · ');
    const parsed = categoryRequestSchema.safeParse({
      requestedName: reqName,
      suggestedParentCategoryId: reqParentId || undefined,
      description: combinedDesc || undefined,
    });
    if (!parsed.success) {
      showToast('error', 'Invalid request', parsed.error.issues[0]?.message || 'Check category name.');
      return;
    }

    const normalized = parsed.data.requestedName.trim().toLowerCase();
    const dupCat = [...categories, ...allCategories].some(
      (c) => c.name.trim().toLowerCase() === normalized
    );
    const dupReq = categoryRequests.some(
      (r) => r.requestedName.trim().toLowerCase() === normalized && r.status === 'pending'
    );
    if (dupCat || dupReq) {
      showToast('error', 'Duplicate category', 'A category or pending request with this name already exists.');
      return;
    }

    setRequestingCat(true);
    try {
      const requestId = createId('catreq');
      const parent = allCategories.find((c) => c.categoryId === parsed.data.suggestedParentCategoryId);
      await setDoc(doc(db, 'categoryRequests', requestId), {
        requestId,
        merchantId: shop.merchantId,
        merchantOwnerId: user.uid,
        merchantName: merchant?.businessName || shop.name,
        shopId: shop.shopId,
        requestedName: parsed.data.requestedName.trim(),
        ...(parent ? { suggestedParentCategoryId: parent.categoryId } : {}),
        ...(parsed.data.description ? { description: parsed.data.description } : {}),
        status: 'pending',
        visibility: 'selected_merchants',
        allowedMerchantIds: [shop.merchantId],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Category request submitted', 'Super Admin will review and approve it.');
      setReqName('');
      setReqParentId('');
      setReqDesc('');
      setReqNotes('');
      setShowCatRequest(false);
    } catch (err) {
      showToast('error', 'Request failed', err instanceof Error ? err.message : 'Unable to submit request.');
    } finally {
      setRequestingCat(false);
    }
  };

  const onSubmit = async (values: ProductFormValues) => {
    if (isSubscriptionExpired) {
      showToast('error', 'Subscription expired', 'Renew your plan to publish or update catalogue items.');
      return;
    }

    const authorizedCat = categories.find((c) => c.categoryId === values.categoryId);
    if (!authorizedCat) {
      showToast('error', 'Unauthorized category', 'Select an approved category assigned to your store.');
      return;
    }

    setSaving(true);
    try {
      const packFields = buildProductPackFields({
        packSizeChoice: values.packSizeChoice,
        customPackSize: values.customPackSize,
        unitChoice: values.unitChoice,
        customUnitLabel: values.customUnitLabel,
      });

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
        keywords.push(values.name.toLowerCase(), authorizedCat.name.toLowerCase());
      }

      const resolvedImageUrl = values.imageUrl || PRODUCT_PRESET_IMAGES[0].url;
      const resolvedSourceType = resolvedImageUrl.startsWith('/products/')
        ? 'preset'
        : resolvedImageUrl.includes('firebasestorage')
        ? 'upload'
        : 'url';

      const cleanGallery = Array.from(
        new Set([resolvedImageUrl, ...galleryUrls].filter(Boolean))
      ).slice(0, 6);

      const savedProduct: Product = {
        productId: draftId,
        shopId: shop.shopId,
        merchantId: shop.merchantId,
        ownerId: user.uid,
        categoryId: values.categoryId,
        categoryName: authorizedCat.name,
        name: values.name,
        description: values.description || '',
        imageUrl: resolvedImageUrl,
        imageSourceType: resolvedSourceType,
        galleryImages: cleanGallery,
        sellingPrice: values.sellingPrice,
        mrp: values.mrp,
        discountPercent,
        ...packFields,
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
        await updateDoc(doc(db, 'products', draftId), {
          categoryId: values.categoryId,
          categoryName: authorizedCat.name,
          name: values.name,
          description: values.description || '',
          imageUrl: resolvedImageUrl,
          imageSourceType: resolvedSourceType,
          galleryImages: cleanGallery,
          sellingPrice: values.sellingPrice,
          mrp: values.mrp,
          discountPercent,
          ...packFields,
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
          await resolveLowStockRefillAlerts(draftId, values.stockQuantity);
        }
        showToast('success', 'Product updated');
      } else {
        await setDoc(doc(db, 'products', draftId), {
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
      navigate(`${basePath}/products`);
    } catch (err) {
      showToast('error', 'Save failed', err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  const formattedPreview = buildProductPackFields({
    packSizeChoice: watchedPackSizeChoice || '1',
    customPackSize: watchedCustomPackSize,
    unitChoice: watchedUnitChoice || 'gms',
    customUnitLabel: watchedCustomUnit,
  }).unit;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to={`${basePath}/products`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Catalogue
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#172019]">
          {existing ? `Edit ${existing.name}` : 'Add New Product'}
        </h1>
        <button
          type="button"
          onClick={() => setShowCatRequest((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 bg-white px-3.5 py-2 text-xs font-bold text-[#172019] hover:bg-neutral-50"
        >
          <FolderPlus className="h-4 w-4 text-[#16A34A]" />
          {showCatRequest ? 'Close Category Request' : '+ Request New Category'}
        </button>
      </div>

      {showCatRequest && (
        <form onSubmit={handleRequestCategory} className="space-y-3 rounded-2xl border border-[#16A34A]/30 bg-white p-5">
          <h2 className="font-display text-sm font-bold text-[#172019]">
            Request a New Category for Admin Approval
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Requested Category Name</label>
              <input
                type="text"
                required
                value={reqName}
                onChange={(e) => setReqName(e.target.value)}
                placeholder="e.g., Notebooks & Registers"
                className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Parent Category (Optional)</label>
              <select
                value={reqParentId}
                onChange={(e) => setReqParentId(e.target.value)}
                className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm"
              >
                <option value="">None (Top-level)</option>
                {allCategories.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={reqDesc}
              onChange={(e) => setReqDesc(e.target.value)}
              placeholder="Short description (optional)"
              className="w-full rounded-xl border border-black/12 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              placeholder="Why your store needs this category (optional)"
              className="w-full rounded-xl border border-black/12 px-3 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={requestingCat}
            className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
          >
            {requestingCat ? 'Submitting...' : 'Submit Category Request'}
          </button>

          {categoryRequests.length > 0 && (
            <div className="border-t border-black/8 pt-3 text-xs">
              <p className="font-semibold text-neutral-500">Your Recent Category Requests:</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {categoryRequests.slice(0, 5).map((r) => (
                  <span
                    key={r.requestId}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      r.status === 'approved'
                        ? 'bg-[#16A34A]/10 text-[#16A34A]'
                        : r.status === 'rejected'
                        ? 'bg-red-50 text-red-600'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {r.requestedName} ({r.status})
                  </span>
                ))}
              </div>
            </div>
          )}
        </form>
      )}

      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 rounded-2xl border border-black/8 bg-white p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Product Name</label>
            <input {...form.register('name')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
            {form.formState.errors.name && (
              <p className="mt-1 text-xs text-red-600">{form.formState.errors.name.message}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Approved Category</label>
            <select {...form.register('categoryId')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm">
              {categories.length === 0 ? (
                <option value="">No authorized categories yet</option>
              ) : (
                categories.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
            {form.formState.errors.categoryId && (
              <p className="mt-1 text-xs text-red-600">{form.formState.errors.categoryId.message}</p>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">Description</label>
          <textarea {...form.register('description')} rows={2} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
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
            <label className="mb-1 block text-xs font-semibold">Stock Qty</label>
            <input type="number" {...form.register('stockQuantity', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
          </div>
        </div>

        {/* Separated Field A: Pack Size & Field B: Measurement Unit */}
        <div className="grid gap-4 rounded-2xl border border-black/10 bg-[#F8F9F5] p-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#172019]">
              Field A · Pack Size
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PACK_SIZE_PRESETS.map((preset) => {
                const active = watchedPackSizeChoice === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      form.setValue('packSizeChoice', preset, { shouldValidate: true });
                      if (preset !== 'custom') {
                        form.setValue('customPackSize', undefined, { shouldValidate: true });
                      }
                    }}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold ${
                      active ? 'bg-[#172019] text-white' : 'border border-black/12 bg-white text-[#172019]'
                    }`}
                  >
                    {preset === 'custom' ? 'Custom' : preset}
                  </button>
                );
              })}
            </div>
            {watchedPackSizeChoice === 'custom' && (
              <input
                type="number"
                step="0.01"
                min="0.01"
                {...form.register('customPackSize', { valueAsNumber: true })}
                placeholder="Enter custom numeric pack size (e.g. 500)"
                className="mt-2 w-full rounded-xl border border-black/12 bg-white px-3 py-2 font-mono text-sm"
              />
            )}
            {form.formState.errors.customPackSize && (
              <p className="mt-1 text-xs text-red-600">{form.formState.errors.customPackSize.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#172019]">
              Field B · Measurement Unit
            </label>
            <div className="flex flex-wrap gap-1.5">
              {UNIT_PRESETS.map((u) => {
                const active = watchedUnitChoice === u;
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => {
                      form.setValue('unitChoice', u, { shouldValidate: true });
                      if (u !== 'custom') {
                        form.setValue('customUnitLabel', '');
                      }
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                      active ? 'bg-[#16A34A] text-white' : 'border border-black/12 bg-white text-[#172019]'
                    }`}
                  >
                    {u === 'custom' ? 'Custom' : u}
                  </button>
                );
              })}
            </div>
            {watchedUnitChoice === 'custom' && (
              <input
                type="text"
                {...form.register('customUnitLabel')}
                placeholder="e.g., pcs, pack, box, bottle, dozen"
                className="mt-2 w-full rounded-xl border border-black/12 bg-white px-3 py-2 text-sm"
              />
            )}
            {form.formState.errors.customUnitLabel && (
              <p className="mt-1 text-xs text-red-600">{form.formState.errors.customUnitLabel.message}</p>
            )}
            <p className="mt-2 text-[11px] text-neutral-500">
              Customer display preview: <strong className="text-[#172019]">{formattedPreview}</strong>
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Dietary Preference</label>
            <select {...form.register('dietaryType')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm">
              <option value="veg">Vegetarian</option>
              <option value="non_veg">Non-Vegetarian</option>
              <option value="na">Non-Food / Stationery / N/A</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Search Keywords (Comma-separated)</label>
            <input
              {...form.register('searchKeywordsText')}
              placeholder="e.g., tomato, fresh, vegetable"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <ProductImageSelector
          merchantId={shop.merchantId}
          productId={draftId}
          primaryUrl={form.watch('imageUrl') || PRODUCT_PRESET_IMAGES[0].url}
          galleryUrls={galleryUrls}
          onChangePrimary={(url) => form.setValue('imageUrl', url)}
          onChangeGallery={setGalleryUrls}
        />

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
          disabled={saving || isSubscriptionExpired || categories.length === 0}
          className="rounded-xl bg-[#16A34A] px-6 py-3 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {saving ? 'Saving...' : existing ? 'Update Product' : 'Publish Product'}
        </button>
      </form>
    </div>
  );
};
