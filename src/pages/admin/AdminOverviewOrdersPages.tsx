import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bike,
  Camera,
  Database,
  Eye,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { createAppNotification } from '../../lib/alerts';
import { adminOverrideOrderStatusTransaction, logAdminAudit } from '../../lib/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { clearDemoEcosystem, seedDemoEcosystem } from '../../services/seedService';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { OrderTimeline } from '../../components/common/OrderTimeline';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import type {
  AuditLog,
  DeliveryPartnerProfile,
  MerchantProfile,
  Order,
  OrderSecret,
  OrderStageSecret,
  OrderStatus,
  PlatformSettings,
  Shop,
  UserProfile,
} from '../../types';

export const AdminOverviewPage: React.FC<{
  orders: Order[];
  users: UserProfile[];
  merchants: MerchantProfile[];
  partners: DeliveryPartnerProfile[];
  shops: Shop[];
  settings: PlatformSettings;
  loading: boolean;
}> = ({ orders, users, merchants, partners, shops, settings, loading }) => {
  const { showToast } = useToast();
  const [seeding, setSeeding] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const delivered = orders.filter((o) => o.orderStatus === 'delivered');
  const active = orders.filter((o) =>
    !['delivered', 'cancelled', 'rejected'].includes(o.orderStatus)
  );
  const cancelled = orders.filter((o) => ['cancelled', 'rejected'].includes(o.orderStatus));
  const gmv = delivered.reduce((s, o) => s + o.total, 0);
  const commissions = Math.round(
    delivered.reduce((s, o) => s + (o.itemSubtotal * settings.commissionPercent) / 100, 0) * 100
  ) / 100;

  const pendingMerchants = merchants.filter((m) => m.approvalStatus === 'pending').length;
  const pendingPartners = partners.filter((p) => p.approvalStatus === 'pending').length;

  const dailySeries = useMemo(() => {
    const map = new Map<string, { day: string; gmv: number; orders: number }>();
    for (const o of orders) {
      const d =
        typeof o.createdAt === 'object' &&
        o.createdAt !== null &&
        'toDate' in o.createdAt &&
        typeof (o.createdAt as { toDate: () => Date }).toDate === 'function'
          ? (o.createdAt as { toDate: () => Date }).toDate()
          : new Date();
      const key = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      const prev = map.get(key) || { day: key, gmv: 0, orders: 0 };
      map.set(key, {
        day: key,
        gmv: prev.gmv + (o.orderStatus === 'delivered' ? o.total : 0),
        orders: prev.orders + 1,
      });
    }
    return Array.from(map.values()).slice(-7);
  }, [orders]);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const res = await seedDemoEcosystem();
      showToast(
        'success',
        'Demo Ecosystem Seeded',
        `Added ${res.counts.shops} Pune shops, ${res.counts.categories} categories, ${res.counts.products} products${res.counts.refillAlerts ? `, ${res.counts.refillAlerts} refill alerts` : ''}.`
      );
    } catch (err) {
      showToast('error', 'Seed failed', err instanceof Error ? err.message : 'Unable to seed demo data.');
    } finally {
      setSeeding(false);
    }
  };

  const handleClear = async () => {
    setClearing(true);
    try {
      const count = await clearDemoEcosystem();
      showToast('info', 'Demo Data Cleared', `Removed ${count} demo documents safely.`);
      setConfirmClear(false);
    } catch (err) {
      showToast('error', 'Clear failed', err instanceof Error ? err.message : 'Unable to clear demo data.');
    } finally {
      setClearing(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={5} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#172019]">
            Platform Overview
          </h1>
          <p className="text-xs text-neutral-500">
            Live Firestore operations across {shops.length} stores and {users.length} registered accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/admin/demo-data"
            className="inline-flex items-center gap-2 rounded-xl border border-black/12 bg-white px-4 py-2.5 text-xs font-bold text-[#172019] hover:bg-neutral-50"
          >
            <RefreshCw className="h-4 w-4" />
            Demo Console
          </Link>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeed}
            className="inline-flex items-center gap-2 rounded-xl bg-[#FFD600] px-4 py-2.5 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
          >
            <Database className="h-4 w-4" />
            {seeding ? 'Seeding...' : 'Seed Demo Ecosystem'}
          </button>
          <button
            type="button"
            disabled={clearing}
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            Clear Demo Data
          </button>
        </div>
      </div>

      {(pendingMerchants > 0 || pendingPartners > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FFD600] bg-[#FFD600]/15 p-4 text-xs">
          <p className="font-semibold text-[#172019]">
            Pending Approvals: <strong>{pendingMerchants} merchant(s)</strong> and{' '}
            <strong>{pendingPartners} delivery partner(s)</strong> awaiting verification.
          </p>
          <div className="flex gap-2">
            {pendingMerchants > 0 && (
              <Link to="/admin/merchants" className="rounded-lg bg-[#172019] px-3 py-1.5 font-bold text-white">
                Review Merchants
              </Link>
            )}
            {pendingPartners > 0 && (
              <Link to="/admin/partners" className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-bold text-white">
                Review Riders
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Total Orders</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {orders.length}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {active.length} active · {delivered.length} delivered · {cancelled.length} cancelled
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Delivered GMV</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#16A34A] tabular-nums">
            {formatCurrency(gmv)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">Real COD collected total</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">
            Platform Commission ({settings.commissionPercent}%)
          </p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {formatCurrency(commissions)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">Earned on delivered subtotal</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Active Fleet & Stores</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {shops.filter((s) => s.approvalStatus === 'approved').length} /{' '}
            {partners.filter((p) => p.approvalStatus === 'approved').length}
          </p>
          <p className="mt-1 text-xs text-neutral-500">Approved stores / approved riders</p>
        </div>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <h2 className="font-display text-base font-bold text-[#172019]">Order Volume & GMV Trend</h2>
        {dailySeries.length === 0 ? (
          <p className="mt-4 text-sm text-neutral-500">
            No orders recorded yet. Place a customer order or seed demo stores to begin.
          </p>
        ) : (
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="day" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Area type="monotone" dataKey="gmv" stroke="#16A34A" fill="#16A34A" fillOpacity={0.18} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmClear}
        title="Clear all demo records?"
        description="This removes only documents tagged with isDemo: true (seeded demo shops, categories, products, demo merchants, demo riders, and demo coupons). Live user orders and real merchant accounts remain untouched."
        confirmLabel="Clear Demo Data"
        tone="danger"
        loading={clearing}
        onConfirm={handleClear}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
};

function toMillisOrder(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export const AdminOrdersPage: React.FC<{
  orders: Order[];
  partners: DeliveryPartnerProfile[];
  settings: PlatformSettings;
}> = ({ orders, partners, settings }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState('all');
  const [exceptionFilter, setExceptionFilter] = useState<
    'all' | 'unassigned' | 'pending_acceptance' | 'missing_proof' | 'stuck'
  >('all');
  const [search, setSearch] = useState('');
  const [reassignOrder, setReassignOrder] = useState<Order | null>(null);
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [saving, setSaving] = useState(false);

  // Inspect Modal state
  const [inspectOrder, setInspectOrder] = useState<Order | null>(null);
  const [inspectSecret, setInspectSecret] = useState<OrderSecret | null>(null);
  const [inspectStageSecret, setInspectStageSecret] = useState<OrderStageSecret | null>(null);
  const [loadingSecrets, setLoadingSecrets] = useState(false);

  // Override Modal state
  const [overrideOrder, setOverrideOrder] = useState<Order | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<OrderStatus>('delivered');
  const [overrideNote, setOverrideNote] = useState('');
  const [overriding, setOverriding] = useState(false);

  const approvedPartners = partners.filter((p) => p.approvalStatus === 'approved');
  const nowMs = Date.now();

  const isStuckOrder = (o: Order) => {
    if (['delivered', 'cancelled', 'rejected'].includes(o.orderStatus)) return false;
    const updated = toMillisOrder(o.updatedAt || o.createdAt);
    return updated > 0 && nowMs - updated > 45 * 60 * 1000;
  };

  const filtered = orders.filter((o) => {
    if (statusFilter !== 'all' && o.orderStatus !== statusFilter) return false;
    if (exceptionFilter === 'unassigned') {
      if (o.deliveryMode !== 'zingo_partner' || o.orderStatus !== 'ready_for_pickup' || o.deliveryPartnerId) return false;
    } else if (exceptionFilter === 'pending_acceptance') {
      if (o.assignmentStatus !== 'pending_acceptance') return false;
    } else if (exceptionFilter === 'missing_proof') {
      if (o.orderStatus !== 'delivered' || o.deliveryProof?.downloadUrl) return false;
    } else if (exceptionFilter === 'stuck') {
      if (!isStuckOrder(o)) return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        o.orderId.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.shopName.toLowerCase().includes(q) ||
        (o.deliveryPartnerName || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openInspect = async (o: Order) => {
    setInspectOrder(o);
    setInspectSecret(null);
    setInspectStageSecret(null);
    setLoadingSecrets(true);
    try {
      const [secSnap, stgSnap] = await Promise.all([
        getDoc(doc(db, 'orderSecrets', o.orderId)).catch(() => null),
        getDoc(doc(db, 'orderStageSecrets', o.orderId)).catch(() => null),
      ]);
      if (secSnap && secSnap.exists()) setInspectSecret(secSnap.data() as OrderSecret);
      if (stgSnap && stgSnap.exists()) setInspectStageSecret(stgSnap.data() as OrderStageSecret);
    } finally {
      setLoadingSecrets(false);
    }
  };

  const handleAssignPartner = async () => {
    if (!reassignOrder || !selectedPartnerId) return;
    if (reassignOrder.deliveryMode === 'store_self_delivery') {
      showToast('error', 'Store Self Delivery order', 'Self-delivery stores dispatch their own runners directly.');
      return;
    }
    const partner = approvedPartners.find((p) => p.partnerId === selectedPartnerId);
    if (!partner) return;

    setSaving(true);
    try {
      const batch = writeBatch(db);
      const assignmentId = `asg_${reassignOrder.orderId}_${Date.now().toString(36)}`;
      const nextStatus = ['pending', 'accepted', 'preparing', 'ready_for_pickup'].includes(
        reassignOrder.orderStatus
      )
        ? 'assigned'
        : reassignOrder.orderStatus;

      batch.update(doc(db, 'orders', reassignOrder.orderId), {
        deliveryPartnerId: partner.partnerId,
        deliveryPartnerOwnerId: partner.ownerId,
        deliveryPartnerName: partner.fullName,
        orderStatus: nextStatus,
        assignmentStatus: 'pending_acceptance',
        assignedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(
        doc(db, 'deliveryAssignments', assignmentId),
        {
          assignmentId,
          orderId: reassignOrder.orderId,
          shopId: reassignOrder.shopId,
          merchantId: reassignOrder.merchantId,
          customerId: reassignOrder.customerId,
          deliveryPartnerId: partner.partnerId,
          deliveryPartnerOwnerId: partner.ownerId,
          deliveryPartnerName: partner.fullName,
          status: 'assigned',
          assignedBy: 'admin',
          earningAmount: settings.partnerBaseEarning,
          codAmountToCollect: reassignOrder.total,
          partnerLat: partner.currentLat ?? reassignOrder.shopLat ?? 18.5362,
          partnerLng: partner.currentLng ?? reassignOrder.shopLng ?? 73.7927,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      );

      batch.update(doc(db, 'deliveryPartners', partner.partnerId), {
        activeAssignmentId: assignmentId,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await createAppNotification({
        userId: partner.ownerId,
        title: `New Delivery Assigned #${reassignOrder.orderId.slice(-6).toUpperCase()}`,
        message: `Pick up from ${reassignOrder.shopName} and deliver ₹${reassignOrder.total}. Please accept or decline.`,
        type: 'delivery',
        relatedOrderId: reassignOrder.orderId,
        dedupeKey: `adm_asg_${reassignOrder.orderId}_${partner.partnerId}`,
      });
      await createAppNotification({
        userId: reassignOrder.customerId,
        title: 'Delivery Partner Assigned',
        message: `${partner.fullName} has been assigned to deliver your order from ${reassignOrder.shopName}.`,
        type: 'delivery',
        relatedOrderId: reassignOrder.orderId,
        dedupeKey: `cust_asg_${reassignOrder.orderId}_${partner.partnerId}`,
      });
      await logAdminAudit({
        action: 'REASSIGN_DELIVERY_PARTNER',
        targetCollection: 'orders',
        targetId: reassignOrder.orderId,
        details: `Assigned partner ${partner.fullName} (${partner.partnerId}) to order #${reassignOrder.orderId.slice(-6).toUpperCase()}.`,
      });
      showToast('success', 'Partner assigned', `${partner.fullName} assigned to order.`);
      setReassignOrder(null);
    } catch (err) {
      showToast('error', 'Assignment failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleOverrideStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideOrder || !user) return;
    if (!overrideNote.trim()) {
      showToast('error', 'Reason required', 'Enter an audit reason for overriding order status.');
      return;
    }
    setOverriding(true);
    try {
      await adminOverrideOrderStatusTransaction(
        overrideOrder,
        overrideStatus,
        overrideNote.trim(),
        user.uid
      );
      showToast(
        'success',
        'Order overridden',
        `#${overrideOrder.orderId.slice(-6).toUpperCase()} moved to ${overrideStatus.replace(/_/g, ' ')}.`
      );
      setOverrideOrder(null);
      setOverrideNote('');
    } catch (err) {
      showToast('error', 'Override failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setOverriding(false);
    }
  };

  const unassignedCount = orders.filter(
    (o) => o.deliveryMode === 'zingo_partner' && o.orderStatus === 'ready_for_pickup' && !o.deliveryPartnerId
  ).length;
  const pendingAccCount = orders.filter((o) => o.assignmentStatus === 'pending_acceptance').length;
  const stuckCount = orders.filter(isStuckOrder).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Order Monitoring</h1>
          <p className="text-xs text-neutral-500">
            Inspect timelines, Pickup/Delivery OTP status, photo proofs, partner assignments, and manual overrides.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Order ID, shop, customer..."
              className="rounded-xl border border-black/10 bg-white py-2 pl-8 pr-3 text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Statuses ({orders.length})</option>
            {['pending', 'accepted', 'preparing', 'ready_for_pickup', 'assigned', 'picked_up', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'].map(
              (st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              )
            )}
          </select>
        </div>
      </div>

      {/* Exception Filter Pills */}
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        {(
          [
            { id: 'all', label: `All (${orders.length})` },
            { id: 'unassigned', label: `Ready & Unassigned (${unassignedCount})` },
            { id: 'pending_acceptance', label: `Awaiting Rider Accept (${pendingAccCount})` },
            { id: 'stuck', label: `Stuck >45m (${stuckCount})` },
            { id: 'missing_proof', label: 'Delivered Without Photo' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setExceptionFilter(tab.id)}
            className={`rounded-xl border px-3 py-1.5 transition ${
              exceptionFilter === tab.id
                ? 'border-[#172019] bg-[#172019] text-white'
                : 'border-black/10 bg-white text-neutral-600 hover:bg-neutral-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No orders match filter" description="Switch filter tabs or clear search query." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-black/8 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-black/8 bg-[#F8F9F5] text-neutral-600">
              <tr>
                <th className="px-4 py-3 font-bold">Order</th>
                <th className="px-4 py-3 font-bold">Customer &amp; Store</th>
                <th className="px-4 py-3 font-bold">Total</th>
                <th className="px-4 py-3 font-bold">Status &amp; Verification</th>
                <th className="px-4 py-3 font-bold">Fulfilment / Rider</th>
                <th className="px-4 py-3 font-bold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6">
              {filtered.map((o) => {
                const terminal = ['delivered', 'cancelled', 'rejected'].includes(o.orderStatus);
                const isSelfDelivery = o.deliveryMode === 'store_self_delivery';
                return (
                  <tr key={o.orderId}>
                    <td className="px-4 py-3 font-mono font-bold text-[#172019]">
                      #{o.orderId.slice(-6).toUpperCase()}
                      <div className="font-sans text-[11px] font-normal text-neutral-400">
                        {formatDateTime(o.createdAt)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172019]">{o.customerName}</p>
                      <p className="text-neutral-500">{o.shopName}</p>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-[#172019]">
                      {formatCurrency(o.total)}
                      <div className="font-sans text-[10px] font-medium text-neutral-500">
                        {o.paymentMethod} · {o.paymentStatus}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-bold capitalize text-[#16A34A]">
                        {o.orderStatus.replace(/_/g, ' ')}
                      </span>
                      <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-neutral-500">
                        {o.pickupVerified && <span className="text-[#16A34A] font-semibold">Pickup PIN ✓</span>}
                        {o.otpVerified && <span className="text-[#16A34A] font-semibold">OTP ✓</span>}
                        {o.deliveryProof?.downloadUrl && (
                          <span className="inline-flex items-center gap-0.5 text-[#16A34A] font-semibold">
                            <Camera className="h-2.5 w-2.5" /> Photo ✓
                          </span>
                        )}
                        {o.overriddenBy && (
                          <span className="inline-flex items-center gap-0.5 text-amber-700 font-semibold">
                            <AlertTriangle className="h-2.5 w-2.5" /> Overridden
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-neutral-700">
                      {isSelfDelivery ? (
                        <div>
                          <span className="font-semibold text-[#172019]">Store Self Delivery</span>
                          {o.selfDeliveryStaffName && (
                            <p className="text-[11px] text-neutral-500">
                              Runner: {o.selfDeliveryStaffName}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div>
                          {o.deliveryPartnerName || <span className="text-neutral-400">Unassigned (ZINGO Rider)</span>}
                          {o.assignmentStatus && o.assignmentStatus !== 'unassigned' && (
                            <p className="text-[10px] capitalize text-neutral-500">
                              Assignment: {o.assignmentStatus.replace(/_/g, ' ')}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => openInspect(o)}
                          className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 font-semibold hover:bg-neutral-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </button>
                        {!isSelfDelivery && !terminal && (
                          <button
                            type="button"
                            onClick={() => {
                              setReassignOrder(o);
                              setSelectedPartnerId(o.deliveryPartnerId || approvedPartners[0]?.partnerId || '');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 font-semibold hover:bg-neutral-50"
                          >
                            <Bike className="h-3.5 w-3.5" />
                            {o.deliveryPartnerId ? 'Reassign' : 'Assign'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setOverrideOrder(o);
                            setOverrideStatus(o.orderStatus);
                            setOverrideNote('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Override
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Inspect Order Drawer / Modal */}
      {inspectOrder && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-black/8 pb-3">
              <div>
                <p className="font-mono text-xs font-bold text-neutral-500">
                  ORDER #{inspectOrder.orderId}
                </p>
                <h2 className="font-display text-lg font-extrabold text-[#172019]">
                  {inspectOrder.shopName} → {inspectOrder.customerName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-xl bg-[#F8F9F5] p-3">
                <p className="font-bold text-neutral-500">Customer Delivery OTP</p>
                {loadingSecrets ? (
                  <p className="mt-1 text-neutral-400">Loading...</p>
                ) : inspectSecret ? (
                  <p className="mt-1 font-mono font-bold text-[#172019]">
                    Code: {inspectSecret.otpCode} · {inspectSecret.used ? 'Used ✓' : 'Pending'} · Attempts: {inspectSecret.attempts ?? 0}/{inspectSecret.maxAttempts ?? 5}
                  </p>
                ) : (
                  <p className="mt-1 text-neutral-500">Not available</p>
                )}
              </div>
              <div className="rounded-xl bg-[#F8F9F5] p-3">
                <p className="font-bold text-neutral-500">Partner Pickup PIN</p>
                {loadingSecrets ? (
                  <p className="mt-1 text-neutral-400">Loading...</p>
                ) : inspectStageSecret ? (
                  <p className="mt-1 font-mono font-bold text-[#172019]">
                    PIN: {inspectStageSecret.pickupPin} · {inspectStageSecret.pickupUsed ? 'Verified ✓' : 'Pending'} · Tries: {inspectStageSecret.pickupAttempts ?? 0}/{inspectStageSecret.maxAttempts ?? 5}
                  </p>
                ) : (
                  <p className="mt-1 text-neutral-500">Legacy / Self-Delivery</p>
                )}
              </div>
              <div className="rounded-xl bg-[#F8F9F5] p-3">
                <p className="font-bold text-neutral-500">Override Status</p>
                <p className="mt-1 text-[#172019]">
                  {inspectOrder.overriddenBy ? `By ${inspectOrder.overriddenBy}: ${inspectOrder.overrideNote}` : 'Normal lifecycle'}
                </p>
              </div>
            </div>

            {inspectOrder.deliveryProof?.downloadUrl && (
              <div className="rounded-2xl border border-[#16A34A]/25 bg-[#16A34A]/5 p-4">
                <p className="text-xs font-bold text-[#16A34A]">
                  Verified Delivery Photo Proof
                </p>
                <div className="mt-2 flex flex-wrap items-start gap-4">
                  <img
                    src={inspectOrder.deliveryProof.downloadUrl}
                    alt={`Delivery proof for #${inspectOrder.orderId.slice(-6)}`}
                    className="h-36 w-36 rounded-xl border border-black/10 object-cover"
                  />
                  <div className="text-xs text-neutral-600 space-y-1">
                    <p><strong>File:</strong> {inspectOrder.deliveryProof.fileName}</p>
                    <p><strong>Uploaded by:</strong> {inspectOrder.deliveryProof.uploadedBy}</p>
                    <p><strong>Time:</strong> {formatDateTime(inspectOrder.deliveryProof.uploadedAt)}</p>
                    <p><strong>Size:</strong> {Math.round(inspectOrder.deliveryProof.sizeBytes / 1024)} KB</p>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-black/8 p-4">
              <h3 className="mb-3 font-display text-sm font-bold text-[#172019]">Order Lifecycle Timeline</h3>
              <OrderTimeline order={inspectOrder} />
            </div>
          </div>
        </div>
      )}

      {/* Manual Reassign Modal */}
      {reassignOrder && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="font-display text-lg font-bold text-[#172019]">
              Assign Delivery Partner · #{reassignOrder.orderId.slice(-6).toUpperCase()}
            </h2>
            <p className="mt-1 text-xs text-neutral-500">
              Select an approved partner to dispatch for {reassignOrder.shopName}.
            </p>
            <select
              value={selectedPartnerId}
              onChange={(e) => setSelectedPartnerId(e.target.value)}
              className="mt-4 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm"
            >
              {approvedPartners.length === 0 ? (
                <option value="">No approved partners available</option>
              ) : (
                approvedPartners.map((p) => (
                  <option key={p.partnerId} value={p.partnerId}>
                    {p.fullName} ({p.isOnline ? 'Online' : 'Offline'}) · {p.vehicleNumber}
                  </option>
                ))
              )}
            </select>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReassignOrder(null)}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || !selectedPartnerId}
                onClick={handleAssignPartner}
                className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Assigning...' : 'Confirm Assignment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audited Status Override Modal */}
      {overrideOrder && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleOverrideStatus} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#172019]">
                Manual Status Override · #{overrideOrder.orderId.slice(-6).toUpperCase()}
              </h2>
              <button
                type="button"
                onClick={() => setOverrideOrder(null)}
                className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-500">
              Admin overrides record an immutable audit entry and notify affected participants.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold">New Order Status</label>
              <select
                value={overrideStatus}
                onChange={(e) => setOverrideStatus(e.target.value as OrderStatus)}
                className="w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
              >
                {['pending', 'accepted', 'preparing', 'ready_for_pickup', 'assigned', 'picked_up', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'].map(
                  (st) => (
                    <option key={st} value={st}>
                      {st.replace(/_/g, ' ')}
                    </option>
                  )
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Audit Reason (required)</label>
              <textarea
                rows={3}
                required
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="e.g. Customer verified delivery manually on call..."
                className="w-full rounded-xl border border-black/15 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOverrideOrder(null)}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={overriding || !overrideNote.trim()}
                className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {overriding ? 'Applying...' : 'Apply Override'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const AdminAnalyticsPage: React.FC<{
  orders: Order[];
  settings: PlatformSettings;
}> = ({ orders, settings }) => {
  const statusData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of orders) {
      counts.set(o.orderStatus, (counts.get(o.orderStatus) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([status, count]) => ({
      status: status.replace(/_/g, ' '),
      count,
    }));
  }, [orders]);

  const shopBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; gmv: number; orders: number }>();
    for (const o of orders) {
      if (o.orderStatus !== 'delivered') continue;
      const cur = map.get(o.shopId) || { name: o.shopName, gmv: 0, orders: 0 };
      map.set(o.shopId, { name: o.shopName, gmv: cur.gmv + o.total, orders: cur.orders + 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.gmv - a.gmv);
  }, [orders]);

  const delivered = orders.filter((o) => o.orderStatus === 'delivered');
  const gmv = delivered.reduce((s, o) => s + o.total, 0);
  const commission = delivered.reduce(
    (s, o) => s + (o.itemSubtotal * settings.commissionPercent) / 100,
    0
  );

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Analytics & Reports</h1>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Completion Rate</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#172019]">
            {orders.length > 0 ? Math.round((delivered.length / orders.length) * 100) : 0}%
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Delivered GMV</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#16A34A]">{formatCurrency(gmv)}</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Net Commission Revenue</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#172019]">
            {formatCurrency(commission)}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <h2 className="font-display text-base font-bold text-[#172019]">Orders by Status</h2>
        {statusData.length === 0 ? (
          <p className="mt-4 text-sm text-neutral-500">No order history available yet.</p>
        ) : (
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statusData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="status" fontSize={11} />
                <YAxis fontSize={12} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#172019" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <h2 className="font-display text-base font-bold text-[#172019]">Store Performance</h2>
        {shopBreakdown.length === 0 ? (
          <p className="mt-3 text-xs text-neutral-500">No delivered store orders yet.</p>
        ) : (
          <div className="mt-3 divide-y divide-black/6 text-xs">
            {shopBreakdown.map((s) => (
              <div key={s.name} className="flex justify-between py-2.5">
                <span className="font-semibold text-[#172019]">{s.name}</span>
                <span className="font-mono font-bold text-[#16A34A]">
                  {s.orders} delivered · {formatCurrency(s.gmv)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const AdminAuditLogsPage: React.FC<{ auditLogs: AuditLog[] }> = ({ auditLogs }) => {
  const [filter, setFilter] = useState('');

  const filtered = auditLogs.filter(
    (l) =>
      !filter ||
      l.action.toLowerCase().includes(filter.toLowerCase()) ||
      l.details.toLowerCase().includes(filter.toLowerCase()) ||
      l.actorEmail.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Immutable Audit Logs</h1>
          <p className="text-xs text-neutral-500">Every administrative approval, fee update, and reassignment is logged here.</p>
        </div>
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter action, actor, or target..."
          className="rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No audit logs found" description="Administrative mutations appear here automatically." />
      ) : (
        <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
          {filtered.map((log) => (
            <div key={log.logId} className="p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold text-[#172019]">{log.action}</span>
                <span className="text-neutral-400">{formatDateTime(log.createdAt)}</span>
              </div>
              <p className="mt-1 text-neutral-700">{log.details}</p>
              <p className="mt-1 text-[11px] text-neutral-500">
                Actor: {log.actorEmail} · Target: {log.targetCollection}/{log.targetId}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
