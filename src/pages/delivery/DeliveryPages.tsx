import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  Clock,
  IndianRupee,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  claimOrderAsPartner,
  updateDeliveryStatus,
  verifyOtpAndCompleteDelivery,
} from '../../lib/firestore';
import {
  deliveryRegisterSchema,
  otpVerifySchema,
  type DeliveryRegisterValues,
} from '../../schemas';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { LeafletMap, type MapMarker } from '../../components/common/LeafletMap';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import { DEFAULT_PUNE_LOCATION } from '../../constants/locations';
import type { DeliveryAssignment, DeliveryPartnerProfile, Order, PlatformSettings } from '../../types';

export const DeliveryOnboardingOrApproval: React.FC<{
  partner: DeliveryPartnerProfile | null;
}> = ({ partner }) => {
  const { user, profile, refreshProfiles } = useAuth();
  const { showToast } = useToast();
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
  activeOrder: Order | null;
  completedAssignments: DeliveryAssignment[];
  settings: PlatformSettings;
  loading: boolean;
}> = ({ partner, readyOrders, activeOrder, completedAssignments, settings, loading }) => {
  const { showToast } = useToast();
  const navigate = useNavigate();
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

  const handleClaim = async (order: Order) => {
    setClaimingId(order.orderId);
    try {
      await claimOrderAsPartner(order, partner);
      showToast('success', 'Order assigned!', `Head to ${order.shopName} for pickup.`);
      navigate('/delivery/active');
    } catch (err) {
      showToast('error', 'Could not claim order', err instanceof Error ? err.message : 'Already claimed.');
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {activeOrder && (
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
          <h2 className="font-display text-lg font-bold text-[#172019]">
            Available Pickups ({readyOrders.length})
          </h2>
          <Link to="/delivery/requests" className="text-xs font-bold text-[#16A34A]">
            See All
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
                    Drop: {order.deliveryAddressSnapshot.line1}, {order.deliveryAddressSnapshot.city}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(activeOrder) || claimingId === order.orderId}
                  onClick={() => handleClaim(order)}
                  className="min-h-[44px] rounded-xl bg-[#FFD600] px-5 py-2.5 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
                >
                  {claimingId === order.orderId
                    ? 'Claiming...'
                    : activeOrder
                    ? 'Finish Active Trip First'
                    : 'Accept Delivery'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export const DeliveryRequestsPage: React.FC<{
  partner: DeliveryPartnerProfile | null;
  readyOrders: Order[];
  activeOrder: Order | null;
  settings: PlatformSettings;
}> = ({ partner, readyOrders, activeOrder, settings }) => {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [claimingId, setClaimingId] = useState<string | null>(null);

  if (!partner || partner.approvalStatus !== 'approved') {
    return <DeliveryOnboardingOrApproval partner={partner} />;
  }

  const handleClaim = async (order: Order) => {
    setClaimingId(order.orderId);
    try {
      await claimOrderAsPartner(order, partner);
      showToast('success', 'Trip claimed!', 'Navigate to store pickup.');
      navigate('/delivery/active');
    } catch (err) {
      showToast('error', 'Claim failed', err instanceof Error ? err.message : 'Unable to claim.');
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Incoming Delivery Requests</h1>

      {readyOrders.length === 0 ? (
        <EmptyState
          title="No pickup requests right now"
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
                  <h2 className="font-display text-lg font-bold text-[#172019]">
                    {order.shopName}
                  </h2>
                  <p className="text-xs text-neutral-600">{order.shopAddress}</p>
                  <p className="text-xs text-neutral-700">
                    <strong>Drop-off:</strong> {order.deliveryAddressSnapshot.line1}, {order.deliveryAddressSnapshot.city} ({order.deliveryAddressSnapshot.pincode})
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
                onClick={() => handleClaim(order)}
                className="mt-4 w-full min-h-[46px] rounded-xl bg-[#FFD600] text-sm font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
              >
                {!partner.isOnline
                  ? 'Go Online to Accept'
                  : activeOrder
                  ? 'Complete Active Trip First'
                  : claimingId === order.orderId
                  ? 'Assigning...'
                  : 'Accept & Navigate to Pickup'}
              </button>
            </div>
          ))}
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
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!partner || partner.approvalStatus !== 'approved') {
    return <DeliveryOnboardingOrApproval partner={partner} />;
  }

  if (!activeOrder || !activeAssignment) {
    return (
      <EmptyState
        title="No active delivery"
        description="Claim an available pickup request to start navigation and OTP delivery verification."
        action={
          <Link to="/delivery/requests" className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-xs font-bold text-[#172019]">
            View Pickup Requests
          </Link>
        }
      />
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

  const handleStageUpdate = async (next: 'picked_up' | 'out_for_delivery') => {
    setBusy(true);
    try {
      await updateDeliveryStatus(activeOrder, activeAssignment, next);
      showToast('success', next === 'picked_up' ? 'Pickup confirmed' : 'Trip started to customer');
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError('');
    const parsed = otpVerifySchema.safeParse({ otp: otpInput });
    if (!parsed.success) {
      setOtpError(parsed.error.issues[0]?.message || 'Enter 4-digit OTP');
      return;
    }

    setBusy(true);
    try {
      await verifyOtpAndCompleteDelivery(activeOrder, activeAssignment, parsed.data.otp);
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
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-[#16A34A]">
            <Store className="h-4 w-4" />
            <span>Step 1 · Pickup Store</span>
          </div>
          <h2 className="mt-2 font-display text-base font-bold text-[#172019]">
            {activeOrder.shopName}
          </h2>
          <p className="mt-1 text-xs text-neutral-600">{activeOrder.shopAddress}</p>
          <p className="mt-2 text-xs text-neutral-500">
            Items: {activeOrder.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
          </p>

          {activeOrder.orderStatus === 'assigned' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStageUpdate('picked_up')}
              className="mt-4 w-full min-h-[46px] rounded-xl bg-[#FFD600] text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
            >
              Confirm Order Picked Up
            </button>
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

      {/* COD & 4-Digit OTP Verification */}
      {['picked_up', 'out_for_delivery'].includes(activeOrder.orderStatus) && (
        <form
          onSubmit={handleVerifyOtp}
          className="rounded-2xl border-2 border-[#16A34A] bg-white p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#16A34A]" />
              <h2 className="font-display text-lg font-bold text-[#172019]">
                {activeOrder.paymentStatus === 'paid'
                  ? 'Prepaid Order · Verify 4-Digit Delivery OTP'
                  : 'Collect COD & Verify 4-Digit Delivery OTP'}
              </h2>
            </div>
            <span className="font-mono text-lg font-extrabold text-[#16A34A]">
              {activeOrder.paymentStatus === 'paid'
                ? 'UPI Paid (₹0 Due)'
                : `Collect ${formatCurrency(activeOrder.total)}`}
            </span>
          </div>

          <p className="mt-1 text-xs text-neutral-600">
            Ask {activeOrder.deliveryAddressSnapshot.recipientName} for the 4-digit OTP shown on their ZINGO order tracking screen.
          </p>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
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
              disabled={busy || otpInput.length !== 4}
              className="min-h-[52px] rounded-xl bg-[#16A34A] px-6 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
            >
              {busy ? 'Verifying OTP...' : 'Verify OTP & Complete Delivery'}
            </button>
          </div>
          {otpError && <p className="mt-2 text-xs font-semibold text-red-600">{otpError}</p>}
        </form>
      )}
    </div>
  );
};

export const DeliveryEarningsHistoryPage: React.FC<{
  completedAssignments: DeliveryAssignment[];
}> = ({ completedAssignments }) => {
  const totalEarned = completedAssignments.reduce((s, a) => s + a.earningAmount, 0);
  const totalCod = completedAssignments.reduce((s, a) => s + a.codAmountToCollect, 0);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Earnings & Completed Trips</h1>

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
          description="Your earnings breakdown updates automatically after each OTP-verified delivery."
        />
      ) : (
        <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
          {completedAssignments.map((a) => (
            <div key={a.assignmentId} className="flex items-center justify-between gap-4 p-4">
              <div>
                <p className="font-mono text-xs font-bold text-[#172019]">
                  Order #{a.orderId.slice(-6).toUpperCase()}
                </p>
                <p className="text-xs text-neutral-500">
                  {formatDateTime(a.updatedAt || a.createdAt)} · COD Collected: {formatCurrency(a.codAmountToCollect)}
                </p>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 font-mono text-base font-extrabold text-[#16A34A]">
                  <IndianRupee className="h-3.5 w-3.5" />
                  {a.earningAmount}
                </span>
                <p className="text-[11px] text-[#16A34A]">OTP Verified ✓</p>
              </div>
            </div>
          ))}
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
