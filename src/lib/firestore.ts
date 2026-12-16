import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { createAppNotification, isLowStockQuantity, triggerLowStockRefillAlert } from './alerts';
import type {
  Address,
  CartItem,
  Coupon,
  DeliveryAssignment,
  DeliveryPartnerProfile,
  Order,
  OrderAddressSnapshot,
  OrderItemSnapshot,
  OrderStatus,
  PlatformSettings,
  Product,
  Shop,
} from '../types';

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  settingId: 'platform',
  deliveryFee: 25,
  freeDeliveryThreshold: 199,
  platformFee: 3,
  taxRatePercent: 0,
  commissionPercent: 12,
  partnerBaseEarning: 40,
  minOrderValue: 49,
  announcementBanner: '10-minute delivery across active ZINGO zones · Use code SAVE20 on orders ₹99+',
  updatedAt: null,
};

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function generateFourDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(1000 + (arr[0] % 9000));
}

export function generateSalt(length = 16): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, length);
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface CalculatedTotals {
  itemSubtotal: number;
  discount: number;
  deliveryFee: number;
  platformFee: number;
  tax: number;
  total: number;
}

export function calculateOrderTotals(
  items: Array<{ unitPrice: number; quantity: number }>,
  settings: PlatformSettings,
  coupon?: Coupon | null
): CalculatedTotals {
  const itemSubtotal = Math.round(
    items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) * 100
  ) / 100;

  let discount = 0;
  if (coupon && coupon.isActive && itemSubtotal >= coupon.minOrderAmount) {
    if (coupon.discountType === 'flat') {
      discount = Math.min(coupon.discountValue, itemSubtotal);
    } else {
      const pct = (itemSubtotal * coupon.discountValue) / 100;
      discount = Math.min(pct, coupon.maxDiscount || pct, itemSubtotal);
    }
    discount = Math.round(discount * 100) / 100;
  }

  const afterDiscount = Math.max(0, itemSubtotal - discount);
  const deliveryFee =
    afterDiscount >= settings.freeDeliveryThreshold || afterDiscount === 0
      ? 0
      : settings.deliveryFee;
  const platformFee = afterDiscount > 0 ? settings.platformFee : 0;
  const tax =
    settings.taxRatePercent > 0
      ? Math.round((afterDiscount * settings.taxRatePercent) / 100 * 100) / 100
      : 0;
  const total = Math.round((afterDiscount + deliveryFee + platformFee + tax) * 100) / 100;

  return { itemSubtotal, discount, deliveryFee, platformFee, tax, total };
}

export async function fetchPlatformSettings(): Promise<PlatformSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'platform'));
    if (snap.exists()) {
      return snap.data() as PlatformSettings;
    }
    return DEFAULT_PLATFORM_SETTINGS;
  } catch {
    return DEFAULT_PLATFORM_SETTINGS;
  }
}

