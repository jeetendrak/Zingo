import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Bike,
  BellRing,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Navigation,
  Power,
  User,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { BrandMark } from '../components/common/BrandMark';
import { NotificationBellButton } from '../components/common/NotificationCenter';
import type { DeliveryPartnerProfile, Order } from '../types';

interface DeliveryLayoutProps {
  children: React.ReactNode;
  partner: DeliveryPartnerProfile | null;
  readyCount: number;
  assignedCount?: number;
  activeOrder: Order | null;
}

export const DeliveryLayout: React.FC<DeliveryLayoutProps> = ({
  children,
  partner,
  readyCount,
  assignedCount = 0,
  activeOrder,
}) => {
  const { isAdmin, availablePortals, logout } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const [toggling, setToggling] = useState(false);
  const showSwitchPortal = availablePortals.length > 1 || isAdmin;

  const toggleOnline = async () => {
    if (!partner || partner.approvalStatus !== 'approved') return;
    setToggling(true);
    try {
      const next = !partner.isOnline;
      await updateDoc(doc(db, 'deliveryPartners', partner.partnerId), {
        isOnline: next,
        updatedAt: serverTimestamp(),
      });
      showToast('success', next ? 'You are now Online' : 'You are now Offline');
    } catch (err) {
      showToast('error', 'Status update failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setToggling(false);
    }
  };

  const navItems = [
    { label: 'Available', to: '/delivery', icon: LayoutDashboard, exact: true, badge: readyCount },
    { label: 'Assigned', to: '/delivery/requests', icon: BellRing, badge: assignedCount },
    { label: 'Active', to: '/delivery/active', icon: Navigation, highlight: Boolean(activeOrder) },
    { label: 'Completed', to: '/delivery/earnings', icon: IndianRupee },
    { label: 'Profile', to: '/delivery/profile', icon: User },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9F5] pb-20 md:pb-8 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-black/8 lg:bg-white lg:p-5">
        <div className="space-y-6">
          <div>
            <Link to={showSwitchPortal ? '/select-role' : '/delivery'} aria-label="ZINGO Home">
              <BrandMark size="sm" />
            </Link>
            <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#16A34A]">
              Delivery Partner App
            </p>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = item.exact
                ? location.pathname === item.to
                : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold ${
                    active ? 'bg-[#172019] text-white' : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="rounded-full bg-[#FFD600] px-2 py-0.5 font-mono text-[11px] font-bold text-[#172019]">
                      {item.badge}
                    </span>
                  ) : item.highlight ? (
                    <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A]" />
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-black/8 pt-4">
          {partner && partner.approvalStatus === 'approved' && (
            <button
              type="button"
              disabled={toggling}
              onClick={toggleOnline}
              className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ${
                partner.isOnline
                  ? 'bg-[#16A34A] text-white'
                  : 'bg-neutral-200 text-[#172019]'
              }`}
            >
              <Power className="h-4 w-4" />
              {partner.isOnline ? 'ONLINE · Accepting Trips' : 'OFFLINE · Tap to Go Online'}
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-black/10 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-black/8 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link to="/delivery" className="lg:hidden">
              <BrandMark size="sm" />
            </Link>
            <div className="hidden lg:block">
              <p className="font-display text-base font-bold text-[#172019]">
                {partner?.fullName || 'Partner Onboarding'}
              </p>
              {partner && (
                <p className="text-[11px] text-neutral-500 capitalize">
                  {partner.vehicleType.replace(/_/g, ' ')} · {partner.vehicleNumber}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {partner && partner.approvalStatus === 'approved' && (
              <button
                type="button"
                disabled={toggling}
                onClick={toggleOnline}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                  partner.isOnline
                    ? 'bg-[#16A34A] text-white'
                    : 'bg-neutral-200 text-[#172019]'
                }`}
              >
                <Bike className="h-3.5 w-3.5" />
                {partner.isOnline ? 'Online' : 'Offline'}
              </button>
            )}
            <NotificationBellButton />
            {showSwitchPortal && (
              <Link
                to="/select-role"
                className="rounded-xl border border-black/10 px-3 py-2 text-xs font-semibold text-[#172019]"
              >
                Switch Role
              </Link>
            )}
          </div>
        </header>

        <main className="mx-auto max-w-4xl p-4 sm:p-6">{children}</main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Delivery mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 border-t border-black/10 bg-white/95 backdrop-blur-md lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.exact
            ? location.pathname === item.to
            : location.pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active ? 'text-[#16A34A]' : 'text-neutral-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
              {item.badge ? (
                <span className="absolute right-3 top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FFD600] px-1 font-mono text-[9px] font-bold text-[#172019]">
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
};
