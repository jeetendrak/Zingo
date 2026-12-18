import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  Bike,
  Camera,
  CheckCircle2,
  Clock,
  IndianRupee,
  KeyRound,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  ShieldCheck,
  Store,
  Upload,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  claimOrderAsPartner,
  respondToPartnerAssignmentTransaction,
  updateDeliveryStatus,
  uploadDeliveryProofPhoto,
  verifyOtpAndCompleteDelivery,
  verifyPickupPinTransaction,
} from '../../lib/firestore';
import {
  deliveryRegisterSchema,
  otpVerifySchema,
  type DeliveryRegisterValues,
} from '../../schemas';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { LeafletMap, type MapMarker } from '../../components/common/LeafletMap';
import { OrderTimeline } from '../../components/common/OrderTimeline';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import { DEFAULT_PUNE_LOCATION } from '../../constants/locations';
import type {
  DeliveryAssignment,
  DeliveryPartnerProfile,
  DeliveryProof,
  Order,
  PlatformSettings,
} from '../../types';

function toMillisSafe(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function getMaskedAreaLabel(order: Order): string {
  const addr = order.deliveryAddressSnapshot;
  const landmark = addr.landmark ? `${addr.landmark}, ` : '';
  return `${landmark}${addr.city} (${addr.pincode}) · Exact address unlocks on acceptance`;
}

export const DeliveryOnboardingOrApproval: React.FC<{
  partner: DeliveryPartnerProfile | null;
}> = ({ partner }) => {
  const { user, profile, refreshProfiles } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<DeliveryRegisterValues>({
    resolver: zodResolver(deliveryRegisterSchema),
    defaultValues: {
      fullName: profile?.displayName || user?.displayName || '',
      phone: profile?.phone || '',
      vehicleType: 'scooter',
      vehicleNumber: '',
      licenseNumber: '',
    },
  });

  if (partner?.approvalStatus === 'approved' && location.pathname.startsWith('/delivery/register')) {
    return <Navigate to="/delivery" replace />;
  }

  const onSubmit = async (values: DeliveryRegisterValues) => {
    if (!user) return;
    setSubmitting(true);
    try {
      const partnerId = user.uid;
      await setDoc(doc(db, 'deliveryPartners', partnerId), {
        partnerId,
        ownerId: user.uid,
        fullName: values.fullName,
        email: user.email || '',
        phone: values.phone,
        vehicleType: values.vehicleType,
        vehicleNumber: values.vehicleNumber.toUpperCase(),
        licenseNumber: values.licenseNumber || '',
        approvalStatus: 'pending',
        isOnline: false,
        currentLat: DEFAULT_PUNE_LOCATION.lat,
        currentLng: DEFAULT_PUNE_LOCATION.lng,
        completedDeliveries: 0,
        totalEarnings: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await refreshProfiles();
      showToast('success', 'Partner application sent', 'Awaiting Super Admin approval.');
    } catch (err) {
      showToast('error', 'Registration failed', err instanceof Error ? err.message : 'Unable to register.');
    } finally {
      setSubmitting(false);
    }
  };

  if (partner && partner.approvalStatus !== 'approved') {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-black/10 bg-white p-8 text-center">
        <span
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
            partner.approvalStatus === 'pending'
              ? 'bg-[#FFD600]/25 text-[#172019]'
              : 'bg-red-50 text-red-600'
          }`}
        >
          {partner.approvalStatus === 'pending' ? (
            <Clock className="h-7 w-7" />
          ) : (
            <AlertTriangle className="h-7 w-7" />
          )}
        </span>
        <h1 className="mt-4 font-display text-2xl font-extrabold text-[#172019]">
          {partner.approvalStatus === 'pending'
            ? 'Partner Verification Pending'
            : partner.approvalStatus === 'rejected'
            ? 'Application Rejected'
            : 'Partner Account Suspended'}
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          {partner.fullName} · {partner.vehicleType.replace(/_/g, ' ')} ({partner.vehicleNumber})
        </p>
        {partner.rejectionReason && (
          <p className="mt-3 rounded-xl bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            Reason: {partner.rejectionReason}
          </p>
        )}
        <p className="mt-4 text-xs text-neutral-500">
          Once an admin approves your account, you can go online and accept ZINGO deliveries.
        </p>
        <Link
          to="/customer"
          className="mt-5 inline-block rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold text-[#172019]"
        >
          Browse Customer Store Meanwhile
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl rounded-3xl border border-black/8 bg-white p-6 sm:p-8">
      <h1 className="font-display text-2xl font-extrabold text-[#172019]">
        Join ZINGO Delivery Fleet
      </h1>
      <p className="mt-1 text-sm text-neutral-600">
        Earn per delivery across 10-minute neighborhood routes.
      </p>

      <form onSubmit={form.handleSubmit(onSubmit)} className="mt-6 space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold">Full Name</label>
          <input {...form.register('fullName')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold">Mobile Phone</label>
          <input {...form.register('phone')} placeholder="+91 98..." className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Vehicle Type</label>
            <select {...form.register('vehicleType')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm">
              <option value="scooter">Scooter</option>
              <option value="motorcycle">Motorcycle</option>
              <option value="bicycle">Bicycle / E-Bike</option>
              <option value="ev_van">EV Van</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Vehicle Number</label>
            <input {...form.register('vehicleNumber')} placeholder="MH-12-ZNG-1234" className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold">Driving License Number (Optional for bicycle)</label>
          <input {...form.register('licenseNumber')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-[#16A34A] py-3 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {submitting ? 'Submitting...' : 'Apply as Delivery Partner'}
        </button>
      </form>
    </div>
  );
};

export const DeliveryDashboardPage: React.FC<{
  partner: DeliveryPartnerProfile | null;
  readyOrders: Order[];
  pendingAssignments?: Order[];
  activeOrder: Order | null;
  completedAssignments: DeliveryAssignment[];
  settings: PlatformSettings;
  loading: boolean;
}> = ({
  partner,
  readyOrders,
  pendingAssignments = [],
  activeOrder,
  completedAssignments,
  settings,
  loading,
}) => {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [confirmClaimOrder, setConfirmClaimOrder] = useState<Order | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (!partner || partner.approvalStatus !== 'approved') {
    return <DeliveryOnboardingOrApproval partner={partner} />;
  }

  const totalEarned = completedAssignments.reduce((sum, a) => sum + a.earningAmount, 0);
  const todayEarned = completedAssignments
    .filter((a) => {
      const d =
        typeof a.createdAt === 'object' &&
        a.createdAt !== null &&
        'toDate' in a.createdAt &&
        typeof (a.createdAt as { toDate: () => Date }).toDate === 'function'
          ? (a.createdAt as { toDate: () => Date }).toDate()
          : null;
      if (!d) return false;
      const now = new Date();
      return d.toDateString() === now.toDateString();
    })
    .reduce((sum, a) => sum + a.earningAmount, 0);

  const handleConfirmClaim = async () => {
    if (!confirmClaimOrder) return;
    setClaimingId(confirmClaimOrder.orderId);
    try {
      await claimOrderAsPartner(confirmClaimOrder, partner);
      showToast('success', 'Order assigned!', `Head to ${confirmClaimOrder.shopName} for pickup.`);
      setConfirmClaimOrder(null);
      navigate('/delivery/active');
    } catch (err) {
      showToast('error', 'Could not claim order', err instanceof Error ? err.message : 'Already claimed.');
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {pendingAssignments.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#FFD600] bg-[#FFD600]/20 p-5">
          <div>
            <p className="font-mono text-xs font-bold uppercase text-[#172019]">
              Action Required · {pendingAssignments.length} Assigned Order(s)
            </p>
            <h2 className="mt-1 font-display text-lg font-extrabold text-[#172019]">
              Accept or Decline Store Assignment
            </h2>
            <p className="text-xs text-neutral-700">
              {pendingAssignments[0].shopName} assigned #{pendingAssignments[0].orderId.slice(-6).toUpperCase()} to you.
            </p>
          </div>
          <Link
            to="/delivery/requests"
            className="rounded-xl bg-[#172019] px-5 py-3 text-xs font-bold text-white"
          >
            Review Assigned Orders
          </Link>
        </div>
      )}

      {activeOrder && activeOrder.assignmentStatus !== 'pending_acceptance' && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#16A34A] bg-[#16A34A]/10 p-5">
          <div>
            <p className="font-mono text-xs font-bold uppercase text-[#16A34A]">
              Active Trip · #{activeOrder.orderId.slice(-6).toUpperCase()}
            </p>
            <h2 className="mt-1 font-display text-lg font-extrabold text-[#172019]">
              {activeOrder.shopName} → {activeOrder.deliveryAddressSnapshot.city}
            </h2>
            <p className="text-xs text-neutral-700 capitalize">
              Status: {activeOrder.orderStatus.replace(/_/g, ' ')} ·{' '}
              {activeOrder.paymentStatus === 'paid'
                ? 'Prepaid via UPI (₹0 COD)'
                : `Collect COD ${formatCurrency(activeOrder.total)}`}
            </p>
          </div>
          <Link
            to="/delivery/active"
            className="rounded-xl bg-[#16A34A] px-5 py-3 text-xs font-bold text-white hover:bg-[#15803D]"
          >
            Open Active Delivery
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Today&apos;s Earnings</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#16A34A] tabular-nums">
            {formatCurrency(todayEarned)}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Total Earned</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {formatCurrency(totalEarned)}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Completed Trips</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {completedAssignments.length}
          </p>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#172019]">
              Available Orders ({readyOrders.length})
            </h2>
            <p className="text-xs text-neutral-500">
              Customer phone and exact street line stay hidden until you accept the delivery.
            </p>
          </div>
          <Link to="/delivery/requests" className="text-xs font-bold text-[#16A34A]">
            My Assigned Orders
          </Link>
        </div>

        {!partner.isOnline ? (
          <EmptyState
            title="You are currently Offline"
            description="Tap the Online button at the top to receive live pickup requests and stream your trip location."
          />
        ) : readyOrders.length === 0 ? (
          <EmptyState
            title="Waiting for store dispatch"
            description="Orders marked Ready for Pickup by nearby stores appear here immediately."
          />
        ) : (
          <div className="space-y-3">
            {readyOrders.map((order) => (
              <div
                key={order.orderId}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5"
              >
                <div>
                  <p className="font-mono text-xs font-bold text-[#16A34A]">
                    Earn {formatCurrency(settings.partnerBaseEarning)} ·{' '}
                    {order.paymentStatus === 'paid'
                      ? 'Prepaid UPI (₹0 COD)'
                      : `COD ${formatCurrency(order.total)}`}
                  </p>
                  <h3 className="mt-1 font-display text-base font-bold text-[#172019]">
                    Pickup: {order.shopName}
                  </h3>
                  <p className="text-xs text-neutral-600">
                    Drop Zone: {getMaskedAreaLabel(order)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-neutral-500">
                    {order.items.length} item(s) · Shop: {order.shopAddress || order.shopName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(activeOrder) || claimingId === order.orderId}
                  onClick={() => setConfirmClaimOrder(order)}
                  className="min-h-[44px] rounded-xl bg-[#FFD600] px-5 py-2.5 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
                >
                  {claimingId === order.orderId
                    ? 'Claiming...'
                    : activeOrder
                    ? 'Finish Active Trip First'
                    : 'Claim & Deliver'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(confirmClaimOrder)}
        title="Claim this pickup order?"
        description={
          confirmClaimOrder
            ? `Claim pickup at ${confirmClaimOrder.shopName} delivering to ${confirmClaimOrder.deliveryAddressSnapshot.city} (${confirmClaimOrder.deliveryAddressSnapshot.pincode}). Customer contact unlocks once claimed.`
            : ''
        }
        confirmLabel="Confirm Claim"
        loading={Boolean(claimingId)}
        onConfirm={handleConfirmClaim}
        onCancel={() => setConfirmClaimOrder(null)}
      />
    </div>
  );
};

export const DeliveryRequestsPage: React.FC<{
  partner: DeliveryPartnerProfile | null;
  readyOrders: Order[];
  pendingAssignments?: Order[];
  assignments?: DeliveryAssignment[];
  activeOrder: Order | null;
  settings: PlatformSettings;
}> = ({
  partner,
  readyOrders,
  pendingAssignments = [],
  assignments = [],
  activeOrder,
  settings,
}) => {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [confirmClaimOrder, setConfirmClaimOrder] = useState<Order | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<Order | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());

  useEffect(() => {
    if (pendingAssignments.length === 0) return;
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pendingAssignments.length]);

  if (!partner || partner.approvalStatus !== 'approved') {
    return <DeliveryOnboardingOrApproval partner={partner} />;
  }

  const findAssignment = (order: Order): DeliveryAssignment | undefined =>
    (order.activeAssignmentId
      ? assignments.find((a) => a.assignmentId === order.activeAssignmentId)
      : undefined) ||
    assignments.find(
      (a) => a.orderId === order.orderId && !['reassigned', 'cancelled'].includes(a.status)
    ) ||
    assignments.find((a) => a.orderId === order.orderId);

  const handleClaim = async () => {
    if (!confirmClaimOrder) return;
    setClaimingId(confirmClaimOrder.orderId);
    try {
      await claimOrderAsPartner(confirmClaimOrder, partner);
      showToast('success', 'Trip claimed!', 'Navigate to store pickup.');
      setConfirmClaimOrder(null);
      navigate('/delivery/active');
    } catch (err) {
      showToast('error', 'Claim failed', err instanceof Error ? err.message : 'Unable to claim.');
    } finally {
      setClaimingId(null);
    }
  };

  const handleRespond = async (order: Order, accept: boolean, reason?: string, timedOut = false) => {
    const asg = findAssignment(order);
    if (!asg) {
      showToast('error', 'Assignment record missing', 'Refresh and try again.');
      return;
    }
    setRespondingId(order.orderId);
    try {
      await respondToPartnerAssignmentTransaction(order, asg, accept, reason, timedOut);
      if (accept) {
        showToast('success', 'Assignment accepted!', 'Head to the store and verify Pickup PIN.');
        navigate('/delivery/active');
      } else {
        showToast('info', timedOut ? 'Assignment timed out' : 'Assignment declined', 'Order returned to store queue.');
        setDeclineTarget(null);
        setDeclineReason('');
      }
    } catch (err) {
      showToast('error', 'Action failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setRespondingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">My Assigned Orders</h1>
        <p className="text-xs text-neutral-500">
          Review direct store assignments first, or claim open pickups from Available Orders below.
        </p>
      </div>

      {/* Directly Assigned Orders (pending_acceptance) */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-bold text-[#172019]">
          Store-Assigned Requests ({pendingAssignments.length})
        </h2>

        {pendingAssignments.length === 0 ? (
          <EmptyState
            title="No pending store assignments"
            description="When a merchant manually assigns an order to you, it appears here for Accept or Decline."
          />
        ) : (
          <div className="space-y-3">
            {pendingAssignments.map((order) => {
              const expMs = toMillisSafe(order.assignmentExpiresAt);
              const secsLeft = expMs > 0 ? Math.max(0, Math.floor((expMs - nowTick) / 1000)) : null;
              const expired = secsLeft !== null && secsLeft === 0;
              return (
                <div
                  key={order.orderId}
                  className="rounded-2xl border-2 border-[#FFD600] bg-white p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#172019]">
                          #{order.orderId.slice(-6).toUpperCase()}
                        </span>
                        <span className="rounded bg-[#FFD600]/30 px-2 py-0.5 font-bold text-[#172019]">
                          Assigned by Store
                        </span>
                        {secsLeft !== null && (
                          <span className={`font-mono font-bold ${expired ? 'text-red-600' : 'text-amber-700'}`}>
                            {expired
                              ? 'Window Expired'
                              : `Accept in ${Math.floor(secsLeft / 60)}:${String(secsLeft % 60).padStart(2, '0')}`}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-lg font-bold text-[#172019]">
                        Pickup: {order.shopName}
                      </h3>
                      <p className="text-xs text-neutral-600">{order.shopAddress}</p>
                      <p className="mt-1 text-xs text-neutral-700">
                        <strong>Drop Zone:</strong> {getMaskedAreaLabel(order)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm font-bold text-[#16A34A]">
                        Earn {formatCurrency(settings.partnerBaseEarning)}
                      </p>
                      <p className="text-xs text-neutral-600">
                        {order.paymentStatus === 'paid'
                          ? 'Prepaid UPI (₹0 COD)'
                          : `Collect COD ${formatCurrency(order.total)}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {!expired ? (
                      <>
                        <button
                          type="button"
                          disabled={respondingId === order.orderId}
                          onClick={() => handleRespond(order, true)}
                          className="flex-1 min-h-[44px] rounded-xl bg-[#16A34A] px-4 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                        >
                          {respondingId === order.orderId ? 'Accepting...' : 'Accept Delivery'}
                        </button>
                        <button
                          type="button"
                          disabled={respondingId === order.orderId}
                          onClick={() => setDeclineTarget(order)}
                          className="min-h-[44px] rounded-xl border border-red-200 px-4 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={respondingId === order.orderId}
                        onClick={() => handleRespond(order, false, 'Acceptance timeout', true)}
                        className="w-full min-h-[44px] rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-900"
                      >
                        Release Timed-Out Assignment
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Open Ready Pickups (masked PII until claimed) */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-bold text-[#172019]">
          Open Pickup Pool ({readyOrders.length})
        </h2>

        {readyOrders.length === 0 ? (
          <EmptyState
            title="No open pickup requests right now"
            description="Keep your app Online. New ready-for-pickup orders appear here in real time."
          />
        ) : (
          <div className="space-y-3">
            {readyOrders.map((order) => (
              <div key={order.orderId} className="rounded-2xl border border-black/8 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <span className="font-mono text-xs font-bold text-[#16A34A]">
                      Earning: {formatCurrency(settings.partnerBaseEarning)} · Order #{order.orderId.slice(-6).toUpperCase()}
                    </span>
                    <h3 className="font-display text-lg font-bold text-[#172019]">
                      {order.shopName}
                    </h3>
                    <p className="text-xs text-neutral-600">{order.shopAddress}</p>
                    <p className="text-xs text-neutral-700">
                      <strong>Drop Zone:</strong> {getMaskedAreaLabel(order)}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-[#172019]">
                      {order.paymentStatus === 'paid'
                        ? 'Prepaid UPI (₹0 Cash)'
                        : `Collect COD: ${formatCurrency(order.total)}`}
                    </p>
                    <p className="text-xs text-neutral-500">{order.items.length} item(s)</p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={Boolean(activeOrder) || !partner.isOnline || claimingId === order.orderId}
                  onClick={() => setConfirmClaimOrder(order)}
                  className="mt-4 w-full min-h-[46px] rounded-xl bg-[#FFD600] text-sm font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
                >
                  {!partner.isOnline
                    ? 'Go Online to Accept'
                    : activeOrder
                    ? 'Complete Active Trip First'
                    : claimingId === order.orderId
                    ? 'Assigning...'
                    : 'Claim & Navigate to Pickup'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(confirmClaimOrder)}
        title="Claim this pickup order?"
        description={
          confirmClaimOrder
            ? `Pick up from ${confirmClaimOrder.shopName} to ${confirmClaimOrder.deliveryAddressSnapshot.city} (${confirmClaimOrder.deliveryAddressSnapshot.pincode}). Customer contact details unlock immediately.`
            : ''
        }
        confirmLabel="Claim Pickup"
        loading={Boolean(claimingId)}
        onConfirm={handleClaim}
        onCancel={() => setConfirmClaimOrder(null)}
      />

      {declineTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="font-display text-lg font-bold text-[#172019]">
              Decline Order #{declineTarget.orderId.slice(-6).toUpperCase()}?
            </h3>
            <p className="text-xs text-neutral-500">
              Let the merchant know why you are declining so they can assign another partner immediately.
            </p>
            <input
              type="text"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="e.g. Too far from current route, vehicle issue..."
              className="w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeclineTarget(null)}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={respondingId === declineTarget.orderId}
                onClick={() => handleRespond(declineTarget, false, declineReason.trim() || 'Partner unavailable')}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Confirm Decline
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const DeliveryActivePage: React.FC<{
  partner: DeliveryPartnerProfile | null;
  activeOrder: Order | null;
  activeAssignment: DeliveryAssignment | null;
}> = ({ partner, activeOrder, activeAssignment }) => {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [pickupPinInput, setPickupPinInput] = useState('');
  const [pickupError, setPickupError] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState('');
  const [deliveryProof, setDeliveryProof] = useState<DeliveryProof | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDeliveryProof(activeOrder?.deliveryProof || null);
    setProofError('');
    setPickupPinInput('');
    setPickupError('');
    setOtpInput('');
    setOtpError('');
  }, [activeOrder?.orderId]);

  if (!partner || partner.approvalStatus !== 'approved') {
    return <DeliveryOnboardingOrApproval partner={partner} />;
  }

  if (!activeOrder || !activeAssignment) {
    return (
      <EmptyState
        title="No active delivery"
        description="Accept an assigned request or claim an available pickup to start navigation and verification."
        action={
          <Link to="/delivery" className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-xs font-bold text-[#172019]">
            View Available Orders
          </Link>
        }
      />
    );
  }

  if (activeOrder.assignmentStatus === 'pending_acceptance') {
    return (
      <div className="rounded-2xl border-2 border-[#FFD600] bg-white p-6 space-y-4">
        <h1 className="font-display text-xl font-extrabold text-[#172019]">
          Accept Assigned Order #{activeOrder.orderId.slice(-6).toUpperCase()}
        </h1>
        <p className="text-xs text-neutral-600">
          Pickup from <strong>{activeOrder.shopName}</strong>. Customer contact details unlock once you accept.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await respondToPartnerAssignmentTransaction(activeOrder, activeAssignment, true);
                showToast('success', 'Delivery accepted!', 'Proceed to store for pickup.');
              } catch (err) {
                showToast('error', 'Failed', err instanceof Error ? err.message : 'Try again.');
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white"
          >
            Accept Delivery
          </button>
          <Link
            to="/delivery/requests"
            className="rounded-xl border border-black/12 px-5 py-2.5 text-xs font-semibold text-[#172019]"
          >
            Open Assigned Requests
          </Link>
        </div>
      </div>
    );
  }

  const markers: MapMarker[] = [
    {
      id: 'drop',
      lat: activeOrder.deliveryAddressSnapshot.lat,
      lng: activeOrder.deliveryAddressSnapshot.lng,
      label: `Drop: ${activeOrder.customerName}`,
      color: 'yellow',
    },
  ];
  if (activeOrder.shopLat && activeOrder.shopLng) {
    markers.push({
      id: 'pickup',
      lat: activeOrder.shopLat,
      lng: activeOrder.shopLng,
      label: `Pickup: ${activeOrder.shopName}`,
      color: 'green',
    });
  }
  if (partner.currentLat && partner.currentLng) {
    markers.push({
      id: 'rider',
      lat: partner.currentLat,
      lng: partner.currentLng,
      label: 'Your Location',
      color: 'dark',
    });
  }

  const polyline: Array<[number, number]> | undefined =
    activeOrder.shopLat && activeOrder.shopLng
      ? [
          ...(partner.currentLat && partner.currentLng
            ? ([[partner.currentLat, partner.currentLng]] as Array<[number, number]>)
            : []),
          [activeOrder.shopLat, activeOrder.shopLng],
          [activeOrder.deliveryAddressSnapshot.lat, activeOrder.deliveryAddressSnapshot.lng],
        ]
      : undefined;

  const handleVerifyPickupPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPickupError('');
    setBusy(true);
    try {
      await verifyPickupPinTransaction(activeOrder, activeAssignment, pickupPinInput);
      showToast('success', 'Pickup PIN verified!', 'Order picked up from store.');
      setPickupPinInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pickup PIN rejected.';
      setPickupError(msg);
      showToast('error', 'Pickup PIN error', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleStageUpdate = async (next: 'out_for_delivery') => {
    setBusy(true);
    try {
      await updateDeliveryStatus(activeOrder, activeAssignment, next);
      showToast('success', 'Out for Delivery', 'Customer notified that you are on the way.');
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofError('');
    setUploadingProof(true);
    try {
      const uploaded = await uploadDeliveryProofPhoto(activeOrder, file);
      setDeliveryProof(uploaded);
      showToast('success', 'Photo proof uploaded', 'Now enter the customer 4-digit OTP to finish.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to upload delivery photo to Firebase Storage.';
      setProofError(msg);
      showToast('error', 'Photo upload failed', msg);
    } finally {
      setUploadingProof(false);
      e.target.value = '';
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError('');
    if (!deliveryProof?.downloadUrl || !deliveryProof?.storagePath) {
      setOtpError('Upload a delivery proof photo first. Photo proof is mandatory.');
      return;
    }
    const parsed = otpVerifySchema.safeParse({ otp: otpInput });
    if (!parsed.success) {
      setOtpError(parsed.error.issues[0]?.message || 'Enter 4-digit OTP');
      return;
    }

    setBusy(true);
    try {
      await verifyOtpAndCompleteDelivery(
        activeOrder,
        activeAssignment,
        parsed.data.otp,
        deliveryProof
      );
      showToast(
        'success',
        'Delivery Completed!',
        activeOrder.paymentStatus === 'paid'
          ? `Prepaid UPI verified · Earned ${formatCurrency(activeAssignment.earningAmount)}`
          : `COD ${formatCurrency(activeOrder.total)} collected · Earned ${formatCurrency(activeAssignment.earningAmount)}`
      );
      navigate('/delivery/earnings');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OTP verification failed.';
      setOtpError(msg);
      showToast('error', 'OTP Rejected', msg);
    } finally {
      setBusy(false);
    }
  };

  const navUrl =
    activeOrder.orderStatus === 'assigned' && activeOrder.shopLat && activeOrder.shopLng
      ? `https://www.openstreetmap.org/directions?from=${partner.currentLat || activeOrder.shopLat}%2C${partner.currentLng || activeOrder.shopLng}&to=${activeOrder.shopLat}%2C${activeOrder.shopLng}`
      : `https://www.openstreetmap.org/directions?from=${activeOrder.shopLat || activeOrder.deliveryAddressSnapshot.lat}%2C${activeOrder.shopLng || activeOrder.deliveryAddressSnapshot.lng}&to=${activeOrder.deliveryAddressSnapshot.lat}%2C${activeOrder.deliveryAddressSnapshot.lng}`;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-black/8 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-xs font-bold text-neutral-500">
              TRIP #{activeOrder.orderId.slice(-6).toUpperCase()}
            </p>
            <h1 className="mt-0.5 font-display text-xl font-extrabold capitalize text-[#172019]">
              {activeOrder.orderStatus.replace(/_/g, ' ')}
            </h1>
          </div>
          <a
            href={navUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#172019] px-4 py-2 text-xs font-bold text-white"
          >
            <Navigation className="h-3.5 w-3.5" />
            Open OSM Directions
          </a>
        </div>

        <div className="mt-4">
          <LeafletMap
            center={[
              activeOrder.orderStatus === 'assigned' && activeOrder.shopLat
                ? activeOrder.shopLat
                : activeOrder.deliveryAddressSnapshot.lat,
              activeOrder.orderStatus === 'assigned' && activeOrder.shopLng
                ? activeOrder.shopLng
                : activeOrder.deliveryAddressSnapshot.lng,
            ]}
            zoom={13}
            markers={markers}
            polyline={polyline}
            heightClass="h-64"
          />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#16A34A]">
            <Store className="h-4 w-4" />
            <span>Step 1 · Pickup Store &amp; Pickup PIN</span>
          </div>
          <h2 className="font-display text-base font-bold text-[#172019]">
            {activeOrder.shopName}
          </h2>
          <p className="text-xs text-neutral-600">{activeOrder.shopAddress}</p>
          <p className="text-xs text-neutral-500">
            Items: {activeOrder.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
          </p>

          {activeOrder.orderStatus === 'assigned' && (
            <form onSubmit={handleVerifyPickupPin} className="mt-3 space-y-2.5 rounded-xl border border-[#FFD600] bg-[#FFD600]/15 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#172019]">
                <KeyRound className="h-4 w-4" />
                <span>Enter 4-Digit Store Pickup PIN</span>
              </div>
              <p className="text-[11px] text-neutral-700">
                Ask the merchant at {activeOrder.shopName} for the Pickup PIN shown on their Order Details page.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={pickupPinInput}
                  onChange={(e) => setPickupPinInput(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0000"
                  className="w-28 rounded-xl border border-black/15 bg-white px-3 py-2 text-center font-mono text-lg font-bold tracking-[0.25em]"
                />
                <button
                  type="submit"
                  disabled={busy || pickupPinInput.length !== 4}
                  className="flex-1 min-h-[42px] rounded-xl bg-[#FFD600] px-4 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
                >
                  {busy ? 'Verifying...' : 'Verify Pickup PIN'}
                </button>
              </div>
              {pickupError && <p className="text-xs font-semibold text-red-600">{pickupError}</p>}
            </form>
          )}
        </div>

        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#172019]">
            <MapPin className="h-4 w-4 text-[#FFD600]" />
            <span>Step 2 · Customer Drop-off</span>
          </div>
          <h2 className="mt-2 font-display text-base font-bold text-[#172019]">
            {activeOrder.deliveryAddressSnapshot.recipientName}
          </h2>
          <p className="mt-1 text-xs text-neutral-600">
            {activeOrder.deliveryAddressSnapshot.line1}
            {activeOrder.deliveryAddressSnapshot.landmark ? `, ${activeOrder.deliveryAddressSnapshot.landmark}` : ''},{' '}
            {activeOrder.deliveryAddressSnapshot.city} · {activeOrder.deliveryAddressSnapshot.pincode}
          </p>
          {activeOrder.deliveryInstructions && (
            <p className="mt-2 rounded-lg bg-[#F8F9F5] px-3 py-2 text-xs text-neutral-700">
              Note: {activeOrder.deliveryInstructions}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={`tel:${activeOrder.deliveryAddressSnapshot.phone}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 px-3.5 py-2 text-xs font-semibold text-[#172019]"
            >
              <Phone className="h-3.5 w-3.5" />
              Call Customer ({activeOrder.deliveryAddressSnapshot.phone})
            </a>
            {activeOrder.orderStatus === 'picked_up' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStageUpdate('out_for_delivery')}
                className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Mark Out for Delivery
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Mandatory Photo Proof + 4-Digit Customer OTP Verification */}
      {['picked_up', 'out_for_delivery'].includes(activeOrder.orderStatus) && (
        <form
          onSubmit={handleVerifyOtp}
          className="rounded-2xl border-2 border-[#16A34A] bg-white p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#16A34A]" />
              <h2 className="font-display text-lg font-bold text-[#172019]">
                Step 3 · Photo Proof &amp; Customer Delivery OTP
              </h2>
            </div>
            <span className="font-mono text-lg font-extrabold text-[#16A34A]">
              {activeOrder.paymentStatus === 'paid'
                ? 'UPI Paid (₹0 Due)'
                : `Collect ${formatCurrency(activeOrder.total)}`}
            </span>
          </div>

          {/* Photo Proof Upload Box */}
          <div className="rounded-xl border border-black/10 bg-[#F8F9F5] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#172019]">
                <Camera className="h-4 w-4 text-[#16A34A]" />
                <span>Mandatory Delivery Photo Proof (JPEG/PNG/WEBP, max 5 MB)</span>
              </div>
              {deliveryProof?.downloadUrl && (
                <span className="text-xs font-bold text-[#16A34A]">Photo Uploaded ✓</span>
              )}
            </div>

            {deliveryProof?.downloadUrl && (
              <div className="flex items-center gap-3">
                <img
                  src={deliveryProof.downloadUrl}
                  alt="Delivery proof preview"
                  className="h-20 w-20 rounded-xl border border-black/10 object-cover"
                />
                <div className="text-xs text-neutral-600">
                  <p className="font-semibold text-[#172019]">{deliveryProof.fileName}</p>
                  <p>{Math.round(deliveryProof.sizeBytes / 1024)} KB</p>
                </div>
              </div>
            )}

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-black/15 bg-white px-4 py-2 text-xs font-bold text-[#172019] hover:bg-neutral-50">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadingProof ? 'Uploading...' : deliveryProof ? 'Retake / Replace Photo' : 'Capture or Upload Proof Photo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                disabled={uploadingProof}
                onChange={handleProofUpload}
                className="sr-only"
              />
            </label>
            {proofError && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {proofError}
              </p>
            )}
          </div>

          <p className="text-xs text-neutral-600">
            Ask {activeOrder.deliveryAddressSnapshot.recipientName} for the 4-digit OTP shown on their ZINGO order tracking screen.
          </p>

          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Enter 4-digit OTP"
              className="flex-1 rounded-xl border border-black/15 px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.35em]"
            />
            <button
              type="submit"
              disabled={busy || uploadingProof || !deliveryProof?.downloadUrl || otpInput.length !== 4}
              className="min-h-[52px] rounded-xl bg-[#16A34A] px-6 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
            >
              {busy ? 'Completing...' : 'Verify OTP & Complete Delivery'}
            </button>
          </div>
          {otpError && <p className="text-xs font-semibold text-red-600">{otpError}</p>}
        </form>
      )}

      {/* Timeline */}
      <div className="rounded-2xl border border-black/8 bg-white p-5">
        <h2 className="mb-3 font-display text-base font-bold text-[#172019]">Delivery Timeline</h2>
        <OrderTimeline order={activeOrder} />
      </div>
    </div>
  );
};

export const DeliveryEarningsHistoryPage: React.FC<{
  completedAssignments: DeliveryAssignment[];
  completedOrders?: Order[];
}> = ({ completedAssignments, completedOrders = [] }) => {
  const totalEarned = completedAssignments.reduce((s, a) => s + a.earningAmount, 0);
  const totalCod = completedAssignments.reduce((s, a) => s + a.codAmountToCollect, 0);
  const ordersById = new Map(completedOrders.map((o) => [o.orderId, o]));

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Completed Deliveries &amp; Earnings</h1>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Total Delivery Earnings</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#16A34A]">
            {formatCurrency(totalEarned)}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Completed Deliveries</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#172019]">
            {completedAssignments.length}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Total COD Collected</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#172019]">
            {formatCurrency(totalCod)}
          </p>
        </div>
      </div>

      {completedAssignments.length === 0 ? (
        <EmptyState
          title="No completed trips yet"
          description="Your completed deliveries, proof photos, and earnings appear here after OTP handover."
        />
      ) : (
        <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
          {completedAssignments.map((a) => {
            const ord = ordersById.get(a.orderId);
            return (
              <div key={a.assignmentId} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex items-center gap-3">
                  {ord?.deliveryProof?.downloadUrl && (
                    <img
                      src={ord.deliveryProof.downloadUrl}
                      alt={`Proof for #${a.orderId.slice(-6)}`}
                      className="h-12 w-12 rounded-xl border border-black/10 object-cover"
                    />
                  )}
                  <div>
                    <p className="font-mono text-xs font-bold text-[#172019]">
                      Order #{a.orderId.slice(-6).toUpperCase()} {ord ? `· ${ord.shopName}` : ''}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {formatDateTime(a.deliveredAt || a.updatedAt || a.createdAt)} · COD: {formatCurrency(a.codAmountToCollect)}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 font-mono text-base font-extrabold text-[#16A34A]">
                    <IndianRupee className="h-3.5 w-3.5" />
                    {a.earningAmount}
                  </span>
                  <p className="text-[11px] text-[#16A34A]">
                    OTP ✓ {ord?.deliveryProof?.downloadUrl ? '· Photo Proof ✓' : ''}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const DeliveryProfilePage: React.FC<{ partner: DeliveryPartnerProfile | null }> = ({ partner }) => {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const [phone, setPhone] = useState(partner?.phone || '');
  const [vehicleNumber, setVehicleNumber] = useState(partner?.vehicleNumber || '');
  const [saving, setSaving] = useState(false);

  if (!partner) return <DeliveryOnboardingOrApproval partner={null} />;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateDoc(doc(db, 'deliveryPartners', partner.partnerId), {
        phone: phone.trim(),
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Partner profile saved');
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Delivery Partner Profile</h1>
      <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-black/8 bg-white p-6">
        <div className="flex items-center justify-between border-b border-black/8 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FFD600] text-[#172019]">
              <Bike className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-base font-bold text-[#172019]">{partner.fullName}</p>
              <p className="text-xs text-neutral-500">{user?.email}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-bold capitalize text-[#16A34A]">
            <CheckCircle2 className="h-4 w-4" />
            {partner.approvalStatus}
          </span>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">Mobile Phone</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold">Vehicle Number</label>
          <input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 px-4 py-2.5 text-xs font-semibold text-red-600"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </form>
    </div>
  );
};
