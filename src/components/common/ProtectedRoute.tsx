import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, LogOut, Store, Bike } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { getRoleHomeLabel } from '../../lib/auth';
import type { AdminPermission } from '../../types';
import { AuthScreen } from './AuthScreen';
import { LoadingSkeleton } from './StateViews';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: 'customer' | 'merchant' | 'delivery_partner' | 'admin' | 'super_admin';
  requiredPermission?: AdminPermission;
  allowMerchantOnboarding?: boolean;
  allowDeliveryOnboarding?: boolean;
  portalTitle?: string;
  portalSubtitle?: string;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requiredRole,
  requiredPermission,
  allowMerchantOnboarding = false,
  allowDeliveryOnboarding = false,
  portalTitle,
  portalSubtitle,
}) => {
  const {
    user,
    profile,
    merchantProfile,
    partnerProfile,
    isAdmin,
    isSuperAdmin,
    hasPermission,
    roleHomeRoute,
    authReady,
    needsEmailVerification,
    logout,
  } = useAuth();

  if (!authReady) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (!user || needsEmailVerification) {
    return <AuthScreen portalTitle={portalTitle} portalSubtitle={portalSubtitle} />;
  }

  if (profile?.status === 'suspended' || profile?.status === 'deactivated') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">
            {profile.status === 'deactivated' ? 'Account Deactivated' : 'Account Suspended'}
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Your ZINGO account ({user.email}) is currently {profile.status}. Contact an administrator for assistance.
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#172019] px-5 py-2.5 text-sm font-semibold text-white"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const homeLabel = getRoleHomeLabel(roleHomeRoute);

  if (requiredRole === 'super_admin' && !isSuperAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">
            Super Admin Access Required
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Signed in as <strong>{user.email}</strong>. Role, permission, and security configuration is strictly locked to Super Admin accounts.
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              to={roleHomeRoute}
              className="rounded-xl bg-[#FFD600] px-4 py-2.5 text-sm font-bold text-[#172019]"
            >
              {homeLabel}
            </Link>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl border border-black/10 px-4 py-2.5 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (requiredRole === 'admin' && !isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">
            Admin Access Required
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Signed in as <strong>{user.email}</strong>. You do not have administrative privileges on this account.
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              to={roleHomeRoute}
              className="rounded-xl bg-[#FFD600] px-4 py-2.5 text-sm font-bold text-[#172019]"
            >
              {homeLabel}
            </Link>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl border border-black/10 px-4 py-2.5 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">
            Permission Restricted
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Your Admin Corner role does not include the{' '}
            <strong className="font-mono">{requiredPermission.replace(/_/g, ' ')}</strong> permission.
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              to="/admin"
              className="rounded-xl bg-[#172019] px-5 py-2.5 text-sm font-bold text-white"
            >
              Back to Admin Overview
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const hasMerchantAccess =
    isAdmin || Boolean(merchantProfile) || profile?.role === 'merchant';

  if (requiredRole === 'merchant' && !hasMerchantAccess && !allowMerchantOnboarding) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-sm">
          <Store className="mx-auto h-10 w-10 text-[#16A34A]" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">
            Merchant Portal Access Required
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Signed in as <strong>{user.email}</strong>. This area is restricted to registered ZINGO merchants.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link
              to={roleHomeRoute}
              className="rounded-xl bg-[#FFD600] px-4 py-2.5 text-sm font-bold text-[#172019]"
            >
              {homeLabel}
            </Link>
            <Link
              to="/merchant/register"
              className="rounded-xl border border-black/12 px-4 py-2.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
            >
              Apply to Register a Merchant Store
            </Link>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl px-4 py-2 text-xs font-medium text-neutral-500 hover:text-[#172019]"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const hasPartnerAccess =
    isAdmin || Boolean(partnerProfile) || profile?.role === 'delivery_partner';

  if (requiredRole === 'delivery_partner' && !hasPartnerAccess && !allowDeliveryOnboarding) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-sm">
          <Bike className="mx-auto h-10 w-10 text-[#16A34A]" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">
            Delivery Partner Access Required
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Signed in as <strong>{user.email}</strong>. This portal is restricted to verified ZINGO delivery partners.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link
              to={roleHomeRoute}
              className="rounded-xl bg-[#FFD600] px-4 py-2.5 text-sm font-bold text-[#172019]"
            >
              {homeLabel}
            </Link>
            <Link
              to="/delivery/register"
              className="rounded-xl border border-black/12 px-4 py-2.5 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
            >
              Apply as ZINGO Delivery Partner
            </Link>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl px-4 py-2 text-xs font-medium text-neutral-500 hover:text-[#172019]"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
