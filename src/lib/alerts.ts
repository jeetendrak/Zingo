import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { EmailStatus, NotificationItem, Product, RefillAlert, Shop } from '../types';

export const LOW_STOCK_THRESHOLD = 10;
export const DEFAULT_SUPER_ADMIN_EMAIL = 'jeetendrakulkarni1@gmail.com';

export function createAlertId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isLowStockQuantity(stockQuantity: number): boolean {
  return stockQuantity < LOW_STOCK_THRESHOLD;
}

export function getSuggestedRefillQuantity(currentStock: number): number {
  return Math.max(25, 30 - Math.max(0, currentStock));
}

export interface RefillEmailInput {
  alertId: string;
  productId: string;
  productName: string;
  categoryId: string;
  categoryName: string;
  unit: string;
  imageUrl?: string;
  shopId: string;
  shopName: string;
  shopArea?: string;
  merchantId: string;
  merchantOwnerId: string;
  recipientEmail?: string;
  currentStock: number;
  sellingPrice: number;
  mrp: number;
}

export interface BuiltRefillEmailPayload {
  recipientEmail: string;
  suggestedRefillQty: number;
  emailSubject: string;
  emailBody: string;
  notificationMessage: string;
}

export function buildRefillEmailPayload(input: RefillEmailInput): BuiltRefillEmailPayload {
  const recipientEmail = (input.recipientEmail || DEFAULT_SUPER_ADMIN_EMAIL).trim() || DEFAULT_SUPER_ADMIN_EMAIL;
  const suggestedRefillQty = getSuggestedRefillQuantity(input.currentStock);
  const stockLabel = input.currentStock === 0 ? 'OUT OF STOCK (0 left)' : `${input.currentStock} left`;
  const areaPart = input.shopArea ? ` (${input.shopArea})` : '';

  const emailSubject = `[ZINGO Refill Alert] ${input.productName} (${input.unit}) · Only ${input.currentStock} left at ${input.shopName}`;

  const emailBody = [
    `ZINGO LOW-STOCK REFILL ALERT (< ${LOW_STOCK_THRESHOLD} units)`,
    `Alert ID: ${input.alertId}`,
    '',
    `Product: ${input.productName}`,
    `Product ID: ${input.productId}`,
    `Category: ${input.categoryName || 'General'} (${input.categoryId})`,
    `Pack / Unit: ${input.unit}`,
    `Price: Rs.${input.sellingPrice} (MRP Rs.${input.mrp})`,
    '',
    `Current Stock on Hand: ${stockLabel} (Threshold: < ${LOW_STOCK_THRESHOLD})`,
    `Suggested Refill Qty: +${suggestedRefillQty} units`,
    '',
    `Store: ${input.shopName}${areaPart} [${input.shopId}]`,
    `Merchant ID: ${input.merchantId}`,
    '',
    'Action: Please restock this SKU in the ZINGO Merchant or Admin Inventory console so customers in Pune can keep ordering without interruption.',
  ]
    .join('\n')
    .slice(0, 1950);

  const notificationMessage =
    `${input.productName} (${input.unit}, ${input.categoryName || 'Grocery'}) at ${input.shopName}${areaPart} ` +
    `dropped to ${input.currentStock} unit(s) (below threshold ${LOW_STOCK_THRESHOLD}). ` +
    `Price ₹${input.sellingPrice} (MRP ₹${input.mrp}) · Suggested refill: +${suggestedRefillQty} units · Email ready for ${recipientEmail}.`;

  return {
    recipientEmail: recipientEmail.slice(0, 254),
    suggestedRefillQty,
    emailSubject: emailSubject.slice(0, 200),
    emailBody,
    notificationMessage: notificationMessage.slice(0, 980),
  };
}

