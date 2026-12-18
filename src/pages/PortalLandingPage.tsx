import React from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ShoppingBag,
  Store,
  Bike,
  LayoutDashboard,
  ArrowRight,
  ShieldCheck,
  MapPin,
  Zap,
  LogOut,
} from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';

const PORTALS = [
  {
    key: 'customer',
    title: 'Customer App',
    path: '/customer',
    accent: 'bg-[#FFD600] text-[#172019]',
    icon: ShoppingBag,
    summary:
      'Browse nearby dark stores, search essentials, build your cart, place COD or UPI orders, and track live delivery.',
    cta: 'Open Customer App',
  },
  {
    key: 'merchant',
    title: 'Merchant Store App',
    path: '/store',
    accent: 'bg-[#16A34A] text-white',
    icon: Store,
    summary:
      'Manage store hours, product catalogue, real-time stock, incoming order packing, and dispatch handover.',
    cta: 'Open Merchant Portal',
  },
  {
    key: 'delivery',
    title: 'Delivery Partner App',
    path: '/delivery',
    accent: 'bg-[#172019] text-white',
    icon: Bike,
    summary:
      'Toggle online availability, claim ready orders, navigate to pickup and drop, verify OTP & proof, and track earnings.',
    cta: 'Open Partner App',
  },
  {
    key: 'admin',
    title: 'Admin Control Room',
    path: '/admin',
    accent: 'bg-[#F8F9F5] text-[#172019] border border-black/15',
    icon: LayoutDashboard,
    summary:
      'Approve merchants and riders, manage users and roles, monitor live orders, and review security & audit logs.',
    cta: 'Open Admin Panel',
  },
];