export async function placeOrderTransaction(params: {
  idempotencyKey: string;
  shopId: string;
  cartItems: CartItem[];
  address: OrderAddressSnapshot;
  deliveryInstructions?: string;
  couponCode?: string;
  customerName: string;
  customerPhone?: string;
}): Promise<{ orderId: string; otpCode: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with a verified account before placing an order.');
  }

  const safeKey = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '');
  const orderId = `ord_${safeKey.slice(0, 36)}`;
  const otpCode = generateFourDigitOtp();
  const otpSalt = generateSalt(16);
  const otpHash = await sha256Hex(`${otpCode}:${otpSalt}`);
  const settings = await fetchPlatformSettings();

  let couponDoc: Coupon | null = null;
  if (params.couponCode) {
    const couponSnap = await getDocs(
      query(
        collection(db, 'coupons'),
        where('code', '==', params.couponCode.trim().toUpperCase()),
        where('isActive', '==', true),
        limit(1)
      )
    );
    if (!couponSnap.empty) {
      couponDoc = couponSnap.docs[0].data() as Coupon;
    }
  }

  try {
    const result = await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', orderId);
      const existingOrder = await tx.get(orderRef);
      if (existingOrder.exists()) {
        const secretRef = doc(db, 'orderSecrets', orderId);
        const existingSecret = await tx.get(secretRef);
        return {
          orderId,
          otpCode: existingSecret.exists() ? (existingSecret.data().otpCode as string) : otpCode,
          alreadyExisted: true,
        };
      }

      const shopRef = doc(db, 'shops', params.shopId);
      const shopSnap = await tx.get(shopRef);
      if (!shopSnap.exists()) {
        throw new Error('Selected store could not be found.');
      }
      const shop = shopSnap.data() as Shop;
      if (shop.approvalStatus !== 'approved' || !shop.isOpen) {
        throw new Error(`${shop.name} is currently closed or unavailable.`);
      }

      const productSnapshots: Array<{ ref: ReturnType<typeof doc>; product: Product; quantity: number }> = [];
      for (const item of params.cartItems) {
        const prodRef = doc(db, 'products', item.productId);
        const prodSnap = await tx.get(prodRef);
        if (!prodSnap.exists()) {
          throw new Error(`Product "${item.name}" is no longer available.`);
        }
        const prod = prodSnap.data() as Product;
        if (prod.shopId !== shop.shopId) {
          throw new Error(`Product "${prod.name}" does not belong to ${shop.name}.`);
        }
        if (!prod.isAvailable || prod.stockQuantity < item.quantity) {
          throw new Error(`Insufficient stock for "${prod.name}" (${prod.stockQuantity} left).`);
        }
        productSnapshots.push({ ref: prodRef, product: prod, quantity: item.quantity });
      }

      const immutableItems: OrderItemSnapshot[] = productSnapshots.map(({ product, quantity }) => ({
        productId: product.productId,
        name: product.name,
        unit: product.unit,
        unitPrice: product.sellingPrice,
        mrp: product.mrp,
        quantity,
        lineTotal: Math.round(product.sellingPrice * quantity * 100) / 100,
        imageUrl: product.imageUrl || '',
      }));

      const totals = calculateOrderTotals(immutableItems, settings, couponDoc);
      if (totals.itemSubtotal < settings.minOrderValue) {
        throw new Error(`Minimum order value is ₹${settings.minOrderValue}.`);
      }

      const merchantSnap = await tx.get(doc(db, 'merchants', shop.merchantId));
      const merchantEmail = merchantSnap.exists()
        ? ((merchantSnap.data() as { email?: string }).email || '')
        : '';

      const lowStockCrossings: Array<{ product: Product; nextStock: number }> = [];

      // Decrement inventory atomically
      for (const { ref, product, quantity } of productSnapshots) {
        const nextStock = product.stockQuantity - quantity;
        tx.update(ref, {
          stockQuantity: nextStock,
          updatedAt: serverTimestamp(),
        });
        if (isLowStockQuantity(nextStock) && (product.stockQuantity >= 10 || nextStock === 0)) {
          lowStockCrossings.push({ product, nextStock });
        }
      }

      const expiresAt = Timestamp.fromDate(new Date(Date.now() + 2 * 60 * 60 * 1000));
      const orderPayload: Record<string, unknown> = {
        orderId,
        idempotencyKey: safeKey,
        customerId: user.uid,
        customerName: params.customerName,
        merchantId: shop.merchantId,
        merchantOwnerId: shop.ownerId,
        shopId: shop.shopId,
        shopName: shop.name,
        shopAddress: shop.address,
        shopLat: shop.lat,
        shopLng: shop.lng,
        items: immutableItems,
        itemSubtotal: totals.itemSubtotal,
        discount: totals.discount,
        deliveryFee: totals.deliveryFee,
        platformFee: totals.platformFee,
        tax: totals.tax,
        total: totals.total,
        paymentMethod: 'COD',
        paymentStatus: 'pending',
        orderStatus: 'pending',
        deliveryAddressSnapshot: params.address,
        otpVerified: false,
        otpExpiresAt: expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.customerPhone) orderPayload.customerPhone = params.customerPhone;
      if (params.deliveryInstructions) orderPayload.deliveryInstructions = params.deliveryInstructions;
      if (couponDoc && totals.discount > 0) orderPayload.couponCode = couponDoc.code;

      const secretRef = doc(db, 'orderSecrets', orderId);
      tx.set(orderRef, orderPayload);
      tx.set(secretRef, {
        orderId,
        customerId: user.uid,
        otpCode,
        otpHash,
        otpSalt,
        used: false,
        expiresAt,
        createdAt: serverTimestamp(),
      });

      const cartRef = doc(db, 'carts', user.uid);
      tx.set(cartRef, {
        userId: user.uid,
        items: [],
        updatedAt: serverTimestamp(),
      });

      return {
        orderId,
        otpCode,
        alreadyExisted: false,
        merchantOwnerId: shop.ownerId,
        merchantEmail,
        shop,
        shopName: shop.name,
        total: totals.total,
        lowStockCrossings,
      };
    });

    if (!result.alreadyExisted) {
      await createAppNotification({
        userId: user.uid,
        title: `Order Placed #${orderId.slice(-6).toUpperCase()}`,
        message: `Your COD order (₹${result.total}) at ${result.shopName} has been placed. Share OTP ${result.otpCode} at delivery.`,
        type: 'order',
        relatedOrderId: orderId,
      });

      if (result.merchantOwnerId) {
        await createAppNotification({
          userId: result.merchantOwnerId,
          title: `New Order #${orderId.slice(-6).toUpperCase()}`,
          message: `${params.customerName} placed a COD order worth ₹${result.total} at ${result.shopName}.`,
          type: 'order',
          relatedOrderId: orderId,
        });
      }

      if (result.lowStockCrossings && result.lowStockCrossings.length > 0) {
        for (const item of result.lowStockCrossings) {
          try {
            await triggerLowStockRefillAlert({
              product: item.product,
              nextStock: item.nextStock,
              shop: result.shop,
              recipientEmail: result.merchantEmail,
            });
          } catch {
            // Do not fail customer checkout if alert dispatch fails
          }
        }
      }
    }

    return { orderId: result.orderId, otpCode: result.otpCode };
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
  }
}

