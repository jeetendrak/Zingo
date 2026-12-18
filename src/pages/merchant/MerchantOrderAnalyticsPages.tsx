import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bike,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  KeyRound,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
  Upload,
  XCircle,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  assignPartnerManuallyTransaction,
  assignSelfDeliveryStaff,
  createId,
  regeneratePickupPin,
  updateMerchantOrderStatus,
  updateSelfDeliveryStatus,
  uploadDeliveryProofPhoto,
  verifyMerchantConfirmPinTransaction,
  verifyOtpAndCompleteSelfDelivery,
} from '../../lib/firestore';
import { formatProductPack } from '../../utils/productUnits';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime, haversineDistanceKm } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { OrderTimeline } from '../../components/common/OrderTimeline';
import { EmptyState } from '../../components/common/StateViews';
import type {
  DeliveryPartnerProfile,
  DeliveryProof,
  MerchantProfile,
  MerchantSubscription,
  Order,
  OrderStageSecret,
  PlatformSettings,
  Product,
  Shop,
} from '../../types';

export const MerchantOrdersPage: React.FC<{ orders: Order[] }> = ({ orders }) => {
  const location = useLocation();
  const basePath = location.pathname.startsWith('/store') ? '/store' : '/merchant';
  const [tab, setTab] = useState<'incoming' | 'active' | 'history'>('incoming');

  const filtered = orders.filter((o) => {
    if (tab === 'incoming') return o.orderStatus === 'pending';
    if (tab === 'active') {
      return ['accepted', 'preparing', 'ready_for_pickup', 'assigned', 'picked_up', 'out_for_delivery'].includes(
        o.orderStatus
      );
    }
    return ['delivered', 'rejected', 'cancelled'].includes(o.orderStatus);
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#172019]">Store Orders</h1>
        <div className="flex rounded-xl border border-black/10 bg-white p-1 text-xs font-semibold">
          {(['incoming', 'active', 'history'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-lg px-3.5 py-1.5 capitalize ${
                tab === t ? 'bg-[#172019] text-white' : 'text-neutral-600 hover:text-[#172019]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={`No ${tab} orders`}
          description="Orders move automatically across Incoming, Active Packing/Dispatch, and History."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => (
            <div
              key={order.orderId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                  <span className="font-mono font-bold text-[#172019]">
                    #{order.orderId.slice(-6).toUpperCase()}
                  </span>
                  <span>·</span>
                  <span>{formatDateTime(order.createdAt)}</span>
                  <span>·</span>
                  <span className="font-bold capitalize text-[#16A34A]">
                    {order.orderStatus.replace(/_/g, ' ')}
                  </span>
                  <span>·</span>
                  <span className="font-semibold text-[#172019]">
                    {order.deliveryMode === 'store_self_delivery'
                      ? 'Store Self Delivery'
                      : 'ZINGO Rider'}
                  </span>
                  {order.assignmentStatus && order.assignmentStatus !== 'unassigned' && (
                    <>
                      <span>·</span>
                      <span className="capitalize text-amber-700 font-semibold">
                        {order.assignmentStatus.replace(/_/g, ' ')}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      order.paymentStatus === 'paid'
                        ? 'bg-[#16A34A]/10 text-[#16A34A]'
                        : 'bg-neutral-100 text-neutral-700'
                    }`}
                  >
                    {order.paymentMethod === 'UPI' && order.paymentStatus === 'paid'
                      ? 'UPI PAID (₹0 COD)'
                      : `${order.paymentMethod} (${order.paymentStatus})`}
                  </span>
                </div>
                <p className="mt-1 font-display text-base font-bold text-[#172019]">
                  {order.customerName} · {order.items.length} item(s)
                </p>
                <p className="mt-0.5 text-xs text-neutral-600">
                  {order.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
                </p>
              </div>

              <div className="flex items-center gap-4">
                <div className="text-right">
                  <p className="font-mono text-base font-bold text-[#172019]">
                    {formatCurrency(order.total)}
                  </p>
                  <p className="text-[11px] text-neutral-500">{order.paymentMethod}</p>
                </div>
                <Link
                  to={`${basePath}/orders/${order.orderId}`}
                  className="rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019] hover:bg-[#f2cb00]"
                >
                  Open Order
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const MerchantOrderDetailsPage: React.FC<{
  orders: Order[];
  shop?: Shop | null;
  isSubscriptionExpired?: boolean;
}> = ({ orders, shop, isSubscriptionExpired = false }) => {
  const { orderId } = useParams<{ orderId: string }>();
  const location = useLocation();
  const basePath = location.pathname.startsWith('/store') ? '/store' : '/merchant';
  const { showToast } = useToast();
  const [packedItems, setPackedItems] = useState<Record<string, boolean>>({});
  const [rejectReason, setRejectReason] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [busy, setBusy] = useState(false);

  // Stage secrets (Pickup PIN & optional Confirm PIN)
  const [stageSecret, setStageSecret] = useState<OrderStageSecret | null>(null);
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [regenBusy, setRegenBusy] = useState(false);

  // Option B: Find & Manually Assign Delivery Partner
  const [findPartnersOpen, setFindPartnersOpen] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(true);
  const [approvedPartners, setApprovedPartners] = useState<DeliveryPartnerProfile[]>([]);
  const [loadingPartners, setLoadingPartners] = useState(false);
  const [assignCandidate, setAssignCandidate] = useState<DeliveryPartnerProfile | null>(null);

  // Store Self Delivery (Option A) controls + Mandatory Photo Proof
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [selfProof, setSelfProof] = useState<DeliveryProof | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState('');

  const order = orders.find((o) => o.orderId === orderId);

  useEffect(() => {
    if (!order?.orderId) {
      setStageSecret(null);
      return;
    }
    return onSnapshot(
      doc(db, 'orderStageSecrets', order.orderId),
      (snap) => setStageSecret(snap.exists() ? (snap.data() as OrderStageSecret) : null),
      () => setStageSecret(null)
    );
  }, [order?.orderId]);

  useEffect(() => {
    setSelfProof(order?.deliveryProof || null);
    setProofError('');
  }, [order?.orderId]);

  const isSelfDeliveryOrder = order
    ? order.deliveryMode === 'store_self_delivery' ||
      (!order.deliveryMode && shop?.deliveryMode === 'store_self_delivery')
    : false;

  const canFindPartner = Boolean(
    order &&
      !isSelfDeliveryOrder &&
      (order.orderStatus === 'ready_for_pickup' ||
        (order.orderStatus === 'assigned' && !order.pickupVerified))
  );

  useEffect(() => {
    if (!findPartnersOpen || !canFindPartner) return;
    setLoadingPartners(true);
    return onSnapshot(
      query(collection(db, 'deliveryPartners'), where('approvalStatus', '==', 'approved')),
      (snap) => {
        setApprovedPartners(snap.docs.map((d) => d.data() as DeliveryPartnerProfile));
        setLoadingPartners(false);
      },
      () => setLoadingPartners(false)
    );
  }, [findPartnersOpen, canFindPartner]);

  const rankedPartners = useMemo(() => {
    if (!order) return [];
    const baseLat = shop?.lat ?? order.shopLat ?? 18.5362;
    const baseLng = shop?.lng ?? order.shopLng ?? 73.7927;
    return approvedPartners
      .filter((p) => !onlineOnly || p.isOnline)
      .map((p) => ({
        partner: p,
        distanceKm:
          typeof p.currentLat === 'number' && typeof p.currentLng === 'number'
            ? haversineDistanceKm(baseLat, baseLng, p.currentLat, p.currentLng)
            : null,
      }))
      .sort((a, b) => {
        if (a.partner.isOnline !== b.partner.isOnline) return a.partner.isOnline ? -1 : 1;
        return (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
      });
  }, [approvedPartners, onlineOnly, shop?.lat, shop?.lng, order]);

  if (!order) {
    return <EmptyState title="Order not found" description="Unable to find this store order." />;
  }

  const allPacked = order.items.every((item) => packedItems[item.productId]);

  const handleStatus = async (
    next: 'accepted' | 'rejected' | 'preparing' | 'ready_for_pickup',
    reason?: string
  ) => {
    if (next === 'accepted' && isSubscriptionExpired) {
      showToast('error', 'Subscription expired', 'Renew your plan to accept new orders.');
      return;
    }
    setBusy(true);
    try {
      await updateMerchantOrderStatus(order, next, reason);
      showToast('success', 'Order updated', `Status set to ${next.replace(/_/g, ' ')}`);
      setShowReject(false);
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Unable to update.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyConfirmPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await verifyMerchantConfirmPinTransaction(order, confirmPinInput);
      setConfirmPinInput('');
      showToast('success', 'Order confirmation PIN verified');
    } catch (err) {
      showToast('error', 'PIN check failed', err instanceof Error ? err.message : 'Incorrect PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenPickupPin = async () => {
    setRegenBusy(true);
    try {
      const next = await regeneratePickupPin(order);
      showToast('success', 'Pickup PIN regenerated', `New Pickup PIN: ${next}`);
    } catch (err) {
      showToast('error', 'Regeneration failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setRegenBusy(false);
    }
  };

  const handleConfirmManualAssign = async () => {
    if (!assignCandidate) return;
    setBusy(true);
    try {
      await assignPartnerManuallyTransaction(order, assignCandidate);
      showToast(
        'success',
        'Partner assigned',
        `Sent delivery request to ${assignCandidate.fullName}. Waiting for acceptance.`
      );
      setAssignCandidate(null);
      setFindPartnersOpen(false);
    } catch (err) {
      showToast('error', 'Assignment failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignSelfStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim() || !staffPhone.trim()) {
      showToast('error', 'Staff details required', 'Enter delivery runner name and phone number.');
      return;
    }
    setBusy(true);
    try {
      await assignSelfDeliveryStaff(order, staffName.trim(), staffPhone.trim());
      showToast('success', 'Store runner assigned', `${staffName.trim()} assigned.`);
    } catch (err) {
      showToast('error', 'Assignment failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelfProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofError('');
    setUploadingProof(true);
    try {
      const uploaded = await uploadDeliveryProofPhoto(order, file);
      setSelfProof(uploaded);
      showToast('success', 'Proof photo uploaded', 'Now enter the customer 4-digit OTP.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to upload photo proof to Firebase Storage.';
      setProofError(msg);
      showToast('error', 'Upload failed', msg);
    } finally {
      setUploadingProof(false);
      e.target.value = '';
    }
  };

  const handleSelfOtpComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selfProof?.downloadUrl || !selfProof?.storagePath) {
      showToast('error', 'Photo proof required', 'Upload a delivery photo proof before completing delivery.');
      return;
    }
    if (otpInput.trim().length !== 4) {
      showToast('error', 'Invalid OTP', 'Enter the 4-digit OTP shown on the customer order screen.');
      return;
    }
    setBusy(true);
    try {
      await verifyOtpAndCompleteSelfDelivery(order, otpInput.trim(), selfProof);
      showToast('success', 'Order Delivered!', `Delivery proof & OTP confirmed.`);
    } catch (err) {
      showToast('error', 'OTP verification failed', err instanceof Error ? err.message : 'Check OTP.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to={`${basePath}/orders`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Orders
      </Link>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/8 pb-4">
          <div>
            <p className="font-mono text-xs text-neutral-500">
              ORDER #{order.orderId.slice(-6).toUpperCase()} ·{' '}
              {isSelfDeliveryOrder ? 'Option A · Store Self Delivery' : 'Option B · ZINGO Partner'}
            </p>
            <h1 className="mt-1 font-display text-2xl font-extrabold text-[#172019]">
              {order.customerName}
            </h1>
            <p className="text-xs text-neutral-500">
              {order.deliveryAddressSnapshot.line1}, {order.deliveryAddressSnapshot.city} · Placed {formatDateTime(order.createdAt)}
            </p>
          </div>
          <div className="text-right">
            <span className="inline-block rounded-lg bg-[#16A34A]/10 px-3 py-1 font-mono text-xs font-bold uppercase text-[#16A34A]">
              {order.orderStatus.replace(/_/g, ' ')}
            </span>
            <p className="mt-2 font-mono text-lg font-bold text-[#172019]">
              {formatCurrency(order.total)} ({order.paymentMethod})
            </p>
          </div>
        </div>

        {/* Preparation / Packing Checklist */}
        <div className="mt-5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#172019]">
            <ClipboardCheck className="h-4 w-4 text-[#16A34A]" />
            <h2>Packing Checklist</h2>
          </div>
          <div className="mt-3 divide-y divide-black/6 rounded-xl border border-black/8">
            {order.items.map((item) => {
              const checked = Boolean(packedItems[item.productId]);
              return (
                <label
                  key={item.productId}
                  className="flex cursor-pointer items-center justify-between gap-4 p-3.5 hover:bg-[#F8F9F5]"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setPackedItems((prev) => ({ ...prev, [item.productId]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#16A34A]"
                    />
                    <div>
                      <p className={`text-sm font-semibold ${checked ? 'line-through text-neutral-400' : 'text-[#172019]'}`}>
                        {item.name}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {formatProductPack(item)} × <strong className="text-[#172019]">{item.quantity}</strong>
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-semibold">{formatCurrency(item.lineTotal)}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Merchant Workflow Controls */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {order.orderStatus === 'pending' && (
            <>
              <button
                type="button"
                disabled={busy || isSubscriptionExpired}
                onClick={() => handleStatus('accepted')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {isSubscriptionExpired ? 'Renew Plan to Accept' : 'Accept Order'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowReject(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-5 py-2.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                Reject Order
              </button>
            </>
          )}

          {order.orderStatus === 'accepted' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStatus('preparing')}
              className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
            >
              Start Preparing / Packing
            </button>
          )}

          {order.orderStatus === 'preparing' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStatus('ready_for_pickup')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#172019] px-5 py-2.5 text-xs font-bold text-white hover:bg-black disabled:opacity-50"
            >
              <Package className="h-4 w-4" />
              {isSelfDeliveryOrder
                ? 'Mark Packed & Ready for Store Dispatch'
                : allPacked
                ? 'Mark Ready for Rider Pickup'
                : 'Mark Ready for Pickup (Check items)'}
            </button>
          )}
        </div>

        {/* Optional Stage A Confirm Order PIN */}
        {order.orderStatus === 'accepted' && !order.confirmVerified && stageSecret?.confirmPin && (
          <form onSubmit={handleVerifyConfirmPin} className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-black/10 bg-[#F8F9F5] p-3.5 text-xs">
            <span className="font-semibold text-[#172019]">
              Optional Confirmation PIN ({stageSecret.confirmPin}):
            </span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={confirmPinInput}
              onChange={(e) => setConfirmPinInput(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="PIN"
              className="w-24 rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-center font-mono font-bold"
            />
            <button
              type="submit"
              disabled={busy || confirmPinInput.length !== 4}
              className="rounded-lg bg-[#172019] px-3 py-1.5 font-bold text-white disabled:opacity-50"
            >
              Verify Confirm PIN
            </button>
          </form>
        )}

        {showReject && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50/70 p-4 space-y-3">
            <label className="block text-xs font-bold text-red-800">Rejection Reason</label>
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g., Item temporarily unavailable in cold storage"
              className="w-full rounded-xl border border-red-200 bg-white px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !rejectReason.trim()}
                onClick={() => handleStatus('rejected', rejectReason.trim())}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Confirm Reject
              </button>
              <button
                type="button"
                onClick={() => setShowReject(false)}
                className="rounded-xl border border-black/10 bg-white px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Isolated Option A vs Option B Fulfilment Control */}
      {isSelfDeliveryOrder ? (
        <div className="rounded-2xl border border-black/8 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-base font-bold text-[#172019]">
            <Truck className="h-5 w-5 text-[#16A34A]" />
            <h2>Store Self-Delivery Fulfilment (Option A)</h2>
          </div>

          <p className="text-xs text-neutral-600">
            This order is isolated from the external ZINGO delivery partner queue. Assign your store delivery staff, upload photo proof at handover, and confirm the customer&apos;s 4-digit OTP.
          </p>

          {order.selfDeliveryStaffName && (
            <div className="rounded-xl bg-[#F8F9F5] p-3.5 text-xs">
              <p className="font-bold text-[#172019]">
                Assigned Staff: {order.selfDeliveryStaffName} ({order.selfDeliveryStaffPhone})
              </p>
            </div>
          )}

          {order.orderStatus === 'ready_for_pickup' && (
            <form onSubmit={handleAssignSelfStaff} className="grid gap-3 rounded-xl border border-black/10 bg-[#F8F9F5] p-4 sm:grid-cols-3">
              <input
                type="text"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Store Runner Name"
                className="rounded-xl border border-black/12 bg-white px-3 py-2 text-sm"
              />
              <input
                type="tel"
                required
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
                placeholder="Runner Phone"
                className="rounded-xl border border-black/12 bg-white px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
              >
                {busy ? 'Dispatching...' : 'Assign Store Runner'}
              </button>
            </form>
          )}

          {order.orderStatus === 'assigned' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => updateSelfDeliveryStatus(order, 'picked_up')}
              className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-xs font-bold text-[#172019]"
            >
              Mark Dispatched from Store
            </button>
          )}

          {order.orderStatus === 'picked_up' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => updateSelfDeliveryStatus(order, 'out_for_delivery')}
              className="rounded-xl bg-[#172019] px-5 py-2.5 text-xs font-bold text-white"
            >
              Mark Out for Delivery
            </button>
          )}

          {['picked_up', 'out_for_delivery'].includes(order.orderStatus) && (
            <form onSubmit={handleSelfOtpComplete} className="space-y-4 rounded-xl border-2 border-[#16A34A] bg-[#16A34A]/5 p-4">
              <div className="space-y-2 rounded-xl border border-black/10 bg-white p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#172019]">
                    <Camera className="h-4 w-4 text-[#16A34A]" />
                    Mandatory Delivery Photo Proof
                  </span>
                  {selfProof?.downloadUrl && <span className="font-bold text-[#16A34A]">Uploaded ✓</span>}
                </div>
                {selfProof?.downloadUrl && (
                  <img
                    src={selfProof.downloadUrl}
                    alt="Self-delivery proof"
                    className="h-20 w-20 rounded-xl border border-black/10 object-cover"
                  />
                )}
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-black/15 px-3.5 py-2 text-xs font-bold text-[#172019] hover:bg-neutral-50">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingProof ? 'Uploading...' : selfProof ? 'Replace Photo Proof' : 'Upload Delivery Photo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingProof}
                    onChange={handleSelfProofUpload}
                    className="sr-only"
                  />
                </label>
                {proofError && <p className="text-xs font-semibold text-red-600">{proofError}</p>}
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="Customer 4-digit OTP"
                  className="flex-1 rounded-xl border border-black/15 bg-white px-4 py-2.5 text-center font-mono text-lg font-bold tracking-[0.25em]"
                />
                <button
                  type="submit"
                  disabled={busy || uploadingProof || !selfProof?.downloadUrl || otpInput.length !== 4}
                  className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                >
                  {busy ? 'Verifying...' : `Verify OTP & Complete (${formatCurrency(order.total)})`}
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-black/8 bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#172019]">
              <Bike className="h-5 w-5 text-[#16A34A]" />
              <h2>Dispatch &amp; Manual Delivery Partner Assignment (Option B)</h2>
            </div>

            {canFindPartner && (
              <button
                type="button"
                onClick={() => setFindPartnersOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019] hover:bg-[#f2cb00]"
              >
                <MapPin className="h-3.5 w-3.5" />
                {findPartnersOpen
                  ? 'Hide Nearby Partners'
                  : order.deliveryPartnerId
                  ? 'Reassign Delivery Partner'
                  : 'Find Delivery Partner'}
              </button>
            )}
          </div>

          {/* Partner Pickup PIN Box (visible to Merchant & Admin only) */}
          {stageSecret && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#FFD600] bg-[#FFD600]/15 p-4">
              <div className="flex items-center gap-3">
                <KeyRound className="h-5 w-5 text-[#172019]" />
                <div>
                  <p className="text-xs font-bold text-[#172019]">
                    Partner Pickup PIN (Share ONLY when rider arrives at counter)
                  </p>
                  <p className="text-[11px] text-neutral-700">
                    {stageSecret.pickupUsed
                      ? 'Pickup verified by partner ✓'
                      : `Attempts used: ${stageSecret.pickupAttempts}/${stageSecret.maxAttempts}`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-2xl font-extrabold tracking-[0.2em] text-[#172019]">
                  {stageSecret.pickupPin}
                </span>
                {!stageSecret.pickupUsed && !order.pickupVerified && (
                  <button
                    type="button"
                    disabled={regenBusy}
                    onClick={handleRegenPickupPin}
                    className="inline-flex items-center gap-1 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-[11px] font-bold text-[#172019] hover:bg-neutral-50 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Regenerate PIN
                  </button>
                )}
              </div>
            </div>
          )}

          {order.deliveryPartnerName ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#F8F9F5] p-4 text-sm">
              <div>
                <p className="font-bold text-[#172019]">
                  Assigned Partner: {order.deliveryPartnerName}
                </p>
                <p className="text-xs text-neutral-500 capitalize">
                  Assignment status:{' '}
                  <strong>{(order.assignmentStatus || 'accepted').replace(/_/g, ' ')}</strong> · Hand
                  over sealed bags after verifying Pickup PIN {stageSecret?.pickupPin || ''}.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#16A34A]">
                <ShieldCheck className="h-4 w-4" />
                {order.pickupVerified ? 'Picked Up ✓' : order.assignmentStatus === 'pending_acceptance' ? 'Awaiting Accept' : 'Confirmed'}
              </span>
            </div>
          ) : (
            <p className="text-xs text-neutral-600">
              {order.orderStatus === 'ready_for_pickup'
                ? 'Order is open in the ZINGO Delivery Partner pool, or click "Find Delivery Partner" to manually assign a nearby approved rider.'
                : 'Mark order Ready for Pickup when packing is complete to assign or broadcast to ZINGO riders.'}
            </p>
          )}

          {findPartnersOpen && canFindPartner && (
            <div className="rounded-xl border border-black/10 bg-[#F8F9F5] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#172019]">
                  Nearby Approved Delivery Partners ({rankedPartners.length})
                </p>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
                  <input
                    type="checkbox"
                    checked={onlineOnly}
                    onChange={(e) => setOnlineOnly(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#16A34A]"
                  />
                  Online partners only
                </label>
              </div>

              {loadingPartners ? (
                <p className="text-xs text-neutral-500">Scanning nearby fleet...</p>
              ) : rankedPartners.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  No approved {onlineOnly ? 'online ' : ''}delivery partners found right now. Toggle filter or wait for open pool claim.
                </p>
              ) : (
                <div className="space-y-2">
                  {rankedPartners.map(({ partner: p, distanceKm }) => (
                    <div
                      key={p.partnerId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/8 bg-white p-3.5 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[#172019]">{p.fullName}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              p.isOnline ? 'bg-[#16A34A]/10 text-[#16A34A]' : 'bg-neutral-100 text-neutral-500'
                            }`}
                          >
                            {p.isOnline ? 'Online' : 'Offline'}
                          </span>
                          {p.isSimulatedLocation && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              Simulated Demo GPS
                            </span>
                          )}
                          {p.activeAssignmentId && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              Busy on trip
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-neutral-500">
                          {p.zoneName || p.city || 'Pune'} · {p.vehicleType} ({p.vehicleNumber})
                          {distanceKm !== null ? ` · ~${distanceKm} km away` : ''}
                          {p.lastLocationUpdatedAt ? ` · GPS ${formatDateTime(p.lastLocationUpdatedAt)}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy || order.deliveryPartnerId === p.partnerId}
                        onClick={() => setAssignCandidate(p)}
                        className="rounded-lg bg-[#16A34A] px-3.5 py-2 font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                      >
                        {order.deliveryPartnerId === p.partnerId ? 'Assigned' : 'Assign Partner'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Delivery Photo Proof & Complete Timeline */}
      {order.deliveryProof?.downloadUrl && (
        <div className="rounded-2xl border border-[#16A34A]/25 bg-white p-5">
          <h2 className="font-display text-sm font-bold text-[#16A34A]">
            Verified Delivery Photo Proof
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <img
              src={order.deliveryProof.downloadUrl}
              alt={`Delivery proof for #${order.orderId.slice(-6)}`}
              className="h-28 w-28 rounded-xl border border-black/10 object-cover"
            />
            <div className="text-xs text-neutral-600 space-y-1">
              <p><strong>Uploaded:</strong> {formatDateTime(order.deliveryProof.uploadedAt)}</p>
              <p><strong>File:</strong> {order.deliveryProof.fileName}</p>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <h2 className="mb-3 font-display text-base font-bold text-[#172019]">
          Order Lifecycle Timeline
        </h2>
        <OrderTimeline order={order} />
      </div>

      <ConfirmModal
        open={Boolean(assignCandidate)}
        title={order.deliveryPartnerId ? 'Reassign Delivery Partner?' : 'Assign Delivery Partner?'}
        description={
          assignCandidate
            ? `Send manual delivery assignment for #${order.orderId.slice(-6).toUpperCase()} to ${assignCandidate.fullName}? Partner must accept within 10 minutes.`
            : ''
        }
        confirmLabel="Confirm Assignment"
        loading={busy}
        onConfirm={handleConfirmManualAssign}
        onCancel={() => setAssignCandidate(null)}
      />
    </div>
  );
};

export const MerchantSubscriptionPage: React.FC<{
  merchant: MerchantProfile | null;
  shop: Shop | null;
  orders: Order[];
  subscriptions: MerchantSubscription[];
  platformSettings: PlatformSettings;
  isSubscriptionExpired: boolean;
  trialDaysRemaining: number | null;
}> = ({
  merchant,
  shop,
  orders,
  subscriptions,
  platformSettings,
  isSubscriptionExpired,
  trialDaysRemaining,
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [txRef, setTxRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!merchant || !shop || !user) {
    return <EmptyState title="Store profile required" description="Complete merchant registration first." />;
  }

  const deliveredOrders = orders.filter((o) => o.orderStatus === 'delivered');
  const grossDelivered = deliveredOrders.reduce((s, o) => s + o.total, 0);
  const totalCommission = deliveredOrders.reduce((s, o) => s + (o.platformCommission || 0), 0);
  const netPayable = deliveredOrders.reduce((s, o) => s + (o.merchantPayable ?? o.itemSubtotal), 0);
  const monthlyPrice = platformSettings.monthlySubscriptionPrice || 500;
  const subUpi = platformSettings.upiConfig?.subscriptionUpi;
  const hasPendingRenewal = subscriptions.some((s) => s.status === 'pending_verification');

  const handleSubmitRenewalRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const subscriptionId = createId('sub');
      await setDoc(doc(db, 'merchantSubscriptions', subscriptionId), {
        subscriptionId,
        merchantId: merchant.merchantId,
        merchantOwnerId: user.uid,
        merchantName: merchant.businessName,
        planCode: 'monthly_500',
        planPriceInr: monthlyPrice,
        status: 'pending_verification',
        verifiedByAdmin: false,
        ...(txRef.trim() ? { paymentReference: txRef.trim() } : {}),
        notes: `Manual UPI renewal submitted for store ${shop.name}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTxRef('');
      showToast(
        'success',
        'Renewal request submitted',
        'Admin must verify your UPI transaction before your subscription is marked Active.'
      );
    } catch (err) {
      showToast('error', 'Request failed', err instanceof Error ? err.message : 'Unable to submit.');
    } finally {
      setSubmitting(false);
    }
  };

  const currentStatus = isSubscriptionExpired
    ? 'expired'
    : shop?.subscriptionStatus || merchant?.subscriptionStatus || 'trial';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">
        Subscription Plan & Settlement Ledger
      </h1>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Current Plan Status</p>
          <p
            className={`mt-2 font-display text-2xl font-extrabold capitalize ${
              currentStatus === 'active' || currentStatus === 'trial'
                ? 'text-[#16A34A]'
                : 'text-red-600'
            }`}
          >
            {currentStatus.replace(/_/g, ' ')}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {currentStatus === 'trial' && trialDaysRemaining !== null
              ? `${trialDaysRemaining} day(s) left in 7-day free trial`
              : `Standard plan: ${formatCurrency(monthlyPrice)}/month`}
          </p>
        </div>

        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Trial / Plan Window</p>
          <p className="mt-2 text-xs font-semibold text-[#172019]">
            Started: {formatDateTime(merchant?.trialStartAt)}
          </p>
          <p className="mt-1 text-xs font-semibold text-[#172019]">
            Ends: {formatDateTime(shop?.trialEndAt || merchant?.trialEndAt)}
          </p>
        </div>

        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Delivered Net Payable</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#16A34A]">
            {formatCurrency(netPayable)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Gross {formatCurrency(grossDelivered)} · Commission {formatCurrency(totalCommission)}
          </p>
        </div>
      </div>

      {/* Renewal Section */}
      <div className="rounded-2xl border border-black/8 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2 font-display text-base font-bold text-[#172019]">
          <CreditCard className="h-5 w-5 text-[#16A34A]" />
          <h2>Monthly Renewal ({formatCurrency(monthlyPrice)} / month)</h2>
        </div>

        <div className="rounded-xl border border-black/10 bg-[#F8F9F5] p-4 text-xs text-neutral-700 space-y-1">
          <p className="font-bold text-[#172019]">ZINGO Subscription UPI Instructions</p>
          {subUpi?.upiId && subUpi.isActive !== false ? (
            <>
              <p>
                Pay <strong>{formatCurrency(monthlyPrice)}</strong> to UPI ID:{' '}
                <strong className="font-mono text-[#16A34A]">{subUpi.upiId}</strong> (
                {subUpi.displayName || 'ZINGO Platform'})
              </p>
              {subUpi.notes && <p>{subUpi.notes}</p>}
            </>
          ) : (
            <p>
              Platform Subscription UPI ID is not configured yet by Super Admin. You may still submit a renewal verification request below.
            </p>
          )}
          <p className="text-amber-800 font-medium pt-1">
            Note: Submitting a reference does NOT activate your plan instantly. Super Admin verifies payment before activating your monthly cycle.
          </p>
        </div>

        <form onSubmit={handleSubmitRenewalRequest} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="mb-1 block text-xs font-semibold">
              UPI Transaction / UTR Reference (Optional)
            </label>
            <input
              type="text"
              value={txRef}
              onChange={(e) => setTxRef(e.target.value)}
              placeholder="e.g., UTR432198765432"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || hasPendingRenewal}
            className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
          >
            {hasPendingRenewal
              ? 'Renewal Pending Admin Verification'
              : submitting
              ? 'Submitting...'
              : 'Submit Renewal Verification Request'}
          </button>
        </form>

        {subscriptions.length > 0 && (
          <div className="border-t border-black/8 pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-500">
              Subscription History
            </h3>
            <div className="mt-2 divide-y divide-black/6 text-xs">
              {subscriptions.map((sub) => (
                <div key={sub.subscriptionId} className="flex flex-wrap justify-between gap-2 py-2.5">
                  <div>
                    <span className="font-mono font-bold text-[#172019]">
                      {sub.planCode} · {formatCurrency(sub.planPriceInr)}
                    </span>
                    {sub.paymentReference && (
                      <span className="ml-2 font-mono text-neutral-500">
                        Ref: {sub.paymentReference}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-neutral-500">{formatDateTime(sub.createdAt)}</span>
                    <span
                      className={`font-bold capitalize ${
                        sub.status === 'active' || sub.status === 'trial'
                          ? 'text-[#16A34A]'
                          : sub.status === 'pending_verification'
                          ? 'text-amber-700'
                          : 'text-red-600'
                      }`}
                    >
                      {sub.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const MerchantAnalyticsPage: React.FC<{
  orders: Order[];
  products: Product[];
}> = ({ orders, products }) => {
  const delivered = orders.filter((o) => o.orderStatus === 'delivered');
  const cancelled = orders.filter((o) => ['cancelled', 'rejected'].includes(o.orderStatus));
  const totalSales = delivered.reduce((s, o) => s + o.itemSubtotal, 0);
  const avgOrder = delivered.length > 0 ? totalSales / delivered.length : 0;

  const chartData = useMemo(() => {
    const byDay = new Map<string, { day: string; revenue: number; orders: number }>();
    for (const o of delivered) {
      const d =
        typeof o.createdAt === 'object' &&
        o.createdAt !== null &&
        'toDate' in o.createdAt &&
        typeof (o.createdAt as { toDate: () => Date }).toDate === 'function'
          ? (o.createdAt as { toDate: () => Date }).toDate()
          : new Date();
      const key = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      const prev = byDay.get(key) || { day: key, revenue: 0, orders: 0 };
      byDay.set(key, { day: key, revenue: prev.revenue + o.itemSubtotal, orders: prev.orders + 1 });
    }
    return Array.from(byDay.values()).slice(-7);
  }, [delivered]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; rev: number }>();
    for (const o of delivered) {
      for (const item of o.items) {
        const cur = map.get(item.productId) || { name: item.name, qty: 0, rev: 0 };
        map.set(item.productId, {
          name: item.name,
          qty: cur.qty + item.quantity,
          rev: cur.rev + item.lineTotal,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 6);
  }, [delivered]);

  const lowStock = products.filter((p) => p.stockQuantity < 10);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Sales Analytics</h1>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Gross Item Revenue</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#16A34A]">
            {formatCurrency(totalSales)}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Delivered Orders</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#172019]">{delivered.length}</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Average Basket</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#172019]">
            {formatCurrency(avgOrder)}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Cancelled / Rejected</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-red-600">{cancelled.length}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <h2 className="font-display text-base font-bold text-[#172019]">Daily Revenue Trend</h2>
        {chartData.length === 0 ? (
          <p className="mt-4 text-sm text-neutral-500">
            Complete at least one delivered order to see revenue analytics.
          </p>
        ) : (
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="day" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Bar dataKey="revenue" fill="#16A34A" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <h2 className="font-display text-base font-bold text-[#172019]">Top Selling Products</h2>
          {topProducts.length === 0 ? (
            <p className="mt-3 text-xs text-neutral-500">No delivered product sales recorded yet.</p>
          ) : (
            <div className="mt-3 divide-y divide-black/6 text-xs">
              {topProducts.map((item) => (
                <div key={item.name} className="flex justify-between py-2.5">
                  <span className="font-semibold text-[#172019]">{item.name}</span>
                  <span className="font-mono text-neutral-600">
                    {item.qty} sold · {formatCurrency(item.rev)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <h2 className="font-display text-base font-bold text-[#172019]">Low Stock Watchlist</h2>
          {lowStock.length === 0 ? (
            <p className="mt-3 text-xs text-neutral-500">All SKUs have healthy stock levels.</p>
          ) : (
            <div className="mt-3 divide-y divide-black/6 text-xs">
              {lowStock.slice(0, 8).map((p) => (
                <div key={p.productId} className="flex justify-between py-2.5">
                  <span className="font-semibold text-[#172019]">{p.name}</span>
                  <span className="font-mono font-bold text-red-600">{p.stockQuantity} left</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const MerchantSettingsPage: React.FC<{ merchant: MerchantProfile | null }> = ({ merchant }) => {
  const { logout } = useAuth();
  const { showToast } = useToast();
  const [businessName, setBusinessName] = useState(merchant?.businessName || '');
  const [ownerName, setOwnerName] = useState(merchant?.ownerName || '');
  const [phone, setPhone] = useState(merchant?.phone || '');
  const [gstNumber, setGstNumber] = useState(merchant?.gstNumber || '');
  const [saving, setSaving] = useState(false);

  if (!merchant) {
    return <EmptyState title="No merchant profile" description="Register a merchant account first." />;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateDoc(doc(db, 'merchants', merchant.merchantId), {
        businessName: businessName.trim(),
        ownerName: ownerName.trim(),
        phone: phone.trim(),
        gstNumber: gstNumber.trim(),
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Business profile updated');
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Merchant Business Settings</h1>
      <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-black/8 bg-white p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Business Name</label>
            <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Owner Name</label>
            <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Phone</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">GSTIN</label>
            <input value={gstNumber} onChange={(e) => setGstNumber(e.target.value)} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
        </div>
        <div className="flex items-center justify-between pt-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
          <button
            type="button"
            onClick={logout}
            className="rounded-xl border border-black/12 px-4 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50"
          >
            Sign Out
          </button>
        </div>
      </form>
    </div>
  );
};
