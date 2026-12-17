import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  Copy,
  Mail,
  PackagePlus,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react';
import { buildRefillMailtoUrl, LOW_STOCK_THRESHOLD } from '../../lib/alerts';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ProductImage } from './ProductImage';
import { EmptyState } from './StateViews';
import type { RefillAlert } from '../../types';

export const NotificationBellButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { unreadCount, openRefillAlerts, setDrawerOpen } = useNotifications();
  const hasOpenRefills = openRefillAlerts.length > 0;

  return (
    <button
      type="button"
      onClick={() => setDrawerOpen(true)}
      aria-label={`Open notifications (${unreadCount} unread${hasOpenRefills ? `, ${openRefillAlerts.length} refill alerts` : ''})`}
      className={`relative flex h-10 w-10 items-center justify-center rounded-xl border border-black/8 bg-white text-[#172019] hover:bg-neutral-50 ${className}`}
    >
      <Bell className="h-4 w-4" />
      {unreadCount > 0 ? (
        <span
          className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold ${
            hasOpenRefills
              ? 'bg-red-600 text-white'
              : 'bg-[#FFD600] text-[#172019]'
          }`}
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      ) : hasOpenRefills ? (
        <span
          title={`${openRefillAlerts.length} open low-stock refill alert(s)`}
          className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-white bg-red-600"
        />
      ) : null}
    </button>
  );
};

export const NotificationDrawer: React.FC = () => {
  const { user, isAdmin, profile } = useAuth();
  const {
    notifications,
    unreadCount,
    openRefillAlerts,
    drawerOpen,
    setDrawerOpen,
    markAsRead,
    markAllAsRead,
    markRefillEmailSent,
    restockFromAlert,
  } = useNotifications();
  const { showToast } = useToast();
  const location = useLocation();
  const [tab, setTab] = useState<'notifications' | 'refill'>('notifications');
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!drawerOpen) return null;

  const showRefillTab =
    isAdmin || profile?.role === 'merchant' || openRefillAlerts.length > 0;
  const alertsRoute = location.pathname.startsWith('/admin') ? '/admin/alerts' : '/merchant/alerts';

  const handleCopyEmail = async (alert: RefillAlert) => {
    try {
      await navigator.clipboard.writeText(
        `To: ${alert.recipientEmail}\nSubject: ${alert.emailSubject}\n\n${alert.emailBody}`
      );
      showToast('success', 'Refill email copied', `Complete product details copied for ${alert.productName}.`);
    } catch {
      showToast('info', 'Copy unavailable', 'Use the Send Email button to open your mail app.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ZINGO Notifications and Refill Alerts"
      className="fixed inset-0 z-50 flex justify-end"
    >
      <div className="fixed inset-0 bg-black/40 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />

      <div className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-black/8 px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#172019]">
              Notifications & Alerts
            </h2>
            <p className="text-[11px] text-neutral-500">
              Live updates across orders, deliveries &amp; stock (&lt; {LOW_STOCK_THRESHOLD})
            </p>
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="inline-flex items-center gap-1 rounded-lg border border-black/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#172019] hover:bg-neutral-50"
              >
                <CheckCheck className="h-3.5 w-3.5 text-[#16A34A]" />
                Read all
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close notifications"
              className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {showRefillTab && (
          <div className="grid grid-cols-2 gap-2 border-b border-black/8 bg-[#F8F9F5] p-2.5">
            <button
              type="button"
              onClick={() => setTab('notifications')}
              className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                tab === 'notifications'
                  ? 'bg-[#172019] text-white'
                  : 'text-neutral-600 hover:bg-white'
              }`}
            >
              Notifications ({unreadCount})
            </button>
            <button
              type="button"
              onClick={() => setTab('refill')}
              className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                tab === 'refill'
                  ? 'bg-red-600 text-white'
                  : 'text-neutral-700 hover:bg-white'
              }`}
            >
              Refill Alerts &lt;10 ({openRefillAlerts.length})
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!user ? (
            <EmptyState
              title="Sign in for live alerts"
              description="Order tracking updates, delivery notifications, and store refill alerts appear here."
            />
          ) : tab === 'refill' && showRefillTab ? (
            openRefillAlerts.length === 0 ? (
              <EmptyState
                title="Inventory healthy"
                description={`No SKUs are currently below the ${LOW_STOCK_THRESHOLD}-unit refill threshold.`}
              />
            ) : (
              openRefillAlerts.map((alert) => (
                <div
                  key={alert.alertId}
                  className="rounded-2xl border border-red-200 bg-red-50/40 p-3.5 text-xs space-y-2.5"
                >
                  <div className="flex items-start gap-3">
                    <ProductImage
                      src={alert.imageUrl}
                      alt={alert.productName}
                      className="h-12 w-12 shrink-0 rounded-xl border border-black/8"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-red-700">
                          {alert.currentStock} LEFT (THRESHOLD &lt; {alert.threshold})
                        </span>
                        <span className="text-[10px] font-semibold uppercase text-neutral-500">
                          {alert.emailStatus.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="truncate font-display text-sm font-bold text-[#172019]">
                        {alert.productName}
                      </p>
                      <p className="text-[11px] text-neutral-600">
                        {alert.unit} · {alert.categoryName} · {formatCurrency(alert.sellingPrice)} (MRP {formatCurrency(alert.mrp)})
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        {alert.shopName} ({alert.shopArea || 'Pune'}) · Email: {alert.recipientEmail}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={buildRefillMailtoUrl(alert)}
                      onClick={() => markRefillEmailSent(alert.alertId)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#172019] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-black"
                    >
                      <Mail className="h-3 w-3" />
                      Send Refill Email
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyEmail(alert)}
                      className="inline-flex items-center gap-1 rounded-lg border border-black/12 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#172019]"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                    <button
                      type="button"
                      disabled={busyId === alert.alertId}
                      onClick={async () => {
                        setBusyId(alert.alertId);
                        try {
                          await restockFromAlert(alert, 25);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                    >
                      <PackagePlus className="h-3 w-3" />
                      Restock +25
                    </button>
                  </div>
                </div>
              ))
            )
          ) : notifications.length === 0 ? (
            <EmptyState
              title="All caught up"
              description="Live order updates, rider dispatches, and low-stock refill notifications appear here."
            />
          ) : (
            notifications.map((n) => {
              const Icon =
                n.type === 'low_stock'
                  ? AlertTriangle
                  : n.type === 'delivery'
                  ? Truck
                  : n.type === 'order'
                  ? ShoppingBag
                  : Bell;
              return (
                <div
                  key={n.notificationId}
                  className={`rounded-2xl border p-3.5 transition-colors ${
                    n.isRead
                      ? 'border-black/8 bg-white'
                      : n.type === 'low_stock'
                      ? 'border-red-200 bg-red-50/50'
                      : 'border-[#16A34A]/40 bg-[#16A34A]/5'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        n.type === 'low_stock' ? 'text-red-600' : 'text-[#16A34A]'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#172019]">{n.title}</p>
                      <p className="mt-1 whitespace-pre-line text-xs text-neutral-600">{n.message}</p>
                      <p className="mt-1.5 text-[10px] text-neutral-400">
                        {formatDateTime(n.createdAt)}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {n.relatedOrderId && (
                          <Link
                            to={
                              location.pathname.startsWith('/merchant')
                                ? `/merchant/orders/${n.relatedOrderId}`
                                : location.pathname.startsWith('/admin')
                                ? '/admin/orders'
                                : `/customer/orders/${n.relatedOrderId}/track`
                            }
                            onClick={() => setDrawerOpen(false)}
                            className="rounded-lg bg-[#172019] px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            View Order
                          </Link>
                        )}
                        {n.alertId && showRefillTab && (
                          <button
                            type="button"
                            onClick={() => setTab('refill')}
                            className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Inspect Refill Email
                          </button>
                        )}
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => markAsRead(n.notificationId)}
                            className="rounded-lg border border-black/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#172019]"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-black/8 bg-[#F8F9F5] px-5 py-3 text-xs">
          <Link
            to={showRefillTab ? alertsRoute : '/customer/notifications'}
            onClick={() => setDrawerOpen(false)}
            className="font-bold text-[#16A34A] hover:underline"
          >
            Open Full Alerts Center
          </Link>
          <span className="text-[11px] text-neutral-500">Pune Express Operations</span>
        </div>
      </div>
    </div>
  );
};

