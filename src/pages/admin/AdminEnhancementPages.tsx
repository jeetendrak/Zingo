import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Database,
  FolderPlus,
  Landmark,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { createAppNotification } from '../../lib/alerts';
import { createId, logAdminAudit } from '../../lib/firestore';
import {
  clearDemoEcosystem,
  resetDemoInventory,
  resetDemoOrders,
  seedDemoEcosystem,
} from '../../services/seedService';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { EmptyState } from '../../components/common/StateViews';
import type {
  Category,
  CategoryRequest,
  CategoryVisibility,
  DeliveryPartnerProfile,
  FinancialLedgerEntry,
  MerchantProfile,
  Order,
  PlatformSettings,
  PlatformUpiConfig,
  Product,
  SettlementStatus,
  Shop,
} from '../../types';

export const AdminCategoryRequestsPage: React.FC<{
  requests: CategoryRequest[];
  categories: Category[];
  merchants: MerchantProfile[];
}> = ({ requests, categories, merchants }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [reviewReq, setReviewReq] = useState<CategoryRequest | null>(null);
  const [approvedName, setApprovedName] = useState('');
  const [parentCatId, setParentCatId] = useState('');
  const [visibility, setVisibility] = useState<CategoryVisibility>('selected_merchants');
  const [allowedMerchantIds, setAllowedMerchantIds] = useState<string[]>([]);
  const [adminNotes, setAdminNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const openReview = (req: CategoryRequest) => {
    setReviewReq(req);
    setApprovedName(req.requestedName);
    setParentCatId(req.suggestedParentCategoryId || '');
    setVisibility(req.visibility || 'selected_merchants');
    setAllowedMerchantIds(
      req.allowedMerchantIds?.length ? req.allowedMerchantIds : [req.merchantId]
    );
    setAdminNotes(req.adminNotes || '');
  };

  const handleApprove = async () => {
    if (!reviewReq || !approvedName.trim() || !user) return;
    const normalized = approvedName.trim().toLowerCase();
    const duplicate = categories.find(
      (c) => c.name.trim().toLowerCase() === normalized
    );
    if (duplicate) {
      showToast(
        'error',
        'Duplicate category',
        `"${duplicate.name}" already exists. Reject this request or choose a distinct name.`
      );
      return;
    }

    setSaving(true);
    try {
      const categoryId = createId('cat');
      const slug = approvedName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const assignedList =
        visibility === 'selected_merchants'
          ? Array.from(new Set([reviewReq.merchantId, ...allowedMerchantIds]))
          : [];

      const batch = writeBatch(db);
      batch.set(doc(db, 'categories', categoryId), {
        categoryId,
        name: approvedName.trim(),
        slug: slug || categoryId,
        description:
          reviewReq.description || `Merchant-requested category approved for ${reviewReq.merchantName}.`,
        iconName: reviewReq.iconName || 'Package',
        ...(parentCatId ? { parentCategoryId: parentCatId } : {}),
        visibility,
        ...(visibility === 'selected_merchants' ? { allowedMerchantIds: assignedList } : {}),
        requestedByMerchantId: reviewReq.merchantId,
        sortOrder: categories.length + 1,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'categoryRequests', reviewReq.requestId), {
        status: 'approved',
        visibility,
        allowedMerchantIds: assignedList,
        ...(parentCatId ? { assignedParentCategoryId: parentCatId } : {}),
        approvedCategoryId: categoryId,
        ...(adminNotes.trim() ? { adminNotes: adminNotes.trim() } : {}),
        reviewedBy: user.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await createAppNotification({
        userId: reviewReq.merchantOwnerId,
        title: `Category Approved: ${approvedName.trim()}`,
        message: `Your requested category "${approvedName.trim()}" is now live (${
          visibility === 'selected_merchants' ? 'assigned to your store' : 'global catalogue'
        }).`,
        type: 'system',
      });
      await logAdminAudit({
        action: 'APPROVE_CATEGORY_REQUEST',
        targetCollection: 'categoryRequests',
        targetId: reviewReq.requestId,
        details: `Approved category "${approvedName.trim()}" (${visibility}, ${assignedList.length} merchant(s)).`,
      });
      showToast('success', 'Category approved & live', `"${approvedName.trim()}" created.`);
      setReviewReq(null);
    } catch (err) {
      showToast('error', 'Approval failed', err instanceof Error ? err.message : 'Unable to approve.');
    } finally {
      setSaving(false);
    }
  };

  const handleReject = async (req: CategoryRequest) => {
    if (!user) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'categoryRequests', req.requestId), {
        status: 'rejected',
        adminNotes: adminNotes.trim() || 'Duplicate or unsupported category request.',
        reviewedBy: user.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await createAppNotification({
        userId: req.merchantOwnerId,
        title: `Category Request Update: ${req.requestedName}`,
        message: adminNotes.trim() || `Your request for "${req.requestedName}" was declined.`,
        type: 'system',
      });
      await logAdminAudit({
        action: 'REJECT_CATEGORY_REQUEST',
        targetCollection: 'categoryRequests',
        targetId: req.requestId,
        details: `Rejected request "${req.requestedName}" from ${req.merchantName}.`,
      });
      showToast('info', 'Request rejected');
      setReviewReq(null);
    } finally {
      setSaving(false);
    }
  };

  const filtered = requests.filter((r) => filter === 'all' || r.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">
            Merchant Category Requests
          </h1>
          <p className="text-xs text-neutral-500">
            Approve new product categories and scope visibility either to all merchants or selected stores only.
          </p>
        </div>

        <div className="flex gap-1 rounded-xl border border-black/10 bg-white p-1 text-xs font-semibold">
          {(['pending', 'approved', 'rejected', 'all'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={`rounded-lg px-3 py-1.5 capitalize ${
                filter === t ? 'bg-[#172019] text-white' : 'text-neutral-600'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={`No ${filter} category requests`}
          description="Requests submitted by merchants during product creation appear here."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => (
            <div
              key={req.requestId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`font-bold uppercase ${
                      req.status === 'approved'
                        ? 'text-[#16A34A]'
                        : req.status === 'pending'
                        ? 'text-amber-600'
                        : 'text-red-600'
                    }`}
                  >
                    {req.status}
                  </span>
                  <span>·</span>
                  <span className="font-semibold text-[#172019]">{req.merchantName}</span>
                  <span>·</span>
                  <span className="text-neutral-500">{formatDateTime(req.createdAt)}</span>
                </div>
                <h2 className="mt-1 flex items-center gap-1.5 font-display text-base font-bold text-[#172019]">
                  <FolderPlus className="h-4 w-4 text-[#16A34A]" />
                  {req.requestedName}
                </h2>
                {req.description && (
                  <p className="mt-0.5 text-xs text-neutral-600">{req.description}</p>
                )}
                {req.adminNotes && (
                  <p className="mt-1 text-[11px] text-neutral-500">Admin note: {req.adminNotes}</p>
                )}
              </div>

              {req.status === 'pending' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openReview(req)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Review & Approve
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {reviewReq && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="font-display text-lg font-bold text-[#172019]">
              Review Category Request · {reviewReq.merchantName}
            </h2>

            <div>
              <label className="mb-1 block text-xs font-semibold">Final Category Name</label>
              <input
                type="text"
                value={approvedName}
                onChange={(e) => setApprovedName(e.target.value)}
                className="w-full rounded-xl border border-black/15 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Parent Category (Optional)</label>
              <select
                value={parentCatId}
                onChange={(e) => setParentCatId(e.target.value)}
                className="w-full rounded-xl border border-black/15 px-3.5 py-2 text-sm"
              >
                <option value="">Top-level Category</option>
                {categories.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 rounded-xl border border-black/10 bg-[#F8F9F5] p-3 text-xs">
              <p className="font-bold text-[#172019]">Category Visibility Scope</p>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={visibility === 'selected_merchants'}
                  onChange={() => setVisibility('selected_merchants')}
                />
                Selected Merchants Only (Recommended for specialized stores like Stationery)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={visibility === 'all_merchants'}
                  onChange={() => setVisibility('all_merchants')}
                />
                All Merchants (Global Platform Category)
              </label>

              {visibility === 'selected_merchants' && (
                <div className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-black/10 bg-white p-2.5">
                  {merchants.map((m) => (
                    <label key={m.merchantId} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={
                          m.merchantId === reviewReq.merchantId ||
                          allowedMerchantIds.includes(m.merchantId)
                        }
                        onChange={(e) => {
                          setAllowedMerchantIds((prev) =>
                            e.target.checked
                              ? [...prev, m.merchantId]
                              : prev.filter((id) => id !== m.merchantId)
                          );
                        }}
                      />
                      <span>{m.businessName}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Admin Review Notes</label>
              <input
                type="text"
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Notes visible to merchant..."
                className="w-full rounded-xl border border-black/15 px-3.5 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReviewReq(null)}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleReject(reviewReq)}
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-4 py-2 text-xs font-bold text-red-600"
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject
              </button>
              <button
                type="button"
                disabled={saving || !approvedName.trim()}
                onClick={handleApprove}
                className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Approve & Publish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const DEFAULT_UPI_CONFIG: PlatformUpiConfig = {
  subscriptionUpi: {
    upiId: 'zingo.subscriptions@okicici',
    displayName: 'ZINGO Merchant Subscriptions',
    qrUrl: '',
    isActive: true,
    notes: 'Include your Merchant ID in remarks before submitting UTR reference.',
  },
  customerOrderUpi: {
    upiId: 'zingo.orders@okicici',
    displayName: 'ZINGO Customer Collections',
    qrUrl: '',
    isActive: false,
    notes: 'Reference UPI configuration only; checkout currently runs Cash on Delivery (COD).',
  },
  settlementConfig: {
    settlementMode: 'manual_upi_bank',
    payoutWindowHours: 24,
    payoutReferencePrefix: 'ZNG-STL',
    isActive: true,
    notes: 'Tracked via Settlements Ledger on Firebase Spark free plan.',
  },
};

export const AdminPaymentSettingsPage: React.FC<{ settings: PlatformSettings }> = ({
  settings,
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [globalCodEnabled, setGlobalCodEnabled] = useState<boolean>(
    settings.globalCodEnabled ?? true
  );
  const [globalUpiEnabled, setGlobalUpiEnabled] = useState<boolean>(
    settings.globalUpiEnabled ?? true
  );
  const [upiConfig, setUpiConfig] = useState<PlatformUpiConfig>(
    settings.upiConfig || DEFAULT_UPI_CONFIG
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setGlobalCodEnabled(settings.globalCodEnabled ?? true);
    setGlobalUpiEnabled(settings.globalUpiEnabled ?? true);
    setUpiConfig(settings.upiConfig || DEFAULT_UPI_CONFIG);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalCodEnabled && !globalUpiEnabled) {
      showToast('error', 'Select at least one payment method', 'Enable COD, UPI, or both globally.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'settings', 'platform'),
        {
          settingId: 'platform',
          deliveryFee: settings.deliveryFee,
          freeDeliveryThreshold: settings.freeDeliveryThreshold,
          platformFee: settings.platformFee,
          taxRatePercent: settings.taxRatePercent,
          commissionPercent: settings.commissionPercent,
          partnerBaseEarning: settings.partnerBaseEarning,
          minOrderValue: settings.minOrderValue,
          monthlySubscriptionPrice: settings.monthlySubscriptionPrice ?? 500,
          trialDurationDays: settings.trialDurationDays ?? 7,
          onlinePaymentsEnabled: globalUpiEnabled,
          globalCodEnabled,
          globalUpiEnabled,
          autoSettlementsEnabled: false,
          upiConfig,
          updatedBy: user?.uid || '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await logAdminAudit({
        action: 'UPDATE_UPI_PAYMENT_SETTINGS',
        targetCollection: 'settings',
        targetId: 'platform',
        details: `Updated Admin payment settings (globalCOD=${globalCodEnabled}, globalUPI=${globalUpiEnabled}, subUpi=${upiConfig.subscriptionUpi.upiId}, orderUpi=${upiConfig.customerOrderUpi.upiId}).`,
      });
      showToast('success', 'Payment & UPI configuration saved');
    } catch (err) {
      showToast('error', 'Save failed', err instanceof Error ? err.message : 'Unable to save UPI config.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">
          Payment Settings · COD, UPI &amp; Merchant Controls
        </h1>
        <p className="text-xs text-neutral-500">
          Super Admin exclusively controls global COD/UPI availability and merchant-wise payment permissions.
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-bold">Admin-Controlled Checkout &amp; UPI Verification</p>
          <p className="mt-0.5">
            Enable or restrict <strong>COD</strong> and <strong>UPI</strong> platform-wide below, or set merchant-specific payment permissions inside <strong>Merchants &amp; Verification</strong>. Paid UPI orders lock customer cancellation automatically.
          </p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        <section className="rounded-2xl border border-black/8 bg-white p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-[#172019]">
            Global Checkout Payment Methods (Admin Only)
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-black/12 p-3.5 text-xs">
              <input
                type="checkbox"
                checked={globalCodEnabled}
                onChange={(e) => setGlobalCodEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#16A34A]"
              />
              <div>
                <p className="font-bold text-[#172019]">Cash on Delivery (COD)</p>
                <p className="text-neutral-500">Allow customers to pay cash or UPI on delivery handover.</p>
              </div>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-black/12 p-3.5 text-xs">
              <input
                type="checkbox"
                checked={globalUpiEnabled}
                onChange={(e) => setGlobalUpiEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#16A34A]"
              />
              <div>
                <p className="font-bold text-[#172019]">Instant UPI Prepayment</p>
                <p className="text-neutral-500">Allow customers to pay via UPI at checkout (cancellation locked after payment).</p>
              </div>
            </label>
          </div>
        </section>

        {/* 1. Merchant Subscription UPI */}
        <section className="rounded-2xl border border-black/8 bg-white p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#172019]">
              <CreditCard className="h-4 w-4 text-[#16A34A]" />
              1. Merchant Subscription Collection UPI
            </h2>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={upiConfig.subscriptionUpi.isActive}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    subscriptionUpi: { ...p.subscriptionUpi, isActive: e.target.checked },
                  }))
                }
              />
              Active
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">UPI ID / VPA</label>
              <input
                type="text"
                value={upiConfig.subscriptionUpi.upiId}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    subscriptionUpi: { ...p.subscriptionUpi, upiId: e.target.value },
                  }))
                }
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Payee Display Name</label>
              <input
                type="text"
                value={upiConfig.subscriptionUpi.displayName}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    subscriptionUpi: { ...p.subscriptionUpi, displayName: e.target.value },
                  }))
                }
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Merchant Payment Instructions</label>
            <input
              type="text"
              value={upiConfig.subscriptionUpi.notes || ''}
              onChange={(e) =>
                setUpiConfig((p) => ({
                  ...p,
                  subscriptionUpi: { ...p.subscriptionUpi, notes: e.target.value },
                }))
              }
              className="w-full rounded-xl border border-black/12 px-3.5 py-2 text-xs"
            />
          </div>
        </section>

        {/* 2. Customer Order Collection UPI */}
        <section className="rounded-2xl border border-black/8 bg-white p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#172019]">
              2. Customer Order UPI (COD Reference / Future Online Gateway)
            </h2>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={upiConfig.customerOrderUpi.isActive}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    customerOrderUpi: { ...p.customerOrderUpi, isActive: e.target.checked },
                  }))
                }
              />
              Display UPI at Delivery
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Order Collection UPI ID</label>
              <input
                type="text"
                value={upiConfig.customerOrderUpi.upiId}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    customerOrderUpi: { ...p.customerOrderUpi, upiId: e.target.value },
                  }))
                }
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Payee Display Name</label>
              <input
                type="text"
                value={upiConfig.customerOrderUpi.displayName}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    customerOrderUpi: { ...p.customerOrderUpi, displayName: e.target.value },
                  }))
                }
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 text-xs"
              />
            </div>
          </div>
        </section>

        {/* 3. Merchant Settlement Payout Config */}
        <section className="rounded-2xl border border-black/8 bg-white p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-[#172019]">
            3. Merchant Settlement Reconciliation Rules
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Settlement Mode</label>
              <input
                type="text"
                value={upiConfig.settlementConfig.settlementMode}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    settlementConfig: { ...p.settlementConfig, settlementMode: e.target.value },
                  }))
                }
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Target Window (Hours)</label>
              <input
                type="number"
                value={upiConfig.settlementConfig.payoutWindowHours}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    settlementConfig: {
                      ...p.settlementConfig,
                      payoutWindowHours: Number(e.target.value) || 24,
                    },
                  }))
                }
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Payout Reference Prefix</label>
              <input
                type="text"
                value={upiConfig.settlementConfig.payoutReferencePrefix}
                onChange={(e) =>
                  setUpiConfig((p) => ({
                    ...p,
                    settlementConfig: {
                      ...p.settlementConfig,
                      payoutReferencePrefix: e.target.value,
                    },
                  }))
                }
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 font-mono text-xs"
              />
            </div>
          </div>
        </section>

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-[#16A34A] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {saving ? 'Saving UPI Settings...' : 'Save UPI Configuration'}
        </button>
      </form>
    </div>
  );
};

export const AdminSettlementsPage: React.FC<{
  ledger: FinancialLedgerEntry[];
}> = ({ ledger }) => {
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<'all' | SettlementStatus>('all');
  const [editEntry, setEditEntry] = useState<FinancialLedgerEntry | null>(null);
  const [nextStatus, setNextStatus] = useState<SettlementStatus>('scheduled');
  const [payoutRef, setPayoutRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const summary = ledger.reduce(
    (acc, e) => {
      acc.gross += e.grossAmount || 0;
      acc.payable += e.merchantPayable || 0;
      acc.commission += e.platformCommission || 0;
      acc.refunds += e.refundAmount || 0;
      if (e.settlementStatus === 'pending' || e.settlementStatus === 'eligible') {
        acc.pending += e.merchantPayable || 0;
      } else if (e.settlementStatus === 'scheduled' || e.settlementStatus === 'processing') {
        acc.scheduled += e.merchantPayable || 0;
      } else if (e.settlementStatus === 'completed') {
        acc.completed += e.merchantPayable || 0;
      } else if (e.settlementStatus === 'failed' || e.settlementStatus === 'on_hold') {
        acc.onHold += e.merchantPayable || 0;
      }
      return acc;
    },
    {
      gross: 0,
      payable: 0,
      commission: 0,
      refunds: 0,
      pending: 0,
      scheduled: 0,
      completed: 0,
      onHold: 0,
    }
  );

  const filtered = ledger.filter(
    (e) => statusFilter === 'all' || e.settlementStatus === statusFilter
  );

  const handleUpdateSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEntry) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'financialLedger', editEntry.entryId), {
        settlementStatus: nextStatus,
        ...(payoutRef.trim() ? { payoutReference: payoutRef.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(nextStatus === 'scheduled' ? { settlementScheduledAt: serverTimestamp() } : {}),
        ...(nextStatus === 'completed' ? { settledAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      });
      if (editEntry.orderId) {
        batch.update(doc(db, 'orders', editEntry.orderId), {
          settlementStatus: nextStatus,
          ...(payoutRef.trim() ? { settlementId: payoutRef.trim() } : {}),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await logAdminAudit({
        action: 'UPDATE_SETTLEMENT_STATUS',
        targetCollection: 'financialLedger',
        targetId: editEntry.entryId,
        details: `Updated ledger ${editEntry.entryId} (order #${editEntry.orderId.slice(-6).toUpperCase()}) to ${nextStatus}${payoutRef.trim() ? ` ref=${payoutRef.trim()}` : ''}.`,
      });
      showToast('success', 'Settlement status updated');
      setEditEntry(null);
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Unable to update.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">
            Financial Settlements Ledger
          </h1>
          <p className="text-xs text-neutral-500">
            Track gross collections, platform commission, merchant payables, and manual payout states. Automated bank transfers remain disabled on the free Spark plan.
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | SettlementStatus)}
          className="rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold"
        >
          <option value="all">All Entries ({ledger.length})</option>
          {['pending', 'eligible', 'scheduled', 'processing', 'completed', 'failed', 'on_hold', 'reversed'].map(
            (st) => (
              <option key={st} value={st}>
                {st.replace(/_/g, ' ')}
              </option>
            )
          )}
        </select>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-black/8 bg-white p-4">
          <p className="text-xs font-semibold text-neutral-500">Gross Order Collections</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#172019]">
            {formatCurrency(summary.gross)}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500">
            Commission: {formatCurrency(summary.commission)}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-4">
          <p className="text-xs font-semibold text-neutral-500">Pending / Eligible Payable</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-700">
            {formatCurrency(summary.pending)}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500">
            Scheduled/Processing: {formatCurrency(summary.scheduled)}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-4">
          <p className="text-xs font-semibold text-neutral-500">Completed Payouts</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#16A34A]">
            {formatCurrency(summary.completed)}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500">Verified settled total</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-4">
          <p className="text-xs font-semibold text-neutral-500">On Hold / Refunds</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-red-600">
            {formatCurrency(summary.onHold)}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500">
            Refund adjustments: {formatCurrency(summary.refunds)}
          </p>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No ledger entries match filter"
          description="Financial ledger rows are written atomically whenever an order is placed."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-black/8 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-black/8 bg-[#F8F9F5] text-neutral-600">
              <tr>
                <th className="px-4 py-3 font-bold">Order / Store</th>
                <th className="px-4 py-3 font-bold">Gross</th>
                <th className="px-4 py-3 font-bold">Commission</th>
                <th className="px-4 py-3 font-bold">Merchant Payable</th>
                <th className="px-4 py-3 font-bold">Settlement Status</th>
                <th className="px-4 py-3 font-bold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6">
              {filtered.map((entry) => (
                <tr key={entry.entryId}>
                  <td className="px-4 py-3">
                    <p className="font-mono font-bold text-[#172019]">
                      #{entry.orderId.slice(-6).toUpperCase()}
                    </p>
                    <p className="text-neutral-500">{entry.shopName}</p>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold">
                    {formatCurrency(entry.grossAmount)}
                  </td>
                  <td className="px-4 py-3 font-mono text-neutral-600">
                    {formatCurrency(entry.platformCommission)}
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-[#16A34A]">
                    {formatCurrency(entry.merchantPayable)}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-md bg-[#F8F9F5] px-2 py-0.5 font-bold uppercase text-[#172019]">
                      {entry.settlementStatus.replace(/_/g, ' ')}
                    </span>
                    {entry.payoutReference && (
                      <p className="mt-0.5 font-mono text-[10px] text-neutral-500">
                        Ref: {entry.payoutReference}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => {
                        setEditEntry(entry);
                        setNextStatus(entry.settlementStatus);
                        setPayoutRef(entry.payoutReference || '');
                        setNotes(entry.notes || '');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 font-semibold hover:bg-neutral-50"
                    >
                      <Landmark className="h-3.5 w-3.5" />
                      Update
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editEntry && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleUpdateSettlement} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="font-display text-lg font-bold text-[#172019]">
              Update Settlement · #{editEntry.orderId.slice(-6).toUpperCase()}
            </h2>
            <div>
              <label className="mb-1 block text-xs font-semibold">Settlement Status</label>
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as SettlementStatus)}
                className="w-full rounded-xl border border-black/15 px-3.5 py-2 text-sm"
              >
                {['pending', 'eligible', 'scheduled', 'processing', 'completed', 'failed', 'on_hold', 'reversed'].map(
                  (st) => (
                    <option key={st} value={st}>
                      {st.replace(/_/g, ' ')}
                    </option>
                  )
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Payout Reference / UTR</label>
              <input
                type="text"
                value={payoutRef}
                onChange={(e) => setPayoutRef(e.target.value)}
                placeholder="e.g., ZNG-STL-2026-0041"
                className="w-full rounded-xl border border-black/15 px-3.5 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-black/15 px-3.5 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditEntry(null)}
                className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#16A34A] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Updating...' : 'Save Settlement'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const AdminDemoManagementPage: React.FC<{
  shops: Shop[];
  merchants: MerchantProfile[];
  partners: DeliveryPartnerProfile[];
  products: Product[];
  orders: Order[];
}> = ({ shops, merchants, partners, products, orders }) => {
  const { showToast } = useToast();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const countSplit = <T extends { isDemo?: boolean }>(items: T[]) => ({
    demo: items.filter((i) => Boolean(i.isDemo)).length,
    live: items.filter((i) => !i.isDemo).length,
  });

  const shopCounts = countSplit(shops);
  const merchantCounts = countSplit(merchants);
  const partnerCounts = countSplit(partners);
  const productCounts = countSplit(products);
  const orderCounts = countSplit(orders);

  const runAction = async (label: string, fn: () => Promise<unknown>, successTitle: string) => {
    setBusyAction(label);
    try {
      await fn();
      showToast('success', successTitle);
    } catch (err) {
      showToast('error', `${label} failed`, err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">
          Pune Demo Data Console
        </h1>
        <p className="text-xs text-neutral-500">
          Admin-triggered, idempotent Pune demo seeding and safe cleanup. All demo items are isolated with <code className="font-mono">isDemo: true</code>.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: 'Shops', counts: shopCounts },
          { label: 'Merchants', counts: merchantCounts },
          { label: 'Delivery Partners', counts: partnerCounts },
          { label: 'Products', counts: productCounts },
          { label: 'Orders', counts: orderCounts },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-black/8 bg-white p-4">
            <p className="text-xs font-semibold text-neutral-500">{card.label}</p>
            <p className="mt-1 font-mono text-xl font-extrabold text-[#172019]">
              {card.counts.demo} demo
            </p>
            <p className="text-[11px] text-[#16A34A] font-semibold">
              {card.counts.live} live production
            </p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-[#172019]">Lifecycle Actions</h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'seed',
                seedDemoEcosystem,
                'Pune demo ecosystem seeded cleanly (5 stores, 5 riders, unique SKUs).'
              )
            }
            className="inline-flex items-center gap-2 rounded-xl bg-[#FFD600] px-4 py-2.5 text-xs font-bold text-[#172019] disabled:opacity-50"
          >
            <Database className="h-4 w-4" />
            {busyAction === 'seed' ? 'Seeding Pune Demo...' : 'Seed / Re-seed Pune Demo Ecosystem'}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'resetInventory',
                resetDemoInventory,
                'Demo product stock levels reset to initial demo quantities.'
              )
            }
            className="inline-flex items-center gap-2 rounded-xl border border-black/12 bg-white px-4 py-2.5 text-xs font-bold text-[#172019] disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" />
            {busyAction === 'resetInventory' ? 'Resetting...' : 'Reset Demo Inventory'}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runAction(
                'resetOrders',
                resetDemoOrders,
                'Cleared demo orders & demo ledger entries while keeping live orders intact.'
              )
            }
            className="inline-flex items-center gap-2 rounded-xl border border-black/12 bg-white px-4 py-2.5 text-xs font-bold text-[#172019] disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" />
            {busyAction === 'resetOrders' ? 'Clearing Orders...' : 'Reset Demo Orders'}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            Clear All Demo Data
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-6 text-xs text-neutral-700 space-y-2">
        <h2 className="font-display text-base font-bold text-[#172019]">
          Pune Demo Dataset Specification & Portal Roles
        </h2>
        <p>
          <strong>5 Fictional Pune Stores:</strong> M G Mart (Sus Gaon · ZINGO Partner), Dhanashree Super Market (Pashan · Store Self Delivery), Mamta Stationary (Sus Gaon · ZINGO Partner + Exclusive Stationery Categories), Prasanna Market (Pashan · Store Self Delivery), and Balaji Store (Sutarwadi · ZINGO Partner).
        </p>
        <p>
          <strong>5 Fictional Pune Delivery Riders:</strong> Zingo Rider 01 – Baner Zone through 05 – Viman Nagar Zone (<code className="font-mono">@zingo.local</code> simulated GPS coordinates).
        </p>
        <p>
          <strong>Super Admin Security:</strong> Restricted strictly to <code className="font-mono">jeetendrakulkarni1@gmail.com</code> (enforced by Firebase Auth + Firestore Security Rules).
        </p>
      </div>

      <ConfirmModal
        open={confirmClear}
        title="Clear all isDemo records?"
        description="Deletes only records tagged with isDemo: true (demo shops, demo products, demo merchants, demo partners, demo categories, demo orders, demo alerts). Real customer & merchant data is preserved."
        confirmLabel="Clear Demo Data"
        tone="danger"
        loading={busyAction === 'clear'}
        onConfirm={async () => {
          await runAction('clear', clearDemoEcosystem, 'All demo records removed cleanly.');
          setConfirmClear(false);
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
};
