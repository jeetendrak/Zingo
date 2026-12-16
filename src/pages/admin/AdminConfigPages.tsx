import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Trash2 } from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { createId, logAdminAudit } from '../../lib/firestore';
import {
  couponSchema,
  platformSettingsSchema,
  serviceAreaSchema,
  type CouponFormValues,
  type PlatformSettingsValues,
  type ServiceAreaFormValues,
} from '../../schemas';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatCurrency } from '../../utils/geo';
import { LeafletMap } from '../../components/common/LeafletMap';
import { DEFAULT_PUNE_LOCATION } from '../../constants/locations';
import type { Coupon, PlatformSettings, ServiceArea } from '../../types';

export const AdminCouponsPage: React.FC<{ coupons: Coupon[] }> = ({ coupons }) => {
  const { showToast } = useToast();
  const form = useForm<CouponFormValues>({
    resolver: zodResolver(couponSchema),
    defaultValues: {
      code: '',
      description: '',
      discountType: 'flat',
      discountValue: 25,
      minOrderAmount: 99,
      maxDiscount: 50,
      isActive: true,
    },
  });

  const onSubmit = async (values: CouponFormValues) => {
    const couponId = createId('cpn');
    await setDoc(doc(db, 'coupons', couponId), {
      couponId,
      ...values,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit({
      action: 'CREATE_COUPON',
      targetCollection: 'coupons',
      targetId: couponId,
      details: `Created promo code ${values.code} (${values.discountType} ${values.discountValue}).`,
    });
    form.reset();
    showToast('success', 'Coupon published', `${values.code} is now live.`);
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Coupons & Promotions</h1>

      <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-3 rounded-2xl border border-black/8 bg-white p-5 sm:grid-cols-6">
        <input {...form.register('code')} placeholder="CODE (e.g. ZINGO30)" className="rounded-xl border border-black/12 px-3 py-2 text-xs uppercase" />
        <input {...form.register('description')} placeholder="Description" className="rounded-xl border border-black/12 px-3 py-2 text-xs sm:col-span-2" />
        <select {...form.register('discountType')} className="rounded-xl border border-black/12 px-3 py-2 text-xs">
          <option value="flat">Flat ₹</option>
          <option value="percent">Percent %</option>
        </select>
        <input type="number" {...form.register('discountValue', { valueAsNumber: true })} placeholder="Value" className="rounded-xl border border-black/12 px-3 py-2 text-xs" />
        <button type="submit" className="rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019]">
          Create Coupon
        </button>
      </form>

      <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
        {coupons.map((c) => (
          <div key={c.couponId} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
            <div>
              <p className="font-mono text-sm font-bold text-[#172019]">{c.code}</p>
              <p className="text-neutral-600">
                {c.description} · Min order {formatCurrency(c.minOrderAmount)} · Max {formatCurrency(c.maxDiscount)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await updateDoc(doc(db, 'coupons', c.couponId), {
                    isActive: !c.isActive,
                    updatedAt: serverTimestamp(),
                  });
                  await logAdminAudit({
                    action: 'TOGGLE_COUPON',
                    targetCollection: 'coupons',
                    targetId: c.couponId,
                    details: `Set coupon ${c.code} isActive=${!c.isActive}.`,
                  });
                }}
                className={`rounded-lg px-3 py-1.5 font-bold ${
                  c.isActive ? 'bg-[#16A34A]/10 text-[#16A34A]' : 'bg-neutral-100 text-neutral-500'
                }`}
              >
                {c.isActive ? 'Active' : 'Paused'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteDoc(doc(db, 'coupons', c.couponId));
                  await logAdminAudit({
                    action: 'DELETE_COUPON',
                    targetCollection: 'coupons',
                    targetId: c.couponId,
                    details: `Deleted coupon ${c.code}.`,
                  });
                }}
                aria-label={`Delete ${c.code}`}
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

export const AdminServiceAreasPage: React.FC<{ serviceAreas: ServiceArea[] }> = ({
  serviceAreas,
}) => {
  const { showToast } = useToast();
  const form = useForm<ServiceAreaFormValues>({
    resolver: zodResolver(serviceAreaSchema),
    defaultValues: {
      name: '',
      city: DEFAULT_PUNE_LOCATION.city,
      centerLat: DEFAULT_PUNE_LOCATION.lat,
      centerLng: DEFAULT_PUNE_LOCATION.lng,
      radiusKm: 6,
      isActive: true,
    },
  });

  const lat = form.watch('centerLat');
  const lng = form.watch('centerLng');
  const radiusKm = form.watch('radiusKm');

  const onSubmit = async (values: ServiceAreaFormValues) => {
    const areaId = createId('area');
    await setDoc(doc(db, 'serviceAreas', areaId), {
      areaId,
      ...values,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit({
      action: 'CREATE_SERVICE_AREA',
      targetCollection: 'serviceAreas',
      targetId: areaId,
      details: `Added zone ${values.name} (${values.city}, ${values.radiusKm}km).`,
    });
    form.reset({
      name: '',
      city: DEFAULT_PUNE_LOCATION.city,
      centerLat: DEFAULT_PUNE_LOCATION.lat,
      centerLng: DEFAULT_PUNE_LOCATION.lng,
      radiusKm: 6,
      isActive: true,
    });
    showToast('success', 'Service zone added');
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">Service Areas & Geo-Fences</h1>

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="space-y-3 rounded-2xl border border-black/8 bg-white p-5 lg:col-span-5"
        >
          <h2 className="font-display text-base font-bold text-[#172019]">Create Delivery Zone</h2>
          <input {...form.register('name')} placeholder="Zone name (e.g., Sus Gaon & Pashan)" className="w-full rounded-xl border border-black/12 px-3.5 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input {...form.register('city')} placeholder="City" className="rounded-xl border border-black/12 px-3.5 py-2 text-sm" />
            <input type="number" step="0.5" {...form.register('radiusKm', { valueAsNumber: true })} placeholder="Radius km" className="rounded-xl border border-black/12 px-3.5 py-2 text-sm" />
          </div>
          <p className="font-mono text-[11px] text-neutral-500">
            Center pin: {lat.toFixed(4)}, {lng.toFixed(4)} (click map to move)
          </p>
          <button type="submit" className="w-full rounded-xl bg-[#16A34A] py-2.5 text-xs font-bold text-white">
            Save Service Area
          </button>
        </form>

        <div className="lg:col-span-7">
          <LeafletMap
            center={[lat, lng]}
            zoom={12}
            markers={[
              { id: 'new_center', lat, lng, label: 'New Zone Center', color: 'yellow' },
              ...serviceAreas.map((a) => ({
                id: a.areaId,
                lat: a.centerLat,
                lng: a.centerLng,
                label: `${a.name} (${a.radiusKm}km)`,
                color: 'green' as const,
              })),
            ]}
            circles={[
              { lat, lng, radiusMeters: (radiusKm || 5) * 1000, color: '#FFD600' },
              ...serviceAreas
                .filter((a) => a.isActive)
                .map((a) => ({
                  lat: a.centerLat,
                  lng: a.centerLng,
                  radiusMeters: a.radiusKm * 1000,
                  color: '#16A34A',
                })),
            ]}
            onPickLocation={(newLat, newLng) => {
              form.setValue('centerLat', newLat);
              form.setValue('centerLng', newLng);
            }}
            heightClass="h-64"
          />
        </div>
      </div>

      <div className="divide-y divide-black/6 overflow-hidden rounded-2xl border border-black/8 bg-white">
        {serviceAreas.map((a) => (
          <div key={a.areaId} className="flex items-center justify-between gap-4 p-4 text-xs">
            <div>
              <p className="font-display text-sm font-bold text-[#172019]">
                {a.name} · {a.city}
              </p>
              <p className="text-neutral-500">
                Radius: {a.radiusKm} km · Center {a.centerLat.toFixed(3)}, {a.centerLng.toFixed(3)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await updateDoc(doc(db, 'serviceAreas', a.areaId), {
                    isActive: !a.isActive,
                    updatedAt: serverTimestamp(),
                  });
                }}
                className={`rounded-lg px-3 py-1.5 font-bold ${
                  a.isActive ? 'bg-[#16A34A]/10 text-[#16A34A]' : 'bg-neutral-100 text-neutral-500'
                }`}
              >
                {a.isActive ? 'Active' : 'Inactive'}
              </button>
              <button
                type="button"
                onClick={() => deleteDoc(doc(db, 'serviceAreas', a.areaId))}
                aria-label={`Delete ${a.name}`}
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

export const AdminPlatformConfigPage: React.FC<{
  settings: PlatformSettings;
  section: 'delivery' | 'commissions' | 'general';
}> = ({ settings, section }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const form = useForm<PlatformSettingsValues>({
    resolver: zodResolver(platformSettingsSchema),
    defaultValues: {
      deliveryFee: settings.deliveryFee,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      platformFee: settings.platformFee,
      taxRatePercent: settings.taxRatePercent,
      commissionPercent: settings.commissionPercent,
      partnerBaseEarning: settings.partnerBaseEarning,
      minOrderValue: settings.minOrderValue,
      monthlySubscriptionPrice: settings.monthlySubscriptionPrice ?? 500,
      trialDurationDays: settings.trialDurationDays ?? 7,
      announcementBanner: settings.announcementBanner || '',
    },
  });

  useEffect(() => {
    form.reset({
      deliveryFee: settings.deliveryFee,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      platformFee: settings.platformFee,
      taxRatePercent: settings.taxRatePercent,
      commissionPercent: settings.commissionPercent,
      partnerBaseEarning: settings.partnerBaseEarning,
      minOrderValue: settings.minOrderValue,
      monthlySubscriptionPrice: settings.monthlySubscriptionPrice ?? 500,
      trialDurationDays: settings.trialDurationDays ?? 7,
      announcementBanner: settings.announcementBanner || '',
    });
  }, [settings, form]);

  const onSubmit = async (values: PlatformSettingsValues) => {
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'settings', 'platform'),
        {
          settingId: 'platform',
          ...values,
          monthlySubscriptionPrice: values.monthlySubscriptionPrice ?? 500,
          trialDurationDays: values.trialDurationDays ?? 7,
          updatedBy: user?.uid || '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await logAdminAudit({
        action: 'UPDATE_PLATFORM_SETTINGS',
        targetCollection: 'settings',
        targetId: 'platform',
        details: `Updated deliveryFee=₹${values.deliveryFee}, freeAt=₹${values.freeDeliveryThreshold}, commission=${values.commissionPercent}%, riderEarning=₹${values.partnerBaseEarning}, subscription=₹${values.monthlySubscriptionPrice ?? 500}/mo (${values.trialDurationDays ?? 7}d trial).`,
      });
      showToast('success', 'Settings saved', 'Changes apply live to new orders and subscriptions.');
    } finally {
      setSaving(false);
    }
  };

  const title =
    section === 'delivery'
      ? 'Delivery Charges & Thresholds'
      : section === 'commissions'
      ? 'Platform Commissions & Rider Payout Rules'
      : 'Platform Global Settings';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-display text-2xl font-bold text-[#172019]">{title}</h1>

      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 rounded-2xl border border-black/8 bg-white p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Base Delivery Fee (₹)</label>
            <input type="number" step="1" {...form.register('deliveryFee', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Free Delivery Threshold (₹)</label>
            <input type="number" step="1" {...form.register('freeDeliveryThreshold', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Handling / Platform Fee (₹)</label>
            <input type="number" step="1" {...form.register('platformFee', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Minimum Order Value (₹)</label>
            <input type="number" step="1" {...form.register('minOrderValue', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Merchant Commission (%)</label>
            <input type="number" step="0.5" {...form.register('commissionPercent', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Partner Base Earning / Trip (₹)</label>
            <input type="number" step="1" {...form.register('partnerBaseEarning', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Tax Rate (%)</label>
            <input type="number" step="0.5" {...form.register('taxRatePercent', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Merchant Monthly Plan (₹ / month)</label>
            <input type="number" step="1" {...form.register('monthlySubscriptionPrice', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Merchant Free Trial Duration (Days)</label>
            <input type="number" step="1" {...form.register('trialDurationDays', { valueAsNumber: true })} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">Storefront Announcement Banner</label>
          <input {...form.register('announcementBanner')} className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm" />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-[#16A34A] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </form>
    </div>
  );
};