export const AlertsCenterPage: React.FC<{ portal: 'admin' | 'merchant' }> = ({ portal }) => {
  const {
    refillAlerts,
    openRefillAlerts,
    notifications,
    markRefillEmailSent,
    resolveAlert,
    restockFromAlert,
    markAllAsRead,
  } = useNotifications();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [busyId, setBusyId] = useState<string | null>(null);

  const visibleAlerts = refillAlerts.filter((a) => {
    if (filter === 'open') return !a.isResolved;
    if (filter === 'resolved') return a.isResolved;
    return true;
  });

  const handleCopy = async (alert: RefillAlert) => {
    try {
      await navigator.clipboard.writeText(
        `To: ${alert.recipientEmail}\nSubject: ${alert.emailSubject}\n\n${alert.emailBody}`
      );
      showToast('success', 'Email copied', `Copied refill email payload for ${alert.productName}.`);
    } catch {
      showToast('info', 'Copy unavailable', 'Use Send Refill Email to open in your email client.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#172019]">
            Low-Stock Refill Alerts (&lt; {LOW_STOCK_THRESHOLD} Qty)
          </h1>
          <p className="text-xs text-neutral-500">
            {portal === 'admin' ? 'Platform-wide' : 'Store-level'} inventory threshold notifications &amp; refill email payloads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['open', 'resolved', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold capitalize ${
                filter === tab
                  ? 'bg-[#172019] text-white'
                  : 'border border-black/10 bg-white text-neutral-700'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-red-200 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Open Refill Alerts (&lt; 10)</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-red-600 tabular-nums">
            {openRefillAlerts.length}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Emails Dispatched / Ready</p>
          <p className="mt-2 font-mono text-3xl font-extrabold text-[#172019] tabular-nums">
            {refillAlerts.length}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Unread Notifications</p>
          <div className="mt-2 flex items-center justify-between">
            <span className="font-mono text-3xl font-extrabold text-[#16A34A] tabular-nums">
              {notifications.filter((n) => !n.isRead).length}
            </span>
            {notifications.some((n) => !n.isRead) && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="rounded-lg border border-black/10 px-2.5 py-1 text-xs font-semibold hover:bg-neutral-50"
              >
                Mark all read
              </button>
            )}
          </div>
        </div>
      </div>

      {visibleAlerts.length === 0 ? (
        <EmptyState
          title="No refill alerts in this view"
          description={`Alerts trigger automatically whenever any SKU drops below ${LOW_STOCK_THRESHOLD} units on hand.`}
        />
      ) : (
        <div className="space-y-4">
          {visibleAlerts.map((alert) => (
            <div
              key={alert.alertId}
              className={`rounded-2xl border bg-white p-5 space-y-4 ${
                alert.isResolved ? 'border-black/8 opacity-80' : 'border-red-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <ProductImage
                    src={alert.imageUrl}
                    alt={alert.productName}
                    className="h-16 w-16 shrink-0 rounded-xl border border-black/8"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`rounded-lg px-2 py-0.5 font-mono font-bold ${
                          alert.isResolved
                            ? 'bg-[#16A34A]/10 text-[#16A34A]'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {alert.isResolved ? 'RESTOCKED' : `${alert.currentStock} LEFT (< ${alert.threshold})`}
                      </span>
                      <span className="text-neutral-500">·</span>
                      <span className="font-mono text-neutral-500">{alert.productId}</span>
                      <span className="text-neutral-500">·</span>
                      <span className="text-neutral-500">{formatDateTime(alert.createdAt)}</span>
                    </div>
                    <h2 className="mt-1 font-display text-lg font-bold text-[#172019]">
                      {alert.productName}
                    </h2>
                    <p className="text-xs text-neutral-600">
                      {alert.unit} · {alert.categoryName} · Selling {formatCurrency(alert.sellingPrice)} (MRP {formatCurrency(alert.mrp)}) · Store:{' '}
                      <strong>{alert.shopName}</strong> ({alert.shopArea || 'Pune'})
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={buildRefillMailtoUrl(alert)}
                    onClick={() => markRefillEmailSent(alert.alertId)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#172019] px-3.5 py-2 text-xs font-bold text-white hover:bg-black"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Send Refill Email
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopy(alert)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 px-3 py-2 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Email
                  </button>
                  {!alert.isResolved && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === alert.alertId}
                        onClick={async () => {
                          setBusyId(alert.alertId);
                          try {
                            await restockFromAlert(alert, 25);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        Restock +25
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveAlert(alert.alertId)}
                        className="rounded-xl border border-black/12 px-3 py-2 text-xs font-semibold text-neutral-600 hover:bg-neutral-50"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-black/8 bg-[#F8F9F5] p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-2">
                  <span className="font-semibold text-[#172019]">
                    To: <span className="font-mono">{alert.recipientEmail}</span> · Subject: {alert.emailSubject}
                  </span>
                  <span className="font-mono text-[11px] font-bold uppercase text-[#16A34A]">
                    Email status: {alert.emailStatus.replace(/_/g, ' ')}
                  </span>
                </div>
                <pre className="mt-2 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-neutral-700">
                  {alert.emailBody}
                </pre>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
