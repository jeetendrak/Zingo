import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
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
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebase';
import {
  createAppNotification,
  isLowStockQuantity,
  notifyActiveAdmins,
  triggerLowStockRefillAlert,
} from './alerts';
import { isShopSubscriptionExpired } from '../utils/locationFilter';
import type {
  Address,
  CartItem,
  Coupon,
  DeliveryAssignment,
  DeliveryMode,
  DeliveryPartnerProfile,
  DeliveryProof,
  Order,
  OrderAddressSnapshot,
  OrderItemSnapshot,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PlatformSettings,
  Product,
  SettlementStatus,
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
  monthlySubscriptionPrice: 500,
  trialDurationDays: 7,
  onlinePaymentsEnabled: true,
  globalCodEnabled: true,
  globalUpiEnabled: true,
  autoSettlementsEnabled: false,
  announcementBanner: '10-minute delivery across active Pune zones · Use code SAVE20 on orders ₹99+',
  updatedAt: null,
};

export function resolveAllowedPaymentMethods(
  settings: PlatformSettings,
  shop?: Pick<Shop, 'allowedPaymentMethods'> | null
): PaymentMethod[] {
  const globalCod = settings.globalCodEnabled ?? true;
  const globalUpi = settings.globalUpiEnabled ?? true;
  const shopAllowed: PaymentMethod[] =
    shop?.allowedPaymentMethods && shop.allowedPaymentMethods.length > 0
      ? shop.allowedPaymentMethods
      : ['COD', 'UPI'];
  return shopAllowed.filter((m) => (m === 'COD' ? globalCod : globalUpi));
}

export function canCustomerCancelOrder(
  order: Pick<Order, 'orderStatus' | 'paymentStatus'>
): boolean {
  return (
    order.paymentStatus === 'pending' &&
    (order.orderStatus === 'pending' || order.orderStatus === 'accepted')
  );
}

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
  platformCommission: number;
  merchantPayable: number;
}

export function calculateOrderTotals(
  items: Array<{ unitPrice: number; quantity: number }>,
  settings: PlatformSettings,
  coupon?: Coupon | null,
  shop?: Pick<Shop, 'deliveryMode' | 'selfDeliveryFee'> | null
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
  const effectiveBaseDeliveryFee =
    shop?.deliveryMode === 'store_self_delivery' && typeof shop.selfDeliveryFee === 'number'
      ? shop.selfDeliveryFee
      : settings.deliveryFee;

  const deliveryFee =
    afterDiscount >= settings.freeDeliveryThreshold || afterDiscount === 0
      ? 0
      : effectiveBaseDeliveryFee;
  const platformFee = afterDiscount > 0 ? settings.platformFee : 0;
  const tax =
    settings.taxRatePercent > 0
      ? Math.round((afterDiscount * settings.taxRatePercent) / 100 * 100) / 100
      : 0;
  const total = Math.round((afterDiscount + deliveryFee + platformFee + tax) * 100) / 100;

  const commissionPercent = Math.max(0, Math.min(50, settings.commissionPercent ?? 12));
  const platformCommission = Math.round(((afterDiscount * commissionPercent) / 100) * 100) / 100;
  const selfDeliveryShare = shop?.deliveryMode === 'store_self_delivery' ? deliveryFee : 0;
  const merchantPayable = Math.max(
    0,
    Math.round((afterDiscount - platformCommission + selfDeliveryShare) * 100) / 100
  );

  return {
    itemSubtotal,
    discount,
    deliveryFee,
    platformFee,
    tax,
    total,
    platformCommission,
    merchantPayable,
  };
}

