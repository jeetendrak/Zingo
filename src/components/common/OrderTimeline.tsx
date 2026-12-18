import React from 'react';
import { CheckCircle2, Clock, XCircle, Ban } from 'lucide-react';
import { formatDateTime } from '../../utils/geo';
import type { Order } from '../../types';

interface Milestone {
  key: string;
  label: string;
  detail?: string;
  timestamp?: unknown;
  state: 'completed' | 'active' | 'pending' | 'rejected' | 'cancelled';
}

const ORDER_RANK: Record<string, number> = {
  pending: 1,
  accepted: 2,
  preparing: 3,
  ready_for_pickup: 4,
  assigned: 5,
  picked_up: 6,
  out_for_delivery: 7,
  delivered: 8,
};

export const OrderTimeline: React.FC<{ order: Order; compact?: boolean }> = ({
  order,
  compact = false,
}) => {
  const rank = ORDER_RANK[order.orderStatus] ?? 0;
  const isRejected = order.orderStatus === 'rejected';
  const isCancelled = order.orderStatus === 'cancelled';
  const isSelf = order.deliveryMode === 'store_self_delivery';

  const steps: Milestone[] = [
    {
      key: 'placed',
      label: 'Order Placed',
      detail: `${order.paymentMethod} (${order.paymentStatus})`,
      timestamp: order.createdAt,
      state: 'completed',
    },
    {
      key: 'confirmed',
      label: 'Merchant Confirmed',
      detail: order.confirmVerified ? 'Confirmation PIN verified' : undefined,
      timestamp: order.merchantConfirmedAt || (rank >= 2 ? order.updatedAt : undefined),
      state: rank >= 2 ? 'completed' : isRejected || isCancelled ? 'pending' : 'active',
    },
    {
      key: 'preparing',
      label: 'Preparing / Packing',
      timestamp: order.preparingAt,
      state: rank >= 3 ? 'completed' : rank === 2 ? 'active' : 'pending',
    },
    {
      key: 'ready',
      label: isSelf ? 'Ready for Store Dispatch' : 'Ready for Pickup',
      timestamp: order.readyAt,
      state: rank >= 4 ? 'completed' : rank === 3 ? 'active' : 'pending',
    },
    {
      key: 'assigned',
      label: isSelf ? 'Store Runner Assigned' : 'Delivery Partner Assigned',
      detail: isSelf
        ? order.selfDeliveryStaffName
        : order.deliveryPartnerName
        ? `${order.deliveryPartnerName} (${(order.assignmentStatus || 'pending_acceptance').replace(/_/g, ' ')})`
        : undefined,
      timestamp: order.assignedAt || order.selfDeliveryDispatchedAt,
      state:
        rank >= 5 || Boolean(order.deliveryPartnerId) || Boolean(order.selfDeliveryStaffName)
          ? 'completed'
          : rank === 4
          ? 'active'
          : 'pending',
    },
  ];

  if (!isSelf) {
    steps.push({
      key: 'partner_accepted',
      label: 'Partner Accepted',
      detail:
        order.assignmentStatus === 'rejected'
          ? 'Declined by rider'
          : order.assignmentStatus === 'timed_out'
          ? 'Assignment timed out'
          : undefined,
      timestamp: order.partnerAcceptedAt,
      state:
        order.assignmentStatus === 'accepted' || rank >= 6
          ? 'completed'
          : order.assignmentStatus === 'pending_acceptance'
          ? 'active'
          : 'pending',
    });
  }

  steps.push(
    {
      key: 'picked_up',
      label: 'Picked Up',
      detail: order.pickupVerified ? 'Pickup PIN verified' : undefined,
      timestamp: order.pickedUpAt || order.pickupVerifiedAt,
      state: rank >= 6 ? 'completed' : rank === 5 ? 'active' : 'pending',
    },
    {
      key: 'out_for_delivery',
      label: 'Out for Delivery',
      timestamp: order.outForDeliveryAt,
      state: rank >= 7 ? 'completed' : rank === 6 ? 'active' : 'pending',
    },
    {
      key: 'delivered',
      label: 'Delivered & Verified',
      detail: [
        order.otpVerified ? 'Customer OTP' : '',
        order.deliveryProof?.storagePath ? 'Photo Proof' : '',
      ]
        .filter(Boolean)
        .join(' · ') || undefined,
      timestamp: order.deliveredAt,
      state: rank >= 8 ? 'completed' : rank === 7 ? 'active' : 'pending',
    },
    {
      key: 'completed',
      label: 'Completed',
      timestamp: order.completedAt || order.deliveredAt,
      state: rank >= 8 ? 'completed' : 'pending',
    }
  );

  if (isRejected) {
    steps.push({
      key: 'rejected',
      label: 'Order Rejected',
      detail: order.rejectionReason || 'Rejected by merchant',
      timestamp: order.rejectedAt || order.updatedAt,
      state: 'rejected',
    });
  } else if (isCancelled) {
    steps.push({
      key: 'cancelled',
      label: 'Order Cancelled',
      detail: 'Cancelled prior to dispatch',
      timestamp: order.cancelledAt || order.updatedAt,
      state: 'cancelled',
    });
  }

  return (
    <ol className={`space-y-${compact ? '2' : '3'}`}>
      {steps.map((step) => {
        const icon =
          step.state === 'completed' ? (
            <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />
          ) : step.state === 'rejected' ? (
            <XCircle className="h-4 w-4 text-red-600" />
          ) : step.state === 'cancelled' ? (
            <Ban className="h-4 w-4 text-neutral-500" />
          ) : step.state === 'active' ? (
            <Clock className="h-4 w-4 text-amber-600" />
          ) : (
            <span className="h-2.5 w-2.5 rounded-full bg-neutral-300" />
          );

        return (
          <li key={step.key} className="flex items-start gap-3 text-xs">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
              {icon}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`font-semibold ${
                    step.state === 'completed'
                      ? 'text-[#172019]'
                      : step.state === 'active'
                      ? 'text-amber-700'
                      : step.state === 'rejected'
                      ? 'text-red-700'
                      : step.state === 'cancelled'
                      ? 'text-neutral-600'
                      : 'text-neutral-400'
                  }`}
                >
                  {step.label}
                </span>
                {Boolean(step.timestamp) && (
                  <span className="font-mono text-[11px] text-neutral-500">
                    {formatDateTime(step.timestamp)}
                  </span>
                )}
              </div>
              {step.detail && (
                <p className="mt-0.5 text-[11px] text-neutral-500">{step.detail}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};
