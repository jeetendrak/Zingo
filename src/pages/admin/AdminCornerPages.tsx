import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Edit3,
  Eye,
  KeyRound,
  Lock,
  Mail,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  ALL_ADMIN_PERMISSIONS,
  DESIGNATED_SUPER_ADMIN_EMAIL,
  isDesignatedSuperAdminEmail,
  sendPasswordReset,
} from '../../lib/auth';
import { createId, logAdminAudit } from '../../lib/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency, formatDateTime } from '../../utils/geo';
import { ConfirmModal } from '../../components/common/ConfirmModal';
import { EmptyState } from '../../components/common/StateViews';
import type {
  AdminInvite,
  AdminPermission,
  AdminRecord,
  AdminRole,
  DeliveryAssignment,
  DeliveryPartnerProfile,
  FinancialLedgerEntry,
  MerchantProfile,
  Order,
  UserProfile,
  UserRole,
} from '../../types';

const PERMISSION_LABELS: Record<AdminPermission, string> = {
  user_management: 'User Management (View / Edit / Suspend)',
  role_management: 'Role & Permission Management',
  order_monitoring: 'Order Monitoring & Manual Overrides',
  merchant_management: 'Merchant & Shop Management',
  delivery_management: 'Delivery Partner Operations',
  security_control: 'Security & Access Control',
  audit_logs: 'Activity & Audit Logs',
};

