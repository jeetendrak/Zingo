import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Clock,
  LogOut,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  Star,
  Store,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { canCustomerCancelOrder, regenerateDeliveryOtp } from '../../lib/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { useCart } from '../../contexts/CartContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { formatProductPack } from '../../utils/productUnits';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { LeafletMap, type MapMarker } from '../../components/common/LeafletMap';
import { OrderTimeline } from '../../components/common/OrderTimeline';
import { EmptyState, LoadingSkeleton } from '../../components/common/StateViews';
import type {
  DeliveryAssignment,
  Order,
  OrderSecret,
  Product,
  Review,
  Shop,
} from '../../types';

function toMillisSafe(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export const CustomerOrderHistoryPage: React.FC = () => {
  const { user } = useAuth();
  const { addBatchToShopGroup } = useCart();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [historyTab, setHistoryTab] = useState<'all' | 'active' | 'past'>('all');

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, 'orders'),
      where('customerId', '==', user.uid),
      limit(50)
    );
    return onSnapshot(
      q,
      (snap) => {
        const sorted = snap.docs
          .map((d) => d.data() as Order)
          .sort((a, b) => {
            const at = typeof a.createdAt === 'object' && a.createdAt && 'toMillis' in a.createdAt ? (a.createdAt as { toMillis: () => number }).toMillis() : 0;
            const bt = typeof b.createdAt === 'object' && b.createdAt && 'toMillis' in b.createdAt ? (b.createdAt as { toMillis: () => number }).toMillis() : 0;
            return bt - at;
          });
        setOrders(sorted);
        setLoading(false);
      },
      () => setLoading(false)
    );
  }, [user]);

  const handleReorder = async (order: Order) => {
    setReorderingId(order.orderId);
    try {
      const shopSnap = await getDoc(doc(db, 'shops', order.shopId));
      if (!shopSnap.exists()) {
        showToast('error', 'Store unavailable', `${order.shopName} is no longer listed.`);
        return;
      }
      const shop = shopSnap.data() as Shop;
      const availableToAdd: Array<{ product: Product; quantity: number }> = [];
      for (const item of order.items) {
        const prodSnap = await getDoc(doc(db, 'products', item.productId));
        if (prodSnap.exists()) {
          const prod = prodSnap.data() as Product;
          if (prod.isAvailable && prod.stockQuantity > 0) {
            availableToAdd.push({ product: prod, quantity: item.quantity });
          }
        }
      }
      if (availableToAdd.length > 0) {
        await addBatchToShopGroup(availableToAdd, shop);
        showToast('success', 'Items added to cart', `${availableToAdd.length} item(s) added to ${shop.name} order.`);
        navigate('/customer/cart');
      } else {
        showToast('error', 'Items out of stock', 'None of the items from that order are currently available.');
      }
    } finally {
      setReorderingId(null);
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;

  const activeOrders = orders.filter((o) => !['delivered', 'rejected', 'cancelled'].includes(o.orderStatus));
  const pastOrders = orders.filter((o) => ['delivered', 'rejected', 'cancelled'].includes(o.orderStatus));
  const visibleOrders =
    historyTab === 'active' ? activeOrders : historyTab === 'past' ? pastOrders : orders;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#172019]">Your Orders</h1>
        {orders.length > 0 && (
          <div className="flex gap-1 rounded-xl border border-black/10 bg-white p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setHistoryTab('all')}
              className={`rounded-lg px-3 py-1.5 ${historyTab === 'all' ? 'bg-[#172019] text-white' : 'text-neutral-600'}`}
            >
              All ({orders.length})
            </button>
            <button
              type="button"
              onClick={() => setHistoryTab('active')}
              className={`rounded-lg px-3 py-1.5 ${historyTab === 'active' ? 'bg-[#16A34A] text-white' : 'text-neutral-600'}`}
            >
              Active ({activeOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setHistoryTab('past')}
              className={`rounded-lg px-3 py-1.5 ${historyTab === 'past' ? 'bg-[#172019] text-white' : 'text-neutral-600'}`}
            >
              Past ({pastOrders.length})
            </button>
          </div>
        )}
      </div>

      {visibleOrders.length === 0 ? (
        <EmptyState
          title={orders.length === 0 ? 'No orders placed yet' : `No ${historyTab} orders`}
          description={
            orders.length === 0
              ? 'Your active deliveries and past receipts will appear here.'
              : 'Switch tab above to see your other orders.'
          }
          action={
            <Link to="/customer" className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-sm font-bold text-[#172019]">
              Start Shopping
            </Link>
          }
        />
      ) : (
        <div className="space-y-3.5">
          {visibleOrders.map((order) => {
            const isTerminal = ['delivered', 'rejected', 'cancelled'].includes(order.orderStatus);
            const isPaid = order.paymentStatus === 'paid' || order.paymentStatus === 'collected';
            return (
              <div key={order.orderId} className="rounded-2xl border border-black/8 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/6 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                      <span className="font-mono font-bold text-[#172019]">
                        #{order.orderId.slice(-6).toUpperCase()}
                      </span>
                      <span>·</span>
                      <span>{formatDateTime(order.createdAt)}</span>
                      <span>·</span>
                      <span
                        className={`font-bold capitalize ${
                          order.orderStatus === 'delivered'
                            ? 'text-[#16A34A]'
                            : ['rejected', 'cancelled'].includes(order.orderStatus)
                            ? 'text-red-600'
                            : 'text-amber-700'
                        }`}
                      >
                        {order.orderStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <h2 className="mt-1 font-display text-base font-bold text-[#172019]">
                      {order.shopName}
                    </h2>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-base font-bold text-[#172019] tabular-nums">
                      {formatCurrency(order.total)}
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      {order.items.length} item(s) · {order.paymentMethod}
                      {isPaid ? ' (Paid)' : ''}
                    </p>
                  </div>
                </div>

                <p className="mt-3 line-clamp-1 text-xs text-neutral-600">
                  {order.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {!isTerminal && (
                    <Link
                      to={`/customer/orders/${order.orderId}/track`}
                      className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white hover:bg-[#15803D]"
                    >
                      Track Live
                    </Link>
                  )}
                  <Link
                    to={`/customer/orders/${order.orderId}`}
                    className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
                  >
                    Order Details
                  </Link>
                  <button
                    type="button"
                    disabled={reorderingId === order.orderId}
                    onClick={() => handleReorder(order)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {reorderingId === order.orderId ? 'Adding...' : 'Reorder'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const CustomerActiveTrackingPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const { showToast } = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [assignment, setAssignment] = useState<DeliveryAssignment | null>(null);
  const [secret, setSecret] = useState<OrderSecret | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [regeneratingOtp, setRegeneratingOtp] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    const unsubOrder = onSnapshot(doc(db, 'orders', orderId), (snap) => {
      setOrder(snap.exists() ? (snap.data() as Order) : null);
      setLoading(false);
    });
    const unsubSecret = onSnapshot(doc(db, 'orderSecrets', orderId), (snap) => {
      setSecret(snap.exists() ? (snap.data() as OrderSecret) : null);
    });
    return () => {
      unsubOrder();
      unsubSecret();
    };
  }, [orderId]);

  useEffect(() => {
    if (!orderId || !order?.deliveryPartnerId) {
      setAssignment(null);
      return;
    }
    const assignmentDocId = order.activeAssignmentId || `asg_${orderId}`;
    return onSnapshot(
      doc(db, 'deliveryAssignments', assignmentDocId),
      (snap) => {
        setAssignment(snap.exists() ? (snap.data() as DeliveryAssignment) : null);
      },
      () => setAssignment(null)
    );
  }, [orderId, order?.deliveryPartnerId, order?.activeAssignmentId]);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (!order) return <EmptyState title="Order not found" description="Unable to load tracking." />;

  const otpAttempts = secret?.attempts ?? 0;
  const otpMaxAttempts = secret?.maxAttempts ?? 5;
  const otpExpMs = toMillisSafe(secret?.expiresAt);
  const otpExpired = otpExpMs > 0 && otpExpMs < Date.now();
  const otpLockedOut = otpAttempts >= otpMaxAttempts;

  const handleRegenerateOtp = async () => {
    setRegeneratingOtp(true);
    try {
      await regenerateDeliveryOtp(order);
      showToast('success', 'Fresh Delivery OTP generated', 'Share the new 4-digit OTP at doorstep handover.');
    } catch (err) {
      showToast('error', 'Failed to regenerate OTP', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setRegeneratingOtp(false);
    }
  };

  const markers: MapMarker[] = [
    {
      id: 'customer',
      lat: order.deliveryAddressSnapshot.lat,
      lng: order.deliveryAddressSnapshot.lng,
      label: 'Delivery Address',
      color: 'yellow',
    },
  ];
  if (order.shopLat && order.shopLng) {
    markers.push({ id: 'shop', lat: order.shopLat, lng: order.shopLng, label: order.shopName, color: 'green' });
  }
  if (assignment?.partnerLat && assignment?.partnerLng) {
    markers.push({
      id: 'partner',
      lat: assignment.partnerLat,
      lng: assignment.partnerLng,
      label: `${assignment.deliveryPartnerName || 'Rider'} (Live)`,
      color: 'dark',
    });
  }

  const polyline: Array<[number, number]> | undefined =
    order.shopLat && order.shopLng
      ? [
          [order.shopLat, order.shopLng],
          ...(assignment?.partnerLat && assignment?.partnerLng
            ? ([[assignment.partnerLat, assignment.partnerLng]] as Array<[number, number]>)
            : []),
          [order.deliveryAddressSnapshot.lat, order.deliveryAddressSnapshot.lng],
        ]
      : undefined;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/customer/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
          <ArrowLeft className="h-3.5 w-3.5" />
          All Orders
        </Link>
        {canCustomerCancelOrder(order) ? (
          <button
            type="button"
            onClick={() => setCancelOpen(true)}
            className="rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
          >
            Cancel Order
          </button>
        ) : (order.paymentStatus === 'paid' || order.paymentStatus === 'collected') &&
          !['delivered', 'rejected', 'cancelled'].includes(order.orderStatus) ? (
          <span className="rounded-xl bg-[#16A34A]/10 px-3 py-1.5 text-xs font-bold text-[#16A34A]">
            Payment Completed · Cancellation Locked
          </span>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <div className="rounded-2xl border border-black/8 bg-white p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-mono text-xs font-bold text-neutral-500">
                  ORDER #{order.orderId.slice(-6).toUpperCase()}
                </p>
                <h1 className="mt-1 font-display text-xl font-extrabold capitalize text-[#172019]">
                  {order.orderStatus.replace(/_/g, ' ')}
                </h1>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16A34A]">
                <Clock className="h-4 w-4" />
                {order.orderStatus === 'delivered' ? 'Completed' : 'Live Updates'}
              </span>
            </div>

            <div className="mt-5">
              <LeafletMap
                center={[
                  assignment?.partnerLat || order.deliveryAddressSnapshot.lat,
                  assignment?.partnerLng || order.deliveryAddressSnapshot.lng,
                ]}
                zoom={13}
                markers={markers}
                polyline={polyline}
                heightClass="h-64"
              />
            </div>

            {(order.deliveryPartnerName || order.selfDeliveryStaffName) && (
              <div className="mt-4 flex items-center justify-between rounded-xl bg-[#F8F9F5] px-4 py-3 text-xs">
                <div>
                  <p className="font-bold text-[#172019]">
                    {order.deliveryMode === 'store_self_delivery'
                      ? `Store Staff: ${order.selfDeliveryStaffName || 'Store Runner'}`
                      : `Rider: ${order.deliveryPartnerName}`}
                  </p>
                  <p className="text-neutral-500">
                    {order.deliveryMode === 'store_self_delivery'
                      ? `Self-delivery by store${order.selfDeliveryStaffPhone ? ` · ${order.selfDeliveryStaffPhone}` : ''}`
                      : order.assignmentStatus === 'pending_acceptance'
                      ? 'Assigned · awaiting partner confirmation'
                      : 'Assigned ZINGO delivery partner'}
                  </p>
                </div>
                <span className="font-mono font-bold text-[#16A34A]">
                  {order.paymentStatus === 'paid'
                    ? 'Paid via UPI'
                    : `COD ${formatCurrency(order.total)}`}
                </span>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="mb-4 font-display text-base font-bold text-[#172019]">Order Timeline</h2>
            <OrderTimeline order={order} />
          </div>

          {order.deliveryProof?.downloadUrl && (
            <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-2">
              <h2 className="font-display text-base font-bold text-[#172019]">Delivery Photo Proof</h2>
              <p className="text-xs text-neutral-500">
                Captured at doorstep handover{order.deliveryProof.uploadedAt ? ` · ${formatDateTime(order.deliveryProof.uploadedAt)}` : ''}.
              </p>
              <img
                src={order.deliveryProof.downloadUrl}
                alt={`Delivery proof for order #${order.orderId.slice(-6).toUpperCase()}`}
                className="max-h-64 w-full rounded-xl border border-black/10 object-cover"
              />
            </div>
          )}
        </div>

        <div className="space-y-5 lg:col-span-5">
          {secret && !secret.used && !['delivered', 'rejected', 'cancelled'].includes(order.orderStatus) && (
            <div className="rounded-2xl border-2 border-[#FFD600] bg-[#FFD600]/20 p-5 text-center space-y-2">
              <p className="text-xs font-bold text-[#172019]">Share Delivery OTP at Doorstep</p>
              <p className="font-mono text-4xl font-extrabold tracking-[0.25em] text-[#172019]">
                {secret.otpCode}
              </p>
              <p className="text-xs text-neutral-700">
                Only you can see this code. Do not share before receiving your items.
              </p>
              <p className="font-mono text-[11px] text-neutral-600">
                Attempts used: {otpAttempts}/{otpMaxAttempts}
                {otpExpired ? ' · Expired' : ''}
              </p>
              {(otpExpired || otpLockedOut || otpAttempts > 0) && (
                <button
                  type="button"
                  disabled={regeneratingOtp}
                  onClick={handleRegenerateOtp}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-[#172019] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {regeneratingOtp ? 'Generating...' : 'Regenerate Delivery OTP'}
                </button>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-black/8 bg-white p-5">
            <h2 className="font-display text-base font-bold text-[#172019]">Items & Bill</h2>
            <div className="mt-3 space-y-2 border-b border-black/8 pb-3 text-xs">
              {order.items.map((item) => (
                <div key={item.productId} className="flex justify-between">
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <span className="font-mono font-semibold">{formatCurrency(item.lineTotal)}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex justify-between text-sm font-bold text-[#172019]">
              <span>Total ({order.paymentMethod})</span>
              <span className="font-mono">{formatCurrency(order.total)}</span>
            </div>
            <Link
              to={`/customer/orders/${order.orderId}`}
              className="mt-4 block w-full rounded-xl border border-black/12 py-2.5 text-center text-xs font-semibold text-[#172019] hover:bg-neutral-50"
            >
              View Full Receipt & Review
            </Link>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={cancelOpen}
        title="Cancel this order?"
        description="You can cancel before the store starts packing. This action cannot be undone."
        confirmLabel="Cancel Order"
        tone="danger"
        onConfirm={async () => {
          try {
            await updateDoc(doc(db, 'orders', order.orderId), {
              orderStatus: 'cancelled',
              cancelledAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            setCancelOpen(false);
            showToast('info', 'Order cancelled');
          } catch (err) {
            showToast('error', 'Cancellation failed', err instanceof Error ? err.message : 'Unable to cancel order.');
          }
        }}
        onCancel={() => setCancelOpen(false)}
      />
    </div>
  );
};

export const CustomerOrderDetailsPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    return onSnapshot(doc(db, 'orders', orderId), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Order;
        setOrder(data);
        if (data.rating) setRating(data.rating);
        if (data.reviewComment) setComment(data.reviewComment);
      }
      setLoading(false);
    });
  }, [orderId]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !user) return;
    setSubmittingReview(true);
    try {
      const reviewId = `rev_${order.orderId}`;
      await setDoc(doc(db, 'reviews', reviewId), {
        reviewId,
        orderId: order.orderId,
        customerId: user.uid,
        customerName: profile?.displayName || user.displayName || 'Customer',
        shopId: order.shopId,
        rating,
        comment: comment.trim(),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'orders', order.orderId), {
        rating,
        reviewComment: comment.trim(),
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Thank you!', 'Your rating and review have been saved.');
    } catch (err) {
      showToast('error', 'Review failed', err instanceof Error ? err.message : 'Unable to save review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (!order) return <EmptyState title="Order not found" description="Unable to locate this receipt." />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to="/customer/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Orders
      </Link>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-4">
          <div>
            <p className="font-mono text-xs text-neutral-500">Order #{order.orderId.slice(-6).toUpperCase()}</p>
            <h1 className="mt-1 font-display text-xl font-bold text-[#172019]">{order.shopName}</h1>
            <p className="text-xs text-neutral-500">{formatDateTime(order.createdAt)}</p>
          </div>
          <span className="font-mono text-sm font-bold capitalize text-[#16A34A]">
            {order.orderStatus.replace(/_/g, ' ')}
          </span>
        </div>

        <div className="mt-4 divide-y divide-black/6">
          {order.items.map((item) => (
            <div key={item.productId} className="flex items-center justify-between py-3 text-sm">
              <div>
                <p className="font-semibold text-[#172019]">{item.name}</p>
                <p className="text-xs text-neutral-500">
                  {formatProductPack(item)} × {item.quantity} ({formatCurrency(item.unitPrice)} each)
                </p>
              </div>
              <span className="font-mono font-bold text-[#172019] tabular-nums">
                {formatCurrency(item.lineTotal)}
              </span>
            </div>
          ))}
        </div>

        <dl className="mt-4 space-y-1.5 border-t border-black/8 pt-4 text-sm">
          <div className="flex justify-between text-neutral-600">
            <dt>Subtotal</dt>
            <dd className="font-mono">{formatCurrency(order.itemSubtotal)}</dd>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-[#16A34A]">
              <dt>Discount</dt>
              <dd className="font-mono">-{formatCurrency(order.discount)}</dd>
            </div>
          )}
          <div className="flex justify-between text-neutral-600">
            <dt>Delivery & Handling</dt>
            <dd className="font-mono">{formatCurrency(order.deliveryFee + order.platformFee)}</dd>
          </div>
          <div className="flex justify-between pt-2 text-base font-bold text-[#172019]">
            <dt>Total ({order.paymentMethod} · {order.paymentStatus})</dt>
            <dd className="font-mono">{formatCurrency(order.total)}</dd>
          </div>
        </dl>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-6">
        <h2 className="mb-4 font-display text-base font-bold text-[#172019]">Order Timeline</h2>
        <OrderTimeline order={order} />
      </div>

      {order.deliveryProof?.downloadUrl && (
        <div className="rounded-2xl border border-black/8 bg-white p-6 space-y-2">
          <h2 className="font-display text-base font-bold text-[#172019]">Delivery Photo Proof</h2>
          <img
            src={order.deliveryProof.downloadUrl}
            alt={`Delivery proof for order #${order.orderId.slice(-6).toUpperCase()}`}
            className="max-h-64 w-full rounded-xl border border-black/10 object-cover"
          />
        </div>
      )}

      {order.orderStatus === 'delivered' && (
        <form onSubmit={handleSubmitReview} className="rounded-2xl border border-black/8 bg-white p-6">
          <h2 className="font-display text-base font-bold text-[#172019]">
            {order.rating ? 'Your Order Rating' : 'Rate Your Delivery Experience'}
          </h2>
          <div className="mt-3 flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setRating(star)}
                className="rounded-lg p-1.5 hover:bg-neutral-100"
              >
                <Star
                  className={`h-6 w-6 ${
                    star <= rating ? 'fill-[#FFD600] text-[#FFD600]' : 'text-neutral-300'
                  }`}
                />
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share feedback on freshness and delivery speed..."
            className="mt-3 w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={submittingReview}
            className="mt-3 rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
          >
            {submittingReview ? 'Saving...' : 'Submit Review'}
          </button>
        </form>
      )}
    </div>
  );
};

export const CustomerReviewsPage: React.FC = () => {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    getDocs(
      query(collection(db, 'reviews'), where('customerId', '==', user.uid), limit(30))
    )
      .then((snap) =>
        setReviews(
          snap.docs
            .map((d) => d.data() as Review)
            .sort((a, b) => {
              const at = typeof a.createdAt === 'object' && a.createdAt && 'toMillis' in a.createdAt ? (a.createdAt as { toMillis: () => number }).toMillis() : 0;
              const bt = typeof b.createdAt === 'object' && b.createdAt && 'toMillis' in b.createdAt ? (b.createdAt as { toMillis: () => number }).toMillis() : 0;
              return bt - at;
            })
        )
      )
      .finally(() => setLoading(false));
  }, [user]);

  if (loading) return <LoadingSkeleton rows={3} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Your Ratings & Reviews</h1>
      {reviews.length === 0 ? (
        <EmptyState
          title="No reviews submitted yet"
          description="Rate any delivered order from your Order History to see your reviews here."
        />
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <div key={r.reviewId} className="rounded-2xl border border-black/8 bg-white p-5">
              <div className="flex items-center justify-between text-xs text-neutral-500">
                <span className="font-mono font-bold text-[#172019]">
                  Order #{r.orderId.slice(-6).toUpperCase()}
                </span>
                <span>{formatDateTime(r.createdAt)}</span>
              </div>
              <div className="mt-2 flex items-center gap-1 text-sm font-bold text-[#172019]">
                <Star className="h-4 w-4 fill-[#FFD600] text-[#FFD600]" />
                <span>{r.rating} / 5</span>
              </div>
              {r.comment && <p className="mt-2 text-sm text-neutral-700">{r.comment}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const CustomerNotificationsPage: React.FC = () => {
  const { notifications, unreadCount, loading, markAsRead, markAllAsRead } = useNotifications();

  if (loading) return <LoadingSkeleton rows={3} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#172019]">Notifications</h1>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllAsRead}
            className="rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
          >
            Mark all as read ({unreadCount})
          </button>
        )}
      </div>
      {notifications.length === 0 ? (
        <EmptyState
          title="All caught up"
          description="Order status updates, rider assignments, and delivery alerts appear here in real time."
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <div
              key={n.notificationId}
              className={`flex items-start justify-between gap-4 rounded-2xl border p-4 ${
                n.isRead
                  ? 'border-black/8 bg-white'
                  : n.type === 'low_stock'
                  ? 'border-red-200 bg-red-50/40'
                  : 'border-[#16A34A]/40 bg-[#16A34A]/5'
              }`}
            >
              <div className="flex items-start gap-3">
                <Bell
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    n.type === 'low_stock' ? 'text-red-600' : 'text-[#16A34A]'
                  }`}
                />
                <div>
                  <h2 className="text-sm font-bold text-[#172019]">{n.title}</h2>
                  <p className="mt-0.5 whitespace-pre-line text-xs text-neutral-600">{n.message}</p>
                  <p className="mt-1 text-[11px] text-neutral-400">{formatDateTime(n.createdAt)}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {n.relatedOrderId && (
                  <Link
                    to={`/customer/orders/${n.relatedOrderId}/track`}
                    className="rounded-lg bg-[#172019] px-3 py-1.5 text-[11px] font-semibold text-white"
                  >
                    View
                  </Link>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markAsRead(n.notificationId)}
                    className="rounded-lg border border-black/10 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-neutral-50"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const CustomerProfilePage: React.FC = () => {
  const { user, profile, merchantProfile, isAdmin, logout } = useAuth();
  const canAccessMerchantPortal =
    Boolean(merchantProfile) || profile?.role === 'merchant' || isAdmin;
  const { showToast } = useToast();
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setPhone(profile.phone || '');
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: displayName.trim(),
        phone: phone.trim(),
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Profile updated');
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Account & Settings</h1>

      <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-black/8 bg-white p-6">
        <div className="flex items-center justify-between border-b border-black/8 pb-4">
          <div>
            <p className="font-display text-base font-bold text-[#172019]">
              {profile?.displayName || user?.displayName}
            </p>
            <p className="text-xs text-neutral-500">
              {user?.email} · Role: <strong className="capitalize">{profile?.role || 'customer'}</strong>
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A]">
            <ShieldCheck className="h-4 w-4" />
            Verified
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Contact Phone</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98..."
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 px-4 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </form>

      <div className="grid gap-3 sm:grid-cols-3">
        <Link
          to="/customer/addresses"
          className="flex items-center gap-3 rounded-2xl border border-black/8 bg-white p-4 hover:border-[#16A34A]"
        >
          <MapPin className="h-5 w-5 text-[#16A34A]" />
          <div className="text-xs">
            <p className="font-bold text-[#172019]">Saved Addresses</p>
            <p className="text-neutral-500">Edit delivery pins</p>
          </div>
        </Link>
        <Link
          to="/customer/reviews"
          className="flex items-center gap-3 rounded-2xl border border-black/8 bg-white p-4 hover:border-[#16A34A]"
        >
          <Star className="h-5 w-5 text-[#FFD600]" />
          <div className="text-xs">
            <p className="font-bold text-[#172019]">My Reviews</p>
            <p className="text-neutral-500">Past order ratings</p>
          </div>
        </Link>
        {canAccessMerchantPortal && (
          <Link
            to="/store"
            className="flex items-center gap-3 rounded-2xl border border-black/8 bg-white p-4 hover:border-[#16A34A]"
          >
            <Store className="h-5 w-5 text-[#172019]" />
            <div className="text-xs">
              <p className="font-bold text-[#172019]">Merchant Portal</p>
              <p className="text-neutral-500">Run a ZINGO store</p>
            </div>
          </Link>
        )}
      </div>

      {isAdmin && (
        <div className="rounded-2xl border border-[#FFD600] bg-[#FFD600]/15 p-4 flex items-center justify-between">
          <div className="text-xs">
            <p className="font-bold text-[#172019]">Super Admin Access Active</p>
            <p className="text-neutral-700">Open the ZINGO Control Room to manage stores, riders, and settings.</p>
          </div>
          <Link
            to="/admin"
            className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-bold text-white"
          >
            Open Admin
          </Link>
        </div>
      )}
    </div>
  );
};
