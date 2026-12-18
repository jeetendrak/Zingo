import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  Grid,
  Home,
  MapPin,
  Package,
  Search,
  ShoppingCart,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { formatCurrency } from '../utils/geo';
import { BrandMark } from '../components/common/BrandMark';
import { NotificationBellButton } from '../components/common/NotificationCenter';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { SeparateOrderModal } from '../components/customer/SeparateOrderModal';

export const CustomerLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, merchantProfile, partnerProfile, isAdmin } = useAuth();
  const canAccessMerchantPortal =
    Boolean(merchantProfile) || profile?.role === 'merchant' || isAdmin;
  const canAccessDeliveryPortal =
    Boolean(partnerProfile) || profile?.role === 'delivery_partner' || isAdmin;
  const {
    merchantGroups,
    totalItems,
    itemSubtotal,
    selectedLocation,
    separateOrderPrompt,
    confirmSeparateOrder,
    dismissSeparateOrder,
  } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchInput, setSearchInput] = useState('');

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/customer/search?q=${encodeURIComponent(searchInput.trim())}`);
  };

  const navTabs = [
    { label: 'Home', to: '/customer', icon: Home, match: (p: string) => p === '/customer' },
    { label: 'Categories', to: '/customer/categories', icon: Grid, match: (p: string) => p.startsWith('/customer/categories') },
    { label: 'Search', to: '/customer/search', icon: Search, match: (p: string) => p.startsWith('/customer/search') },
    { label: 'Orders', to: '/customer/orders', icon: Package, match: (p: string) => p.startsWith('/customer/orders') },
    { label: 'Profile', to: '/customer/profile', icon: User, match: (p: string) => p.startsWith('/customer/profile') || p.startsWith('/customer/addresses') },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9F5] pb-20 md:pb-8">
      <header className="sticky top-0 z-30 border-b border-black/8 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4 min-w-0">
            <Link to="/customer" aria-label="ZINGO Home" className="shrink-0">
              <BrandMark size="sm" />
            </Link>

            <Link
              to="/customer/location"
              className="flex min-w-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[#F8F9F5]"
            >
              <MapPin className="h-4 w-4 shrink-0 text-[#16A34A]" />
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-xs font-bold text-[#172019]">
                  <span className="truncate max-w-[130px] sm:max-w-[180px]">{selectedLocation.label}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                </div>
                <p className="hidden sm:block truncate max-w-[220px] text-[11px] text-neutral-500">
                  {selectedLocation.addressText}
                </p>
              </div>
            </Link>
          </div>

          <form onSubmit={handleSearchSubmit} className="hidden md:flex flex-1 max-w-md items-center">
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search milk, tomatoes, chips, bread..."
                aria-label="Search products and stores"
                className="w-full rounded-xl border border-black/10 bg-[#F8F9F5] py-2 pl-10 pr-4 text-sm text-[#172019] placeholder:text-neutral-400 focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>
          </form>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden lg:block">
              <PWAInstallButton />
            </div>

            <NotificationBellButton />

            {isAdmin && (
              <Link
                to="/admin"
                className="inline-flex h-10 items-center rounded-xl bg-[#FFD600] px-3 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] whitespace-nowrap"
              >
                Admin
              </Link>
            )}

            <Link
              to="/customer/orders"
              aria-label="My Orders"
              className="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3 text-xs font-semibold text-[#172019] hover:bg-neutral-50 whitespace-nowrap"
            >
              <Package className="h-4 w-4 text-[#16A34A]" />
              <span>Orders</span>
            </Link>

            <Link
              to="/customer/profile"
              aria-label="Customer Profile"
              className="hidden sm:flex h-10 items-center gap-2 rounded-xl border border-black/8 bg-white px-3 text-xs font-semibold text-[#172019] hover:bg-neutral-50 whitespace-nowrap"
            >
              <User className="h-4 w-4 text-neutral-600" />
              <span>{user ? user.displayName?.split(' ')[0] || 'Account' : 'Sign In'}</span>
            </Link>

            <Link
              to="/customer/cart"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#16A34A] px-3.5 text-xs font-bold text-white shadow-xs hover:bg-[#15803D] whitespace-nowrap"
            >
              <ShoppingCart className="h-4 w-4" />
              {totalItems > 0 ? (
                <span className="font-mono tabular-nums">
                  {totalItems} · {formatCurrency(itemSubtotal)}
                  {merchantGroups.length > 1 ? ` (${merchantGroups.length} shops)` : ''}
                </span>
              ) : (
                <span>Cart</span>
              )}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">{children}</main>

      <footer className="mt-12 hidden border-t border-black/8 bg-white py-6 md:block">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-neutral-500">
          <div className="flex items-center gap-4">
            <BrandMark size="sm" />
            <span>Hyperlocal 10-minute delivery across active neighborhoods.</span>
          </div>
          <div className="flex items-center gap-5 font-medium text-neutral-600">
            <Link to="/customer/shops" className="hover:text-[#172019]">Nearby Stores</Link>
            <Link to="/customer/orders" className="hover:text-[#172019]">Orders</Link>
            {canAccessMerchantPortal && (
              <Link to="/store" className="hover:text-[#172019]">Merchant Portal</Link>
            )}
            {canAccessDeliveryPortal && (
              <Link to="/delivery" className="hover:text-[#172019]">Delivery Partner</Link>
            )}
            {isAdmin && (
              <Link to="/admin" className="hover:text-[#172019]">Admin</Link>
            )}
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar (under 15% mobile viewport height) */}
      <nav
        aria-label="Customer mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 border-t border-black/10 bg-white/95 backdrop-blur-md md:hidden"
      >
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(location.pathname);
          return (
            <Link
              key={tab.to}
              to={tab.to}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active ? 'text-[#16A34A]' : 'text-neutral-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>

      <SeparateOrderModal
        prompt={separateOrderPrompt}
        onConfirm={confirmSeparateOrder}
        onCancel={dismissSeparateOrder}
      />
    </div>
  );
};