export const AdminUserManagementPage: React.FC<{
  users: UserProfile[];
  orders: Order[];
  merchants: MerchantProfile[];
  partners: DeliveryPartnerProfile[];
  ledger?: FinancialLedgerEntry[];
  assignments?: DeliveryAssignment[];
}> = ({ users, orders, merchants, partners, ledger = [], assignments = [] }) => {
  const { isSuperAdmin } = useAuth();
  const { showToast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'deactivated' | 'archived'>('all');
  const [inspectUser, setInspectUser] = useState<UserProfile | null>(null);
  const [editUser, setEditUser] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('customer');
  const [editStatus, setEditStatus] = useState<'active' | 'suspended' | 'deactivated'>('active');
  const [editReason, setEditReason] = useState('');
  const [saving, setSaving] = useState(false);

  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [deleteCheck, setDeleteCheck] = useState<{
    checking: boolean;
    hasHistory: boolean;
    orderCount: number;
    ledgerCount: number;
    assignmentCount: number;
  } | null>(null);

  const filtered = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'archived' && !u.isArchived) return false;
      if (statusFilter !== 'all' && statusFilter !== 'archived' && u.status !== statusFilter) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, statusFilter, searchTerm]);

  const openEdit = (u: UserProfile) => {
    setEditUser(u);
    setEditName(u.displayName);
    setEditPhone(u.phone || '');
    setEditRole(u.role);
    setEditStatus(u.status);
    setEditReason(u.suspendedReason || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    if (isDesignatedSuperAdminEmail(editUser.email) && (editStatus !== 'active' || editRole !== 'super_admin')) {
      showToast('error', 'Protected account', 'Designated Super Admin cannot be suspended or demoted.');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        displayName: editName.trim(),
        phone: editPhone.trim(),
        status: editStatus,
        updatedAt: serverTimestamp(),
      };
      if (editReason.trim()) payload.suspendedReason = editReason.trim();
      if (isSuperAdmin && !isDesignatedSuperAdminEmail(editUser.email)) {
        payload.role = editRole;
      }

      await updateDoc(doc(db, 'users', editUser.uid), payload);
      await logAdminAudit({
        action: 'ADMIN_UPDATE_USER',
        targetCollection: 'users',
        targetId: editUser.uid,
        details: `Updated ${editUser.email}: status=${editStatus}${isSuperAdmin ? `, role=${editRole}` : ''}.`,
      });
      showToast('success', 'User updated', `${editUser.email} profile saved.`);
      setEditUser(null);
    } catch (err) {
      showToast('error', 'Update failed', err instanceof Error ? err.message : 'Unable to save user.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!resetTarget) return;
    setSaving(true);
    try {
      await sendPasswordReset(resetTarget.email);
      await logAdminAudit({
        action: 'TRIGGER_PASSWORD_RESET',
        targetCollection: 'users',
        targetId: resetTarget.uid,
        details: `Dispatched Firebase Auth password reset email to ${resetTarget.email}.`,
      });
      showToast('success', 'Password reset email sent', `Reset link sent to ${resetTarget.email}.`);
      setResetTarget(null);
    } catch (err) {
      showToast('error', 'Reset failed', err instanceof Error ? err.message : 'Unable to dispatch reset link.');
    } finally {
      setSaving(false);
    }
  };

  const openSafeDeleteCheck = async (u: UserProfile) => {
    setDeleteTarget(u);
    setDeleteCheck({ checking: true, hasHistory: false, orderCount: 0, ledgerCount: 0, assignmentCount: 0 });
    try {
      const localOrders = orders.filter(
        (o) => o.customerId === u.uid || o.merchantOwnerId === u.uid || o.deliveryPartnerOwnerId === u.uid
      ).length;
      const localLedger = ledger.filter(
        (l) => l.customerId === u.uid || l.merchantOwnerId === u.uid
      ).length;
      const localAsg = assignments.filter(
        (a) => a.customerId === u.uid || a.deliveryPartnerOwnerId === u.uid
      ).length;

      // Double-check Firestore directly for records outside snapshot limits
      const [ordSnap, ledSnap, asgSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders'), where('customerId', '==', u.uid), limit(1))).catch(() => null),
        getDocs(query(collection(db, 'financialLedger'), where('customerId', '==', u.uid), limit(1))).catch(() => null),
        getDocs(query(collection(db, 'deliveryAssignments'), where('deliveryPartnerOwnerId', '==', u.uid), limit(1))).catch(() => null),
      ]);

      const orderCount = Math.max(localOrders, ordSnap && !ordSnap.empty ? 1 : 0);
      const ledgerCount = Math.max(localLedger, ledSnap && !ledSnap.empty ? 1 : 0);
      const assignmentCount = Math.max(localAsg, asgSnap && !asgSnap.empty ? 1 : 0);

      setDeleteCheck({
        checking: false,
        hasHistory: orderCount > 0 || ledgerCount > 0 || assignmentCount > 0,
        orderCount,
        ledgerCount,
        assignmentCount,
      });
    } catch {
      setDeleteCheck({ checking: false, hasHistory: true, orderCount: 1, ledgerCount: 0, assignmentCount: 0 });
    }
  };

  const handleConfirmDeleteOrArchive = async (mode: 'archive' | 'hard_delete') => {
    if (!deleteTarget) return;
    if (isDesignatedSuperAdminEmail(deleteTarget.email) || deleteTarget.role === 'super_admin') {
      showToast('error', 'Protected Super Admin', 'Super Admin accounts cannot be deleted or archived.');
      return;
    }
    setSaving(true);
    try {
      if (mode === 'archive') {
        await updateDoc(doc(db, 'users', deleteTarget.uid), {
          status: 'deactivated',
          isArchived: true,
          archivedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminAudit({
          action: 'ARCHIVE_DEACTIVATE_USER',
          targetCollection: 'users',
          targetId: deleteTarget.uid,
          details: `Soft-archived and deactivated ${deleteTarget.email} (preserved historical records).`,
        });
        showToast('success', 'User archived', `${deleteTarget.email} is deactivated with history preserved.`);
      } else {
        await deleteDoc(doc(db, 'users', deleteTarget.uid));
        await logAdminAudit({
          action: 'HARD_DELETE_USER',
          targetCollection: 'users',
          targetId: deleteTarget.uid,
          details: `Deleted clean user record ${deleteTarget.email} (0 associated orders/ledger/assignments).`,
        });
        showToast('info', 'User record deleted', `${deleteTarget.email} removed.`);
      }
      setDeleteTarget(null);
      setDeleteCheck(null);
    } catch (err) {
      showToast('error', 'Action failed', err instanceof Error ? err.message : 'Insufficient permissions.');
    } finally {
      setSaving(false);
    }
  };

  const inspectOrders = useMemo(() => {
    if (!inspectUser) return [];
    return orders.filter(
      (o) =>
        o.customerId === inspectUser.uid ||
        o.merchantOwnerId === inspectUser.uid ||
        o.deliveryPartnerOwnerId === inspectUser.uid
    );
  }, [inspectUser, orders]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">
            User Management
          </h1>
          <p className="text-xs text-neutral-500">
            Search, inspect order history, edit details, trigger Firebase password resets, suspend, or safely archive accounts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search name, email, phone..."
              className="w-full rounded-xl border border-black/10 bg-white py-2 pl-9 pr-3 text-xs"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
            className="rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value="all">All Roles</option>
            <option value="customer">Customers</option>
            <option value="merchant">Merchants</option>
            <option value="delivery_partner">Delivery Partners</option>
            <option value="admin">Delegated Admins</option>
            <option value="super_admin">Super Admins</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No matching users" description="Adjust your search query, role filter, or status filter." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-black/8 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-black/8 bg-[#F8F9F5] text-neutral-600">
              <tr>
                <th className="px-4 py-3 font-bold">Account</th>
                <th className="px-4 py-3 font-bold">Role</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold">Activity</th>
                <th className="px-4 py-3 font-bold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6">
              {filtered.map((u) => {
                const isProtected = isDesignatedSuperAdminEmail(u.email);
                const userOrders = orders.filter(
                  (o) => o.customerId === u.uid || o.merchantOwnerId === u.uid || o.deliveryPartnerOwnerId === u.uid
                ).length;
                return (
                  <tr key={u.uid} className={u.isArchived ? 'bg-neutral-50/70' : ''}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172019]">{u.displayName}</p>
                      <p className="text-neutral-500">{u.email}</p>
                      {u.phone && <p className="font-mono text-[11px] text-neutral-400">{u.phone}</p>}
                    </td>
                    <td className="px-4 py-3 font-semibold capitalize text-[#172019]">
                      {u.role.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
                          u.status === 'active'
                            ? 'bg-[#16A34A]/10 text-[#16A34A]'
                            : u.status === 'deactivated'
                            ? 'bg-neutral-200 text-neutral-700'
                            : 'bg-red-50 text-red-600'
                        }`}
                      >
                        {u.isArchived ? 'Archived' : u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {userOrders} order(s)
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectUser(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 font-semibold hover:bg-neutral-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          disabled={isProtected}
                          className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 font-semibold hover:bg-neutral-50 disabled:opacity-40"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetTarget(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-black/12 px-2.5 py-1.5 font-semibold hover:bg-neutral-50"
                          title="Send Firebase Auth Password Reset Email"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset PW
                        </button>
                        {isSuperAdmin && !isProtected && u.role !== 'super_admin' && (
                          <button
                            type="button"
                            onClick={() => openSafeDeleteCheck(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Inspect User Modal */}
      {inspectUser && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between border-b border-black/8 pb-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#172019]">{inspectUser.displayName}</h2>
                <p className="text-xs text-neutral-500">{inspectUser.email} · UID: {inspectUser.uid}</p>
              </div>
              <button type="button" onClick={() => setInspectUser(null)} className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#F8F9F5] p-4 text-xs">
              <div>
                <p className="text-neutral-500">Role</p>
                <p className="font-bold capitalize text-[#172019]">{inspectUser.role.replace(/_/g, ' ')}</p>
              </div>
              <div>
                <p className="text-neutral-500">Status</p>
                <p className="font-bold capitalize text-[#172019]">{inspectUser.status}</p>
              </div>
              <div>
                <p className="text-neutral-500">Phone</p>
                <p className="font-mono font-semibold">{inspectUser.phone || 'Not provided'}</p>
              </div>
              <div>
                <p className="text-neutral-500">Joined</p>
                <p className="font-semibold">{formatDateTime(inspectUser.createdAt)}</p>
              </div>
            </div>
            {merchants.some((m) => m.ownerId === inspectUser.uid) && (
              <div className="rounded-xl border border-black/10 p-3 text-xs">
                <p className="font-bold text-[#16A34A]">Linked Merchant Profile</p>
                {merchants
                  .filter((m) => m.ownerId === inspectUser.uid)
                  .map((m) => (
                    <p key={m.merchantId} className="mt-1">
                      {m.businessName} · Status: <strong>{m.approvalStatus}</strong> · Plan: {m.subscriptionStatus || 'trial'}
                    </p>
                  ))}
              </div>
            )}
            {partners.some((p) => p.ownerId === inspectUser.uid) && (
              <div className="rounded-xl border border-black/10 p-3 text-xs">
                <p className="font-bold text-[#16A34A]">Linked Delivery Partner Profile</p>
                {partners
                  .filter((p) => p.ownerId === inspectUser.uid)
                  .map((p) => (
                    <p key={p.partnerId} className="mt-1">
                      {p.fullName} · {p.vehicleNumber} · {p.completedDeliveries} trip(s)
                    </p>
                  ))}
              </div>
            )}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                Associated Orders ({inspectOrders.length})
              </h3>
              {inspectOrders.length === 0 ? (
                <p className="mt-2 text-xs text-neutral-500">No orders linked to this account yet.</p>
              ) : (
                <div className="mt-2 divide-y divide-black/6 rounded-xl border border-black/8 text-xs">
                  {inspectOrders.slice(0, 8).map((o) => (
                    <div key={o.orderId} className="flex items-center justify-between px-3 py-2">
                      <div>
                        <span className="font-mono font-bold">#{o.orderId.slice(-6).toUpperCase()}</span>
                        <span className="ml-2 text-neutral-600">{o.shopName}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-bold">{formatCurrency(o.total)}</span>
                        <span className="ml-2 capitalize text-[#16A34A]">{o.orderStatus.replace(/_/g, ' ')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editUser && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleSaveEdit} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-black/8 pb-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#172019]">Edit User Account</h2>
                <p className="text-xs text-neutral-500">{editUser.email}</p>
              </div>
              <button type="button" onClick={() => setEditUser(null)} className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Full Name</label>
              <input value={editName} onChange={(e) => setEditName(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Phone</label>
              <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Account Status</label>
                <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as typeof editStatus)} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm">
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="deactivated">Deactivated</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Role {isSuperAdmin ? '' : '(Super Admin only)'}</label>
                <select
                  value={editRole}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm disabled:bg-neutral-100"
                >
                  <option value="customer">Customer</option>
                  <option value="merchant">Merchant</option>
                  <option value="delivery_partner">Delivery Partner</option>
                  <option value="admin">Delegated Admin</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
            </div>
            {editStatus !== 'active' && (
              <div>
                <label className="mb-1 block text-xs font-semibold">Reason (Optional)</label>
                <input value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder="Policy reason..." className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditUser(null)} className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="rounded-xl bg-[#16A34A] px-5 py-2 text-xs font-bold text-white disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Password Reset Confirm */}
      <ConfirmModal
        open={Boolean(resetTarget)}
        title="Send Firebase Password Reset Email?"
        description={
          resetTarget
            ? `This sends a secure Firebase Authentication password reset link directly to ${resetTarget.email}. ZINGO never stores or exposes plaintext passwords.`
            : ''
        }
        confirmLabel="Send Reset Link"
        loading={saving}
        onConfirm={handleSendPasswordReset}
        onCancel={() => setResetTarget(null)}
      />

      {/* Safe Delete vs Archive Modal */}
      {deleteTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="font-display text-lg font-bold text-[#172019]">
              Delete or Archive {deleteTarget.displayName}
            </h2>
            {deleteCheck?.checking ? (
              <p className="text-xs text-neutral-500">Checking linked orders, financial ledger entries, and assignments...</p>
            ) : deleteCheck?.hasHistory ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    Hard Deletion Blocked
                  </p>
                  <p className="mt-1">
                    Found historical records ({deleteCheck.orderCount} order(s), {deleteCheck.ledgerCount} ledger entry/entries, {deleteCheck.assignmentCount} delivery assignment(s)). To protect financial and audit integrity, archive & deactivate this account instead.
                  </p>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-black/12 px-4 py-2 font-semibold">
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleConfirmDeleteOrArchive('archive')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#172019] px-4 py-2 font-bold text-white disabled:opacity-50"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Archive & Deactivate
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <p className="text-neutral-600">
                  No orders, financial ledger entries, or delivery assignments exist for <strong>{deleteTarget.email}</strong>. You may safely archive/deactivate or permanently delete this user record.
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-black/12 px-4 py-2 font-semibold">
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleConfirmDeleteOrArchive('archive')}
                    className="rounded-xl border border-black/12 px-4 py-2 font-semibold text-[#172019]"
                  >
                    Archive Only
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleConfirmDeleteOrArchive('hard_delete')}
                    className="rounded-xl bg-red-600 px-4 py-2 font-bold text-white disabled:opacity-50"
                  >
                    Permanently Delete
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminAdminsManagementPage: React.FC<{
  admins: AdminRecord[];
  adminInvites: AdminInvite[];
  users: UserProfile[];
}> = ({ admins, adminInvites, users }) => {
  const { user: currentUser } = useAuth();
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<AdminRole>('admin');
  const [permissions, setPermissions] = useState<AdminPermission[]>([
    'order_monitoring',
    'merchant_management',
    'delivery_management',
  ]);
  const [saving, setSaving] = useState(false);

  const activeSuperAdminsCount = admins.filter(
    (a) => a.role === 'super_admin' && a.status !== 'suspended'
  ).length;

  const togglePerm = (perm: AdminPermission, checked: boolean) => {
    setPermissions((prev) =>
      checked ? Array.from(new Set([...prev, perm])) : prev.filter((p) => p !== perm)
    );
  };

  const handleAddOrInviteAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      showToast('error', 'Valid email required');
      return;
    }
    setSaving(true);
    try {
      const existingUser = users.find((u) => u.email.trim().toLowerCase() === cleanEmail);
      const effectivePerms = role === 'super_admin' ? ALL_ADMIN_PERMISSIONS : permissions;

      if (existingUser) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'admins', existingUser.uid), {
          uid: existingUser.uid,
          email: cleanEmail,
          displayName: displayName.trim() || existingUser.displayName,
          role,
          permissions: effectivePerms,
          status: 'active',
          createdBy: currentUser?.uid || 'super_admin',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', existingUser.uid), {
          role,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        await logAdminAudit({
          action: 'GRANT_ADMIN_ROLE',
          targetCollection: 'admins',
          targetId: existingUser.uid,
          details: `Granted ${role} access to ${cleanEmail} with permissions=[${effectivePerms.join(', ')}].`,
        });
        showToast('success', 'Admin access granted', `${cleanEmail} now has ${role} access.`);
      } else {
        await setDoc(doc(db, 'adminInvites', cleanEmail), {
          inviteId: cleanEmail,
          email: cleanEmail,
          displayName: displayName.trim() || cleanEmail.split('@')[0],
          role,
          permissions: effectivePerms,
          status: 'pending',
          invitedBy: currentUser?.uid || 'super_admin',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminAudit({
          action: 'INVITE_ADMIN_EMAIL',
          targetCollection: 'adminInvites',
          targetId: cleanEmail,
          details: `Created pending ${role} invite for ${cleanEmail}; activates automatically on verified sign-in.`,
        });
        showToast('success', 'Admin invite created', `${cleanEmail} will be promoted on next verified sign-in.`);
      }
      setEmail('');
      setDisplayName('');
    } catch (err) {
      showToast('error', 'Operation failed', err instanceof Error ? err.message : 'Unable to add admin.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAdminStatus = async (a: AdminRecord) => {
    if (isDesignatedSuperAdminEmail(a.email)) {
      showToast('error', 'Protected Super Admin', 'Designated Super Admin cannot be suspended.');
      return;
    }
    if (a.role === 'super_admin' && a.status !== 'suspended' && activeSuperAdminsCount <= 1) {
      showToast('error', 'Last Super Admin', 'Cannot suspend the last active Super Admin.');
      return;
    }
    const nextStatus = a.status === 'suspended' ? 'active' : 'suspended';
    await updateDoc(doc(db, 'admins', a.uid), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit({
      action: nextStatus === 'suspended' ? 'SUSPEND_ADMIN' : 'ACTIVATE_ADMIN',
      targetCollection: 'admins',
      targetId: a.uid,
      details: `Set admin ${a.email} status=${nextStatus}.`,
    });
    showToast('success', 'Admin updated', `${a.email} is now ${nextStatus}.`);
  };

  const handleRemoveDelegatedAdmin = async (a: AdminRecord) => {
    if (isDesignatedSuperAdminEmail(a.email) || a.role === 'super_admin') {
      showToast('error', 'Protected Super Admin', 'Super Admin records cannot be removed here.');
      return;
    }
    const batch = writeBatch(db);
    batch.delete(doc(db, 'admins', a.uid));
    batch.update(doc(db, 'users', a.uid), {
      role: 'customer',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAdminAudit({
      action: 'REVOKE_DELEGATED_ADMIN',
      targetCollection: 'admins',
      targetId: a.uid,
      details: `Removed delegated admin role from ${a.email}.`,
    });
    showToast('info', 'Admin access revoked', `${a.email} reverted to standard user.`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">Admins & Invites</h1>
        <p className="text-xs text-neutral-500">
          Super Admin only. Assign delegated Admin Corner roles or invite new admins by verified email. Designated Super Admin ({DESIGNATED_SUPER_ADMIN_EMAIL}) is locked against deletion or demotion.
        </p>
      </div>

      <form onSubmit={handleAddOrInviteAdmin} className="rounded-2xl border border-black/8 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-[#172019]">
          <UserPlus className="h-4 w-4 text-[#16A34A]" />
          <span>Promote Existing User or Send Admin Invite</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ops-admin@zingo.in"
            className="rounded-xl border border-black/12 px-3.5 py-2 text-sm"
          />
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Display Name"
            className="rounded-xl border border-black/12 px-3.5 py-2 text-sm"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as AdminRole)}
            className="rounded-xl border border-black/12 px-3.5 py-2 text-sm font-semibold"
          >
            <option value="admin">Delegated Admin (Custom Permissions)</option>
            <option value="super_admin">Super Admin (Full Access)</option>
          </select>
        </div>

        {role === 'admin' && (
          <div className="grid gap-2 rounded-xl bg-[#F8F9F5] p-3.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {ALL_ADMIN_PERMISSIONS.filter((p) => p !== 'role_management' && p !== 'security_control').map((perm) => (
              <label key={perm} className="flex items-center gap-2 font-medium text-[#172019]">
                <input
                  type="checkbox"
                  checked={permissions.includes(perm)}
                  onChange={(e) => togglePerm(perm, e.target.checked)}
                  className="h-4 w-4 accent-[#16A34A]"
                />
                {PERMISSION_LABELS[perm]}
              </label>
            ))}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Grant or Invite Admin'}
        </button>
      </form>

      <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
        <div className="border-b border-black/8 bg-[#F8F9F5] px-5 py-3 text-xs font-bold text-[#172019]">
          Active Admin Records ({admins.length})
        </div>
        <div className="divide-y divide-black/6">
          {admins.map((a) => {
            const isPrimary = isDesignatedSuperAdminEmail(a.email);
            return (
              <div key={a.uid} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#172019]">{a.displayName || a.email}</span>
                    <span className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${a.role === 'super_admin' ? 'bg-[#FFD600]/40 text-[#172019]' : 'bg-[#16A34A]/10 text-[#16A34A]'}`}>
                      {a.role.replace(/_/g, ' ')}
                    </span>
                    {isPrimary && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#172019] px-2 py-0.5 text-[10px] font-bold text-white">
                        <Lock className="h-3 w-3" />
                        Protected
                      </span>
                    )}
                    {a.status === 'suspended' && (
                      <span className="rounded-md bg-red-50 px-2 py-0.5 font-bold text-red-600">Suspended</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-neutral-500">{a.email}</p>
                  {a.role !== 'super_admin' && (
                    <p className="mt-1 text-[11px] text-neutral-600">
                      Permissions: {(a.permissions || []).map((p) => p.replace(/_/g, ' ')).join(' · ') || 'None'}
                    </p>
                  )}
                </div>

                {!isPrimary && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleAdminStatus(a)}
                      className="rounded-lg border border-black/12 px-3 py-1.5 font-semibold hover:bg-neutral-50"
                    >
                      {a.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                    </button>
                    {a.role !== 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => handleRemoveDelegatedAdmin(a)}
                        className="rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-red-600 hover:bg-red-50"
                      >
                        Revoke Role
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {adminInvites.length > 0 && (
        <div className="rounded-2xl border border-black/8 bg-white overflow-hidden">
          <div className="border-b border-black/8 bg-[#F8F9F5] px-5 py-3 text-xs font-bold text-[#172019]">
            Pending & Accepted Email Invites ({adminInvites.length})
          </div>
          <div className="divide-y divide-black/6">
            {adminInvites.map((inv) => (
              <div key={inv.email} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 text-[#16A34A]" />
                    <span className="font-bold text-[#172019]">{inv.email}</span>
                    <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-[10px] uppercase">{inv.status}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-500">
                    Role: {inv.role} · Permissions: {(inv.permissions || []).join(', ')}
                  </p>
                </div>
                {inv.status === 'pending' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDoc(doc(db, 'adminInvites', inv.email));
                      showToast('info', 'Invite revoked');
                    }}
                    className="rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-red-600"
                  >
                    Revoke Invite
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminRolesPermissionsPage: React.FC<{
  admins: AdminRecord[];
}> = ({ admins }) => {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  const delegatedAdmins = admins.filter((a) => !isDesignatedSuperAdminEmail(a.email));

  const togglePermission = async (admin: AdminRecord, perm: AdminPermission) => {
    if (admin.role === 'super_admin') {
      showToast('info', 'Full Access', 'Super Admins automatically hold all permissions.');
      return;
    }
    const current = admin.permissions || [];
    const next = current.includes(perm)
      ? current.filter((p) => p !== perm)
      : [...current, perm];
    setBusyId(admin.uid);
    try {
      await updateDoc(doc(db, 'admins', admin.uid), {
        permissions: next,
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit({
        action: 'UPDATE_ADMIN_PERMISSIONS',
        targetCollection: 'admins',
        targetId: admin.uid,
        details: `Updated permissions for ${admin.email}: [${next.join(', ')}].`,
      });
      showToast('success', 'Permissions saved');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">Role & Permission Management</h1>
        <p className="text-xs text-neutral-500">
          Granular Admin Corner capabilities per delegated admin. Security Control & Role Assignment remain reserved for Super Admins.
        </p>
      </div>

      {delegatedAdmins.length === 0 ? (
        <EmptyState
          title="No delegated admins configured yet"
          description="Use User Management -> Admins to promote or invite a team member to Admin Corner."
        />
      ) : (
        <div className="space-y-4">
          {delegatedAdmins.map((admin) => (
            <div key={admin.uid} className="rounded-2xl border border-black/8 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-display text-base font-bold text-[#172019]">
                    {admin.displayName || admin.email}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {admin.email} · Role: <strong className="uppercase">{admin.role}</strong>
                  </p>
                </div>
                <span className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase ${admin.status === 'suspended' ? 'bg-red-50 text-red-600' : 'bg-[#16A34A]/10 text-[#16A34A]'}`}>
                  {admin.status || 'active'}
                </span>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {ALL_ADMIN_PERMISSIONS.map((perm) => {
                  const enabled = admin.role === 'super_admin' || (admin.permissions || []).includes(perm);
                  return (
                    <label
                      key={perm}
                      className={`flex items-center gap-2 rounded-xl border p-2.5 ${
                        enabled ? 'border-[#16A34A]/40 bg-[#16A34A]/5' : 'border-black/8 bg-[#F8F9F5]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={busyId === admin.uid || admin.role === 'super_admin'}
                        checked={enabled}
                        onChange={() => togglePermission(admin, perm)}
                        className="h-4 w-4 accent-[#16A34A]"
                      />
                      <span className="font-medium text-[#172019]">{PERMISSION_LABELS[perm]}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminDeliveryPartnerOpsPage: React.FC<{
  partners: DeliveryPartnerProfile[];
  orders: Order[];
  assignments: DeliveryAssignment[];
}> = ({ partners, orders, assignments }) => {
  const { showToast } = useToast();
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'online' | 'suspended'>('all');
  const [editPartner, setEditPartner] = useState<DeliveryPartnerProfile | null>(null);
  const [zoneName, setZoneName] = useState('');
  const [serviceZonesStr, setServiceZonesStr] = useState('');
  const [maxAssign, setMaxAssign] = useState(1);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = partners.filter((p) => {
    if (filter === 'online') return p.approvalStatus === 'approved' && p.isOnline;
    if (filter !== 'all') return p.approvalStatus === filter;
    return true;
  });

  const openEditor = (p: DeliveryPartnerProfile) => {
    setEditPartner(p);
    setZoneName(p.zoneName || '');
    setServiceZonesStr((p.serviceZones || []).join(', '));
    setMaxAssign(p.maxActiveAssignments ?? 1);
    setVehicleNumber(p.vehicleNumber);
    setPhone(p.phone);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPartner) return;
    setSaving(true);
    try {
      const zones = serviceZonesStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await updateDoc(doc(db, 'deliveryPartners', editPartner.partnerId), {
        zoneName: zoneName.trim(),
        serviceZones: zones,
        maxActiveAssignments: Math.max(1, Number(maxAssign) || 1),
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        phone: phone.trim(),
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit({
        action: 'ADMIN_UPDATE_DELIVERY_PARTNER',
        targetCollection: 'deliveryPartners',
        targetId: editPartner.partnerId,
        details: `Updated rider ${editPartner.fullName} (zone=${zoneName.trim()}, maxActive=${maxAssign}).`,
      });
      showToast('success', 'Partner details updated');
      setEditPartner(null);
    } finally {
      setSaving(false);
    }
  };

  const handleArchivePartner = async (p: DeliveryPartnerProfile) => {
    const linkedOrders = orders.filter((o) => o.deliveryPartnerId === p.partnerId).length;
    const linkedAsg = assignments.filter((a) => a.deliveryPartnerId === p.partnerId).length;
    if (linkedOrders > 0 || linkedAsg > 0) {
      await updateDoc(doc(db, 'deliveryPartners', p.partnerId), {
        approvalStatus: 'suspended',
        isOnline: false,
        isArchived: true,
        archivedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAdminAudit({
        action: 'ARCHIVE_DELIVERY_PARTNER',
        targetCollection: 'deliveryPartners',
        targetId: p.partnerId,
        details: `Archived partner ${p.fullName} (retained ${linkedOrders} order(s), ${linkedAsg} assignment(s)).`,
      });
      showToast('success', 'Partner archived & deactivated', 'Historical delivery records preserved.');
    } else {
      await deleteDoc(doc(db, 'deliveryPartners', p.partnerId));
      await logAdminAudit({
        action: 'DELETE_DELIVERY_PARTNER',
        targetCollection: 'deliveryPartners',
        targetId: p.partnerId,
        details: `Deleted clean delivery partner record ${p.fullName}.`,
      });
      showToast('info', 'Partner record deleted');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Delivery Partner Management</h1>
          <p className="text-xs text-neutral-500">
            Verify fleet onboarding, manage delivery zones, monitor live assignments, and enforce safety suspensions.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-black/10 bg-white p-1 text-xs font-semibold">
          {(['all', 'pending', 'approved', 'online', 'suspended'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={`rounded-lg px-3 py-1.5 capitalize ${filter === t ? 'bg-[#172019] text-white' : 'text-neutral-600'}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No delivery partners match filter" description="Switch tabs or approve pending riders." />
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const activeCount = orders.filter(
              (o) =>
                o.deliveryPartnerId === p.partnerId &&
                ['assigned', 'picked_up', 'out_for_delivery'].includes(o.orderStatus)
            ).length;
            return (
              <div key={p.partnerId} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold uppercase text-[#16A34A]">{p.approvalStatus}</span>
                    <span>·</span>
                    <span className={p.isOnline ? 'font-bold text-[#16A34A]' : 'text-neutral-500'}>
                      {p.isOnline ? '● Online' : '○ Offline'}
                    </span>
                    {p.isSimulatedLocation && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                        Simulated Demo GPS
                      </span>
                    )}
                    {p.isArchived && (
                      <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-bold text-neutral-700">
                        Archived
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1 font-display text-base font-bold text-[#172019]">{p.fullName}</h2>
                  <p className="text-neutral-600">
                    {p.email} · {p.phone} · {p.vehicleType.replace(/_/g, ' ')} ({p.vehicleNumber})
                  </p>
                  <p className="mt-1 text-[11px] text-neutral-500">
                    Zone: <strong>{p.zoneName || 'Pune General'}</strong> · Active Jobs: {activeCount}/{p.maxActiveAssignments ?? 1} · Completed: {p.completedDeliveries}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditor(p)}
                    className="rounded-xl border border-black/12 px-3 py-2 font-semibold hover:bg-neutral-50"
                  >
                    Zones & Config
                  </button>
                  {p.approvalStatus !== 'approved' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'deliveryPartners', p.partnerId), {
                          approvalStatus: 'approved',
                          updatedAt: serverTimestamp(),
                        });
                        showToast('success', `${p.fullName} approved`);
                      }}
                      className="rounded-xl bg-[#16A34A] px-3 py-2 font-bold text-white"
                    >
                      Approve
                    </button>
                  )}
                  {p.approvalStatus === 'approved' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'deliveryPartners', p.partnerId), {
                          approvalStatus: 'suspended',
                          isOnline: false,
                          updatedAt: serverTimestamp(),
                        });
                        showToast('info', `${p.fullName} suspended`);
                      }}
                      className="rounded-xl border border-red-200 px-3 py-2 font-semibold text-red-600"
                    >
                      Suspend
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleArchivePartner(p)}
                    className="rounded-xl border border-black/12 px-3 py-2 font-semibold text-neutral-600 hover:bg-neutral-50"
                  >
                    Archive / Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editPartner && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <h2 className="font-display text-lg font-extrabold text-[#172019]">
              Configure Partner · {editPartner.fullName}
            </h2>
            <div>
              <label className="mb-1 block text-xs font-semibold">Primary Zone Name</label>
              <input value={zoneName} onChange={(e) => setZoneName(e.target.value)} placeholder="Pashan · Sus Gaon" className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Service Zones / PINs (comma separated)</label>
              <input value={serviceZonesStr} onChange={(e) => setServiceZonesStr(e.target.value)} placeholder="411021, Pashan, Sus Gaon, Baner" className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Phone</label>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Vehicle Number</label>
                <input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} required className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Max Concurrent Assignments</label>
              <input type="number" min={1} max={5} value={maxAssign} onChange={(e) => setMaxAssign(Number(e.target.value))} className="w-full rounded-xl border border-black/12 px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditPartner(null)} className="rounded-xl border border-black/12 px-4 py-2 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="rounded-xl bg-[#16A34A] px-5 py-2 text-xs font-bold text-white">
                {saving ? 'Saving...' : 'Save Partner'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const AdminSecurityControlPage: React.FC<{
  admins: AdminRecord[];
  users: UserProfile[];
  orders: Order[];
}> = ({ admins, users, orders }) => {
  const { notifications } = useNotifications();
  const suspendedCount = users.filter((u) => u.status === 'suspended' || u.status === 'deactivated').length;
  const otpAlertOrders = orders.filter((o) => Boolean(o.lastOtpFailureAt));
  const securityNotifications = notifications.filter((n) => n.type === 'security' || n.type === 'alert');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">Security & Access Control</h1>
        <p className="text-xs text-neutral-500">
          Super Admin oversight of platform authentication boundaries, OTP lockouts, and delegated admin access.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Designated Super Admin</p>
          <p className="mt-2 truncate font-mono text-xs font-bold text-[#16A34A]">{DESIGNATED_SUPER_ADMIN_EMAIL}</p>
          <p className="mt-1 text-[11px] text-neutral-500">Protected against demotion</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Active Admin Accounts</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#172019]">
            {admins.filter((a) => a.status !== 'suspended').length}
          </p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">Suspended / Deactivated</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-red-600">{suspendedCount}</p>
        </div>
        <div className="rounded-2xl border border-black/8 bg-white p-5">
          <p className="text-xs font-semibold text-neutral-500">OTP Failure Flags</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-amber-700">{otpAlertOrders.length}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#172019]">
          <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
          <span>Active Firestore & Storage Access Policies</span>
        </div>
        <ul className="grid gap-2 text-xs text-neutral-700 sm:grid-cols-2">
          <li className="flex items-center gap-2 rounded-xl bg-[#F8F9F5] p-3">
            <UserCheck className="h-4 w-4 text-[#16A34A]" />
            Verified email mandatory before role claims & order writes
          </li>
          <li className="flex items-center gap-2 rounded-xl bg-[#F8F9F5] p-3">
            <Shield className="h-4 w-4 text-[#16A34A]" />
            Multi-stage SHA-256 salted PINs (Pickup PIN + Customer OTP)
          </li>
          <li className="flex items-center gap-2 rounded-xl bg-[#F8F9F5] p-3">
            <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
            Mandatory Delivery Photo Proof validated in Firestore & Storage Rules
          </li>
          <li className="flex items-center gap-2 rounded-xl bg-[#F8F9F5] p-3">
            <ShieldAlert className="h-4 w-4 text-[#16A34A]" />
            Customer PII masked on unassigned rider queues until acceptance
          </li>
        </ul>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-5 space-y-3">
        <h2 className="font-display text-base font-bold text-[#172019]">
          Recent Security & Exception Alerts ({securityNotifications.length})
        </h2>
        {securityNotifications.length === 0 ? (
          <p className="text-xs text-neutral-500">No security lockouts or exception alerts recorded yet.</p>
        ) : (
          <div className="divide-y divide-black/6 text-xs">
            {securityNotifications.slice(0, 12).map((n) => (
              <div key={n.notificationId} className="py-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#172019]">{n.title}</span>
                  <span className="text-neutral-400">{formatDateTime(n.createdAt)}</span>
                </div>
                <p className="mt-0.5 text-neutral-600">{n.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
