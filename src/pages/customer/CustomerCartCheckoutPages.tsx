import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Tag,
  Trash2,
  X,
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
  resolveAllowedPaymentMethods,
} from '../../lib/firestore';
import { addressSchema, type AddressFormValues } from '../../schemas';
import { useAuth } from '../../contexts/AuthContext';
import { useCart } from '../../contexts/CartContext';
import { useToast } from '../../contexts/ToastContext';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';
import { formatCurrency } from '../../utils/geo';
import { isShopServiceableForLocation } from '../../utils/locationFilter';
import { reverseGeocodeCoords } from '../../utils/locationSearch';
import { buildShopOrderIdempotencyKey } from '../../utils/multiMerchant';
import { formatProductPack } from '../../utils/productUnits';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { LeafletMap } from '../../components/common/LeafletMap';
import { LocationSearchBox } from '../../components/common/LocationSearchBox';
import { ProductImage } from '../../components/common/ProductImage';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import { DEFAULT_PUNE_LOCATION, PUNE_DEFAULT_PINCODE } from '../../constants/locations';
import type { Address, Order, OrderSecret, PaymentMethod } from '../../types';

export const CustomerCartPage: React.FC = () => {
  const {
    merchantGroups,
    selectedLocation,
    updateQuantity,
    applyCouponCode,
    removeShopGroup,
    clearCart,
  } = useCart();
  const { coupons, products, shops, serviceAreas, settings } = useCustomerCatalog();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [couponInputs, setCouponInputs] = useState<Record<string, string>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [checkoutReminderOpen, setCheckoutReminderOpen] = useState(false);

  const productMap = useMemo(() => new Map(products.map((p) => [p.productId, p])), [products]);
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.shopId, s])), [shops]);

  const groupSummaries = useMemo(() => {
    return merchantGroups.map((group) => {
      const shop = shopMap.get(group.shopId) || null;
      const serviceability = !shop
        ? { serviceable: false, distanceKm: 0, reason: 'Store is currently unavailable or offline.' }
        : isShopServiceableForLocation(shop, selectedLocation, serviceAreas);

      const activeCoupon =
        coupons.find(
          (c) => c.code.toUpperCase() === (group.couponCode || '').toUpperCase() && c.isActive
        ) || null;

      const totals = calculateOrderTotals(
        group.items.map((i) => ({ unitPrice: i.sellingPrice, quantity: i.quantity })),
        settings,
        activeCoupon,
        shop
      );

      const hasStockIssue = group.items.some((item) => {
        const prod = productMap.get(item.productId);
        return prod ? !prod.isAvailable || prod.stockQuantity < item.quantity : false;
      });

      const belowMinOrder = totals.itemSubtotal < settings.minOrderValue;

      return {
        group,
        shop,
        serviceability,
        activeCoupon,
        totals,
        hasStockIssue,
        belowMinOrder,
      };
    });
  }, [merchantGroups, shopMap, selectedLocation, serviceAreas, coupons, settings, productMap]);

  const combinedSubtotal = useMemo(
    () =>
      Math.round(groupSummaries.reduce((sum, g) => sum + g.totals.itemSubtotal, 0) * 100) / 100,
    [groupSummaries]
  );

  const combinedDeliveryFee = useMemo(
    () =>
      Math.round(groupSummaries.reduce((sum, g) => sum + g.totals.deliveryFee, 0) * 100) / 100,
    [groupSummaries]
  );

  const combinedGrandTotal = useMemo(
    () => Math.round(groupSummaries.reduce((sum, g) => sum + g.totals.total, 0) * 100) / 100,
    [groupSummaries]
  );

  const handleApplyCoupon = async (shopId: string, shopSubtotal: number, e: React.FormEvent) => {
    e.preventDefault();
    const raw = (couponInputs[shopId] ?? '').trim().toUpperCase();
    if (!raw) {
      await applyCouponCode('', shopId);
      return;
    }
    const found = coupons.find((c) => c.code.toUpperCase() === raw && c.isActive);
    if (!found) {
      showToast('error', 'Invalid coupon', `Code "${raw}" is not active.`);
      return;
    }
    if (shopSubtotal < found.minOrderAmount) {
      showToast(
        'error',
        'Minimum order not met',
        `Add ${formatCurrency(found.minOrderAmount - shopSubtotal)} more to use ${found.code} for this store.`
      );
      return;
    }
    await applyCouponCode(found.code, shopId);
    showToast('success', 'Coupon applied', `${found.code} applied to this store order.`);
  };

  const handleProceedClick = () => {
    const blocked = groupSummaries.find(
      (g) => !g.serviceability.serviceable || g.hasStockIssue || g.belowMinOrder
    );
    if (blocked) {
      if (!blocked.serviceability.serviceable) {
        showToast(
          'error',
          `${blocked.group.shopName} unavailable`,
          blocked.serviceability.reason || 'Change delivery pin or remove that store.'
        );
      } else if (blocked.hasStockIssue) {
        showToast(
          'error',
          `Stock issue at ${blocked.group.shopName}`,
          'Adjust quantities or remove unavailable items before checkout.'
        );
      } else {
        showToast(
          'error',
          `Minimum order for ${blocked.group.shopName}`,
          `Minimum order value is ${formatCurrency(settings.minOrderValue)} per store.`
        );
      }
      return;
    }

    if (groupSummaries.length > 1) {
      setCheckoutReminderOpen(true);
      return;
    }
    navigate('/customer/checkout');
  };

  if (merchantGroups.length === 0) {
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Your Cart</h1>
          <p className="text-sm text-neutral-600">
            {merchantGroups.length === 1 ? (
              <>
                Fulfilling from <strong className="text-[#172019]">{merchantGroups[0].shopName}</strong>
              </>
            ) : (
              <>
                <strong className="text-[#172019]">{merchantGroups.length} separate shop orders</strong>{' '}
                queued for independent delivery
              </>
            )}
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
        <div className="space-y-5 lg:col-span-7">
          {groupSummaries.map((summary, idx) => {
            const {
              group,
              shop,
              serviceability,
              activeCoupon,
              totals,
              belowMinOrder,
            } = summary;
            const currentCouponVal = couponInputs[group.shopId] ?? group.couponCode ?? '';

            return (
              <section
                key={group.shopId}
                className="rounded-2xl border border-black/8 bg-white p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Store className="h-4 w-4 text-[#16A34A]" />
                      <h2 className="font-display text-base font-extrabold text-[#172019]">
                        {merchantGroups.length > 1
                          ? `Order ${idx + 1} – ${group.shopName}`
                          : group.shopName}
                      </h2>
                    </div>
                    <p className="mt-0.5 text-[11px] text-neutral-500">
                      {shop?.deliveryMode === 'store_self_delivery'
                        ? 'Fulfilled by Store Self Delivery'
                        : 'Fulfilled by ZINGO Partner Delivery'}{' '}
                      · Separate bill & 4-digit OTP
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      to={`/customer/shops/${group.shopId}`}
                      className="rounded-lg border border-black/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#172019] hover:bg-neutral-50"
                    >
                      + Add Items
                    </Link>
                    <button
                      type="button"
                      onClick={() => removeShopGroup(group.shopId)}
                      className="rounded-lg p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Remove ${group.shopName} order`}
                      title={`Remove ${group.shopName} order`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {!serviceability.serviceable && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                    <p className="font-bold">Store unavailable for {selectedLocation.label}</p>
                    <p className="mt-0.5">{serviceability.reason}</p>
                  </div>
                )}

                <div className="space-y-2.5">
                  {group.items.map((item) => {
                    const liveProd = productMap.get(item.productId);
                    const maxStock = liveProd?.stockQuantity ?? 99;
                    const unavailable = liveProd
                      ? !liveProd.isAvailable || maxStock < item.quantity
                      : false;

                    return (
                      <div
                        key={item.productId}
                        className="flex items-center gap-3.5 rounded-xl border border-black/6 bg-[#F8F9F5]/60 p-3"
                      >
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-white">
                          <ProductImage src={item.imageUrl} alt={item.name} className="h-full w-full" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate font-display text-sm font-bold text-[#172019]">
                            {item.name}
                          </h3>
                          <p className="text-xs text-neutral-500">
                            {formatProductPack(item)} ·{' '}
                            <span className="font-mono">{formatCurrency(item.sellingPrice)}</span> each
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
                            aria-label={`Decrease quantity of ${item.name}`}
                            onClick={() => updateQuantity(item.productId, item.quantity - 1, group.shopId)}
                            className="flex h-9 w-8 items-center justify-center rounded-l-xl hover:bg-[#15803D]"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="px-2 font-mono text-xs font-bold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${item.name}`}
                            disabled={item.quantity >= maxStock}
                            onClick={() => updateQuantity(item.productId, item.quantity + 1, group.shopId)}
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

                {/* Per-shop coupon */}
                <form
                  onSubmit={(e) => handleApplyCoupon(group.shopId, totals.itemSubtotal, e)}
                  className="flex gap-2"
                >
                  <div className="relative flex-1">
                    <Tag className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                    <input
                      type="text"
                      value={currentCouponVal}
                      onChange={(e) =>
                        setCouponInputs((prev) => ({
                          ...prev,
                          [group.shopId]: e.target.value.toUpperCase(),
                        }))
                      }
                      placeholder={`Coupon for ${group.shopName} (e.g. SAVE20)`}
                      className="w-full rounded-xl border border-black/12 py-2 pl-8 pr-3 font-mono text-xs uppercase focus:border-[#16A34A] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#172019] px-3.5 py-2 text-xs font-bold text-white hover:bg-black"
                  >
                    Apply
                  </button>
                </form>

                {coupons.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {coupons.slice(0, 3).map((c) => (
                      <button
                        key={c.couponId}
                        type="button"
                        onClick={() =>
                          setCouponInputs((prev) => ({ ...prev, [group.shopId]: c.code }))
                        }
                        className="rounded-lg bg-[#F8F9F5] px-2.5 py-1 text-[11px] font-semibold text-[#16A34A] hover:bg-[#EAECE4]"
                      >
                        {c.code}
                      </button>
                    ))}
                  </div>
                )}

                {/* Per-shop subtotal breakdown */}
                <dl className="space-y-1.5 border-t border-black/8 pt-3 text-xs">
                  <div className="flex justify-between text-neutral-600">
                    <dt>Subtotal</dt>
                    <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                      {formatCurrency(totals.itemSubtotal)}
                    </dd>
                  </div>
                  {totals.discount > 0 && (
                    <div className="flex justify-between text-[#16A34A]">
                      <dt>Discount ({activeCoupon?.code})</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        -{formatCurrency(totals.discount)}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between text-neutral-600">
                    <dt>Delivery Fee</dt>
                    <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                      {totals.deliveryFee === 0 ? 'FREE' : formatCurrency(totals.deliveryFee)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-neutral-600">
                    <dt>Platform Handling{totals.tax > 0 ? ' & Tax' : ''}</dt>
                    <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                      {formatCurrency(totals.platformFee + totals.tax)}
                    </dd>
                  </div>
                  <div className="flex justify-between pt-1 text-sm font-bold text-[#172019]">
                    <dt>Order Total</dt>
                    <dd className="font-mono tabular-nums">{formatCurrency(totals.total)}</dd>
                  </div>
                </dl>

                {belowMinOrder && (
                  <p className="text-xs font-semibold text-amber-700">
                    Minimum order value for {group.shopName} is {formatCurrency(settings.minOrderValue)}.
                  </p>
                )}
              </section>
            );
          })}
        </div>

        <div className="space-y-4 lg:col-span-5">
          <div className="sticky top-20 rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">
              {merchantGroups.length > 1 ? 'Combined Cart Summary' : 'Bill Summary'}
            </h2>

            {merchantGroups.length > 1 && (
              <div className="mt-3 space-y-2 border-b border-black/8 pb-3 text-xs">
                {groupSummaries.map((s, idx) => (
                  <div key={s.group.shopId} className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#172019]">
                      Order {idx + 1} – {s.group.shopName}
                    </span>
                    <span className="font-mono font-bold text-[#172019] tabular-nums">
                      {formatCurrency(s.totals.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between text-neutral-600">
                <dt>Total Item Subtotal</dt>
                <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                  {formatCurrency(combinedSubtotal)}
                </dd>
              </div>
              <div className="flex justify-between text-neutral-600">
                <dt>
                  Total Delivery ({merchantGroups.length}{' '}
                  {merchantGroups.length === 1 ? 'delivery' : 'deliveries'})
                </dt>
                <dd className="font-mono font-semibold text-[#172019] tabular-nums">
                  {combinedDeliveryFee === 0 ? 'FREE' : formatCurrency(combinedDeliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-black/8 pt-3 text-base font-bold text-[#172019]">
                <dt>
                  {merchantGroups.length > 1 ? 'Combined Payable' : 'Grand Total'}
                </dt>
                <dd className="font-mono tabular-nums">{formatCurrency(combinedGrandTotal)}</dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={handleProceedClick}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#16A34A] px-5 py-3 text-sm font-bold text-white hover:bg-[#15803D]"
            >
              Proceed to Checkout · {formatCurrency(combinedGrandTotal)}
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Merchant Checkout Reminder Modal */}
      {checkoutReminderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="multi-checkout-reminder-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-black/10 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD600]/35 px-2.5 py-1 text-[11px] font-bold text-[#172019]">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                  Separate Orders Notice
                </span>
                <h3
                  id="multi-checkout-reminder-title"
                  className="mt-2 font-display text-lg font-extrabold text-[#172019]"
                >
                  You have products from {groupSummaries.length} different shops!
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  Products from different shops will be processed as separate orders. You will
                  receive separate deliveries and separate delivery charges may apply.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutReminderOpen(false)}
                aria-label="Close reminder"
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-2xl border border-black/8 bg-[#F8F9F5] p-4">
              {groupSummaries.map((s, idx) => (
                <div key={s.group.shopId} className="flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-[#172019]">
                      {idx + 1}. {s.group.shopName}
                    </p>
                    <p className="text-neutral-500">
                      Subtotal {formatCurrency(s.totals.itemSubtotal)} · Delivery{' '}
                      {s.totals.deliveryFee === 0 ? 'FREE' : formatCurrency(s.totals.deliveryFee)}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-[#172019]">
                    {formatCurrency(s.totals.total)}
                  </span>
                </div>
              ))}
              <div className="flex justify-between border-t border-black/10 pt-2 text-sm font-extrabold text-[#172019]">
                <span>Combined COD Total</span>
                <span className="font-mono">{formatCurrency(combinedGrandTotal)}</span>
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setCheckoutReminderOpen(false)}
                className="min-h-[44px] rounded-xl border border-black/15 bg-white px-4 py-2.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
              >
                Review My Cart
              </button>
              <button
                type="button"
                onClick={() => {
                  setCheckoutReminderOpen(false);
                  navigate('/customer/checkout');
                }}
                className="min-h-[44px] rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D]"
              >
                Continue to Checkout
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmClear}
        title="Clear entire cart?"
        description="All items across all stores in your current cart will be removed."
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
          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#172019]">
              Type PIN Code or Area / Street to Pin Map Automatically
            </label>
            <LocationSearchBox
              onSelect={(loc) => {
                setValue('lat', loc.lat);
                setValue('lng', loc.lng);
                setValue('city', loc.city);
                if (loc.pincode) setValue('pincode', loc.pincode);
                if (loc.street) setValue('line1', loc.street);
                showToast('success', 'Map pinned', `${loc.area}${loc.pincode ? ` (${loc.pincode})` : ''}`);
              }}
            />
          </div>

          <LeafletMap
            center={[watchedLat, watchedLng]}
            zoom={14}
            markers={[{ id: 'pin', lat: watchedLat, lng: watchedLng, label: 'Drop Location', color: 'green' }]}
            onPickLocation={async (lat, lng) => {
              setValue('lat', lat);
              setValue('lng', lng);
              try {
                const resolved = await reverseGeocodeCoords(lat, lng);
                setValue('city', resolved.city);
                if (resolved.pincode) setValue('pincode', resolved.pincode);
                if (resolved.street) setValue('line1', resolved.street);
              } catch {
                // Keep manual fields
              }
            }}
            heightClass="h-56"
          />
          <p className="text-xs text-neutral-500">
            Search your PIN/street above or tap anywhere on the map to auto-fill city, PIN, and drop pin.
          </p>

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
  const { merchantGroups, selectedLocation, removeShopGroup, removeShopsFromCart } = useCart();
  const { coupons, shops, serviceAreas, settings } = useCustomerCatalog();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [instructions, setInstructions] = useState('');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod>('COD');
  const [upiTransactionRef, setUpiTransactionRef] = useState('');
  const [placing, setPlacing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [baseIdempotencyKey] = useState(() => createId('idem'));
  const [placedOrders, setPlacedOrders] = useState<
    Array<{ shopId: string; shopName: string; orderId: string; otpCode: string; total: number }>
  >([]);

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

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.shopId, s])), [shops]);
  const chosenAddress = useMemo(
    () => addresses.find((a) => a.addressId === selectedAddressId),
    [addresses, selectedAddressId]
  );

  const locToCheck = useMemo(
    () =>
      chosenAddress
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
          },
    [chosenAddress, selectedLocation, manualPincode]
  );

  const orderDrafts = useMemo(() => {
    return merchantGroups.map((group) => {
      const shop = shopMap.get(group.shopId) || null;
      const serviceability = !shop
        ? { serviceable: false, distanceKm: 0, reason: 'This store is offline or unavailable.' }
        : isShopServiceableForLocation(shop, locToCheck, serviceAreas);

      const activeCoupon =
        coupons.find(
          (c) => c.code.toUpperCase() === (group.couponCode || '').toUpperCase() && c.isActive
        ) || null;

      const totals = calculateOrderTotals(
        group.items.map((i) => ({ unitPrice: i.sellingPrice, quantity: i.quantity })),
        settings,
        activeCoupon,
        shop
      );

      return {
        group,
        shop,
        serviceability,
        activeCoupon,
        totals,
      };
    });
  }, [merchantGroups, shopMap, locToCheck, serviceAreas, coupons, settings]);

  const unserviceableDrafts = orderDrafts.filter((d) => !d.serviceability.serviceable);
  const allServiceable = orderDrafts.length > 0 && unserviceableDrafts.length === 0;
  const combinedTotal = useMemo(
    () => Math.round(orderDrafts.reduce((sum, d) => sum + d.totals.total, 0) * 100) / 100,
    [orderDrafts]
  );

  const allowedPaymentMethods = useMemo(() => {
    if (orderDrafts.length === 0) return resolveAllowedPaymentMethods(settings, null);
    const perShopLists = orderDrafts.map((d) => resolveAllowedPaymentMethods(settings, d.shop));
    return (['COD', 'UPI'] as PaymentMethod[]).filter((m) =>
      perShopLists.every((list) => list.includes(m))
    );
  }, [orderDrafts, settings]);

  useEffect(() => {
    if (allowedPaymentMethods.length > 0 && !allowedPaymentMethods.includes(selectedPaymentMethod)) {
      setSelectedPaymentMethod(allowedPaymentMethods[0]);
    }
  }, [allowedPaymentMethods, selectedPaymentMethod]);

  const merchantUpiId =
    settings.upiConfig?.customerOrderUpi?.upiId ||
    settings.upiConfig?.subscriptionUpi?.upiId ||
    'zingo.payments@upi';
  const payeeName =
    settings.upiConfig?.customerOrderUpi?.displayName ||
    settings.upiConfig?.subscriptionUpi?.displayName ||
    'ZINGO Instant Grocery';

  if (merchantGroups.length === 0 && placedOrders.length === 0) {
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

    if (!allServiceable) {
      const firstBlocked = unserviceableDrafts[0];
      setErrorMsg(
        firstBlocked?.serviceability.reason ||
          `${firstBlocked?.group.shopName || 'Selected store'} does not deliver to your selected address.`
      );
      return;
    }

    if (allowedPaymentMethods.length === 0) {
      setErrorMsg(
        orderDrafts.length > 1
          ? 'The stores in your cart have incompatible payment rules. Please check out one store at a time.'
          : 'No payment methods are currently enabled by the administrator for this store.'
      );
      return;
    }

    if (selectedPaymentMethod === 'UPI' && upiTransactionRef.trim().length < 4) {
      setErrorMsg('Please enter your UPI Transaction / UTR Reference ID (min 4 characters).');
      return;
    }

    setPlacing(true);
    const newlyPlaced: Array<{
      shopId: string;
      shopName: string;
      orderId: string;
      otpCode: string;
      total: number;
    }> = [];
    const failedMessages: string[] = [];

    try {
      for (const draft of orderDrafts) {
        try {
          const shopIdemKey = buildShopOrderIdempotencyKey(baseIdempotencyKey, draft.group.shopId);
          const res = await placeOrderTransaction({
            idempotencyKey: shopIdemKey,
            shopId: draft.group.shopId,
            cartItems: draft.group.items,
            address: snapshot,
            deliveryInstructions: instructions.trim() || undefined,
            couponCode: draft.activeCoupon?.code,
            customerName: snapshot.recipientName,
            customerPhone: snapshot.phone,
            paymentMethod: selectedPaymentMethod,
            upiTransactionRef: selectedPaymentMethod === 'UPI' ? upiTransactionRef.trim() : undefined,
            skipCartUpdate: true,
          });
          newlyPlaced.push({
            shopId: draft.group.shopId,
            shopName: draft.group.shopName,
            orderId: res.orderId,
            otpCode: res.otpCode,
            total: draft.totals.total,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to place order.';
          failedMessages.push(`${draft.group.shopName}: ${msg}`);
        }
      }

      if (newlyPlaced.length > 0) {
        await removeShopsFromCart(newlyPlaced.map((p) => p.shopId));
      }

      const allConfirmed = [...placedOrders, ...newlyPlaced];

      if (failedMessages.length === 0 && allConfirmed.length > 0) {
        if (allConfirmed.length === 1) {
          showToast(
            'success',
            'Order placed!',
            `Order #${allConfirmed[0].orderId.slice(-6).toUpperCase()} confirmed.`
          );
          navigate(`/customer/orders/${allConfirmed[0].orderId}/confirmation`);
        } else {
          showToast(
            'success',
            `${allConfirmed.length} separate orders placed!`,
            `All store orders have been confirmed with separate delivery OTPs.`
          );
          const idsParam = allConfirmed.map((o) => o.orderId).join(',');
          navigate(`/customer/orders/confirmed/${allConfirmed[0].orderId}?ids=${encodeURIComponent(idsParam)}`);
        }
        return;
      }

      setPlacedOrders(allConfirmed);
      if (failedMessages.length > 0) {
        const combinedErr =
          newlyPlaced.length > 0
            ? `Placed ${newlyPlaced.length} order(s), but failed for: ${failedMessages.join(' | ')}`
            : failedMessages.join(' | ');
        setErrorMsg(combinedErr);
        showToast('error', 'Some orders could not be placed', combinedErr);
      }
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

      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">
          {orderDrafts.length === 1
            ? `Checkout · ${orderDrafts[0].group.shopName}`
            : `Checkout · ${orderDrafts.length} Separate Store Orders`}
        </h1>
        {orderDrafts.length > 1 && (
          <p className="mt-1 text-xs text-neutral-600">
            Each shop receives its own independent order, delivery fee, rider/self-delivery, and 4-digit OTP.
          </p>
        )}
      </div>

      {placedOrders.length > 0 && (
        <div className="rounded-2xl border border-[#16A34A]/30 bg-[#16A34A]/8 p-4 text-xs text-[#172019]">
          <p className="font-bold text-[#16A34A]">Already confirmed in this checkout:</p>
          <ul className="mt-1.5 space-y-1">
            {placedOrders.map((p) => (
              <li key={p.orderId} className="flex items-center justify-between">
                <span>
                  {p.shopName} (#{p.orderId.slice(-6).toUpperCase()}) · OTP{' '}
                  <strong className="font-mono">{p.otpCode}</strong>
                </span>
                <Link
                  to={`/customer/orders/${p.orderId}/track`}
                  className="font-bold text-[#16A34A] underline"
                >
                  Track
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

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

          <section className="rounded-2xl border border-black/8 bg-white p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[#172019]">Payment Method</h2>

            {allowedPaymentMethods.length === 0 ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                {orderDrafts.length > 1
                  ? 'Selected stores do not share a common Admin-approved payment method (COD/UPI). Please remove one store and place orders separately.'
                  : 'Payments are currently disabled for this store by the administrator.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {allowedPaymentMethods.includes('COD') && (
                  <label
                    className={`flex cursor-pointer items-center justify-between rounded-xl border p-4 transition-colors ${
                      selectedPaymentMethod === 'COD'
                        ? 'border-[#16A34A] bg-[#16A34A]/5'
                        : 'border-black/10 hover:bg-neutral-50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={selectedPaymentMethod === 'COD'}
                        onChange={() => setSelectedPaymentMethod('COD')}
                        className="mt-1 accent-[#16A34A]"
                      />
                      <div>
                        <p className="text-sm font-bold text-[#172019]">
                          Cash on Delivery (COD)
                        </p>
                        <p className="text-xs text-neutral-600">
                          {orderDrafts.length === 1
                            ? `Pay ${formatCurrency(combinedTotal)} upon 4-digit OTP handover.`
                            : `Combined COD: ${formatCurrency(combinedTotal)} across ${orderDrafts.length} deliveries.`}
                        </p>
                      </div>
                    </div>
                    {selectedPaymentMethod === 'COD' && (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-[#16A34A]" />
                    )}
                  </label>
                )}

                {allowedPaymentMethods.includes('UPI') && (
                  <div
                    className={`rounded-xl border p-4 transition-colors ${
                      selectedPaymentMethod === 'UPI'
                        ? 'border-[#16A34A] bg-[#16A34A]/5'
                        : 'border-black/10 hover:bg-neutral-50'
                    }`}
                  >
                    <label className="flex cursor-pointer items-center justify-between">
                      <div className="flex items-start gap-3">
                        <input
                          type="radio"
                          name="paymentMethod"
                          checked={selectedPaymentMethod === 'UPI'}
                          onChange={() => setSelectedPaymentMethod('UPI')}
                          className="mt-1 accent-[#16A34A]"
                        />
                        <div>
                          <p className="inline-flex items-center gap-1.5 text-sm font-bold text-[#172019]">
                            <Smartphone className="h-4 w-4 text-[#16A34A]" />
                            Pay Now via UPI
                          </p>
                          <p className="text-xs text-neutral-600">
                            Instant payment of {formatCurrency(combinedTotal)} · ₹0 due at doorstep.
                          </p>
                        </div>
                      </div>
                      {selectedPaymentMethod === 'UPI' && (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-[#16A34A]" />
                      )}
                    </label>

                    {selectedPaymentMethod === 'UPI' && (
                      <div className="mt-4 space-y-3 border-t border-black/8 pt-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 border border-black/8">
                          <div>
                            <p className="text-[11px] font-semibold text-neutral-500">
                              Pay {formatCurrency(combinedTotal)} to {payeeName}
                            </p>
                            <p className="font-mono text-sm font-bold text-[#172019]">
                              {merchantUpiId}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(merchantUpiId);
                              showToast('info', 'UPI ID copied', merchantUpiId);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-neutral-50"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy UPI
                          </button>
                        </div>

                        <div>
                          <label className="mb-1 block font-bold text-[#172019]">
                            UPI Transaction / UTR Reference ID
                          </label>
                          <input
                            type="text"
                            required={selectedPaymentMethod === 'UPI'}
                            value={upiTransactionRef}
                            onChange={(e) => setUpiTransactionRef(e.target.value)}
                            placeholder="e.g. 431298765432"
                            className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2 font-mono text-sm focus:border-[#16A34A] focus:outline-none"
                          />
                        </div>

                        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 font-semibold text-amber-900">
                          Note: Once payment is completed via UPI, orders cannot be cancelled.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="lg:col-span-5">
          <div className="space-y-4 rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">
              {orderDrafts.length === 1 ? 'Order Summary' : 'Separate Order Breakdowns'}
            </h2>

            <div className="space-y-4">
              {orderDrafts.map((draft, idx) => (
                <div
                  key={draft.group.shopId}
                  className="rounded-xl border border-black/8 bg-[#F8F9F5]/60 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-black/8 pb-2">
                    <span className="font-display text-sm font-bold text-[#172019]">
                      {orderDrafts.length > 1
                        ? `Order ${idx + 1} – ${draft.group.shopName}`
                        : draft.group.shopName}
                    </span>
                    <span className="font-mono font-bold text-[#172019]">
                      {formatCurrency(draft.totals.total)}
                    </span>
                  </div>

                  <div className="mt-2 space-y-1.5">
                    {draft.group.items.map((item) => (
                      <div key={item.productId} className="flex justify-between gap-2">
                        <span className="text-neutral-700">
                          {item.name} ({formatProductPack(item)}) ×{' '}
                          <strong className="font-mono">{item.quantity}</strong>
                        </span>
                        <span className="font-mono font-semibold text-[#172019] tabular-nums">
                          {formatCurrency(item.sellingPrice * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <dl className="mt-2.5 space-y-1 border-t border-black/8 pt-2 text-[11px] text-neutral-600">
                    <div className="flex justify-between">
                      <dt>Subtotal</dt>
                      <dd className="font-mono">{formatCurrency(draft.totals.itemSubtotal)}</dd>
                    </div>
                    {draft.totals.discount > 0 && (
                      <div className="flex justify-between text-[#16A34A]">
                        <dt>Discount ({draft.activeCoupon?.code})</dt>
                        <dd className="font-mono">-{formatCurrency(draft.totals.discount)}</dd>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <dt>Delivery Fee</dt>
                      <dd className="font-mono">
                        {draft.totals.deliveryFee === 0 ? 'FREE' : formatCurrency(draft.totals.deliveryFee)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Platform Fee{draft.totals.tax > 0 ? ' & Tax' : ''}</dt>
                      <dd className="font-mono">
                        {formatCurrency(draft.totals.platformFee + draft.totals.tax)}
                      </dd>
                    </div>
                  </dl>

                  {!draft.serviceability.serviceable && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] font-semibold text-red-700">
                      <span>{draft.serviceability.reason}</span>
                      <button
                        type="button"
                        onClick={() => removeShopGroup(draft.group.shopId)}
                        className="shrink-0 underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-between border-t border-black/8 pt-3 text-base font-bold text-[#172019]">
              <span>
                {selectedPaymentMethod === 'UPI'
                  ? 'Total Paid via UPI'
                  : orderDrafts.length > 1
                  ? 'Combined Payable on Delivery'
                  : 'Payable on Delivery'}
              </span>
              <span className="font-mono tabular-nums">{formatCurrency(combinedTotal)}</span>
            </div>

            <button
              type="button"
              disabled={placing || !allServiceable || allowedPaymentMethods.length === 0}
              onClick={handlePlaceOrder}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#FFD600] px-5 py-3 text-sm font-extrabold text-[#172019] shadow-xs hover:bg-[#f2cb00] disabled:opacity-50"
            >
              <ShoppingBag className="h-4 w-4" />
              {placing
                ? 'Confirming Orders...'
                : orderDrafts.length === 1
                ? `${selectedPaymentMethod === 'UPI' ? 'Confirm Paid Order' : 'Place Order'} · ${formatCurrency(combinedTotal)}`
                : `Place ${orderDrafts.length} Orders · ${formatCurrency(combinedTotal)}`}
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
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
  const [searchParams] = useSearchParams();
  const [entries, setEntries] = useState<Array<{ order: Order; secret: OrderSecret | null }>>([]);
  const [loading, setLoading] = useState(true);

  const orderIdsParam = searchParams.get('ids');
  const orderIdsKey = useMemo(() => {
    const rawList = orderIdsParam
      ? orderIdsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : orderId
      ? [orderId]
      : [];
    return Array.from(new Set(rawList)).join(',');
  }, [orderId, orderIdsParam]);

  useEffect(() => {
    const ids = orderIdsKey ? orderIdsKey.split(',') : [];
    if (ids.length === 0) {
      setLoading(false);
      return;
    }

    Promise.all(
      ids.map(async (id) => {
        const [oSnap, sSnap] = await Promise.all([
          getDoc(doc(db, 'orders', id)),
          getDoc(doc(db, 'orderSecrets', id)),
        ]);
        if (!oSnap.exists()) return null;
        return {
          order: oSnap.data() as Order,
          secret: sSnap.exists() ? (sSnap.data() as OrderSecret) : null,
        };
      })
    )
      .then((res) => {
        setEntries(res.filter((e): e is NonNullable<typeof e> => Boolean(e)));
      })
      .finally(() => setLoading(false));
  }, [orderIdsKey]);

  if (loading) return <LoadingSkeleton rows={3} />;

  if (entries.length === 0) {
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

  if (entries.length === 1) {
    const { order, secret } = entries[0];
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
            <span>
              {order.paymentMethod === 'UPI'
                ? `Paid via UPI${order.upiTransactionRef ? ` (${order.upiTransactionRef})` : ''}`
                : 'Payable (Cash on Delivery)'}
            </span>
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
  }

  const combinedTotal = Math.round(entries.reduce((sum, e) => sum + e.order.total, 0) * 100) / 100;
  const allPrepaid = entries.every((e) => e.order.paymentStatus === 'paid');

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="rounded-3xl border border-black/8 bg-white p-6 text-center shadow-xs">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#16A34A]/12 text-[#16A34A]">
          <CheckCircle2 className="h-8 w-8" />
        </span>
        <h1 className="mt-3 font-display text-2xl font-extrabold text-[#172019]">
          {entries.length} Separate Orders Confirmed!
        </h1>
        <p className="mt-1 text-sm text-neutral-600">
          Each shop is preparing your items independently.{' '}
          {allPrepaid ? 'Combined UPI paid:' : 'Combined COD payable:'}{' '}
          <strong className="font-mono text-[#172019]">{formatCurrency(combinedTotal)}</strong>
        </p>
      </div>

      <div className="space-y-4">
        {entries.map(({ order, secret }, idx) => (
          <div key={order.orderId} className="rounded-2xl border border-black/8 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-3">
              <div>
                <p className="font-mono text-xs text-neutral-500">
                  Order {idx + 1} · #{order.orderId.slice(-6).toUpperCase()}
                </p>
                <h2 className="font-display text-base font-bold text-[#172019]">{order.shopName}</h2>
              </div>
              <div className="text-right">
                <p className="font-mono text-base font-extrabold text-[#172019]">
                  {formatCurrency(order.total)}
                </p>
                <p className="text-[11px] text-neutral-500">
                  {order.items.length} item(s) ·{' '}
                  {order.paymentMethod === 'UPI' ? 'UPI Paid' : 'COD'}
                </p>
              </div>
            </div>

            {secret && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-[#FFD600] bg-[#FFD600]/18 px-4 py-2.5">
                <span className="text-xs font-bold text-[#172019]">Delivery OTP</span>
                <span className="font-mono text-2xl font-extrabold tracking-[0.2em] text-[#172019]">
                  {secret.otpCode}
                </span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                to={`/customer/orders/${order.orderId}/track`}
                className="flex-1 rounded-xl bg-[#16A34A] px-4 py-2 text-center text-xs font-bold text-white hover:bg-[#15803D]"
              >
                Track {order.shopName} Order
              </Link>
              <Link
                to={`/customer/orders/${order.orderId}`}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
              >
                Receipt
              </Link>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          to="/customer/orders"
          className="flex min-h-[46px] flex-1 items-center justify-center rounded-xl bg-[#172019] px-5 py-2.5 text-sm font-bold text-white hover:bg-black"
        >
          View All Orders
        </Link>
        <Link
          to="/customer"
          className="flex min-h-[46px] flex-1 items-center justify-center rounded-xl border border-black/12 bg-white px-5 py-2.5 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
        >
          Continue Shopping
        </Link>
      </div>
    </div>
  );
};
