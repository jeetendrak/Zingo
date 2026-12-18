import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  Store,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useToast } from '../contexts/ToastContext';
import { BrandMark } from '../components/common/BrandMark';
import { NotificationBellButton } from '../components/common/NotificationCenter';
import type { MerchantProfile, Order, Shop } from '../types';

interface MerchantLayoutProps {
  children: React.ReactNode;
  merchant?: MerchantProfile | null;
  activeShop: Shop | null;
  shops: Shop[];
  selectedShopId: string;
  onSelectShop: (shopId: string) => void;
  orders: Order[];
  isSubscriptionExpired?: boolean;
  trialDaysRemaining?: number | null;
}

export const MerchantLayout: React.FC<MerchantLayoutProps> = ({
  children,
  merchant,
  activeShop,
  shops,
  selectedShopId,
  onSelectShop,
  orders,
  isSubscriptionExpired = false,
  trialDaysRemaining = null,
}) => {
  const { user, isAdmin, availablePortals, logout } = useAuth();
  const { openRefillAlerts } = useNotifications();
  const { showToast } = useToast();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toggling, setToggling] = useState(false);
  const showSwitchPortal = availablePortals.length > 1 || isAdmin;

  const basePath = location.pathname.startsWith('/store') ? '/store' : '/merchant';
  const pendingCount = orders.filter((o) => o.orderStatus === 'pending').length;

  const navItems = [
    { label: 'Dashboard', to: `${basePath}`, icon: LayoutDashboard, exact: true },
    { label: 'Orders', to: `${basePath}/orders`, icon: ClipboardList, badge: pendingCount },
    { label: 'Catalogue & Stock', to: `${basePath}/products`, icon: Package },
    { label: 'Refill Alerts', to: `${basePath}/alerts`, icon: AlertTriangle, badge: openRefillAlerts.length },
    { label: 'Store & Delivery', to: `${basePath}/store`, icon: Store },
    { label: 'Subscription & Plan', to: `${basePath}/subscription`, icon: CreditCard },
    { label: 'Sales Analytics', to: `${basePath}/analytics`, icon: BarChart3 },
    { label: 'Settings', to: `${basePath}/settings`, icon: Settings },
  ];

  const handleToggleShopOpen = async () => {
    if (!activeShop) return;
    setToggling(true);
    try {
      await updateDoc(doc(db, 'shops', activeShop.shopId), {
        isOpen: !activeShop.isOpen,
        updatedAt: serverTimestamp(),
      });
      showToast(
        'success',
        !activeShop.isOpen ? 'Store is now Open' : 'Store marked Closed',
        !activeShop.isOpen ? 'Customers can place orders.' : 'New orders are paused.'
      );
    } catch (err) {
      showToast('error', 'Failed to update store', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setToggling(false);
    }
  };

  const renderNav = (onNavigate?: () => void) => (
    <nav className="space-y-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = item.exact
          ? location.pathname === item.to || location.pathname === `${item.to}/`
          : location.pathname.startsWith(item.to);
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
              active ? 'bg-[#172019] text-white' : 'text-neutral-700 hover:bg-neutral-100'
            }`}
          >
            <span className="flex items-center gap-3">
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </span>
            {item.badge ? (
              <span className="rounded-full bg-[#FFD600] px-2 py-0.5 font-mono text-[11px] font-bold text-[#172019]">
                {item.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );

  const subStatus = activeShop?.subscriptionStatus || merchant?.subscriptionStatus || 'trial';

  return (
    <div className="min-h-screen bg-[#F8F9F5] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-black/8 lg:bg-white lg:p-5">
        <div className="space-y-6">
          <div>
            <Link to={showSwitchPortal ? '/select-role' : basePath} aria-label="ZINGO Home">
              <BrandMark size="sm" />
            </Link>
            <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#16A34A]">
              Merchant Store App
            </p>
          </div>

          {shops.length > 1 && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-neutral-500">
                Active Storefront
              </label>
              <select
                value={selectedShopId}
                onChange={(e) => onSelectShop(e.target.value)}
                className="w-full rounded-xl border border-black/12 bg-[#F8F9F5] px-3 py-2 text-xs font-semibold text-[#172019]"
              >
                {shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {renderNav()}
        </div>

        <div className="space-y-3 border-t border-black/8 pt-4">
          {activeShop && (
            <button
              type="button"
              disabled={toggling || activeShop.approvalStatus !== 'approved'}
              onClick={handleToggleShopOpen}
              className={`w-full rounded-xl px-3.5 py-2.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                activeShop.isOpen
                  ? 'bg-[#16A34A]/10 text-[#16A34A] hover:bg-[#16A34A]/20'
                  : 'bg-red-50 text-red-700 hover:bg-red-100'
              }`}
            >
              {activeShop.isOpen ? '● Store Open (Click to Pause)' : '○ Store Closed (Click to Open)'}
            </button>
          )}
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span className="truncate">{user?.email}</span>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-red-600"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-black/8 bg-white px-4 py-3 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="rounded-lg p-1.5 text-[#172019] hover:bg-neutral-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold text-[#172019]">
                {activeShop?.name || 'Merchant Onboarding'}
              </p>
              {activeShop && (
                <p className="text-[11px] text-neutral-500">
                  {activeShop.area} ({activeShop.city || 'Pune'}) ·{' '}
                  {activeShop.deliveryMode === 'store_self_delivery'
                    ? 'Self Delivery'
                    : 'ZINGO Partner'}{' '}
                  · {activeShop.isOpen ? 'Accepting Orders' : 'Paused'}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {activeShop && (
              <button
                type="button"
                disabled={toggling || activeShop.approvalStatus !== 'approved'}
                onClick={handleToggleShopOpen}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold lg:hidden ${
                  activeShop.isOpen ? 'bg-[#16A34A] text-white' : 'bg-red-600 text-white'
                }`}
              >
                {activeShop.isOpen ? 'Open' : 'Closed'}
              </button>
            )}
            <NotificationBellButton />
            {showSwitchPortal && (
              <Link
                to="/select-role"
                className="rounded-xl border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
              >
                Switch Role
              </Link>
            )}
          </div>
        </header>

        {activeShop?.approvalStatus === 'approved' && isSubscriptionExpired && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-3 lg:px-8">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-red-800">
              <span>
                <strong>Subscription Expired:</strong> New order acceptance and customer storefront ordering are paused. Existing active orders and your catalogue remain accessible.
              </span>
              <Link
                to={`${basePath}/subscription`}
                className="rounded-xl bg-red-600 px-3.5 py-1.5 font-bold text-white hover:bg-red-700 whitespace-nowrap"
              >
                Renew Plan
              </Link>
            </div>
          </div>
        )}

        {activeShop?.approvalStatus === 'approved' &&
          !isSubscriptionExpired &&
          subStatus === 'trial' &&
          trialDaysRemaining !== null && (
            <div className="border-b border-[#FFD600]/60 bg-[#FFD600]/20 px-4 py-2 lg:px-8">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-[#172019]">
                <span>
                  <strong>7-Day Free Trial:</strong> {trialDaysRemaining} day(s) remaining before monthly subscription billing begins.
                </span>
                <Link to={`${basePath}/subscription`} className="font-bold text-[#16A34A] hover:underline">
                  View Plan Details
                </Link>
              </div>
            </div>
          )}

        <main className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">{children}</main>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex w-72 flex-col justify-between bg-white p-5 shadow-xl">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <BrandMark size="sm" />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="rounded-lg p-1.5 text-neutral-500"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderNav(() => setMobileOpen(false))}
            </div>
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-2 rounded-xl border border-black/10 px-3.5 py-2.5 text-xs font-semibold text-red-600"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