export async function claimOrderAsPartner(
  order: Order,
  partner: DeliveryPartnerProfile
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required');
  const settings = await fetchPlatformSettings();
  const assignmentId = `asg_${order.orderId}`;

  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', order.orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) throw new Error('Order no longer exists.');
      const freshOrder = orderSnap.data() as Order;
      if (freshOrder.orderStatus !== 'ready_for_pickup' || freshOrder.deliveryPartnerId) {
        throw new Error('This order has already been claimed by another partner.');
      }

      const assignRef = doc(db, 'deliveryAssignments', assignmentId);
      tx.update(orderRef, {
        deliveryPartnerId: partner.partnerId,
        deliveryPartnerOwnerId: user.uid,
        deliveryPartnerName: partner.fullName,
        orderStatus: 'assigned',
        updatedAt: serverTimestamp(),
      });

      tx.set(assignRef, {
        assignmentId,
        orderId: order.orderId,
        shopId: order.shopId,
        merchantId: order.merchantId,
        customerId: order.customerId,
        deliveryPartnerId: partner.partnerId,
        deliveryPartnerOwnerId: user.uid,
        deliveryPartnerName: partner.fullName,
        status: 'accepted',
        earningAmount: settings.partnerBaseEarning,
        codAmountToCollect: order.total,
        partnerLat: partner.currentLat ?? order.shopLat ?? 18.5362,
        partnerLng: partner.currentLng ?? order.shopLng ?? 73.7927,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const partnerRef = doc(db, 'deliveryPartners', partner.partnerId);
      tx.update(partnerRef, {
        activeAssignmentId: assignmentId,
        updatedAt: serverTimestamp(),
      });
    });

    const notifId = createId('ntf');
    await setDoc(doc(db, 'notifications', notifId), {
      notificationId: notifId,
      userId: order.customerId,
      title: 'Delivery Partner Assigned',
      message: `${partner.fullName} is heading to ${order.shopName} to pick up your order.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      isRead: false,
      createdAt: serverTimestamp(),
    });

    return assignmentId;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.orderId}`);
  }
}

