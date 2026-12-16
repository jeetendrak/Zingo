import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, LogOut } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { AuthScreen } from './AuthScreen';
import { LoadingSkeleton } from './StateViews';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: 'customer' | 'merchant' | 'delivery_partner' | 'super_admin';
  portalTitle?: string;
  portalSubtitle?: string;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requiredRole,
  portalTitle,
  portalSubtitle,
}) => {
  const { user, profile, isAdmin, authReady, needsEmailVerification, logout } = useAuth();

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

  if (profile?.status === 'suspended') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-red-600" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">Account Suspended</h1>
          <p className="mt-2 text-sm text-neutral-600">
            Your ZINGO account ({user.email}) has been suspended by an administrator.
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

  if (requiredRole === 'super_admin' && !isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
        <div className="w-full max-w-md rounded-3xl border border-black/10 bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" />
          <h1 className="mt-4 font-display text-xl font-bold text-[#172019]">
            Super Admin Access Required
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Signed in as <strong>{user.email}</strong>. Administrative privileges are strictly locked to verified Super Admin accounts.
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link
              to="/customer"
              className="rounded-xl bg-[#FFD600] px-4 py-2.5 text-sm font-bold text-[#172019]"
            >
              Go to Customer Store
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

  return <>{children}</>;
};
