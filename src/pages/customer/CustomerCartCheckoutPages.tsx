import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  calculateOrderTotals,
  createId,
  fetchUserAddresses,
  placeOrderTransaction,
} from '../../lib/firestore';
import { addressSchema, type AddressFormValues } from '../../schemas';
import { useAuth } from '../../contexts/AuthContext';
import { useCart } from '../../contexts/CartContext';
import { useToast } from '../../contexts/ToastContext';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';
import { formatCurrency } from '../../utils/geo';
import { isShopServiceableForLocation } from '../../utils/locationFilter';
import { formatProductPack } from '../../utils/productUnits';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { LeafletMap } from '../../components/common/LeafletMap';
import { ProductImage } from '../../components/common/ProductImage';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import { DEFAULT_PUNE_LOCATION, PUNE_DEFAULT_PINCODE } from '../../constants/locations';
import type { Address, Order, OrderSecret } from '../../types';

export const CustomerCartPage: React.FC = () => {
  const { cart, selectedLocation, itemSubtotal, updateQuantity, applyCouponCode, clearCart } = useCart();
  const { coupons, products, shops, serviceAreas, settings } = useCustomerCatalog();
  const { showToast } = useToast();
  const [couponInput, setCouponInput] = useState(cart.couponCode || '');
  const [confirmClear, setConfirmClear] = useState(false);

  const productMap = useMemo(() => new Map(products.map((p) => [p.productId, p])), [products]);
  const shop = useMemo(() => shops.find((s) => s.shopId === cart.shopId), [shops, cart.shopId]);
  const serviceability = useMemo(() => {
    if (!cart.shopId) return { serviceable: true, reason: '' };
    if (!shop) return { serviceable: false, reason: 'Store is currently unavailable or offline.' };
    return isShopServiceableForLocation(shop, selectedLocation, serviceAreas);
  }, [cart.shopId, shop, selectedLocation, serviceAreas]);

  const activeCoupon = useMemo(
    () =>
      coupons.find(
        (c) => c.code.toUpperCase() === (cart.couponCode || '').toUpperCase() && c.isActive
      ) || null,
    [coupons, cart.couponCode]
  );

  const totals = useMemo(
    () =>
      calculateOrderTotals(
        cart.items.map((i) => ({ unitPrice: i.sellingPrice, quantity: i.quantity })),
        settings,
        activeCoupon,
        shop || null
      ),
    [cart.items, settings, activeCoupon, shop]
  );

  const hasStockIssue = cart.items.some((item) => {
    const prod = productMap.get(item.productId);
    return prod ? !prod.isAvailable || prod.stockQuantity < item.quantity : false;
  });

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      await applyCouponCode('');
      return;
    }
    const found = coupons.find((c) => c.code.toUpperCase() === code && c.isActive);
    if (!found) {
      showToast('error', 'Invalid coupon', `Code "${code}" is not active.`);
      return;
    }
    if (itemSubtotal < found.minOrderAmount) {
      showToast(
        'error',
        'Minimum order not met',
        `Add ${formatCurrency(found.minOrderAmount - itemSubtotal)} more to use ${found.code}.`
      );
      return;
    }
    await applyCouponCode(found.code);
    showToast('success', 'Coupon applied', `${found.code} discount added.`);
  };

  if (cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          title="Your ZINGO cart is empty"
          description="Add fresh groceries, dairy, snacks, or daily essentials from a nearby store."
          action={
            <Link
              to="/customer"
              className="inline-flex items-center gap-2 rounded-xl bg-[#FFD600] px-5 py-2.5 text-sm font-bold text-[#172019]"
            >
              Browse Storefront
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Your Cart</h1>
          <p className="text-sm text-neutral-600">
            Fulfilling from <strong className="text-[#172019]">{cart.shopName}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirmClear(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear Cart
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          {cart.items.map((item) => {
            const liveProd = productMap.get(item.productId);
            const maxStock = liveProd?.stockQuantity ?? 99;
            const unavailable = liveProd ? !liveProd.isAvailable || maxStock < item.quantity : false;
            return (
              <div
                key={item.productId}
                className="flex items-center gap-4 rounded-2xl border border-black/8 bg-white p-4"
              >
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[#F8F9F5]">
                  <ProductImage src={item.imageUrl} alt={item.name} className="h-full w-full" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display text-sm font-bold text-[#172019]">
                    {item.name}
                  </h2>
                  <p className="text-xs text-neutral-500">
                    {formatProductPack(item)} · <span className="font-mono">{formatCurrency(item.sellingPrice)}</span> each
                  </p>
                  {unavailable && (
                    <p className="mt-1 text-xs font-semibold text-red-600">
                      Insufficient stock ({maxStock} available)
                    </p>
                  )}
                </div>

                <div className="inline-flex h-9 items-center rounded-xl bg-[#16A34A] text-white">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                    className="flex h-9 w-8 items-center justify-center rounded-l-xl hover:bg-[#15803D]"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-2 font-mono text-xs font-bold tabular-nums">{item.quantity}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={item.quantity >= maxStock}
                    onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                    className="flex h-9 w-8 items-center justify-center rounded-r-xl hover:bg-[#15803D] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="w-16 text-right font-mono text-sm font-bold text-[#172019] tabular-nums">
                  {formatCurrency(item.sellingPrice * item.quantity)}
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">Apply Coupon</h2>
            <form onSubmit={handleApplyCoupon} className="mt-3 flex gap-2">
              <div className="relative flex-1">
                <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Enter code e.g. SAVE20"
                  className="w-full rounded-xl border border-black/12 py-2.5 pl-9 pr-3 font-mono text-xs uppercase focus:border-[#16A34A] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-bold text-white hover:bg-black"
              >
                Apply
              </button>
            </form>

            {coupons.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {coupons.slice(0, 3).map((c) => (
                  <button
                    key={c.couponId}
                    type="button"
                    onClick={() => setCouponInput(c.code)}
                    className="flex w-full items-center justify-between rounded-xl bg-[#F8F9F5] px-3 py-2 text-left text-xs hover:bg-[#EAECE4]"
                  >
                    <span className="font-mono font-bold text-[#16A34A]">{c.code}</span>
                    <span className="truncate pl-2 text-neutral-600">{c.description}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">Bill Summary</h2>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between text-neutral-600">
                <dt>Item Subtotal</dt>
                <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                  {formatCurrency(totals.itemSubtotal)}
                </dd>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-[#16A34A]">
                  <dt>Coupon Discount ({activeCoupon?.code})</dt>
                  <dd className="font-mono font-semibold tabular-nums">-{formatCurrency(totals.discount)}</dd>
                </div>
              )}
              <div className="flex justify-between text-neutral-600">
                <dt>Delivery Fee</dt>
                <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                  {totals.deliveryFee === 0 ? 'FREE' : formatCurrency(totals.deliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between text-neutral-600">
                <dt>Platform Handling</dt>
                <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                  {formatCurrency(totals.platformFee)}
                </dd>
              </div>
              {totals.tax > 0 && (
                <div className="flex justify-between text-neutral-600">
                  <dt>Taxes ({settings.taxRatePercent}%)</dt>
                  <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                    {formatCurrency(totals.tax)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-t border-black/8 pt-3 text-base font-bold text-[#172019]">
                <dt>Grand Total</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(totals.total)}</dd>
              </div>
            </dl>

            {totals.itemSubtotal < settings.minOrderValue && (
              <p className="mt-3 text-xs font-semibold text-amber-700">
                Minimum order value is {formatCurrency(settings.minOrderValue)}.
              </p>
            )}

            {!serviceability.serviceable && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                <p className="font-bold">Store unavailable for {selectedLocation.label}</p>
                <p className="mt-0.5">{serviceability.reason}</p>
              </div>
            )}

            <Link
              to={
                hasStockIssue ||
                !serviceability.serviceable ||
                totals.itemSubtotal < settings.minOrderValue
                  ? '#'
                  : '/customer/checkout'
              }
              onClick={(e) => {
                if (!serviceability.serviceable) {
                  e.preventDefault();
                  showToast('error', 'Store unavailable in your area', serviceability.reason || 'Change delivery pin or clear cart.');
                  return;
                }
                if (hasStockIssue || totals.itemSubtotal < settings.minOrderValue) {
                  e.preventDefault();
                  showToast('error', 'Cannot proceed', 'Resolve stock or minimum order requirements first.');
                }
              }}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#16A34A] px-5 py-3 text-sm font-bold text-white hover:bg-[#15803D]"
            >
              Proceed to Checkout · {formatCurrency(totals.total)}
            </Link>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmClear}
        title="Clear entire cart?"
        description="All items in your current cart will be removed."
        confirmLabel="Clear Cart"
        tone="danger"
        onConfirm={async () => {
          await clearCart();
          setConfirmClear(false);
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
};

export const CustomerAddressManagementPage: React.FC = () => {
  const { user, profile } = useAuth();
  const { setSelectedLocation } = useCart();
  const { showToast } = useToast();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Address | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AddressFormValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      label: 'Home',
      recipientName: profile?.displayName || '',
      phone: profile?.phone || '',
      line1: '',
      line2: '',
      landmark: '',
      city: DEFAULT_PUNE_LOCATION.city,
      pincode: PUNE_DEFAULT_PINCODE,
      lat: DEFAULT_PUNE_LOCATION.lat,
      lng: DEFAULT_PUNE_LOCATION.lng,
      isDefault: true,
    },
  });

  const watchedLat = watch('lat');
  const watchedLng = watch('lng');

  const loadAddresses = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const list = await fetchUserAddresses(user.uid);
      setAddresses(list);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadAddresses();
  }, [loadAddresses]);

  const onSubmit = async (values: AddressFormValues) => {
    if (!user) return;
    const addressId = createId('adr');
    try {
      await setDoc(doc(db, 'addresses', addressId), {
        addressId,
        userId: user.uid,
        label: values.label,
        recipientName: values.recipientName,
        phone: values.phone,
        line1: values.line1,
        ...(values.line2 ? { line2: values.line2 } : {}),
        ...(values.landmark ? { landmark: values.landmark } : {}),
        city: values.city,
        pincode: values.pincode,
        lat: values.lat,
        lng: values.lng,
        isDefault: values.isDefault || addresses.length === 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (values.isDefault || addresses.length === 0) {
        await updateDoc(doc(db, 'users', user.uid), {
          defaultAddressId: addressId,
          updatedAt: serverTimestamp(),
        });
        setSelectedLocation({
          label: values.label,
          addressText: `${values.line1}, ${values.city}`,
          city: values.city,
          pincode: values.pincode,
          lat: values.lat,
          lng: values.lng,
        });
      }
      showToast('success', 'Address saved', `${values.label} added to your address book.`);
      reset();
      setShowForm(false);
      await loadAddresses();
    } catch (err) {
      showToast('error', 'Save failed', err instanceof Error ? err.message : 'Unable to save address.');
    }
  };

  if (loading) return <LoadingSkeleton rows={3} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Saved Delivery Addresses</h1>
          <p className="text-sm text-neutral-600">Manage home, office, and family delivery coordinates.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="rounded-xl bg-[#16A34A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#15803D]"
        >
          {showForm ? 'Close Form' : '+ Add New Address'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 rounded-2xl border border-black/8 bg-white p-6">
          <LeafletMap
            center={[watchedLat, watchedLng]}
            zoom={14}
            markers={[{ id: 'pin', lat: watchedLat, lng: watchedLng, label: 'Drop Location', color: 'green' }]}
            onPickLocation={(lat, lng) => {
              setValue('lat', lat);
              setValue('lng', lng);
            }}
            heightClass="h-56"
          />
          <p className="text-xs text-neutral-500">Tap anywhere on the map to set exact delivery coordinates.</p>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Label</label>
              <input {...register('label')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              {errors.label && <p className="mt-1 text-xs text-red-600">{errors.label.message}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Recipient Name</label>
              <input {...register('recipientName')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              {errors.recipientName && <p className="mt-1 text-xs text-red-600">{errors.recipientName.message}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Phone</label>
              <input {...register('phone')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Flat / Street / Building</label>
              <input {...register('line1')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              {errors.line1 && <p className="mt-1 text-xs text-red-600">{errors.line1.message}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Landmark (optional)</label>
              <input {...register('landmark')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">City</label>
              <input {...register('city')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">PIN / Postal Code</label>
              <input {...register('pincode')} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              {errors.pincode && <p className="mt-1 text-xs text-red-600">{errors.pincode.message}</p>}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-[#172019]">
            <input type="checkbox" {...register('isDefault')} className="h-4 w-4 accent-[#16A34A]" />
            Set as default delivery address
          </label>

          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-[#172019] px-5 py-2.5 text-sm font-bold text-white hover:bg-black disabled:opacity-50"
          >
            {isSubmitting ? 'Saving...' : 'Save Address'}
          </button>
        </form>
      )}

      {addresses.length === 0 ? (
        <EmptyState
          title="No saved addresses yet"
          description="Add a delivery address so you can check out in one tap."
        />
      ) : (
        <div className="space-y-3">
          {addresses.map((adr) => (
            <div
              key={adr.addressId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-bold text-[#172019]">
                  <MapPin className="h-4 w-4 text-[#16A34A]" />
                  <span>{adr.label}</span>
                  {adr.isDefault && <span className="text-[#16A34A]">· Default</span>}
                </div>
                <p className="mt-1 text-sm text-[#172019]">
                  {adr.line1}
                  {adr.landmark ? `, ${adr.landmark}` : ''}, {adr.city} {adr.pincode}
                </p>
                <p className="mt-0.5 text-xs text-neutral-500">
                  {adr.recipientName} · {adr.phone}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLocation({
                      label: adr.label,
                      addressText: `${adr.line1}, ${adr.city}`,
                      city: adr.city,
                      pincode: adr.pincode,
                      lat: adr.lat,
                      lng: adr.lng,
                    });
                    showToast('success', 'Active address updated', adr.label);
                  }}
                  className="rounded-xl border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-neutral-50"
                >
                  Use Here
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(adr)}
                  className="rounded-xl p-2 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                  aria-label="Delete address"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete saved address?"
        description={`Remove "${deleteTarget?.label}" from your saved delivery addresses?`}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteDoc(doc(db, 'addresses', deleteTarget.addressId));
          setDeleteTarget(null);
          showToast('success', 'Address deleted');
          await loadAddresses();
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export const CustomerCheckoutPage: React.FC = () => {
  const { user, profile } = useAuth();
  const { cart, selectedLocation } = useCart();
  const { coupons, shops, serviceAreas, settings } = useCustomerCatalog();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [instructions, setInstructions] = useState('');
  const [placing, setPlacing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [idempotencyKey] = useState(() => createId('idem'));

  // Quick manual address fallback if customer has no saved address yet
  const [manualLine1, setManualLine1] = useState(selectedLocation.addressText);
  const [manualPhone, setManualPhone] = useState(profile?.phone || '');
  const [manualPincode, setManualPincode] = useState(selectedLocation.pincode || PUNE_DEFAULT_PINCODE);

  useEffect(() => {
    if (!user) return;
    fetchUserAddresses(user.uid)
      .then((list) => {
        setAddresses(list);
        const def = list.find((a) => a.isDefault) || list[0];
        if (def) setSelectedAddressId(def.addressId);
      })
      .catch(() => setAddresses([]));
  }, [user]);

  const shop = useMemo(() => shops.find((s) => s.shopId === cart.shopId) || null, [shops, cart.shopId]);
  const chosenAddress = useMemo(
    () => addresses.find((a) => a.addressId === selectedAddressId),
    [addresses, selectedAddressId]
  );

  const checkoutServiceability = useMemo(() => {
    if (!shop) return { serviceable: false, reason: 'This store is offline or unavailable.' };
    const locToCheck = chosenAddress
      ? {
          city: chosenAddress.city,
          pincode: chosenAddress.pincode,
          lat: chosenAddress.lat,
          lng: chosenAddress.lng,
          label: chosenAddress.label,
        }
      : {
          city: selectedLocation.city,
          pincode: manualPincode.trim() || selectedLocation.pincode,
          lat: selectedLocation.lat,
          lng: selectedLocation.lng,
          label: selectedLocation.label,
        };
    return isShopServiceableForLocation(shop, locToCheck, serviceAreas);
  }, [shop, chosenAddress, selectedLocation, manualPincode, serviceAreas]);

  const activeCoupon = useMemo(
    () =>
      coupons.find(
        (c) => c.code.toUpperCase() === (cart.couponCode || '').toUpperCase() && c.isActive
      ) || null,
    [coupons, cart.couponCode]
  );

  const totals = useMemo(
    () =>
      calculateOrderTotals(
        cart.items.map((i) => ({ unitPrice: i.sellingPrice, quantity: i.quantity })),
        settings,
        activeCoupon,
        shop
      ),
    [cart.items, settings, activeCoupon, shop]
  );

  if (cart.items.length === 0) {
    return (
      <EmptyState
        title="Nothing to check out"
        description="Your cart is empty. Add items from a store first."
        action={
          <Link to="/customer" className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-sm font-bold text-[#172019]">
            Go Shopping
          </Link>
        }
      />
    );
  }

  const handlePlaceOrder = async () => {
    if (!user) return;
    setErrorMsg('');
    const chosen = addresses.find((a) => a.addressId === selectedAddressId);
    const snapshot = chosen
      ? {
          label: chosen.label,
          recipientName: chosen.recipientName,
          phone: chosen.phone,
          line1: chosen.line1,
          ...(chosen.line2 ? { line2: chosen.line2 } : {}),
          ...(chosen.landmark ? { landmark: chosen.landmark } : {}),
          city: chosen.city,
          pincode: chosen.pincode,
          lat: chosen.lat,
          lng: chosen.lng,
        }
      : {
          label: selectedLocation.label,
          recipientName: profile?.displayName || user.displayName || 'Customer',
          phone: manualPhone.trim() || '+91 90000 00000',
          line1: manualLine1.trim() || selectedLocation.addressText,
          city: selectedLocation.city,
          pincode: manualPincode.trim() || PUNE_DEFAULT_PINCODE,
          lat: selectedLocation.lat,
          lng: selectedLocation.lng,
        };

    if (!snapshot.line1 || snapshot.phone.length < 6) {
      setErrorMsg('Please provide a valid delivery address and contact phone number.');
      return;
    }

    if (!checkoutServiceability.serviceable) {
      setErrorMsg(
        checkoutServiceability.reason ||
          'This store does not deliver to your selected delivery city or PIN code.'
      );
      return;
    }

    setPlacing(true);
    try {
      const res = await placeOrderTransaction({
        idempotencyKey,
        shopId: cart.shopId,
        cartItems: cart.items,
        address: snapshot,
        deliveryInstructions: instructions.trim() || undefined,
        couponCode: activeCoupon?.code,
        customerName: snapshot.recipientName,
        customerPhone: snapshot.phone,
      });
      showToast('success', 'Order placed!', `Order #${res.orderId.slice(-6).toUpperCase()} confirmed.`);
      navigate(`/customer/orders/${res.orderId}/confirmation`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to place order. Please retry.';
      setErrorMsg(msg);
      showToast('error', 'Order failed', msg);
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/customer/cart" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Cart
      </Link>

      <h1 className="font-display text-2xl font-bold text-[#172019]">Checkout · {cart.shopName}</h1>

      {errorMsg && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <section className="rounded-2xl border border-black/8 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#172019]">Delivery Address</h2>
              <Link to="/customer/addresses" className="text-xs font-bold text-[#16A34A] hover:underline">
                Manage Addresses
              </Link>
            </div>

            {addresses.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                {addresses.map((adr) => (
                  <label
                    key={adr.addressId}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                      selectedAddressId === adr.addressId
                        ? 'border-[#16A34A] bg-[#16A34A]/5'
                        : 'border-black/10 hover:bg-neutral-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="checkoutAddress"
                      checked={selectedAddressId === adr.addressId}
                      onChange={() => setSelectedAddressId(adr.addressId)}
                      className="mt-1 accent-[#16A34A]"
                    />
                    <div className="text-xs">
                      <p className="font-bold text-[#172019]">
                        {adr.label} · {adr.recipientName}
                      </p>
                      <p className="mt-0.5 text-neutral-600">
                        {adr.line1}, {adr.city} {adr.pincode}
                      </p>
                      <p className="mt-0.5 text-neutral-500">{adr.phone}</p>
                    </div>
                  </label>
                ))}
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-neutral-500">
                  Delivering to pin <strong>{selectedLocation.label}</strong>. Confirm street & phone:
                </p>
                <input
                  type="text"
                  value={manualLine1}
                  onChange={(e) => setManualLine1(e.target.value)}
                  placeholder="House / Flat / Street address"
                  className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="tel"
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value)}
                    placeholder="Phone (+91 98...)"
                    className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    value={manualPincode}
                    onChange={(e) => setManualPincode(e.target.value)}
                    placeholder="PIN Code"
                    className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">Delivery Instructions</h2>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. Ring bell once, leave at main gate, call on arrival..."
              className="mt-2.5 w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
            />
          </section>

          <section className="rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">Payment & Fulfilment Method</h2>
            <div className="mt-3 flex items-center justify-between rounded-xl border border-[#16A34A] bg-[#16A34A]/5 p-4">
              <div>
                <p className="text-sm font-bold text-[#172019]">
                  Cash on Delivery (COD) ·{' '}
                  {shop?.deliveryMode === 'store_self_delivery'
                    ? 'Delivered by Store Staff'
                    : 'Delivered by ZINGO Partner'}
                </p>
                <p className="text-xs text-neutral-600">
                  Pay {formatCurrency(totals.total)} via cash or UPI upon 4-digit OTP verification.
                </p>
              </div>
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#16A34A]" />
            </div>
          </section>
        </div>

        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">Order Summary</h2>
            <div className="mt-3 max-h-56 space-y-2 overflow-y-auto border-b border-black/8 pb-3 text-xs">
              {cart.items.map((item) => (
                <div key={item.productId} className="flex justify-between gap-2">
                  <span className="text-neutral-700">
                    {item.name} ({formatProductPack(item)}) × <strong className="font-mono">{item.quantity}</strong>
                  </span>
                  <span className="font-mono font-semibold text-[#172019] tabular-nums">
                    {formatCurrency(item.sellingPrice * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between text-neutral-600">
                <dt>Item Subtotal</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(totals.itemSubtotal)}</dd>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-[#16A34A]">
                  <dt>Discount ({activeCoupon?.code})</dt>
                  <dd className="font-mono tabular-nums">-{formatCurrency(totals.discount)}</dd>
                </div>
              )}
              <div className="flex justify-between text-neutral-600">
                <dt>Delivery Fee</dt>
                <dd className="font-mono tabular-nums">
                  {totals.deliveryFee === 0 ? 'FREE' : formatCurrency(totals.deliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between text-neutral-600">
                <dt>Platform Fee</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(totals.platformFee)}</dd>
              </div>
              {totals.tax > 0 && (
                <div className="flex justify-between text-neutral-600">
                  <dt>Tax</dt>
                  <dd className="font-mono tabular-nums">{formatCurrency(totals.tax)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-black/8 pt-3 text-base font-bold text-[#172019]">
                <dt>Payable on Delivery</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(totals.total)}</dd>
              </div>
            </dl>

            {!checkoutServiceability.serviceable && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                {checkoutServiceability.reason}
              </div>
            )}

            <button
              type="button"
              disabled={placing || !checkoutServiceability.serviceable}
              onClick={handlePlaceOrder}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#FFD600] px-5 py-3 text-sm font-extrabold text-[#172019] shadow-xs hover:bg-[#f2cb00] disabled:opacity-50"
            >
              <ShoppingBag className="h-4 w-4" />
              {placing ? 'Confirming Order...' : `Place Order · ${formatCurrency(totals.total)}`}
            </button>

            <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
              <ShieldCheck className="h-3.5 w-3.5 text-[#16A34A]" />
              <span>Protected by atomic stock check & 4-digit delivery OTP</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const CustomerOrderConfirmationPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [secret, setSecret] = useState<OrderSecret | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!orderId) return;
    Promise.all([getDoc(doc(db, 'orders', orderId)), getDoc(doc(db, 'orderSecrets', orderId))])
      .then(([oSnap, sSnap]) => {
        setOrder(oSnap.exists() ? (oSnap.data() as Order) : null);
        setSecret(sSnap.exists() ? (sSnap.data() as OrderSecret) : null);
      })
      .finally(() => setLoading(false));
  }, [orderId]);

  if (loading) return <LoadingSkeleton rows={3} />;

  if (!order) {
    return (
      <EmptyState
        title="Order not found"
        description="Unable to locate this order confirmation."
        action={
          <Link to="/customer/orders" className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-semibold text-white">
            View Orders
          </Link>
        }
      />
    );
  }

  return (
    <div className="mx-auto max-w-xl rounded-3xl border border-black/8 bg-white p-8 text-center shadow-xs">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#16A34A]/12 text-[#16A34A]">
        <CheckCircle2 className="h-8 w-8" />
      </span>
      <h1 className="mt-4 font-display text-2xl font-extrabold text-[#172019]">Order Confirmed!</h1>
      <p className="mt-1.5 text-sm text-neutral-600">
        {order.shopName} has received order{' '}
        <strong className="font-mono text-[#172019]">#{order.orderId.slice(-6).toUpperCase()}</strong>
      </p>

      {secret && (
        <div className="mt-6 rounded-2xl border border-[#FFD600] bg-[#FFD600]/18 p-5">
          <p className="text-xs font-bold tracking-wide text-[#172019]">Your Delivery Handover OTP</p>
          <p className="mt-2 font-mono text-4xl font-extrabold tracking-[0.28em] text-[#172019]">
            {secret.otpCode}
          </p>
          <p className="mt-2 text-xs text-neutral-700">
            Share this 4-digit code with{' '}
            {order.deliveryMode === 'store_self_delivery'
              ? 'the store delivery staff'
              : 'your ZINGO partner'}{' '}
            only after inspecting your delivery.
          </p>
        </div>
      )}

      <div className="mt-6 rounded-2xl bg-[#F8F9F5] p-4 text-left text-xs text-neutral-700">
        <div className="flex justify-between">
          <span>Payable (Cash on Delivery)</span>
          <strong className="font-mono text-sm text-[#172019]">{formatCurrency(order.total)}</strong>
        </div>
        <div className="mt-1.5 flex justify-between">
          <span>Delivering to</span>
          <span className="truncate max-w-[240px] font-medium">
            {order.deliveryAddressSnapshot.label} · {order.deliveryAddressSnapshot.line1}
          </span>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Link
          to={`/customer/orders/${order.orderId}/track`}
          className="flex min-h-[46px] flex-1 items-center justify-center rounded-xl bg-[#16A34A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#15803D]"
        >
          Track Live Order
        </Link>
        <Link
          to="/customer"
          className="flex min-h-[46px] flex-1 items-center justify-center rounded-xl border border-black/12 px-5 py-2.5 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
        >
          Continue Shopping
        </Link>
      </div>
    </div>
  );
};
