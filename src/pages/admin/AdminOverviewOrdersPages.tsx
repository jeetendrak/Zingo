import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bike,
  Database,
  RefreshCw,
  Trash2,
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
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { createAppNotification } from '../../lib/alerts';
import { logAdminAudit } from '../../lib/firestore';
import { clearDemoEcosystem, seedDemoEcosystem } from '../../services/seedService';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import type {
  AuditLog,
  DeliveryPartnerProfile,
  MerchantProfile,
  Order,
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

export const AdminOrdersPage: React.FC<{
  orders: Order[];
  partners: DeliveryPartnerProfile[];
  settings: PlatformSettings;
}> = ({ orders, partners, settings }) => {
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState('all');
  const [reassignOrder, setReassignOrder] = useState<Order | null>(null);
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [saving, setSaving] = useState(false);

  const approvedPartners = partners.filter((p) => p.approvalStatus === 'approved');
  const filtered = orders.filter((o) => statusFilter === 'all' || o.orderStatus === statusFilter);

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
      const assignmentId = `asg_${reassignOrder.orderId}`;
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
          earningAmount: settings.partnerBaseEarning,
          codAmountToCollect: reassignOrder.total,
          partnerLat: partner.currentLat ?? reassignOrder.shopLat ?? 18.5362,
          partnerLng: partner.currentLng ?? reassignOrder.shopLng ?? 73.7927,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      batch.update(doc(db, 'deliveryPartners', partner.partnerId), {
        activeAssignmentId: assignmentId,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await createAppNotification({
        userId: partner.ownerId,
        title: `New Delivery Assigned #${reassignOrder.orderId.slice(-6).toUpperCase()}`,
        message: `Pick up from ${reassignOrder.shopName} and deliver COD ₹${reassignOrder.total} to ${reassignOrder.customerName}.`,
        type: 'delivery',
        relatedOrderId: reassignOrder.orderId,
      });
      await createAppNotification({
        userId: reassignOrder.customerId,
        title: 'Delivery Partner Assigned',
        message: `${partner.fullName} has been assigned to deliver your order from ${reassignOrder.shopName}.`,
        type: 'delivery',
        relatedOrderId: reassignOrder.orderId,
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#172019]">Live Order Monitor</h1>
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

      {filtered.length === 0 ? (
        <EmptyState title="No orders match filter" description="Switch status filter to inspect other orders." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-black/8 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-black/8 bg-[#F8F9F5] text-neutral-600">
              <tr>
                <th className="px-4 py-3 font-bold">Order</th>
                <th className="px-4 py-3 font-bold">Customer & Store</th>
                <th className="px-4 py-3 font-bold">Total (COD)</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold">Fulfilment / Rider</th>
                <th className="px-4 py-3 font-bold">Action</th>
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
                    </td>
                    <td className="px-4 py-3 font-bold capitalize text-[#16A34A]">
                      {o.orderStatus.replace(/_/g, ' ')}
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
                        o.deliveryPartnerName || <span className="text-neutral-400">Unassigned (ZINGO Rider)</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isSelfDelivery ? (
                        <span className="inline-block rounded-lg bg-[#F8F9F5] px-2.5 py-1 text-[11px] font-semibold text-neutral-600">
                          Store Managed
                        </span>
                      ) : (
                        !terminal && (
                          <button
                            type="button"
                            onClick={() => {
                              setReassignOrder(o);
                              setSelectedPartnerId(o.deliveryPartnerId || approvedPartners[0]?.partnerId || '');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 font-semibold hover:bg-neutral-50"
                          >
                            <Bike className="h-3.5 w-3.5" />
                            {o.deliveryPartnerId ? 'Reassign' : 'Assign Rider'}
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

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
