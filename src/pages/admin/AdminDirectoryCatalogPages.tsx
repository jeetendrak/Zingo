import React, { useState } from 'react';
import {
  CheckCircle2,
  Minus,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { isLowStockQuantity, LOW_STOCK_THRESHOLD, resolveLowStockRefillAlerts, triggerLowStockRefillAlert } from '../../lib/alerts';
import { createId, logAdminAudit } from '../../lib/firestore';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { ProductImage } from '../../components/common/ProductImage';
import { EmptyState } from '../../components/common/StateViews';
import type {
  Category,
  DeliveryPartnerProfile,
  MerchantProfile,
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
}> = ({ merchants, shops }) => {
  const { showToast } = useToast();
  const [rejectTarget, setRejectTarget] = useState<MerchantProfile | null>(null);
  const [reason, setReason] = useState('');

  const updateMerchantApproval = async (
    m: MerchantProfile,
    next: 'approved' | 'rejected' | 'suspended',
    rejectionReason?: string
  ) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'merchants', m.merchantId), {
      approvalStatus: next,
      ...(rejectionReason ? { rejectionReason } : {}),
      updatedAt: serverTimestamp(),
    });

    const ownedShops = shops.filter((s) => s.merchantId === m.merchantId);
    for (const s of ownedShops) {
      batch.update(doc(db, 'shops', s.shopId), {
        approvalStatus: next,
        ...(next === 'approved' ? { isOpen: true } : { isOpen: false }),
        updatedAt: serverTimestamp(),
      });
    }

    if (next === 'approved' && !m.isDemo) {
      batch.update(doc(db, 'users', m.ownerId), {
        role: 'merchant',
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await logAdminAudit({
      action: `MERCHANT_${next.toUpperCase()}`,
      targetCollection: 'merchants',
      targetId: m.merchantId,
      details: `Set merchant ${m.businessName} to ${next}${rejectionReason ? ` (${rejectionReason})` : ''}.`,
    });
    showToast('success', 'Merchant updated', `${m.businessName} is now ${next}.`);
    setRejectTarget(null);
    setReason('');
  };

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Merchants Management</h1>

      {merchants.length === 0 ? (
        <EmptyState title="No merchants registered" description="Merchant applications appear here for approval." />
      ) : (
        <div className="space-y-3">
          {merchants.map((m) => (
            <div
              key={m.merchantId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5"
            >
              <div>
                <div className="flex items-center gap-2 text-xs">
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
                </div>
                <h2 className="mt-1 font-display text-base font-bold text-[#172019]">
                  {m.businessName}
                </h2>
                <p className="text-xs text-neutral-600">
                  Owner: {m.ownerName} · {m.email} · {m.phone}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {m.approvalStatus !== 'approved' && (
                  <button
                    type="button"
                    onClick={() => updateMerchantApproval(m, 'approved')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve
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
                {m.approvalStatus === 'approved' && (
                  <button
                    type="button"
                    onClick={() => updateMerchantApproval(m, 'suspended', 'Suspended by Super Admin')}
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
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold uppercase text-[#16A34A]">{p.approvalStatus}</span>
                  <span>·</span>
                  <span>{p.isOnline ? '● Online' : '○ Offline'}</span>
                  <span>·</span>
                  <span className="capitalize">{p.vehicleType.replace(/_/g, ' ')} ({p.vehicleNumber})</span>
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
      <h1 className="font-display text-2xl font-bold text-[#172019]">Shops Directory</h1>
      {shops.length === 0 ? (
        <EmptyState title="No shops available" description="Seed demo stores or approve a merchant." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {shops.map((s) => (
            <div key={s.shopId} className="rounded-2xl border border-black/8 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase text-[#16A34A]">
                    {s.approvalStatus} · {s.area}
                  </p>
                  <h2 className="mt-1 font-display text-base font-bold text-[#172019]">{s.name}</h2>
                  <p className="mt-1 text-xs text-neutral-600">{s.address}</p>
                  <p className="mt-1 text-[11px] text-neutral-500">
                    Hours: {s.openTime}–{s.closeTime} · Radius {s.deliveryRadiusKm} km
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminCategoriesPage: React.FC<{ categories: Category[] }> = ({ categories }) => {
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState(categories.length + 1);
  const [saving, setSaving] = useState(false);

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

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Categories Management</h1>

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
          <div key={c.categoryId} className="flex items-center justify-between gap-4 p-4 text-xs">
            <div>
              <p className="font-display text-sm font-bold text-[#172019]">
                #{c.sortOrder} · {c.name}
              </p>
              <p className="text-neutral-500">{c.description}</p>
            </div>
            <div className="flex items-center gap-2">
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
    </div>
  );
};

export const AdminProductsInventoryPage: React.FC<{
  products: Product[];
  mode: 'products' | 'inventory';
}> = ({ products, mode }) => {
  const { showToast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [lowOnly, setLowOnly] = useState(mode === 'inventory');

  const filtered = products.filter((p) => {
    const matches = !searchTerm || p.name.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesLow = !lowOnly || isLowStockQuantity(p.stockQuantity);
    return matches && matchesLow;
  });

  const adjustStock = async (p: Product, delta: number) => {
    const next = Math.max(0, p.stockQuantity + delta);
    await updateDoc(doc(db, 'products', p.productId), {
      stockQuantity: next,
      updatedAt: serverTimestamp(),
    });
    if (isLowStockQuantity(next) && (p.stockQuantity >= LOW_STOCK_THRESHOLD || next === 0)) {
      await triggerLowStockRefillAlert({ product: p, nextStock: next });
      showToast('info', 'Refill alert sent', `${p.name} dropped to ${next} qty (< ${LOW_STOCK_THRESHOLD}). Notification & email queued.`);
    } else {
      if (!isLowStockQuantity(next) && isLowStockQuantity(p.stockQuantity)) {
        await resolveLowStockRefillAlerts(p.productId, next);
      }
      showToast('success', 'Stock adjusted', `${p.name}: ${next} left`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-[#172019]">
          {mode === 'inventory' ? 'Platform Inventory Control' : 'All Products Catalogue'}
        </h1>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => setLowOnly(e.target.checked)}
              className="h-4 w-4 accent-[#16A34A]"
            />
            Low Stock (&lt; 10)
          </label>
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search SKUs..."
            className="rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No products match" description="Adjust search or low-stock filter." />
      ) : (
        <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
          {filtered.map((p) => (
            <div key={p.productId} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
              <div className="flex items-center gap-3 min-w-0">
                <ProductImage src={p.imageUrl} alt={p.name} className="h-12 w-12 shrink-0 rounded-xl" />
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold text-[#172019]">{p.name}</p>
                  <p className="text-neutral-500">
                    {p.unit} · {p.categoryName} · {formatCurrency(p.sellingPrice)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 rounded-xl border border-black/10 bg-[#F8F9F5] p-1">
                  <button type="button" onClick={() => adjustStock(p, -1)} className="rounded p-1 hover:bg-white">
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className={`min-w-[46px] text-center font-mono font-bold ${isLowStockQuantity(p.stockQuantity) ? 'text-red-600' : ''}`}>
                    {p.stockQuantity} qty
                  </span>
                  <button type="button" onClick={() => adjustStock(p, 1)} className="rounded p-1 hover:bg-white">
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateDoc(doc(db, 'products', p.productId), {
                      isAvailable: !p.isAvailable,
                      updatedAt: serverTimestamp(),
                    })
                  }
                  className={`rounded-lg px-3 py-1.5 font-bold ${
                    p.isAvailable ? 'bg-[#16A34A]/10 text-[#16A34A]' : 'bg-red-50 text-red-600'
                  }`}
                >
                  {p.isAvailable ? 'Active' : 'Disabled'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