export const RoleSelectorPage: React.FC = () => {
  const { user, authReady, availablePortals, roleHomeRoute, logout } = useAuth();

  if (!authReady) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (availablePortals.length <= 1) {
    return <Navigate to={roleHomeRoute} replace />;
  }

  return (
    <div className="min-h-screen bg-[#F8F9F5] px-4 py-12 text-[#172019]">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <BrandMark size="md" />
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/12 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out ({user.email})
          </button>
        </div>

        <div className="rounded-3xl border border-black/10 bg-white p-6 sm:p-8 shadow-xs">
          <h1 className="font-display text-2xl font-extrabold text-[#172019]">
            Select Your ZINGO Workspace
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Your verified account ({user.email}) is authorized for multiple portals. Choose where to continue:
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {availablePortals.map((portal) => (
              <Link
                key={portal.path}
                to={portal.path}
                className="group flex flex-col justify-between rounded-2xl border border-black/10 bg-[#F8F9F5] p-5 transition-colors hover:border-[#16A34A] hover:bg-white"
              >
                <div>
                  <span className="inline-block rounded-lg bg-[#FFD600]/40 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#172019]">
                    {portal.role.replace(/_/g, ' ')}
                  </span>
                  <h2 className="mt-3 font-display text-lg font-bold text-[#172019]">
                    {portal.label}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                    {portal.description}
                  </p>
                </div>
                <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#16A34A]">
                  <span>Continue</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const PortalLandingPage: React.FC = () => {
  const { user, profile, merchantProfile, partnerProfile, isAdmin, roleHomeRoute } = useAuth();

  const isMerchantUser = Boolean(merchantProfile || profile?.role === 'merchant');
  const isPartnerUser = Boolean(partnerProfile || profile?.role === 'delivery_partner');

  const visiblePortals = PORTALS.filter((p) => {
    if (!user) return true;
    if (isAdmin) return true;
    if (p.key === 'customer') return true;
    if (p.key === 'merchant') return isMerchantUser;
    if (p.key === 'delivery') return isPartnerUser;
    if (p.key === 'admin') return false;
    return false;
  });

  const primaryCtaPath = user ? roleHomeRoute : '/customer';

  return (
    <div className="min-h-screen bg-[#F8F9F5] text-[#172019]">
      <header className="border-b border-black/8 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-4 sm:px-6">
          <Link to="/" aria-label="ZINGO Home">
            <BrandMark size="md" />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-600">
            <Link to="/customer" className="hover:text-[#172019] whitespace-nowrap shrink-0">
              Customer
            </Link>
            {(!user || isMerchantUser || isAdmin) && (
              <Link to="/store" className="hover:text-[#172019] whitespace-nowrap shrink-0">
                Merchant
              </Link>
            )}
            {(!user || isPartnerUser || isAdmin) && (
              <Link to="/delivery" className="hover:text-[#172019] whitespace-nowrap shrink-0">
                Delivery
              </Link>
            )}
            {(!user || isAdmin) && (
              <Link to="/admin" className="hover:text-[#172019] whitespace-nowrap shrink-0">
                Admin
              </Link>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            {!user && (
              <Link
                to="/login"
                className="rounded-xl border border-black/12 bg-white px-3.5 py-2 text-xs font-semibold text-[#172019] hover:bg-neutral-50 whitespace-nowrap shrink-0"
              >
                Sign In
              </Link>
            )}
            <Link
              to={primaryCtaPath}
              className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap shrink-0"
            >
              {user ? 'Open My Portal' : 'Shop Now'}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="text-xs font-semibold tracking-wide text-[#16A34A]">
              Hyperlocal Quick Commerce · Connected Applications
            </p>
            <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight text-[#172019] sm:text-5xl [text-wrap:balance]">
              Groceries and daily essentials delivered in 10 minutes.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-neutral-600">
              One synchronized Firebase ecosystem powering ZINGO customers, dark-store merchants, delivery partners, and platform operations in real time.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                to={primaryCtaPath}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#FFD600] px-6 py-3 text-sm font-bold text-[#172019] shadow-xs hover:bg-[#f2cb00]"
              >
                {user ? 'Go to Dashboard' : 'Start Shopping'}
                <ArrowRight className="h-4 w-4" />
              </Link>
              {(!user || (!isMerchantUser && !isAdmin)) && (
                <Link
                  to="/merchant/register"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-black/12 bg-white px-5 py-3 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
                >
                  Register as Merchant
                </Link>
              )}
              {(!user || (!isPartnerUser && !isAdmin)) && (
                <Link
                  to="/delivery/register"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-black/12 bg-white px-5 py-3 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
                >
                  Join Delivery Fleet
                </Link>
              )}
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-5 text-xs font-medium text-neutral-600">
              <span className="inline-flex items-center gap-1.5">
                <Zap className="h-4 w-4 text-[#16A34A]" /> Real-time Firestore sync
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#16A34A]" /> OpenStreetMap routing
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#16A34A]" /> Verified OTP & photo proof delivery
              </span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full overflow-hidden rounded-3xl border border-black/8 bg-white shadow-sm">
              <img
                src="/src/assets/images/zingo_branded_hero_1797391935013.jpg"
                alt="ZINGO insulated yellow and green delivery bag with fresh produce and sourdough bread"
                className="h-full min-h-[280px] w-full object-cover"
              />
            </div>
          </div>
        </div>

        <section className="mt-14">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold text-[#172019]">
              {user ? 'Your Authorized ZINGO Portals' : 'Choose an Application Portal'}
            </h2>
            <p className="mt-1 text-sm text-neutral-600">
              Every role runs against the same live Firestore order pipeline and inventory ledger.
            </p>
          </div>

          <div
            className={`grid gap-5 sm:grid-cols-2 ${
              visiblePortals.length <= 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-4'
            }`}
          >
            {visiblePortals.map((p) => {
              const Icon = p.icon;
              return (
                <Link
                  key={p.path}
                  to={p.path}
                  className="group flex flex-col justify-between rounded-2xl border border-black/8 bg-white p-6 transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div>
                    <span className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${p.accent}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <h3 className="mt-4 font-display text-lg font-bold text-[#172019]">{p.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-neutral-600">{p.summary}</p>
                  </div>
                  <div className="mt-6 inline-flex items-center gap-1.5 text-xs font-bold text-[#16A34A]">
                    <span>{p.cta}</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