export async function fetchPlatformSettings(): Promise<PlatformSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'platform'));
    if (snap.exists()) {
      return { ...DEFAULT_PLATFORM_SETTINGS, ...(snap.data() as PlatformSettings) };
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
  paymentMethod?: PaymentMethod;
  upiTransactionRef?: string;
  skipCartUpdate?: boolean;
}): Promise<{ orderId: string; otpCode: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with a verified account before placing an order.');
  }

  const safeKey = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '');
  const orderId = `ord_${safeKey.slice(0, 110)}`;

  // Customer Delivery OTP (Stage C)
  const otpCode = generateFourDigitOtp();
  const otpSalt = generateSalt(16);
  const otpHash = await sha256Hex(`${otpCode}:${otpSalt}`);

  // Partner Pickup PIN (Stage B) & Merchant Confirm PIN (Stage A)
  const pickupPin = generateFourDigitOtp();
  const pickupSalt = generateSalt(16);
  const pickupPinHash = await sha256Hex(`${pickupPin}:${pickupSalt}`);

  const confirmPin = generateFourDigitOtp();
  const confirmSalt = generateSalt(16);
  const confirmPinHash = await sha256Hex(`${confirmPin}:${confirmSalt}`);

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
      if (shop.deliveryAvailable === false) {
        throw new Error(`${shop.name} has temporarily paused deliveries.`);
      }
      if (isShopSubscriptionExpired(shop)) {
        throw new Error(`${shop.name} is not currently accepting new orders (subscription renewal pending).`);
      }

      const selectedMethod: PaymentMethod = params.paymentMethod === 'UPI' ? 'UPI' : 'COD';
      const allowedMethods = resolveAllowedPaymentMethods(settings, shop);
      if (!allowedMethods.includes(selectedMethod)) {
        throw new Error(`${selectedMethod} payment is currently disabled for ${shop.name}. Please choose another allowed payment method.`);
      }
      const cleanUpiRef = (params.upiTransactionRef || '').trim().slice(0, 128);
      if (selectedMethod === 'UPI' && cleanUpiRef.length < 4) {
        throw new Error('Please enter a valid UPI Transaction / UTR reference (min 4 characters).');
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
        ...(typeof product.packSize === 'number' ? { packSize: product.packSize } : {}),
        ...(product.unitType ? { unitType: product.unitType } : {}),
        unitPrice: product.sellingPrice,
        mrp: product.mrp,
        quantity,
        lineTotal: Math.round(product.sellingPrice * quantity * 100) / 100,
        imageUrl: product.imageUrl || '',
      }));

      const totals = calculateOrderTotals(immutableItems, settings, couponDoc, shop);
      if (totals.itemSubtotal < settings.minOrderValue) {
        throw new Error(`Minimum order value is ₹${settings.minOrderValue}.`);
      }

      const deliveryMode: DeliveryMode =
        shop.deliveryMode === 'store_self_delivery' ? 'store_self_delivery' : 'zingo_partner';

      const lowStockCrossings: Array<{ product: Product; nextStock: number }> = [];

      for (const { ref: prodRef, product, quantity } of productSnapshots) {
        const nextStock = product.stockQuantity - quantity;
        tx.update(prodRef, {
          stockQuantity: nextStock,
          updatedAt: serverTimestamp(),
        });
        if (isLowStockQuantity(nextStock) && (product.stockQuantity >= 10 || nextStock === 0)) {
          lowStockCrossings.push({ product, nextStock });
        }
      }

      const expiresAt = Timestamp.fromDate(new Date(Date.now() + 2 * 60 * 60 * 1000));
      const pickupExpiresAt = Timestamp.fromDate(new Date(Date.now() + 6 * 60 * 60 * 1000));
      const initialPaymentStatus: PaymentStatus = selectedMethod === 'UPI' ? 'paid' : 'pending';
      const initialSettlementStatus: SettlementStatus = selectedMethod === 'UPI' ? 'eligible' : 'pending';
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
        deliveryMode,
        assignmentStatus: 'unassigned',
        pickupVerified: false,
        confirmVerified: false,
        items: immutableItems,
        itemSubtotal: totals.itemSubtotal,
        discount: totals.discount,
        deliveryFee: totals.deliveryFee,
        platformFee: totals.platformFee,
        tax: totals.tax,
        total: totals.total,
        merchantPayable: totals.merchantPayable,
        platformCommission: totals.platformCommission,
        refundAmount: 0,
        settlementStatus: initialSettlementStatus,
        paymentMethod: selectedMethod,
        paymentStatus: initialPaymentStatus,
        ...(selectedMethod === 'UPI' ? { upiTransactionRef: cleanUpiRef } : {}),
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
      if (shop.isDemo) orderPayload.isDemo = true;

      const secretRef = doc(db, 'orderSecrets', orderId);
      const stageSecretRef = doc(db, 'orderStageSecrets', orderId);
      tx.set(orderRef, orderPayload);
      tx.set(secretRef, {
        orderId,
        customerId: user.uid,
        otpCode,
        otpHash,
        otpSalt,
        used: false,
        attempts: 0,
        maxAttempts: 5,
        expiresAt,
        createdAt: serverTimestamp(),
      });
      tx.set(stageSecretRef, {
        orderId,
        merchantOwnerId: shop.ownerId,
        customerId: user.uid,
        pickupPin,
        pickupPinHash,
        pickupSalt,
        pickupUsed: false,
        pickupAttempts: 0,
        maxAttempts: 5,
        pickupExpiresAt,
        confirmPin,
        confirmPinHash,
        confirmSalt,
        confirmUsed: false,
        confirmAttempts: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const entryId = `led_${orderId}`;
      tx.set(doc(db, 'financialLedger', entryId), {
        entryId,
        orderId,
        customerId: user.uid,
        merchantId: shop.merchantId,
        merchantOwnerId: shop.ownerId,
        shopId: shop.shopId,
        shopName: shop.name,
        deliveryMode,
        paymentMethod: selectedMethod,
        paymentStatus: initialPaymentStatus,
        ...(selectedMethod === 'UPI' ? { upiTransactionRef: cleanUpiRef } : {}),
        grossAmount: totals.total,
        itemSubtotal: totals.itemSubtotal,
        discount: totals.discount,
        deliveryFee: totals.deliveryFee,
        platformFee: totals.platformFee,
        tax: totals.tax,
        platformCommission: totals.platformCommission,
        merchantPayable: totals.merchantPayable,
        refundAmount: 0,
        settlementStatus: initialSettlementStatus,
        notes:
          selectedMethod === 'UPI'
            ? `UPI prepaid (${cleanUpiRef}); eligible for settlement upon delivery.`
            : 'COD order placed; settlement eligible upon delivery confirmation.',
        ...(shop.isDemo ? { isDemo: true } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!params.skipCartUpdate) {
        const cartRef = doc(db, 'carts', user.uid);
        tx.set(cartRef, {
          userId: user.uid,
          items: [],
          updatedAt: serverTimestamp(),
        });
      }

      return {
        orderId,
        otpCode,
        alreadyExisted: false,
        merchantOwnerId: shop.ownerId,
        shop,
        shopName: shop.name,
        total: totals.total,
        selectedMethod,
        lowStockCrossings,
      };
    });

    if (!result.alreadyExisted) {
      await createAppNotification({
        userId: user.uid,
        title: `Order Placed #${orderId.slice(-6).toUpperCase()}`,
        message: `Your ${result.selectedMethod} order (₹${result.total}) at ${result.shopName} has been placed.${result.selectedMethod === 'UPI' ? ' Payment completed.' : ''} Share OTP ${result.otpCode} at delivery.`,
        type: 'order',
        relatedOrderId: orderId,
        dedupeKey: `ord_placed_cust_${orderId}`,
      });

      if (result.merchantOwnerId) {
        await createAppNotification({
          userId: result.merchantOwnerId,
          title: `New Order #${orderId.slice(-6).toUpperCase()}`,
          message: `${params.customerName} placed a ${result.selectedMethod} order worth ₹${result.total} at ${result.shopName}.`,
          type: 'order',
          relatedOrderId: orderId,
          dedupeKey: `ord_placed_mrc_${orderId}`,
        });
      }

      if (result.lowStockCrossings && result.lowStockCrossings.length > 0) {
        for (const item of result.lowStockCrossings) {
          try {
            await triggerLowStockRefillAlert({
              product: item.product,
              nextStock: item.nextStock,
              shop: result.shop,
              recipientEmail: '',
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
  if (order.deliveryMode === 'store_self_delivery') {
    throw new Error('This order is fulfilled directly by Store Self Delivery.');
  }
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required');
  const settings = await fetchPlatformSettings();
  const assignmentId = `asg_${order.orderId}_${Date.now().toString(36)}`;

  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', order.orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) throw new Error('Order no longer exists.');
      const freshOrder = orderSnap.data() as Order;
      if (freshOrder.deliveryMode === 'store_self_delivery') {
        throw new Error('This order uses Store Self Delivery and cannot be claimed by ZINGO riders.');
      }
      if (freshOrder.orderStatus !== 'ready_for_pickup' || freshOrder.deliveryPartnerId) {
        throw new Error('This order has already been claimed by another partner.');
      }

      const assignRef = doc(db, 'deliveryAssignments', assignmentId);
      tx.update(orderRef, {
        deliveryPartnerId: partner.partnerId,
        deliveryPartnerOwnerId: user.uid,
        deliveryPartnerName: partner.fullName,
        activeAssignmentId: assignmentId,
        orderStatus: 'assigned',
        assignmentStatus: 'accepted',
        assignedAt: serverTimestamp(),
        partnerAcceptedAt: serverTimestamp(),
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
        assignedBy: 'partner_claim',
        acceptedAt: serverTimestamp(),
        earningAmount: settings.partnerBaseEarning,
        codAmountToCollect: order.paymentStatus === 'paid' ? 0 : order.total,
        partnerLat: partner.currentLat ?? order.shopLat ?? 18.5362,
        partnerLng: partner.currentLng ?? order.shopLng ?? 73.7927,
        ...(order.isDemo ? { isDemo: true } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const partnerRef = doc(db, 'deliveryPartners', partner.partnerId);
      tx.update(partnerRef, {
        activeAssignmentId: assignmentId,
        updatedAt: serverTimestamp(),
      });
    });

    await createAppNotification({
      userId: order.customerId,
      title: 'Delivery Partner Assigned',
      message: `${partner.fullName} is heading to ${order.shopName} to pick up your order.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_claim_${order.orderId}_${partner.partnerId}`,
    });

    if (order.merchantOwnerId) {
      await createAppNotification({
        userId: order.merchantOwnerId,
        title: `Rider Claimed Order #${order.orderId.slice(-6).toUpperCase()}`,
        message: `${partner.fullName} claimed the pickup. Share the 4-digit Pickup PIN when the rider arrives.`,
        type: 'delivery',
        relatedOrderId: order.orderId,
        dedupeKey: `mrc_claim_${order.orderId}_${partner.partnerId}`,
      });
    }

    return assignmentId;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.orderId}`);
  }
}

/**
 * Merchant manual assignment of a ZINGO Delivery Partner (Option B).
 * Marks any previous non-picked-up assignment as reassigned, sets
 * assignmentStatus='pending_acceptance' with a 10-minute acceptance window,
 * and creates a fresh deliveryAssignments document. Does NOT mutate deliveryPartners
 * directly because rules restrict deliveryPartners writes to owner/admin.
 */
export async function assignPartnerManuallyTransaction(
  order: Order,
  partner: DeliveryPartnerProfile
): Promise<string> {
  if (order.deliveryMode === 'store_self_delivery') {
    throw new Error('This order uses Store Self Delivery.');
  }
  if (partner.approvalStatus !== 'approved') {
    throw new Error('Selected delivery partner is not approved.');
  }
  const settings = await fetchPlatformSettings();
  const assignmentId = `asg_${order.orderId}_${Date.now().toString(36)}`;
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000));

  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', order.orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) throw new Error('Order no longer exists.');
      const freshOrder = orderSnap.data() as Order;

      if (
        freshOrder.orderStatus !== 'ready_for_pickup' &&
        !(freshOrder.orderStatus === 'assigned' && !freshOrder.pickupVerified)
      ) {
        throw new Error('Partner can only be assigned or reassigned before pickup verification.');
      }

      const prevId = freshOrder.activeAssignmentId || (freshOrder.deliveryPartnerId ? `asg_${order.orderId}` : '');
      if (prevId) {
        const prevRef = doc(db, 'deliveryAssignments', prevId);
        const prevSnap = await tx.get(prevRef);
        if (prevSnap.exists()) {
          const prevStatus = (prevSnap.data() as DeliveryAssignment).status;
          if (prevStatus === 'assigned' || prevStatus === 'accepted') {
            tx.update(prevRef, {
              status: 'reassigned',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      tx.update(orderRef, {
        orderStatus: 'assigned',
        assignmentStatus: 'pending_acceptance',
        deliveryPartnerId: partner.partnerId,
        deliveryPartnerOwnerId: partner.ownerId,
        deliveryPartnerName: partner.fullName,
        activeAssignmentId: assignmentId,
        assignedAt: serverTimestamp(),
        assignmentExpiresAt: expiresAt,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'deliveryAssignments', assignmentId), {
        assignmentId,
        orderId: order.orderId,
        shopId: order.shopId,
        merchantId: order.merchantId,
        customerId: order.customerId,
        deliveryPartnerId: partner.partnerId,
        deliveryPartnerOwnerId: partner.ownerId,
        deliveryPartnerName: partner.fullName,
        status: 'assigned',
        assignedBy: 'merchant_manual',
        earningAmount: settings.partnerBaseEarning,
        codAmountToCollect: freshOrder.paymentStatus === 'paid' ? 0 : freshOrder.total,
        partnerLat: partner.currentLat ?? freshOrder.shopLat ?? 18.5362,
        partnerLng: partner.currentLng ?? freshOrder.shopLng ?? 73.7927,
        ...(freshOrder.isDemo ? { isDemo: true } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await createAppNotification({
      userId: partner.ownerId,
      title: `Delivery Request #${order.orderId.slice(-6).toUpperCase()}`,
      message: `${order.shopName} assigned a delivery to you (${order.deliveryAddressSnapshot.city}). Accept within 10 mins to start pickup.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `ptr_manual_asg_${order.orderId}_${assignmentId}`,
    });

    await createAppNotification({
      userId: order.customerId,
      title: 'Delivery Partner Assigned',
      message: `${order.shopName} assigned ${partner.fullName} to your order. Waiting for rider confirmation.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_manual_asg_${order.orderId}_${assignmentId}`,
    });

    return assignmentId;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.orderId}`);
  }
}

export async function respondToPartnerAssignmentTransaction(
  order: Order,
  assignment: DeliveryAssignment,
  accept: boolean,
  reason?: string,
  timedOut = false
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');

  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', order.orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) throw new Error('Order not found.');
      const fresh = orderSnap.data() as Order;
      if (fresh.deliveryPartnerOwnerId !== user.uid) {
        throw new Error('This assignment no longer belongs to your account.');
      }
      if (fresh.pickupVerified) {
        throw new Error('Order has already been picked up.');
      }

      const assignRef = doc(db, 'deliveryAssignments', assignment.assignmentId);
      const partnerRef = doc(db, 'deliveryPartners', assignment.deliveryPartnerId);

      if (accept) {
        tx.update(orderRef, {
          assignmentStatus: 'accepted',
          partnerAcceptedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(assignRef, {
          status: 'accepted',
          acceptedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(partnerRef, {
          activeAssignmentId: assignment.assignmentId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(orderRef, {
          orderStatus: 'ready_for_pickup',
          assignmentStatus: timedOut ? 'timed_out' : 'rejected',
          deliveryPartnerId: '',
          deliveryPartnerOwnerId: '',
          deliveryPartnerName: '',
          activeAssignmentId: '',
          updatedAt: serverTimestamp(),
        });
        tx.update(assignRef, {
          status: 'cancelled',
          declinedAt: serverTimestamp(),
          declineReason: (reason || (timedOut ? 'Acceptance timeout' : 'Partner declined')).slice(0, 300),
          updatedAt: serverTimestamp(),
        });
        tx.update(partnerRef, {
          activeAssignmentId: '',
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (accept) {
      await createAppNotification({
        userId: order.merchantOwnerId,
        title: `Partner Accepted #${order.orderId.slice(-6).toUpperCase()}`,
        message: `${assignment.deliveryPartnerName || 'Rider'} accepted the assignment and is heading to ${order.shopName}.`,
        type: 'delivery',
        relatedOrderId: order.orderId,
        dedupeKey: `mrc_acc_${assignment.assignmentId}`,
      });
      await createAppNotification({
        userId: order.customerId,
        title: 'Rider Confirmed Pickup',
        message: `${assignment.deliveryPartnerName || 'Your rider'} is on the way to ${order.shopName}.`,
        type: 'delivery',
        relatedOrderId: order.orderId,
        dedupeKey: `cust_acc_${assignment.assignmentId}`,
      });
    } else {
      await createAppNotification({
        userId: order.merchantOwnerId,
        title: timedOut
          ? `Assignment Timed Out #${order.orderId.slice(-6).toUpperCase()}`
          : `Partner Declined #${order.orderId.slice(-6).toUpperCase()}`,
        message: `${assignment.deliveryPartnerName || 'Partner'} could not take this delivery${reason ? ` (${reason})` : ''}. Please assign another rider.`,
        type: 'alert',
        relatedOrderId: order.orderId,
        dedupeKey: `mrc_dec_${assignment.assignmentId}`,
      });
      await notifyActiveAdmins({
        title: timedOut
          ? `Assignment Timeout #${order.orderId.slice(-6).toUpperCase()}`
          : `Assignment Declined #${order.orderId.slice(-6).toUpperCase()}`,
        message: `${order.shopName} order returned to Ready for Pickup after ${timedOut ? 'timeout' : 'partner decline'}.`,
        type: 'alert',
        relatedOrderId: order.orderId,
        dedupeKey: `adm_dec_${assignment.assignmentId}`,
      });
    }
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function verifyPickupPinTransaction(
  order: Order,
  assignment: DeliveryAssignment,
  submittedPin: string
): Promise<void> {
  const cleanPin = submittedPin.trim();
  if (!/^[0-9]{4}$/.test(cleanPin)) {
    throw new Error('Enter the valid 4-digit Pickup PIN from the merchant.');
  }

  const stageRef = doc(db, 'orderStageSecrets', order.orderId);
  try {
    const batch = writeBatch(db);
    batch.update(stageRef, {
      pickupUsed: true,
      submittedPickupPin: cleanPin,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'orders', order.orderId), {
      orderStatus: 'picked_up',
      pickupVerified: true,
      pickupVerifiedAt: serverTimestamp(),
      pickedUpAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'deliveryAssignments', assignment.assignmentId), {
      status: 'picked_up',
      pickedUpAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await createAppNotification({
      userId: order.customerId,
      title: 'Order Picked Up',
      message: `${assignment.deliveryPartnerName || 'Your rider'} verified pickup at ${order.shopName} and is heading your way.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_picked_${order.orderId}`,
    });
    await createAppNotification({
      userId: order.merchantOwnerId,
      title: `Order Picked Up #${order.orderId.slice(-6).toUpperCase()}`,
      message: `${assignment.deliveryPartnerName || 'Rider'} verified the Pickup PIN and collected the package.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `mrc_picked_${order.orderId}`,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
      try {
        await updateDoc(stageRef, {
          pickupAttempts: increment(1),
          pickupLastFailedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        throw new Error('Incorrect Pickup PIN. Confirm the 4-digit Pickup PIN with the store merchant.');
      } catch (incErr) {
        const incMsg = incErr instanceof Error ? incErr.message : String(incErr);
        if (incMsg.includes('Incorrect Pickup PIN')) throw incErr;
        // Increment failed -> lockout reached (maxAttempts: 5) or order has no stage secret
        await createAppNotification({
          userId: order.merchantOwnerId,
          title: `Pickup PIN Locked #${order.orderId.slice(-6).toUpperCase()}`,
          message: 'Partner reached maximum Pickup PIN attempts. Regenerate the Pickup PIN in Order Details.',
          type: 'security',
          relatedOrderId: order.orderId,
          dedupeKey: `mrc_pickup_lock_${order.orderId}`,
        }).catch(() => {});
        await notifyActiveAdmins({
          title: `Pickup PIN Lockout #${order.orderId.slice(-6).toUpperCase()}`,
          message: `5 failed Pickup PIN attempts at ${order.shopName}.`,
          type: 'security',
          relatedOrderId: order.orderId,
          dedupeKey: `adm_pickup_lock_${order.orderId}`,
        }).catch(() => {});
        throw new Error('Pickup PIN locked or expired after max attempts. Ask the merchant to regenerate the Pickup PIN.');
      }
    }
    throw error;
  }
}

export async function verifyMerchantConfirmPinTransaction(
  order: Order,
  submittedPin: string
): Promise<void> {
  const cleanPin = submittedPin.trim();
  if (!/^[0-9]{4}$/.test(cleanPin)) {
    throw new Error('Enter a valid 4-digit confirmation PIN.');
  }
  const stageRef = doc(db, 'orderStageSecrets', order.orderId);
  try {
    const batch = writeBatch(db);
    batch.update(stageRef, {
      confirmUsed: true,
      submittedConfirmPin: cleanPin,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'orders', order.orderId), {
      confirmVerified: true,
      confirmVerifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
      throw new Error('Confirmation PIN does not match.');
    }
    throw error;
  }
}

export async function regenerateDeliveryOtp(order: Order): Promise<string> {
  const newOtp = generateFourDigitOtp();
  const newSalt = generateSalt(16);
  const newHash = await sha256Hex(`${newOtp}:${newSalt}`);
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 2 * 60 * 60 * 1000));

  await updateDoc(doc(db, 'orderSecrets', order.orderId), {
    otpCode: newOtp,
    otpHash: newHash,
    otpSalt: newSalt,
    expiresAt,
    attempts: 0,
    resentAt: serverTimestamp(),
  });
  await createAppNotification({
    userId: order.customerId,
    title: `New Delivery OTP #${order.orderId.slice(-6).toUpperCase()}`,
    message: `Your refreshed 4-digit delivery OTP is ${newOtp} (valid for 2 hours).`,
    type: 'security',
    relatedOrderId: order.orderId,
    dedupeKey: `otp_regen_${order.orderId}_${newOtp}`,
  });
  return newOtp;
}

export async function regeneratePickupPin(order: Order): Promise<string> {
  const newPin = generateFourDigitOtp();
  const newSalt = generateSalt(16);
  const newHash = await sha256Hex(`${newPin}:${newSalt}`);
  const pickupExpiresAt = Timestamp.fromDate(new Date(Date.now() + 6 * 60 * 60 * 1000));

  await updateDoc(doc(db, 'orderStageSecrets', order.orderId), {
    pickupPin: newPin,
    pickupPinHash: newHash,
    pickupSalt: newSalt,
    pickupExpiresAt,
    pickupAttempts: 0,
    updatedAt: serverTimestamp(),
  });
  return newPin;
}

const ALLOWED_PROOF_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export async function uploadDeliveryProofPhoto(
  order: Order,
  file: File
): Promise<DeliveryProof> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in required to upload delivery photo proof.');
  }
  if (!ALLOWED_PROOF_MIMES.has(file.type)) {
    throw new Error('Delivery photo must be JPEG, PNG, or WEBP.');
  }
  if (file.size <= 0 || file.size > MAX_PROOF_BYTES) {
    throw new Error('Delivery photo must be smaller than 5 MB.');
  }

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const safeName = `proof_${Date.now()}.${ext}`;
  const storagePath = `deliveryProofs/${order.orderId}/${safeName}`;
  const storageRef = ref(storage, storagePath);

  await uploadBytes(storageRef, file, {
    contentType: file.type,
    customMetadata: {
      uploadedBy: user.uid,
      customerId: order.customerId,
      merchantOwnerId: order.merchantOwnerId,
      deliveryPartnerOwnerId: order.deliveryPartnerOwnerId || '',
    },
  });

  const downloadUrl = await getDownloadURL(storageRef);
  return {
    storagePath,
    downloadUrl,
    fileName: file.name || safeName,
    mimeType: file.type,
    sizeBytes: file.size,
    uploadedAt: Timestamp.now(),
    uploadedBy: user.uid,
  };
}

export async function updateDeliveryStatus(
  order: Order,
  assignment: DeliveryAssignment,
  nextStatus: 'picked_up' | 'out_for_delivery'
): Promise<void> {
  try {
    const batch = writeBatch(db);
    if (nextStatus === 'out_for_delivery') {
      batch.update(doc(db, 'orders', order.orderId), {
        orderStatus: 'out_for_delivery',
        outForDeliveryAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(doc(db, 'orders', order.orderId), {
        orderStatus: 'picked_up',
        pickupVerified: true,
        pickupVerifiedAt: serverTimestamp(),
        pickedUpAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'deliveryAssignments', assignment.assignmentId), {
      status: nextStatus,
      ...(nextStatus === 'picked_up' ? { pickedUpAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await createAppNotification({
      userId: order.customerId,
      title: nextStatus === 'picked_up' ? 'Order Picked Up' : 'Out for Delivery',
      message:
        nextStatus === 'picked_up'
          ? `${assignment.deliveryPartnerName || 'Your rider'} picked up your order from ${order.shopName}.`
          : `Your ZINGO order is arriving shortly. Keep your 4-digit delivery OTP ready.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_del_${order.orderId}_${nextStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function verifyOtpAndCompleteDelivery(
  order: Order,
  assignment: DeliveryAssignment,
  submittedOtp: string,
  deliveryProof: DeliveryProof
): Promise<void> {
  const cleanOtp = submittedOtp.trim();
  if (!/^[0-9]{4}$/.test(cleanOtp)) {
    throw new Error('Please enter a valid 4-digit OTP.');
  }
  if (!deliveryProof?.storagePath || !deliveryProof?.downloadUrl) {
    throw new Error('Upload a delivery proof photo before completing delivery.');
  }

  const secretRef = doc(db, 'orderSecrets', order.orderId);
  try {
    const nextPaymentStatus: PaymentStatus =
      order.paymentStatus === 'paid' ? 'paid' : 'collected';
    const batch = writeBatch(db);
    batch.update(secretRef, {
      used: true,
      submittedOtp: cleanOtp,
    });
    batch.update(doc(db, 'orders', order.orderId), {
      orderStatus: 'delivered',
      paymentStatus: nextPaymentStatus,
      otpVerified: true,
      deliveryProof,
      deliveredAt: serverTimestamp(),
      completedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'deliveryAssignments', assignment.assignmentId), {
      status: 'delivered',
      deliveredAt: serverTimestamp(),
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
      message: `Your order from ${order.shopName} has been delivered with photo proof. Rate your experience!`,
      type: 'order',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_delivered_${order.orderId}`,
    });

    if (order.merchantOwnerId) {
      await createAppNotification({
        userId: order.merchantOwnerId,
        title: `Delivered #${order.orderId.slice(-6).toUpperCase()}`,
        message:
          order.paymentStatus === 'paid'
            ? `${assignment.deliveryPartnerName || 'Rider'} delivered ${order.customerName}'s prepaid UPI order (₹${order.total}).`
            : `${assignment.deliveryPartnerName || 'Rider'} delivered ${order.customerName}'s order and collected ₹${order.total} COD.`,
        type: 'delivery',
        relatedOrderId: order.orderId,
        dedupeKey: `mrc_delivered_${order.orderId}`,
      });
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
      try {
        await updateDoc(secretRef, {
          attempts: increment(1),
          lastFailedAt: serverTimestamp(),
        });
        throw new Error('Incorrect delivery OTP. Verify the 4-digit code shown on the customer order screen.');
      } catch (incErr) {
        const incMsg = incErr instanceof Error ? incErr.message : String(incErr);
        if (incMsg.includes('Incorrect delivery OTP')) throw incErr;
        await createAppNotification({
          userId: order.customerId,
          title: `OTP Locked #${order.orderId.slice(-6).toUpperCase()}`,
          message: 'Maximum wrong OTP attempts reached. Tap "Regenerate OTP" on your live tracking screen to continue.',
          type: 'security',
          relatedOrderId: order.orderId,
          dedupeKey: `cust_otp_lock_${order.orderId}`,
        }).catch(() => {});
        await notifyActiveAdmins({
          title: `Delivery OTP Lockout #${order.orderId.slice(-6).toUpperCase()}`,
          message: `5 wrong delivery OTP attempts reported for ${order.shopName} order.`,
          type: 'security',
          relatedOrderId: order.orderId,
          dedupeKey: `adm_otp_lock_${order.orderId}`,
        }).catch(() => {});
        throw new Error('OTP locked or expired after max attempts. Ask the customer to tap Regenerate OTP.');
      }
    }
    throw error;
  }
}

export async function assignSelfDeliveryStaff(
  order: Order,
  staffName: string,
  staffPhone: string
): Promise<void> {
  const cleanName = staffName.trim();
  const cleanPhone = staffPhone.trim();
  if (cleanName.length < 2 || cleanPhone.length < 6) {
    throw new Error('Enter valid delivery staff name and phone number.');
  }
  try {
    await updateDoc(doc(db, 'orders', order.orderId), {
      orderStatus: 'assigned',
      assignmentStatus: 'accepted',
      assignedAt: serverTimestamp(),
      selfDeliveryStaffName: cleanName,
      selfDeliveryStaffPhone: cleanPhone,
      selfDeliveryDispatchedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createAppNotification({
      userId: order.customerId,
      title: 'Store Delivery Staff Assigned',
      message: `${order.shopName} assigned ${cleanName} (${cleanPhone}) to deliver your order.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_self_asg_${order.orderId}_${cleanPhone}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function updateSelfDeliveryStatus(
  order: Order,
  nextStatus: 'picked_up' | 'out_for_delivery'
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      orderStatus: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (nextStatus === 'picked_up') {
      payload.pickupVerified = true;
      payload.pickupVerifiedAt = serverTimestamp();
      payload.pickedUpAt = serverTimestamp();
    } else {
      payload.outForDeliveryAt = serverTimestamp();
    }
    await updateDoc(doc(db, 'orders', order.orderId), payload);
    await createAppNotification({
      userId: order.customerId,
      title: nextStatus === 'picked_up' ? 'Dispatched by Store' : 'Out for Delivery',
      message:
        nextStatus === 'picked_up'
          ? `${order.selfDeliveryStaffName || order.shopName} has left the store with your order.`
          : `${order.selfDeliveryStaffName || order.shopName} is arriving soon. Keep your 4-digit OTP ready.`,
      type: 'delivery',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_self_st_${order.orderId}_${nextStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function verifyOtpAndCompleteSelfDelivery(
  order: Order,
  submittedOtp: string,
  deliveryProof: DeliveryProof
): Promise<void> {
  const cleanOtp = submittedOtp.trim();
  if (!/^[0-9]{4}$/.test(cleanOtp)) {
    throw new Error('Please enter a valid 4-digit OTP.');
  }
  if (!deliveryProof?.storagePath || !deliveryProof?.downloadUrl) {
    throw new Error('Upload a delivery proof photo before completing delivery.');
  }
  const secretRef = doc(db, 'orderSecrets', order.orderId);
  try {
    const nextPaymentStatus: PaymentStatus =
      order.paymentStatus === 'paid' ? 'paid' : 'collected';
    const batch = writeBatch(db);
    batch.update(secretRef, {
      used: true,
      submittedOtp: cleanOtp,
    });
    batch.update(doc(db, 'orders', order.orderId), {
      orderStatus: 'delivered',
      paymentStatus: nextPaymentStatus,
      otpVerified: true,
      deliveryProof,
      deliveredAt: serverTimestamp(),
      completedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await createAppNotification({
      userId: order.customerId,
      title: 'Order Delivered',
      message: `Your order from ${order.shopName} was delivered by store staff (${order.selfDeliveryStaffName || 'Store Team'}) with photo proof.`,
      type: 'order',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_self_del_${order.orderId}`,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
      try {
        await updateDoc(secretRef, {
          attempts: increment(1),
          lastFailedAt: serverTimestamp(),
        });
        throw new Error('Incorrect delivery OTP. Ask the customer for their 4-digit code.');
      } catch (incErr) {
        const incMsg = incErr instanceof Error ? incErr.message : String(incErr);
        if (incMsg.includes('Incorrect delivery OTP')) throw incErr;
        await createAppNotification({
          userId: order.customerId,
          title: `OTP Locked #${order.orderId.slice(-6).toUpperCase()}`,
          message: 'Maximum wrong OTP attempts reached. Tap Regenerate OTP on your live order page.',
          type: 'security',
          relatedOrderId: order.orderId,
          dedupeKey: `cust_self_otp_lock_${order.orderId}`,
        }).catch(() => {});
        throw new Error('OTP locked or expired after max attempts. Ask the customer to tap Regenerate OTP.');
      }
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
    if (nextStatus === 'accepted') updates.merchantConfirmedAt = serverTimestamp();
    if (nextStatus === 'preparing') updates.preparingAt = serverTimestamp();
    if (nextStatus === 'ready_for_pickup') updates.readyAt = serverTimestamp();
    if (nextStatus === 'rejected') {
      updates.rejectedAt = serverTimestamp();
      if (rejectionReason) updates.rejectionReason = rejectionReason;
    }
    await updateDoc(doc(db, 'orders', order.orderId), updates);

    const statusLabels: Record<string, string> = {
      accepted: 'Order Accepted by Store',
      rejected: 'Order Rejected by Store',
      preparing: 'Packing Your Items',
      ready_for_pickup: order.deliveryMode === 'store_self_delivery' ? 'Ready for Store Dispatch' : 'Ready for Pickup',
    };
    await createAppNotification({
      userId: order.customerId,
      title: statusLabels[nextStatus] || 'Order Updated',
      message: `${order.shopName} updated order #${order.orderId.slice(-6).toUpperCase()} to ${nextStatus.replace(/_/g, ' ')}.`,
      type: 'order',
      relatedOrderId: order.orderId,
      dedupeKey: `cust_mrc_st_${order.orderId}_${nextStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function adminOverrideOrderStatusTransaction(
  order: Order,
  nextStatus: OrderStatus,
  reason: string,
  adminUid: string
): Promise<void> {
  const cleanReason = reason.trim().slice(0, 400);
  if (!cleanReason) {
    throw new Error('Audit reason is required.');
  }
  const updates: Record<string, unknown> = {
    orderStatus: nextStatus,
    overrideNote: cleanReason,
    overriddenBy: adminUid,
    overriddenAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (nextStatus === 'accepted') updates.merchantConfirmedAt = serverTimestamp();
  if (nextStatus === 'preparing') updates.preparingAt = serverTimestamp();
  if (nextStatus === 'ready_for_pickup') updates.readyAt = serverTimestamp();
  if (nextStatus === 'picked_up') updates.pickedUpAt = serverTimestamp();
  if (nextStatus === 'out_for_delivery') updates.outForDeliveryAt = serverTimestamp();
  if (nextStatus === 'delivered') {
    updates.deliveredAt = serverTimestamp();
    updates.completedAt = serverTimestamp();
    updates.paymentStatus = order.paymentStatus === 'paid' ? 'paid' : 'collected';
  }
  if (nextStatus === 'cancelled') updates.cancelledAt = serverTimestamp();
  if (nextStatus === 'rejected') updates.rejectedAt = serverTimestamp();

  await updateDoc(doc(db, 'orders', order.orderId), updates);
  await logAdminAudit({
    action: 'ADMIN_OVERRIDE_ORDER_STATUS',
    targetCollection: 'orders',
    targetId: order.orderId,
    details: `Overrode #${order.orderId.slice(-6).toUpperCase()} from ${order.orderStatus} to ${nextStatus}. Reason: ${cleanReason}`,
  });
  await createAppNotification({
    userId: order.customerId,
    title: `Order Updated by Support #${order.orderId.slice(-6).toUpperCase()}`,
    message: `Status updated to ${nextStatus.replace(/_/g, ' ')}. Note: ${cleanReason}`,
    type: 'order',
    relatedOrderId: order.orderId,
    dedupeKey: `adm_ovr_${order.orderId}_${nextStatus}_${Date.now().toString(36)}`,
  });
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