export function buildRefillMailtoUrl(alert: Pick<RefillAlert, 'recipientEmail' | 'emailSubject' | 'emailBody'>): string {
  const to = encodeURIComponent(alert.recipientEmail || DEFAULT_SUPER_ADMIN_EMAIL);
  const subject = encodeURIComponent(alert.emailSubject);
  const body = encodeURIComponent(alert.emailBody);
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

export async function createAppNotification(params: {
  userId: string;
  title: string;
  message: string;
  type: NotificationItem['type'];
  relatedOrderId?: string;
  relatedProductId?: string;
  alertId?: string;
  dedupeKey?: string;
}): Promise<string> {
  const safeDedupe = params.dedupeKey
    ? params.dedupeKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90)
    : '';
  const notificationId = safeDedupe ? `ntf_${safeDedupe}` : createAlertId('ntf');
  const payload: Record<string, unknown> = {
    notificationId,
    userId: params.userId,
    title: params.title.slice(0, 140),
    message: params.message.slice(0, 990),
    type: params.type,
    isRead: false,
    createdAt: serverTimestamp(),
  };
  if (params.relatedOrderId) payload.relatedOrderId = params.relatedOrderId;
  if (params.relatedProductId) payload.relatedProductId = params.relatedProductId;
  if (params.alertId) payload.alertId = params.alertId;
  if (params.dedupeKey) payload.dedupeKey = params.dedupeKey.slice(0, 120);

  try {
    await setDoc(doc(db, 'notifications', notificationId), payload);
  } catch (err) {
    // Deterministic dedupeKey notifications may already exist when triggered concurrently
    if (!params.dedupeKey) {
      throw err;
    }
  }
  return notificationId;
}

export async function notifyActiveAdmins(params: {
  title: string;
  message: string;
  type?: 'alert' | 'security' | 'order' | 'system';
  relatedOrderId?: string;
  dedupeKey?: string;
}): Promise<void> {
  try {
    const adminsSnap = await getDocs(query(collection(db, 'admins'), limit(20)));
    const adminUids = adminsSnap.docs
      .filter((d) => d.data()?.status !== 'suspended')
      .map((d) => d.id);

    for (const uid of adminUids) {
      await createAppNotification({
        userId: uid,
        title: params.title,
        message: params.message,
        type: params.type || 'alert',
        relatedOrderId: params.relatedOrderId,
        dedupeKey: params.dedupeKey ? `${params.dedupeKey}_${uid.slice(0, 12)}` : undefined,
      }).catch(() => undefined);
    }
  } catch {
    // Non-admin callers that cannot list admins skip silently
  }
}

