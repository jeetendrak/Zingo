import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { fetchPlatformSettings, DEFAULT_PLATFORM_SETTINGS } from '../lib/firestore';
import { useAuth } from '../contexts/AuthContext';
import type { DeliveryAssignment, DeliveryPartnerProfile, Order, PlatformSettings } from '../types';

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function useDeliveryPortal() {
  const { user, isAdmin } = useAuth();
  const [partner, setPartner] = useState<DeliveryPartnerProfile | null>(null);
  const [readyOrders, setReadyOrders] = useState<Order[]>([]);
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [assignments, setAssignments] = useState<DeliveryAssignment[]>([]);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [loading, setLoading] = useState(true);
  const lastGeoPushRef = useRef<number>(0);

  useEffect(() => {
    fetchPlatformSettings().then(setSettings).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    const unsubPartner = onSnapshot(
      query(collection(db, 'deliveryPartners'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as DeliveryPartnerProfile);
        const exact = list.find((p) => p.partnerId === user.uid) || list[0] || null;
        setPartner(exact);
        setLoading(false);
      },
      () => setLoading(false)
    );

    const unsubMyOrders = onSnapshot(
      query(collection(db, 'orders'), where('deliveryPartnerOwnerId', '==', user.uid)),
      (snap) => {
        setMyOrders(
          snap.docs
            .map((d) => d.data() as Order)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }
    );

    const unsubAssign = onSnapshot(
      query(collection(db, 'deliveryAssignments'), where('deliveryPartnerOwnerId', '==', user.uid)),
      (snap) => {
        setAssignments(
          snap.docs
            .map((d) => d.data() as DeliveryAssignment)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }
    );

    return () => {
      unsubPartner();
      unsubMyOrders();
      unsubAssign();
    };
  }, [user]);

  const canClaimOrders = Boolean(partner?.approvalStatus === 'approved' || isAdmin);

  useEffect(() => {
    if (!user || !canClaimOrders) {
      setReadyOrders([]);
      return;
    }
    return onSnapshot(
      query(
        collection(db, 'orders'),
        where('orderStatus', '==', 'ready_for_pickup'),
        where('deliveryMode', '==', 'zingo_partner')
      ),
      (snap) => {
        setReadyOrders(
          snap.docs
            .map((d) => d.data() as Order)
            .filter((o) => o.deliveryMode !== 'store_self_delivery' && !o.deliveryPartnerId)
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      },
      () => setReadyOrders([])
    );
  }, [user, canClaimOrders]);

  const pendingAssignments = useMemo(
    () =>
      myOrders.filter(
        (o) => o.orderStatus === 'assigned' && o.assignmentStatus === 'pending_acceptance'
      ),
    [myOrders]
  );

  const activeOrders = useMemo(
    () =>
      myOrders.filter(
        (o) =>
          ['assigned', 'picked_up', 'out_for_delivery'].includes(o.orderStatus) &&
          o.assignmentStatus !== 'pending_acceptance'
      ),
    [myOrders]
  );

  const activeOrder = useMemo(
    () => activeOrders[0] || pendingAssignments[0] || null,
    [activeOrders, pendingAssignments]
  );

  const activeAssignment = useMemo(() => {
    if (!activeOrder) return null;
    if (activeOrder.activeAssignmentId) {
      const exact = assignments.find((a) => a.assignmentId === activeOrder.activeAssignmentId);
      if (exact) return exact;
    }
    return (
      assignments.find(
        (a) =>
          a.orderId === activeOrder.orderId &&
          !['reassigned', 'cancelled'].includes(a.status)
      ) ||
      assignments.find((a) => a.orderId === activeOrder.orderId) ||
      null
    );
  }, [activeOrder, assignments]);

  const completedAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'delivered'),
    [assignments]
  );

  const completedOrders = useMemo(
    () => myOrders.filter((o) => o.orderStatus === 'delivered'),
    [myOrders]
  );

  // Throttled live location sync ONLY when approved and online
  useEffect(() => {
    if (!partner || partner.approvalStatus !== 'approved' || !partner.isOnline) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        if (now - lastGeoPushRef.current < 5000) return;
        lastGeoPushRef.current = now;

        const lat = Math.round(pos.coords.latitude * 100000) / 100000;
        const lng = Math.round(pos.coords.longitude * 100000) / 100000;

        updateDoc(doc(db, 'deliveryPartners', partner.partnerId), {
          currentLat: lat,
          currentLng: lng,
          lastLocationUpdatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        if (activeAssignment && !['delivered', 'cancelled', 'reassigned'].includes(activeAssignment.status)) {
          updateDoc(doc(db, 'deliveryAssignments', activeAssignment.assignmentId), {
            partnerLat: lat,
            partnerLng: lng,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      },
      () => {
        // Ignore geolocation errors silently
      },
      { enableHighAccuracy: false, maximumAge: 5000, timeout: 10000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [partner?.partnerId, partner?.approvalStatus, partner?.isOnline, activeAssignment?.assignmentId, activeAssignment?.status]);

  return {
    partner,
    readyOrders,
    myOrders,
    pendingAssignments,
    activeOrders,
    assignments,
    completedOrders,
    completedAssignments,
    activeOrder,
    activeAssignment,
    settings,
    loading,
  };
}
