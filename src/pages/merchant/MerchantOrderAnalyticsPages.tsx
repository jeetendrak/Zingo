import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bike,
  CheckCircle2,
  ClipboardCheck,
  Package,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { updateMerchantOrderStatus } from '../../lib/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { EmptyState } from '../../components/common/StateViews';
import type { MerchantProfile, Order, Product } from '../../types';

export const MerchantOrdersPage: React.FC<{ orders: Order[] }> = ({ orders }) => {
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
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <span className="font-mono font-bold text-[#172019]">
                    #{order.orderId.slice(-6).toUpperCase()}
                  </span>
                  <span>·</span>
                  <span>{formatDateTime(order.createdAt)}</span>
                  <span>·</span>
                  <span className="font-bold capitalize text-[#16A34A]">
                    {order.orderStatus.replace(/_/g, ' ')}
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
                  to={`/merchant/orders/${order.orderId}`}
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

export const MerchantOrderDetailsPage: React.FC<{ orders: Order[] }> = ({ orders }) => {
  const { orderId } = useParams<{ orderId: string }>();
  const { showToast } = useToast();
  const [packedItems, setPackedItems] = useState<Record<string, boolean>>({});
  const [rejectReason, setRejectReason] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [busy, setBusy] = useState(false);

  const order = orders.find((o) => o.orderId === orderId);

  if (!order) {
    return <EmptyState title="Order not found" description="Unable to find this store order." />;
  }

  const allPacked = order.items.every((item) => packedItems[item.productId]);

  const handleStatus = async (
    next: 'accepted' | 'rejected' | 'preparing' | 'ready_for_pickup',
    reason?: string
  ) => {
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

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/merchant/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Orders
      </Link>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/8 pb-4">
          <div>
            <p className="font-mono text-xs text-neutral-500">
              ORDER #{order.orderId.slice(-6).toUpperCase()}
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
                        {item.unit} × <strong className="text-[#172019]">{item.quantity}</strong>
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
                disabled={busy}
                onClick={() => handleStatus('accepted')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Accept Order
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
              {allPacked ? 'Mark Ready for Rider Pickup' : 'Mark Ready for Pickup (Check items)'}
            </button>
          )}
        </div>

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

      {/* Dispatch Handover Card */}
      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <div className="flex items-center gap-2 font-display text-base font-bold text-[#172019]">
          <Bike className="h-5 w-5 text-[#16A34A]" />
          <h2>Dispatch & Rider Handover</h2>
        </div>
        {order.deliveryPartnerName ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#F8F9F5] p-4 text-sm">
            <div>
              <p className="font-bold text-[#172019]">Assigned Partner: {order.deliveryPartnerName}</p>
              <p className="text-xs text-neutral-500">
                Hand over sealed bags and confirm pickup. Rider collects COD {formatCurrency(order.total)} at customer door with 4-digit OTP.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#16A34A]">
              <ShieldCheck className="h-4 w-4" />
              Verified Dispatch
            </span>
          </div>
        ) : (
          <p className="mt-2 text-xs text-neutral-600">
            {order.orderStatus === 'ready_for_pickup'
              ? 'Order is live in the Delivery Partner queue. Waiting for an online rider to claim pickup.'
              : 'Mark order Ready for Pickup when packing is complete to broadcast it to nearby ZINGO riders.'}
          </p>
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