async function dispatchWebhookEmailIfConfigured(alert: {
  alertId: string;
  recipientEmail: string;
  emailSubject: string;
  emailBody: string;
  productId: string;
  productName: string;
  categoryName: string;
  unit: string;
  currentStock: number;
  suggestedRefillQty: number;
  sellingPrice: number;
  mrp: number;
  shopId: string;
  shopName: string;
  shopArea?: string;
}): Promise<EmailStatus> {
  const webhookUrl = import.meta.env.VITE_REFILL_EMAIL_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return 'manual_ready';
  }
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(alert),
    });
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function triggerLowStockRefillAlert(params: {
  product: Product;
  nextStock: number;
  shop?: Partial<Shop> | null;
  recipientEmail?: string;
}): Promise<RefillAlert | null> {
  if (!isLowStockQuantity(params.nextStock)) {
    return null;
  }

  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;

  const { product, nextStock } = params;
  let resolvedShop = params.shop || null;
  if (!resolvedShop?.name) {
    try {
      const shopSnap = await getDoc(doc(db, 'shops', product.shopId));
      if (shopSnap.exists()) {
        resolvedShop = shopSnap.data() as Shop;
      }
    } catch {
      resolvedShop = null;
    }
  }

  let recipientEmail = params.recipientEmail?.trim() || '';
  if (!recipientEmail) {
    try {
      const mrcSnap = await getDoc(doc(db, 'merchants', product.merchantId));
      if (mrcSnap.exists()) {
        const mrcData = mrcSnap.data() as { email?: string };
        recipientEmail = mrcData.email || '';
      }
    } catch {
      recipientEmail = '';
    }
  }
  if (!recipientEmail || recipientEmail.endsWith('.local')) {
    recipientEmail = DEFAULT_SUPER_ADMIN_EMAIL;
  }

  const alertId = createAlertId('alr');
  const shopName = resolvedShop?.name || 'ZINGO Store';
  const shopArea = resolvedShop?.area || 'Pune';
  const built = buildRefillEmailPayload({
    alertId,
    productId: product.productId,
    productName: product.name,
    categoryId: product.categoryId,
    categoryName: product.categoryName || 'General',
    unit: product.unit,
    imageUrl: product.imageUrl,
    shopId: product.shopId,
    shopName,
    shopArea,
    merchantId: product.merchantId,
    merchantOwnerId: product.ownerId,
    recipientEmail,
    currentStock: nextStock,
    sellingPrice: product.sellingPrice,
    mrp: product.mrp,
  });

  const emailStatus = await dispatchWebhookEmailIfConfigured({
    alertId,
    recipientEmail: built.recipientEmail,
    emailSubject: built.emailSubject,
    emailBody: built.emailBody,
    productId: product.productId,
    productName: product.name,
    categoryName: product.categoryName || 'General',
    unit: product.unit,
    currentStock: nextStock,
    suggestedRefillQty: built.suggestedRefillQty,
    sellingPrice: product.sellingPrice,
    mrp: product.mrp,
    shopId: product.shopId,
    shopName,
    shopArea,
  });

  const alertDoc: Record<string, unknown> = {
    alertId,
    productId: product.productId,
    productName: product.name.slice(0, 140),
    categoryId: product.categoryId,
    categoryName: (product.categoryName || 'General').slice(0, 80),
    unit: product.unit.slice(0, 40),
    shopId: product.shopId,
    shopName: shopName.slice(0, 120),
    shopArea: shopArea.slice(0, 100),
    merchantId: product.merchantId,
    merchantOwnerId: product.ownerId,
    recipientEmail: built.recipientEmail,
    currentStock: nextStock,
    threshold: LOW_STOCK_THRESHOLD,
    suggestedRefillQty: built.suggestedRefillQty,
    sellingPrice: product.sellingPrice,
    mrp: product.mrp,
    emailStatus,
    emailSubject: built.emailSubject,
    emailBody: built.emailBody,
    isResolved: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (product.imageUrl) {
    alertDoc.imageUrl = product.imageUrl.slice(0, 500);
  }

  try {
    await setDoc(doc(db, 'refillAlerts', alertId), alertDoc);
    await createAppNotification({
      userId: product.ownerId,
      title: `Refill Needed: ${product.name} (${nextStock} left)`,
      message: built.notificationMessage,
      type: 'low_stock',
      relatedProductId: product.productId,
      alertId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `refillAlerts/${alertId}`);
  }

  return alertDoc as unknown as RefillAlert;
}

export async function resolveLowStockRefillAlerts(productId: string, nextStock: number): Promise<void> {
  if (nextStock < LOW_STOCK_THRESHOLD) return;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  try {
    const snap = await getDocs(
      query(collection(db, 'refillAlerts'), where('productId', '==', productId), limit(25))
    );
    const openDocs = snap.docs.filter((d) => d.data().isResolved === false);
    if (openDocs.length === 0) return;

    const batch = writeBatch(db);
    for (const d of openDocs) {
      batch.update(d.ref, {
        isResolved: true,
        currentStock: nextStock,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Callers without admin/owner list permission safely ignore resolution cleanup
  }
}

export async function quickRestockProduct(
  product: Pick<Product, 'productId' | 'stockQuantity' | 'name'>,
  addQty = 25
): Promise<number> {
  const nextStock = Math.max(0, product.stockQuantity) + addQty;
  try {
    await updateDoc(doc(db, 'products', product.productId), {
      stockQuantity: nextStock,
      isAvailable: nextStock > 0,
      updatedAt: serverTimestamp(),
    });
    await resolveLowStockRefillAlerts(product.productId, nextStock);
    return nextStock;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${product.productId}`);
  }
}
