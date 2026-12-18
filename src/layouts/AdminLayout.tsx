import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Bike,
  Boxes,
  ClipboardList,
  CreditCard,
  Database,
  FileText,
  FolderPlus,
  FolderTree,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Package,
  Percent,
  Settings,
  ShieldCheck,
  Sliders,
  Store,
  Ticket,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { BrandMark } from '../components/common/BrandMark';
import { NotificationBellButton } from '../components/common/NotificationCenter';
import type { AdminPermission } from '../types';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
  permission?: AdminPermission;
  superAdminOnly?: boolean;
}

const NAV_GROUPS: Array<{ heading: string; items: NavItem[] }> = [
  {
    heading: 'Operations',
    items: [
      { label: 'Overview', to: '/admin', icon: LayoutDashboard, exact: true },
      { label: 'Refill Alerts', to: '/admin/alerts', icon: Bell },
      { label: 'Analytics', to: '/admin/analytics', icon: BarChart3 },
    ],
  },
  {
    heading: 'User Management',
    items: [
      { label: 'Customers', to: '/admin/customers', icon: Users, permission: 'user_management' },
      { label: 'Merchants', to: '/admin/merchants', icon: Store, permission: 'merchant_management' },
      { label: 'Delivery Partners', to: '/admin/partners', icon: Bike, permission: 'delivery_management' },
      { label: 'Admins', to: '/admin/admins', icon: ShieldCheck, superAdminOnly: true },
    ],
  },
  {
    heading: 'Admin Corner',
    items: [
      { label: 'User Management', to: '/admin/user-management', icon: UserCog, permission: 'user_management' },
      { label: 'Role & Permission Management', to: '/admin/roles', icon: KeyRound, superAdminOnly: true },
      { label: 'Order Monitoring', to: '/admin/orders', icon: ClipboardList, permission: 'order_monitoring' },
      { label: 'Merchant & Shop Management', to: '/admin/shops', icon: Store, permission: 'merchant_management' },
      { label: 'Delivery Partner Management', to: '/admin/partner-ops', icon: Activity, permission: 'delivery_management' },
      { label: 'Security & Access Control', to: '/admin/security', icon: Lock, superAdminOnly: true },
      { label: 'Activity / Audit Logs', to: '/admin/audit-logs', icon: FileText, permission: 'audit_logs' },
    ],
  },
  {
    heading: 'Catalogue',
    items: [
      { label: 'Categories', to: '/admin/categories', icon: FolderTree, permission: 'merchant_management' },
      { label: 'Category Requests', to: '/admin/category-requests', icon: FolderPlus, permission: 'merchant_management' },
      { label: 'Products', to: '/admin/products', icon: Package, permission: 'merchant_management' },
      { label: 'Inventory', to: '/admin/inventory', icon: Boxes, permission: 'merchant_management' },
    ],
  },
  {
    heading: 'Payments & Config',
    items: [
      { label: 'UPI & Payment Settings', to: '/admin/payments', icon: CreditCard, superAdminOnly: true },
      { label: 'Settlements Ledger', to: '/admin/settlements', icon: Landmark, permission: 'order_monitoring' },
      { label: 'Coupons', to: '/admin/coupons', icon: Ticket, permission: 'order_monitoring' },
      { label: 'Service Areas', to: '/admin/service-areas', icon: MapPin, permission: 'merchant_management' },
      { label: 'Delivery Settings', to: '/admin/delivery-settings', icon: Sliders, superAdminOnly: true },
      { label: 'Commissions', to: '/admin/commissions', icon: Percent, superAdminOnly: true },
      { label: 'Platform Settings', to: '/admin/settings', icon: Settings, superAdminOnly: true },
      { label: 'Demo Data Console', to: '/admin/demo-data', icon: Database, superAdminOnly: true },
    ],
  },
];

export const AdminLayout: React.FC<{
  children: React.ReactNode;
  pendingCategoryRequests?: number;
  pendingSubscriptionCount?: number;
}> = ({ children, pendingCategoryRequests = 0, pendingSubscriptionCount = 0 }) => {
  const { user, isSuperAdmin, hasPermission, availablePortals, logout } = useAuth();
  const { openRefillAlerts } = useNotifications();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const showSwitchPortal = availablePortals.length > 1 || isSuperAdmin;

  const renderNav = (onNav?: () => void) => (
    <div className="space-y-5">
      {NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter((item) => {
          if (item.superAdminOnly && !isSuperAdmin) return false;
          if (item.permission && !hasPermission(item.permission)) return false;
          return true;
        });
        if (visibleItems.length === 0) return null;
        return (
          <div key={group.heading}>
            <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
              {group.heading}
            </p>
            <nav className="mt-1.5 space-y-0.5">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active = item.exact
                  ? location.pathname === item.to
                  : location.pathname.startsWith(item.to);
                const badge =
                  item.to === '/admin/alerts'
                    ? openRefillAlerts.length
                    : item.to === '/admin/category-requests'
                    ? pendingCategoryRequests
                    : item.to === '/admin/merchants'
                    ? pendingSubscriptionCount
                    : 0;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={onNav}
                    className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#172019] text-white'
                        : 'text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {badge > 0 && (
                      <span className="rounded-full bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8F9F5] lg:flex">
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-black/8 lg:bg-white lg:p-5">
        <div className="space-y-6 overflow-y-auto">
          <div>
            <Link to={showSwitchPortal ? '/select-role' : '/admin'} aria-label="ZINGO Home">
              <BrandMark size="sm" />
            </Link>
            <p className="mt-1.5 text-[11px] font-bold uppercase tracking-wider text-[#16A34A]">
              {isSuperAdmin ? 'Super Admin Control Room' : 'Admin Corner'}
            </p>
          </div>
          {renderNav()}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-black/8 pt-4 text-xs text-neutral-500">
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
      </aside>

      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-black/8 bg-white px-4 py-3 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin menu"
              className="rounded-lg p-1.5 text-[#172019] hover:bg-neutral-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display text-sm font-bold text-[#172019]">
              ZINGO Platform Operations
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <NotificationBellButton />
            {showSwitchPortal && (
              <>
                <Link
                  to="/customer"
                  className="rounded-xl border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
                >
                  Customer Store
                </Link>
                <Link
                  to="/select-role"
                  className="rounded-xl bg-[#FFD600] px-3 py-1.5 text-xs font-bold text-[#172019]"
                >
                  Switch Role
                </Link>
              </>
            )}
          </div>
        </header>

        <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">{children}</main>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex w-72 flex-col justify-between overflow-y-auto bg-white p-5 shadow-xl">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <BrandMark size="sm" />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close admin menu"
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
              className="mt-6 flex items-center gap-2 rounded-xl border border-black/10 px-3.5 py-2.5 text-xs font-semibold text-red-600"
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
