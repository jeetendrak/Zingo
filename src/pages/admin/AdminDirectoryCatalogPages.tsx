import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  MapPin,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Timestamp,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  isLowStockQuantity,
  LOW_STOCK_THRESHOLD,
  resolveLowStockRefillAlerts,
  triggerLowStockRefillAlert,
} from '../../lib/alerts';
import { createId, logAdminAudit } from '../../lib/firestore';
import { formatProductPack } from '../../utils/productUnits';
import { isShopSubscriptionExpired, toTimestampMillis } from '../../utils/locationFilter';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { ProductImage } from '../../components/common/ProductImage';
import { EmptyState } from '../../components/common/StateViews';
import { AdminProductFormModal } from '../../components/admin/AdminProductFormModal';
import type {
  Category,
  CategoryVisibility,
  DeliveryPartnerProfile,
  MerchantProfile,
  MerchantSubscription,
  PlatformSettings,
  Product,
  Shop,
  UserProfile,
} from '../../types';

export const AdminCustomersPage: React.FC<{ users: UserProfile[] }> = ({ users }) => {
  const { showToast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [target, setTarget] = useState<UserProfile | null>(null);

  const filtered = users.filter(
    (u) =>
      !searchTerm ||
      u.displayName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const toggleStatus = async (u: UserProfile) => {
    const next = u.status === 'active' ? 'suspended' : 'active';
    await updateDoc(doc(db, 'users', u.uid), {
      status: next,
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit({
      action: next === 'suspended' ? 'SUSPEND_USER' : 'ACTIVATE_USER',
      targetCollection: 'users',
      targetId: u.uid,
      details: `Changed user ${u.email} status to ${next}.`,
    });
    showToast('success', 'User updated', `${u.email} is now ${next}.`);
    setTarget(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#172019]">Customers & Accounts</h1>
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search name or email..."
            className="w-full rounded-xl border border-black/10 bg-white py-2 pl-9 pr-3 text-xs"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-black/8 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-black/8 bg-[#F8F9F5] text-neutral-600">
            <tr>
              <th className="px-4 py-3 font-bold">User</th>
              <th className="px-4 py-3 font-bold">Role</th>
              <th className="px-4 py-3 font-bold">Status</th>
              <th className="px-4 py-3 font-bold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/6">
            {filtered.map((u) => (
              <tr key={u.uid}>
                <td className="px-4 py-3">
                  <p className="font-semibold text-[#172019]">{u.displayName}</p>
                  <p className="text-neutral-500">{u.email}</p>
                </td>
                <td className="px-4 py-3 capitalize font-medium">{u.role.replace(/_/g, ' ')}</td>
                <td className="px-4 py-3">
                  <span className={`font-bold capitalize ${u.status === 'active' ? 'text-[#16A34A]' : 'text-red-600'}`}>
                    {u.status}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {u.role !== 'super_admin' && (
                    <button
                      type="button"
                      onClick={() => setTarget(u)}
                      className="rounded-lg border border-black/12 px-3 py-1.5 font-semibold hover:bg-neutral-50"
                    >
                      {u.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={Boolean(target)}
        title={target?.status === 'active' ? 'Suspend User Account?' : 'Activate User Account?'}
        description={
          target
            ? `Change status for ${target.email} (${target.role})? Suspended users cannot place orders or access portals.`
            : ''
        }
        tone={target?.status === 'active' ? 'danger' : 'primary'}
        confirmLabel={target?.status === 'active' ? 'Suspend Account' : 'Reactivate'}
        onConfirm={() => target && toggleStatus(target)}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
};

export const AdminMerchantsPage: React.FC<{
  merchants: MerchantProfile[];
  shops: Shop[];
  subscriptions?: MerchantSubscription[];
  settings?: PlatformSettings;
}> = ({ merchants, shops, subscriptions = [], settings }) => {
  const { showToast } = useToast();
  const [rejectTarget, setRejectTarget] = useState<MerchantProfile | null>(null);
  const [reason, setReason] = useState('');
  const [filterTab, setFilterTab] = useState<
    'all' | 'pending' | 'trial' | 'active' | 'expired'
  >('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const trialDays = Math.max(1, settings?.trialDurationDays ?? 7);
  const pendingRenewals = subscriptions.filter((s) => s.status === 'pending_verification');

  const updateMerchantApproval = async (
    m: MerchantProfile,
    next: 'approved' | 'rejected' | 'suspended',
    rejectionReason?: string
  ) => {
    setBusyId(m.merchantId);
    try {
      const batch = writeBatch(db);
      const ownedShops = shops.filter((s) => s.merchantId === m.merchantId);

      if (next === 'approved') {
        const nowMs = Date.now();
        const trialStart = m.trialStartAt || Timestamp.fromMillis(nowMs);
        const trialEnd =
          m.trialEndAt || Timestamp.fromMillis(nowMs + trialDays * 24 * 60 * 60 * 1000);
        const subStatus = m.subscriptionStatus || 'trial';
        const trialSubId = m.latestSubscriptionId || `sub_trial_${m.merchantId}`;

        batch.update(doc(db, 'merchants', m.merchantId), {
          approvalStatus: 'approved',
          approvedAt: m.approvedAt || serverTimestamp(),
          trialStartAt: trialStart,
          trialEndAt: trialEnd,
          subscriptionStatus: subStatus,
          currentPlan: m.currentPlan || 'monthly_500',
          latestSubscriptionId: trialSubId,
          updatedAt: serverTimestamp(),
        });

        for (const s of ownedShops) {
          batch.update(doc(db, 'shops', s.shopId), {
            approvalStatus: 'approved',
            isOpen: true,
            trialEndAt: trialEnd,
            subscriptionStatus: subStatus,
            updatedAt: serverTimestamp(),
          });
        }

        if (!m.latestSubscriptionId) {
          batch.set(doc(db, 'merchantSubscriptions', trialSubId), {
            subscriptionId: trialSubId,
            merchantId: m.merchantId,
            merchantOwnerId: m.ownerId,
            merchantName: m.businessName,
            planCode: `free_trial_${trialDays}d`,
            planPriceInr: 0,
            status: 'trial',
            trialStartAt: trialStart,
            trialEndAt: trialEnd,
            verifiedByAdmin: true,
            notes: `Auto-started ${trialDays}-day free trial upon merchant approval.`,
            ...(m.isDemo ? { isDemo: true } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (!m.isDemo) {
          batch.update(doc(db, 'users', m.ownerId), {
            role: 'merchant',
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        batch.update(doc(db, 'merchants', m.merchantId), {
          approvalStatus: next,
          ...(rejectionReason ? { rejectionReason } : {}),
          updatedAt: serverTimestamp(),
        });

        for (const s of ownedShops) {
          batch.update(doc(db, 'shops', s.shopId), {
            approvalStatus: next,
            isOpen: false,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      await logAdminAudit({
        action: `MERCHANT_${next.toUpperCase()}`,
        targetCollection: 'merchants',
        targetId: m.merchantId,
        details: `Set merchant ${m.businessName} to ${next}${
          next === 'approved' ? ` with ${trialDays}-day trial` : ''
        }${rejectionReason ? ` (${rejectionReason})` : ''}.`,
      });
      showToast(
        'success',
        'Merchant updated',
        next === 'approved'
          ? `${m.businessName} approved with ${trialDays}-day trial.`
          : `${m.businessName} is now ${next}.`
      );
      setRejectTarget(null);
      setReason('');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyRenewal = async (sub: MerchantSubscription, approve: boolean) => {
    setBusyId(sub.subscriptionId);
    try {
      const batch = writeBatch(db);
      const nowMs = Date.now();
      const periodStart = Timestamp.fromMillis(nowMs);
      const periodEnd = Timestamp.fromMillis(nowMs + 30 * 24 * 60 * 60 * 1000);
      const ownedShops = shops.filter((s) => s.merchantId === sub.merchantId);

      if (approve) {
        batch.update(doc(db, 'merchantSubscriptions', sub.subscriptionId), {
          status: 'active',
          verifiedByAdmin: true,
          periodStartAt: periodStart,
          periodEndAt: periodEnd,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'merchants', sub.merchantId), {
          subscriptionStatus: 'active',
          currentPlan: sub.planCode,
          latestSubscriptionId: sub.subscriptionId,
          updatedAt: serverTimestamp(),
        });
        for (const s of ownedShops) {
          batch.update(doc(db, 'shops', s.shopId), {
            subscriptionStatus: 'active',
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        batch.update(doc(db, 'merchantSubscriptions', sub.subscriptionId), {
          status: 'payment_failed',
          verifiedByAdmin: false,
          notes: 'UPI payment reference could not be verified by Super Admin.',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      await logAdminAudit({
        action: approve ? 'VERIFY_SUBSCRIPTION_ACTIVE' : 'REJECT_SUBSCRIPTION_PAYMENT',
        targetCollection: 'merchantSubscriptions',
        targetId: sub.subscriptionId,
        details: `${approve ? 'Activated 30-day' : 'Rejected'} subscription for ${
          sub.merchantName || sub.merchantId
        } (Ref: ${sub.paymentReference || 'none'}).`,
      });
      showToast(
        approve ? 'success' : 'info',
        approve ? 'Subscription activated' : 'Renewal rejected',
        `${sub.merchantName || sub.merchantId} ${
          approve ? 'now has an active monthly plan.' : 'marked payment_failed.'
        }`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleOverrideSubscriptionStatus = async (
    m: MerchantProfile,
    nextStatus: 'active' | 'expired'
  ) => {
    setBusyId(m.merchantId);
    try {
      const batch = writeBatch(db);
      const ownedShops = shops.filter((s) => s.merchantId === m.merchantId);
      batch.update(doc(db, 'merchants', m.merchantId), {
        subscriptionStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });
      for (const s of ownedShops) {
        batch.update(doc(db, 'shops', s.shopId), {
          subscriptionStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await logAdminAudit({
        action: 'OVERRIDE_MERCHANT_SUBSCRIPTION',
        targetCollection: 'merchants',
        targetId: m.merchantId,
        details: `Set subscriptionStatus=${nextStatus} for ${m.businessName}.`,
      });
      showToast('success', 'Plan updated', `${m.businessName} marked ${nextStatus}.`);
    } finally {
      setBusyId(null);
    }
  };

  const getEffectivePlanStatus = (m: MerchantProfile): string => {
    const ownedShop = shops.find((s) => s.merchantId === m.merchantId);
    if (ownedShop && isShopSubscriptionExpired(ownedShop)) return 'expired';
    if (m.subscriptionStatus === 'trial' && m.trialEndAt) {
      const endMs = toTimestampMillis(m.trialEndAt);
      if (endMs > 0 && Date.now() > endMs) return 'expired';
    }
    return m.subscriptionStatus || 'trial';
  };

  const filteredMerchants = merchants.filter((m) => {
    if (filterTab === 'all') return true;
    if (filterTab === 'pending') return m.approvalStatus === 'pending';
    return getEffectivePlanStatus(m) === filterTab;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">
            Merchants & Subscription Verification
          </h1>
          <p className="text-xs text-neutral-500">
            Approving a merchant grants an exact {trialDays}-day free trial. Monthly ₹
            {settings?.monthlySubscriptionPrice ?? 500} plans activate only after admin UPI verification.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl border border-black/10 bg-white p-1 text-xs font-semibold">
          {(['all', 'pending', 'trial', 'active', 'expired'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterTab(t)}
              className={`rounded-lg px-3 py-1.5 capitalize ${
                filterTab === t ? 'bg-[#172019] text-white' : 'text-neutral-600'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Pending UPI Renewal Verification Queue */}
      {pendingRenewals.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <CreditCard className="h-4 w-4" />
            <span>
              Pending Renewal Payment Verifications ({pendingRenewals.length})
            </span>
          </div>
          <div className="space-y-2">
            {pendingRenewals.map((sub) => (
              <div
                key={sub.subscriptionId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 text-xs"
              >
                <div>
                  <p className="font-bold text-[#172019]">
                    {sub.merchantName || sub.merchantId} · {formatCurrency(sub.planPriceInr)}
                  </p>
                  <p className="font-mono text-neutral-600">
                    UTR / Ref: {sub.paymentReference || 'Not provided'} · Submitted{' '}
                    {formatDateTime(sub.createdAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === sub.subscriptionId}
                    onClick={() => handleVerifyRenewal(sub, true)}
                    className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-bold text-white disabled:opacity-50"
                  >
                    Verify & Activate 30d
                  </button>
                  <button
                    type="button"
                    disabled={busyId === sub.subscriptionId}
                    onClick={() => handleVerifyRenewal(sub, false)}
                    className="rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-red-600 disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {filteredMerchants.length === 0 ? (
        <EmptyState
          title="No merchants match filter"
          description="Switch filter tab or wait for merchant applications."
        />
      ) : (
        <div className="space-y-3">
          {filteredMerchants.map((m) => {
            const planStatus = getEffectivePlanStatus(m);
            const endMs = toTimestampMillis(m.trialEndAt);
            const daysLeft =
              endMs > 0 ? Math.max(0, Math.ceil((endMs - Date.now()) / (24 * 60 * 60 * 1000))) : null;

            return (
              <div
                key={m.merchantId}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-neutral-500">{m.merchantId}</span>
                    <span>·</span>
                    <span
                      className={`font-bold uppercase ${
                        m.approvalStatus === 'approved'
                          ? 'text-[#16A34A]'
                          : m.approvalStatus === 'pending'
                          ? 'text-amber-600'
                          : 'text-red-600'
                      }`}
                    >
                      {m.approvalStatus}
                    </span>
                    <span>·</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                        planStatus === 'active' || planStatus === 'trial'
                          ? 'bg-[#16A34A]/10 text-[#16A34A]'
                          : 'bg-red-50 text-red-600'
                      }`}
                    >
                      <Clock className="h-3 w-3" />
                      Plan: {planStatus}
                      {planStatus === 'trial' && daysLeft !== null ? ` (${daysLeft}d left)` : ''}
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-base font-bold text-[#172019]">
                    {m.businessName}
                  </h2>
                  <p className="text-xs text-neutral-600">
                    Owner: {m.ownerName} · {m.email} · {m.phone}
                  </p>
                  {Boolean(m.trialEndAt) && (
                    <p className="mt-0.5 text-[11px] text-neutral-500">
                      Trial ends: {formatDateTime(m.trialEndAt)}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {m.approvalStatus !== 'approved' && (
                    <button
                      type="button"
                      disabled={busyId === m.merchantId}
                      onClick={() => updateMerchantApproval(m, 'approved')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve & Start {trialDays}d Trial
                    </button>
                  )}
                  {m.approvalStatus === 'pending' && (
                    <button
                      type="button"
                      onClick={() => setRejectTarget(m)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 py-2 text-xs font-bold text-red-600"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  )}
                  {m.approvalStatus === 'approved' && planStatus !== 'active' && (
                    <button
                      type="button"
                      disabled={busyId === m.merchantId}
                      onClick={() => handleOverrideSubscriptionStatus(m, 'active')}
                      className="rounded-xl border border-[#16A34A]/30 px-3 py-2 text-xs font-semibold text-[#16A34A] hover:bg-[#16A34A]/5"
                    >
                      Mark Plan Active
                    </button>
                  )}
                  {m.approvalStatus === 'approved' && planStatus !== 'expired' && (
                    <button
                      type="button"
                      disabled={busyId === m.merchantId}
                      onClick={() => handleOverrideSubscriptionStatus(m, 'expired')}
                      className="rounded-xl border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-50"
                    >
                      Mark Expired
                    </button>
                  )}
                  {m.approvalStatus === 'approved' && (
                    <button
                      type="button"
                      disabled={busyId === m.merchantId}
                      onClick={() => updateMerchantApproval(m, 'suspended', 'Suspended by Super Admin')}
                      className="rounded-xl border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-600"
                    >
                      Suspend
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {rejectTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-bold text-[#172019]">
              Reject {rejectTarget.businessName}
            </h3>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for rejection..."
              className="mt-3 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-xl border border-black/10 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!reason.trim()}
                onClick={() => updateMerchantApproval(rejectTarget, 'rejected', reason.trim())}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminPartnersPage: React.FC<{ partners: DeliveryPartnerProfile[] }> = ({ partners }) => {
  const { showToast } = useToast();

  const updatePartnerApproval = async (
    p: DeliveryPartnerProfile,
    next: 'approved' | 'rejected' | 'suspended'
  ) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'deliveryPartners', p.partnerId), {
      approvalStatus: next,
      ...(next !== 'approved' ? { isOnline: false } : {}),
      updatedAt: serverTimestamp(),
    });
    if (next === 'approved' && !p.isDemo) {
      batch.update(doc(db, 'users', p.ownerId), {
        role: 'delivery_partner',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logAdminAudit({
      action: `PARTNER_${next.toUpperCase()}`,
      targetCollection: 'deliveryPartners',
      targetId: p.partnerId,
      details: `Updated delivery partner ${p.fullName} to ${next}.`,
    });
    showToast('success', 'Partner updated', `${p.fullName} is now ${next}.`);
  };

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Delivery Partners</h1>

      {partners.length === 0 ? (
        <EmptyState title="No delivery partners yet" description="Partner applications appear here for verification." />
      ) : (
        <div className="space-y-3">
          {partners.map((p) => (
            <div
              key={p.partnerId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold uppercase text-[#16A34A]">{p.approvalStatus}</span>
                  <span>·</span>
                  <span>{p.isOnline ? '● Online' : '○ Offline'}</span>
                  <span>·</span>
                  <span className="capitalize">{p.vehicleType.replace(/_/g, ' ')} ({p.vehicleNumber})</span>
                  {p.zoneName && (
                    <>
                      <span>·</span>
                      <span className="text-neutral-600">{p.zoneName}</span>
                    </>
                  )}
                </div>
                <h2 className="mt-1 font-display text-base font-bold text-[#172019]">{p.fullName}</h2>
                <p className="text-xs text-neutral-600">{p.email} · {p.phone}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {p.approvalStatus !== 'approved' && (
                  <button
                    type="button"
                    onClick={() => updatePartnerApproval(p, 'approved')}
                    className="rounded-xl bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white"
                  >
                    Approve Partner
                  </button>
                )}
                {p.approvalStatus === 'pending' && (
                  <button
                    type="button"
                    onClick={() => updatePartnerApproval(p, 'rejected')}
                    className="rounded-xl border border-red-200 px-3.5 py-2 text-xs font-bold text-red-600"
                  >
                    Reject
                  </button>
                )}
                {p.approvalStatus === 'approved' && (
                  <button
                    type="button"
                    onClick={() => updatePartnerApproval(p, 'suspended')}
                    className="rounded-xl border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-600"
                  >
                    Suspend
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

export const AdminShopsPage: React.FC<{ shops: Shop[] }> = ({ shops }) => {
  const { showToast } = useToast();
  const [editShop, setEditShop] = useState<Shop | null>(null);
  const [address, setAddress] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [lat, setLat] = useState(18.5362);
  const [lng, setLng] = useState(73.7927);
  const [saving, setSaving] = useState(false);

  const openEditor = (s: Shop) => {
    setEditShop(s);
    setAddress(s.address);
    setArea(s.area);
    setCity(s.city || 'Pune');
    setPincode(s.pincode || '411021');
    setLat(s.lat);
    setLng(s.lng);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editShop) return;
    setSaving(true);
    try {
      const existingPins = Array.isArray(editShop.serviceablePincodes)
        ? editShop.serviceablePincodes
        : [];
      const serviceablePincodes = Array.from(
        new Set([...existingPins, pincode.trim()].filter(Boolean))
      );

      await updateDoc(doc(db, 'shops', editShop.shopId), {
        address: address.trim(),
        area: area.trim(),
        city: city.trim(),
        pincode: pincode.trim(),
        serviceablePincodes,
        lat: Number(lat),
        lng: Number(lng),
        addressVerificationStatus: 'verified',
        preciseAddressPending: false,
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit({
        action: 'VERIFY_SHOP_ADDRESS',
        targetCollection: 'shops',
        targetId: editShop.shopId,
        details: `Verified street address for ${editShop.name}: ${address.trim()}, ${area.trim()}, ${city.trim()} ${pincode.trim()}.`,
      });
      showToast('success', 'Store address verified', `${editShop.name} updated.`);
      setEditShop(null);
    } finally {
      setSaving(false);
    }
  };

  const toggleShop = async (shop: Shop) => {
    const nextOpen = !shop.isOpen;
    await updateDoc(doc(db, 'shops', shop.shopId), {
      isOpen: nextOpen,
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit({
      action: 'TOGGLE_SHOP_OPEN',
      targetCollection: 'shops',
      targetId: shop.shopId,
      details: `Set ${shop.name} isOpen=${nextOpen}.`,
    });
    showToast('success', 'Store updated', `${shop.name} is now ${nextOpen ? 'Open' : 'Closed'}.`);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">Shops & Address Directory</h1>
        <p className="text-xs text-neutral-500">
          Review store locality status, fulfilment mode, subscription status, and verify street coordinates.
        </p>
      </div>
      {shops.length === 0 ? (
        <EmptyState title="No shops available" description="Seed demo stores or approve a merchant." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {shops.map((s) => (
            <div key={s.shopId} className="rounded-2xl border border-black/8 bg-white p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold uppercase">
                    <span className="text-[#16A34A]">{s.approvalStatus}</span>
                    <span>·</span>
                    <span className="text-neutral-600">
                      {s.area}, {s.city || 'Pune'} {s.pincode || ''}
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-base font-bold text-[#172019]">{s.name}</h2>
                  <p className="mt-1 text-xs text-neutral-600">{s.address}</p>
                  <p className="mt-1 text-[11px] text-neutral-500">
                    Hours: {s.openTime}–{s.closeTime} · Radius {s.deliveryRadiusKm} km · Mode:{' '}
                    <strong className="text-[#172019]">
                      {s.deliveryMode === 'store_self_delivery'
                        ? 'Option A (Store Self Delivery)'
                        : 'Option B (ZINGO Partner)'}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleShop(s)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    s.isOpen ? 'bg-[#16A34A] text-white' : 'bg-red-50 text-red-600'
                  }`}
                >
                  {s.isOpen ? 'Open' : 'Closed'}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/6 pt-3 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    s.preciseAddressPending ? 'text-amber-700' : 'text-[#16A34A]'
                  }`}
                >
                  <MapPin className="h-3.5 w-3.5" />
                  {s.preciseAddressPending
                    ? 'Locality Verified (Precise Street Address Pending)'
                    : 'Street Address Verified'}
                </span>
                <button
                  type="button"
                  onClick={() => openEditor(s)}
                  className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1 font-semibold text-[#172019] hover:bg-neutral-50"
                >
                  <Edit3 className="h-3 w-3" />
                  Verify / Edit Address
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editShop && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleSaveAddress} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="font-display text-lg font-bold text-[#172019]">
              Verify Store Address · {editShop.name}
            </h2>
            <div>
              <label className="mb-1 block text-xs font-semibold">Street Address</label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-black/15 px-3.5 py-2 text-sm"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">Locality / Area</label>
                <input
                  type="text"
                  required
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className="w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">City</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">PIN Code</label>
                <input
                  type="text"
                  required
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  className="w-full rounded-xl border border-black/15 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Latitude</label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={lat}
                  onChange={(e) => setLat(Number(e.target.value))}
                  className="w-full rounded-xl border border-black/15 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Longitude</label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={lng}
                  onChange={(e) => setLng(Number(e.target.value))}
                  className="w-full rounded-xl border border-black/15 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditShop(null)}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Mark Address Verified'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const AdminCategoriesPage: React.FC<{
  categories: Category[];
  merchants?: MerchantProfile[];
}> = ({ categories, merchants = [] }) => {
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState(categories.length + 1);
  const [saving, setSaving] = useState(false);

  const [visTarget, setVisTarget] = useState<Category | null>(null);
  const [visMode, setVisMode] = useState<CategoryVisibility>('all_merchants');
  const [allowedMerchants, setAllowedMerchants] = useState<string[]>([]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const categoryId = createId('cat');
      const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await setDoc(doc(db, 'categories', categoryId), {
        categoryId,
        name: name.trim(),
        slug,
        description: description.trim(),
        iconName: 'Package',
        visibility: 'all_merchants',
        sortOrder: Number(sortOrder) || 1,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit({
        action: 'CREATE_CATEGORY',
        targetCollection: 'categories',
        targetId: categoryId,
        details: `Created category "${name.trim()}".`,
      });
      setName('');
      setDescription('');
      showToast('success', 'Category created');
    } finally {
      setSaving(false);
    }
  };

  const openVisibilityModal = (c: Category) => {
    setVisTarget(c);
    setVisMode(c.visibility || 'all_merchants');
    setAllowedMerchants(c.allowedMerchantIds || []);
  };

  const saveVisibility = async () => {
    if (!visTarget) return;
    await updateDoc(doc(db, 'categories', visTarget.categoryId), {
      visibility: visMode,
      allowedMerchantIds: visMode === 'selected_merchants' ? allowedMerchants : [],
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit({
      action: 'UPDATE_CATEGORY_VISIBILITY',
      targetCollection: 'categories',
      targetId: visTarget.categoryId,
      details: `Set ${visTarget.name} visibility=${visMode} (${allowedMerchants.length} assigned merchant(s)).`,
    });
    showToast('success', 'Visibility updated', `${visTarget.name} updated.`);
    setVisTarget(null);
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Categories & Merchant Visibility</h1>

      <form onSubmit={handleAdd} className="grid gap-3 rounded-2xl border border-black/8 bg-white p-5 sm:grid-cols-4">
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Category name"
          className="rounded-xl border border-black/12 px-3.5 py-2.5 text-sm"
        />
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short description"
          className="rounded-xl border border-black/12 px-3.5 py-2.5 text-sm sm:col-span-2"
        />
        <div className="flex gap-2">
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            className="w-20 rounded-xl border border-black/12 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019]"
          >
            Add
          </button>
        </div>
      </form>

      <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
        {categories.map((c) => (
          <div key={c.categoryId} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display text-sm font-bold text-[#172019]">
                  #{c.sortOrder} · {c.name}
                </p>
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                    c.visibility === 'selected_merchants'
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-[#F8F9F5] text-neutral-600'
                  }`}
                >
                  {c.visibility === 'selected_merchants'
                    ? `Selected Merchants (${c.allowedMerchantIds?.length || 0})`
                    : 'All Merchants'}
                </span>
              </div>
              <p className="text-neutral-500">{c.description}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openVisibilityModal(c)}
                className="inline-flex items-center gap-1 rounded-lg border border-black/10 px-2.5 py-1.5 font-semibold hover:bg-neutral-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Visibility
              </button>
              <button
                type="button"
                onClick={async () => {
                  await updateDoc(doc(db, 'categories', c.categoryId), {
                    isActive: !c.isActive,
                    updatedAt: serverTimestamp(),
                  });
                  await logAdminAudit({
                    action: 'TOGGLE_CATEGORY',
                    targetCollection: 'categories',
                    targetId: c.categoryId,
                    details: `Toggled category ${c.name} isActive=${!c.isActive}.`,
                  });
                }}
                className={`rounded-lg px-3 py-1.5 font-bold ${
                  c.isActive ? 'bg-[#16A34A]/10 text-[#16A34A]' : 'bg-neutral-100 text-neutral-500'
                }`}
              >
                {c.isActive ? 'Active' : 'Hidden'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteDoc(doc(db, 'categories', c.categoryId));
                  await logAdminAudit({
                    action: 'DELETE_CATEGORY',
                    targetCollection: 'categories',
                    targetId: c.categoryId,
                    details: `Deleted category ${c.name}.`,
                  });
                }}
                aria-label={`Delete ${c.name}`}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {visTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="font-display text-lg font-bold text-[#172019]">
              Visibility · {visTarget.name}
            </h2>
            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="radio"
                  checked={visMode === 'all_merchants'}
                  onChange={() => setVisMode('all_merchants')}
                />
                All Merchants (Global)
              </label>
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="radio"
                  checked={visMode === 'selected_merchants'}
                  onChange={() => setVisMode('selected_merchants')}
                />
                Selected Merchants Only
              </label>
            </div>

            {visMode === 'selected_merchants' && (
              <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-black/10 p-3 text-xs">
                {merchants.length === 0 ? (
                  <p className="text-neutral-500">No merchants available.</p>
                ) : (
                  merchants.map((m) => (
                    <label key={m.merchantId} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={allowedMerchants.includes(m.merchantId)}
                        onChange={(e) => {
                          setAllowedMerchants((prev) =>
                            e.target.checked
                              ? [...prev, m.merchantId]
                              : prev.filter((id) => id !== m.merchantId)
                          );
                        }}
                      />
                      <span>{m.businessName}</span>
                    </label>
                  ))
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVisTarget(null)}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveVisibility}
                className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white"
              >
                Save Visibility
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminProductsInventoryPage: React.FC<{
  products: Product[];
  shops?: Shop[];
  categories?: Category[];
  mode: 'products' | 'inventory';
}> = ({ products, shops = [], categories = [], mode }) => {
  const { showToast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [shopFilter, setShopFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [lowOnly, setLowOnly] = useState(mode === 'inventory');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});

  const shopMap = new Map(shops.map((s) => [s.shopId, s]));

  const filtered = products.filter((p) => {
    const packStr = formatProductPack(p).toLowerCase();
    const shopName = (shopMap.get(p.shopId)?.name || '').toLowerCase();
    const catName = (p.categoryName || '').toLowerCase();
    const q = searchTerm.trim().toLowerCase();
    const matches =
      !q ||
      p.name.toLowerCase().includes(q) ||
      packStr.includes(q) ||
      shopName.includes(q) ||
      catName.includes(q);
    const matchesShop = shopFilter === 'all' || p.shopId === shopFilter;
    const matchesCat = catFilter === 'all' || p.categoryId === catFilter;
    const matchesLow = !lowOnly || isLowStockQuantity(p.stockQuantity);
    return matches && matchesShop && matchesCat && matchesLow;
  });

  const setExactStock = async (p: Product, targetQty: number) => {
    const next = Math.max(0, Math.floor(Number.isFinite(targetQty) ? targetQty : p.stockQuantity));
    if (next === p.stockQuantity) return;

    try {
      await updateDoc(doc(db, 'products', p.productId), {
        stockQuantity: next,
        updatedAt: serverTimestamp(),
      });
      setStockDrafts((prev) => {
        const copy = { ...prev };
        delete copy[p.productId];
        return copy;
      });
      await logAdminAudit({
        action: 'ADMIN_UPDATE_STOCK',
        targetCollection: 'products',
        targetId: p.productId,
        details: `Set inventory stock for ${p.name} from ${p.stockQuantity} to ${next}.`,
      });

      if (isLowStockQuantity(next) && (p.stockQuantity >= LOW_STOCK_THRESHOLD || next === 0)) {
        await triggerLowStockRefillAlert({
          product: p,
          nextStock: next,
          shop: shopMap.get(p.shopId) || null,
        });
        showToast(
          'info',
          'Refill alert sent',
          `${p.name} dropped to ${next} qty (< ${LOW_STOCK_THRESHOLD}). Notification & email queued.`
        );
      } else {
        if (!isLowStockQuantity(next) && isLowStockQuantity(p.stockQuantity)) {
          await resolveLowStockRefillAlerts(p.productId, next);
        }
        showToast('success', 'Inventory updated', `${p.name}: ${next} qty on hand`);
      }
    } catch (err) {
      setStockDrafts((prev) => {
        const copy = { ...prev };
        delete copy[p.productId];
        return copy;
      });
      showToast('error', 'Stock update failed', err instanceof Error ? err.message : 'Unable to update stock.');
    }
  };

  const handleToggleAvailability = async (p: Product) => {
    try {
      await updateDoc(doc(db, 'products', p.productId), {
        isAvailable: !p.isAvailable,
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit({
        action: 'ADMIN_TOGGLE_PRODUCT',
        targetCollection: 'products',
        targetId: p.productId,
        details: `Set ${p.name} availability=${!p.isAvailable}.`,
      });
      showToast('success', 'Product updated', `${p.name} marked ${!p.isAvailable ? 'Active' : 'Disabled'}.`);
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Unable to update availability.');
    }
  };

  const handleDeleteProduct = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'products', deleteTarget.productId));
      await logAdminAudit({
        action: 'ADMIN_DELETE_PRODUCT',
        targetCollection: 'products',
        targetId: deleteTarget.productId,
        details: `Admin deleted product ${deleteTarget.name} (${deleteTarget.shopId}).`,
      });
      showToast('info', 'Product deleted', `${deleteTarget.name} removed.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast('error', 'Delete failed', err instanceof Error ? err.message : 'Unable to delete product.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">
            {mode === 'inventory' ? 'Platform Inventory Control' : 'All Products Catalogue'}
          </h1>
          <p className="text-xs text-neutral-500">
            {filtered.length} of {products.length} SKUs shown · Admin can add, edit, restock, or disable any item.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingProduct(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD600] px-4 py-2.5 text-xs font-bold text-[#172019] hover:bg-[#f2cb00]"
        >
          <Plus className="h-4 w-4" />
          Add Product
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search SKUs, store, category, or unit..."
            className="w-full rounded-xl border border-black/10 bg-white py-2 pl-9 pr-3.5 text-xs"
          />
        </div>

        {shops.length > 0 && (
          <select
            value={shopFilter}
            onChange={(e) => setShopFilter(e.target.value)}
            className="rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-medium text-[#172019]"
          >
            <option value="all">All Stores ({shops.length})</option>
            {shops.map((s) => (
              <option key={s.shopId} value={s.shopId}>
                {s.name}
              </option>
            ))}
          </select>
        )}

        {categories.length > 0 && (
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-medium text-[#172019]"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.categoryId} value={c.categoryId}>
                {c.name}
              </option>
            ))}
          </select>
        )}

        <label className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-semibold">
          <input
            type="checkbox"
            checked={lowOnly}
            onChange={(e) => setLowOnly(e.target.checked)}
            className="h-4 w-4 accent-[#16A34A]"
          />
          Low Stock (&lt; 10)
        </label>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No products match"
          description="Adjust filters or add a new product to a store."
          action={
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setModalOpen(true);
              }}
              className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white"
            >
              Add Product
            </button>
          }
        />
      ) : (
        <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
          {filtered.map((p) => {
            const store = shopMap.get(p.shopId);
            const draftValue = stockDrafts[p.productId] ?? String(p.stockQuantity);
            const isLow = isLowStockQuantity(p.stockQuantity);

            return (
              <div key={p.productId} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <ProductImage src={p.imageUrl} alt={p.name} className="h-12 w-12 shrink-0 rounded-xl" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-display text-sm font-bold text-[#172019]">{p.name}</p>
                      {isLow && (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-red-700">
                          Low Stock
                        </span>
                      )}
                    </div>
                    <p className="text-neutral-500">
                      {formatProductPack(p)} · {p.categoryName || 'General'} ·{' '}
                      <strong className="text-[#172019]">{formatCurrency(p.sellingPrice)}</strong>
                      {p.mrp > p.sellingPrice && (
                        <span className="ml-1 line-through text-neutral-400">{formatCurrency(p.mrp)}</span>
                      )}
                      {store && <span className="ml-1.5 text-neutral-500">· {store.name}</span>}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1 rounded-xl border border-black/10 bg-[#F8F9F5] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        const next = Math.max(0, p.stockQuantity - 1);
                        setStockDrafts((prev) => ({ ...prev, [p.productId]: String(next) }));
                        setExactStock(p, next);
                      }}
                      aria-label={`Decrease stock for ${p.name}`}
                      className="rounded p-1 hover:bg-white"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="number"
                      min="0"
                      aria-label={`Inventory stock for ${p.name}`}
                      value={draftValue}
                      onChange={(e) =>
                        setStockDrafts((prev) => ({ ...prev, [p.productId]: e.target.value }))
                      }
                      onBlur={() => {
                        const parsed = parseInt(draftValue, 10);
                        if (!Number.isNaN(parsed) && parsed !== p.stockQuantity) {
                          setExactStock(p, parsed);
                        } else {
                          setStockDrafts((prev) => ({ ...prev, [p.productId]: String(p.stockQuantity) }));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      className={`w-14 rounded bg-white px-1.5 py-0.5 text-center font-mono text-xs font-bold border border-black/10 ${
                        isLow ? 'text-red-600' : 'text-[#172019]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = p.stockQuantity + 1;
                        setStockDrafts((prev) => ({ ...prev, [p.productId]: String(next) }));
                        setExactStock(p, next);
                      }}
                      aria-label={`Increase stock for ${p.name}`}
                      className="rounded p-1 hover:bg-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {isLow && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = p.stockQuantity + 25;
                        setStockDrafts((prev) => ({ ...prev, [p.productId]: String(next) }));
                        setExactStock(p, next);
                      }}
                      className="rounded-lg bg-[#16A34A]/10 px-2.5 py-1.5 font-bold text-[#16A34A] hover:bg-[#16A34A]/20"
                    >
                      +25 Refill
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleToggleAvailability(p)}
                    className={`rounded-lg px-3 py-1.5 font-bold ${
                      p.isAvailable ? 'bg-[#16A34A]/10 text-[#16A34A]' : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {p.isAvailable ? 'Active' : 'Disabled'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(p);
                      setModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-black/12 bg-white px-3 py-1.5 font-semibold text-[#172019] hover:bg-neutral-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(p)}
                    aria-label={`Delete ${p.name}`}
                    className="rounded-lg p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AdminProductFormModal
        open={modalOpen}
        existing={editingProduct}
        shops={shops}
        categories={categories}
        defaultShopId={shopFilter !== 'all' ? shopFilter : shops[0]?.shopId || ''}
        onClose={() => {
          setModalOpen(false);
          setEditingProduct(null);
        }}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete product?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.name}" from ${shopMap.get(deleteTarget.shopId)?.name || deleteTarget.shopId}?`
            : ''
        }
        confirmLabel="Delete Product"
        tone="danger"
        onConfirm={handleDeleteProduct}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
