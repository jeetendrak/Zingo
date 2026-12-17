import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { quickRestockProduct } from '../lib/alerts';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import type { NotificationItem, RefillAlert } from '../types';

interface NotificationContextValue {
  notifications: NotificationItem[];
  unreadCount: number;
  refillAlerts: RefillAlert[];
  openRefillAlerts: RefillAlert[];
  loading: boolean;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  markRefillEmailSent: (alertId: string) => Promise<void>;
  resolveAlert: (alertId: string) => Promise<void>;
  restockFromAlert: (alert: RefillAlert, addQty?: number) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

function getTimestampMillis(ts: unknown): number {
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    const fn = (ts as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  return 0;
}

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authReady, isAdmin } = useAuth();
  const { showToast } = useToast();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [refillAlerts, setRefillAlerts] = useState<RefillAlert[]>([]);
  const [loading, setLoading] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const initialNotifLoadedRef = useRef(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setNotifications([]);
      setRefillAlerts([]);
      setLoading(false);
      initialNotifLoadedRef.current = false;
      seenNotifIdsRef.current = new Set();
      return;
    }

    setLoading(true);

    const notifQuery = query(
      collection(db, 'notifications'),
      where('userId', '==', user.uid),
      limit(50)
    );

    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => d.data() as NotificationItem)
          .sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));

        if (!initialNotifLoadedRef.current) {
          seenNotifIdsRef.current = new Set(items.map((n) => n.notificationId));
          initialNotifLoadedRef.current = true;
        } else {
          for (const item of items) {
            if (!seenNotifIdsRef.current.has(item.notificationId)) {
              seenNotifIdsRef.current.add(item.notificationId);
              if (!item.isRead) {
                showToast(
                  item.type === 'low_stock' ? 'info' : 'success',
                  item.title,
                  item.message
                );
              }
            }
          }
        }

        setNotifications(items);
        setLoading(false);
      },
      () => {
        setNotifications([]);
        setLoading(false);
      }
    );

    const alertsQuery = isAdmin
      ? query(collection(db, 'refillAlerts'), limit(60))
      : query(
          collection(db, 'refillAlerts'),
          where('merchantOwnerId', '==', user.uid),
          limit(60)
        );

    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snap) => {
        const alerts = snap.docs
          .map((d) => d.data() as RefillAlert)
          .sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setRefillAlerts(alerts);
      },
      () => {
        setRefillAlerts([]);
      }
    );

    return () => {
      unsubNotifs();
      unsubAlerts();
    };
  }, [authReady, user, isAdmin, showToast]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const openRefillAlerts = useMemo(
    () => refillAlerts.filter((a) => !a.isResolved),
    [refillAlerts]
  );

  const markAsRead = async (notificationId: string) => {
    const previous = notifications;
    setNotifications((prev) =>
      prev.map((n) => (n.notificationId === notificationId ? { ...n, isRead: true } : n))
    );
    try {
      await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
    } catch (err) {
      setNotifications(previous);
      showToast(
        'error',
        'Could not mark read',
        err instanceof Error ? err.message : 'Please try again.'
      );
    }
  };

  const markAllAsRead = async () => {
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    const previous = notifications;
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      for (let i = 0; i < unread.length; i += 200) {
        const batch = writeBatch(db);
        for (const n of unread.slice(i, i + 200)) {
          batch.update(doc(db, 'notifications', n.notificationId), { isRead: true });
        }
        await batch.commit();
      }
      showToast('success', 'Notifications updated', 'All notifications marked as read.');
    } catch (err) {
      setNotifications(previous);
      showToast(
        'error',
        'Could not mark all read',
        err instanceof Error ? err.message : 'Please try again.'
      );
    }
  };

  const markRefillEmailSent = async (alertId: string) => {
    await updateDoc(doc(db, 'refillAlerts', alertId), {
      emailStatus: 'sent',
      updatedAt: serverTimestamp(),
    });
  };

  const resolveAlert = async (alertId: string) => {
    await updateDoc(doc(db, 'refillAlerts', alertId), {
      isResolved: true,
      updatedAt: serverTimestamp(),
    });
  };

  const restockFromAlert = async (alert: RefillAlert, addQty = 25) => {
    const nextStock = await quickRestockProduct(
      {
        productId: alert.productId,
        stockQuantity: alert.currentStock,
        name: alert.productName,
      },
      addQty
    );
    showToast(
      'success',
      'Inventory Restocked',
      `${alert.productName} updated to ${nextStock} units at ${alert.shopName}.`
    );
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        refillAlerts,
        openRefillAlerts,
        loading,
        drawerOpen,
        setDrawerOpen,
        markAsRead,
        markAllAsRead,
        markRefillEmailSent,
        resolveAlert,
        restockFromAlert,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}