export async function updateDeliveryStatus(
  order: Order,
  assignment: DeliveryAssignment,
  nextStatus: 'picked_up' | 'out_for_delivery'
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.orderId), {
      orderStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'deliveryAssignments', assignment.assignmentId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const notifId = createId('ntf');
    await setDoc(doc(db, 'notifications', notifId), {
      notificationId: notifId,
      userId: order.customerId,
      title: nextStatus === 'picked_up' ? 'Order Picked Up' : 'Out for Delivery',
      message:
        nextStatus === 'picked_up'
          ? `${assignment.deliveryPartnerName || 'Your rider'} picked up your order from ${order.shopName}.`
          : `Your ZINGO order is arriving shortly. Keep your 4-digit delivery OTP ready.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function verifyOtpAndCompleteDelivery(
  order: Order,
  assignment: DeliveryAssignment,
  submittedOtp: string
): Promise<void> {
  const cleanOtp = submittedOtp.trim();
  if (!/^[0-9]{4}$/.test(cleanOtp)) {
    throw new Error('Please enter a valid 4-digit OTP.');
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orderSecrets', order.orderId), {
      used: true,
      submittedOtp: cleanOtp,
    });
    batch.update(doc(db, 'orders', order.orderId), {
      orderStatus: 'delivered',
      paymentStatus: 'collected',
      otpVerified: true,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'deliveryAssignments', assignment.assignmentId), {
      status: 'delivered',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'deliveryPartners', assignment.deliveryPartnerId), {
      activeAssignmentId: '',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await createAppNotification({
      userId: order.customerId,
      title: 'Order Delivered',
      message: `Your order from ${order.shopName} has been delivered. Rate your experience!`,
      type: 'order',
      relatedOrderId: order.orderId,
    });

    if (order.merchantOwnerId) {
      await createAppNotification({
        userId: order.merchantOwnerId,
        title: `Delivered #${order.orderId.slice(-6).toUpperCase()}`,
        message: `${assignment.deliveryPartnerName || 'Rider'} delivered ${order.customerName}'s order and collected ₹${order.total} COD.`,
        type: 'delivery',
        relatedOrderId: order.orderId,
      });
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
      throw new Error('Invalid, expired, or already-used delivery OTP. Ask the customer to verify the 4-digit code on their order screen.');
    }
    throw error;
  }
}

export async function updateMerchantOrderStatus(
  order: Order,
  nextStatus: Extract<OrderStatus, 'accepted' | 'rejected' | 'preparing' | 'ready_for_pickup'>,
  rejectionReason?: string
): Promise<void> {
  try {
    const updates: Record<string, unknown> = {
      orderStatus: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (nextStatus === 'rejected' && rejectionReason) {
      updates.rejectionReason = rejectionReason;
    }
    await updateDoc(doc(db, 'orders', order.orderId), updates);

    const statusLabels: Record<string, string> = {
      accepted: 'Order Accepted by Store',
      rejected: 'Order Rejected by Store',
      preparing: 'Packing Your Items',
      ready_for_pickup: 'Ready for Pickup',
    };
    const notifId = createId('ntf');
    await setDoc(doc(db, 'notifications', notifId), {
      notificationId: notifId,
      userId: order.customerId,
      title: statusLabels[nextStatus] || 'Order Updated',
      message: `${order.shopName} updated order #${order.orderId.slice(-6).toUpperCase()} to ${nextStatus.replace(/_/g, ' ')}.`,
      type: 'order',
      relatedOrderId: order.orderId,
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function logAdminAudit(params: {
  action: string;
  targetCollection: string;
  targetId: string;
  details: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const logId = createId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      logId,
      actorId: user.uid,
      actorEmail: user.email || '',
      actorRole: 'super_admin',
      action: params.action,
      targetCollection: params.targetCollection,
      targetId: params.targetId,
      details: params.details,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${logId}`);
  }
}

export async function fetchUserAddresses(uid: string): Promise<Address[]> {
  try {
    const q = query(
      collection(db, 'addresses'),
      where('userId', '==', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Address)
      .sort((a, b) => {
        const at = typeof a.createdAt === 'object' && a.createdAt && 'toMillis' in a.createdAt ? (a.createdAt as { toMillis: () => number }).toMillis() : 0;
        const bt = typeof b.createdAt === 'object' && b.createdAt && 'toMillis' in b.createdAt ? (b.createdAt as { toMillis: () => number }).toMillis() : 0;
        return bt - at;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'addresses');
  }
}
