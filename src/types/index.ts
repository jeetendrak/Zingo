export type UserRole = 'customer' | 'merchant' | 'delivery_partner' | 'admin' | 'super_admin';

export type AdminRole = 'super_admin' | 'admin';

export type AdminPermission =
  | 'user_management'
  | 'role_management'
  | 'order_monitoring'
  | 'merchant_management'
  | 'delivery_management'
  | 'security_control'
  | 'audit_logs';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type DeliveryMode = 'zingo_partner' | 'store_self_delivery';

export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'payment_failed';

export type CategoryVisibility = 'all_merchants' | 'selected_merchants';

export type UnitType = 'weight' | 'volume' | 'count' | 'other';

export type ImageSourceType = 'preset' | 'upload' | 'url';

export type SettlementStatus =
  | 'pending'
  | 'eligible'
  | 'scheduled'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'on_hold'
  | 'reversed';

export type AddressVerificationStatus = 'verified' | 'verified_locality' | 'pending_verification';

export type OrderAssignmentStatus =
  | 'unassigned'
  | 'pending_acceptance'
  | 'accepted'
  | 'rejected'
  | 'timed_out';

export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready_for_pickup'
  | 'assigned'
  | 'picked_up'
  | 'out_for_delivery'
  | 'delivered'
  | 'rejected'
  | 'cancelled';

export type PaymentMethod = 'COD' | 'UPI';
export type PaymentStatus = 'pending' | 'paid' | 'collected' | 'refunded';
export type DietaryType = 'veg' | 'non_veg' | 'na';
export type VehicleType = 'bicycle' | 'scooter' | 'motorcycle' | 'ev_van';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  photoURL?: string;
  role: UserRole;
  status: 'active' | 'suspended' | 'deactivated';
  isArchived?: boolean;
  archivedAt?: unknown;
  suspendedReason?: string;
  defaultAddressId?: string;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AdminRecord {
  uid: string;
  email: string;
  displayName?: string;
  role: AdminRole;
  permissions?: AdminPermission[];
  status?: 'active' | 'suspended';
  createdBy?: string;
  createdAt: unknown;
  updatedAt?: unknown;
}

export interface AdminInvite {
  inviteId: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  status: 'pending' | 'accepted' | 'revoked';
  invitedBy: string;
  acceptedUid?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface MerchantProfile {
  merchantId: string;
  ownerId: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  gstNumber?: string;
  approvalStatus: ApprovalStatus;
  rejectionReason?: string;
  approvedAt?: unknown;
  trialStartAt?: unknown;
  trialEndAt?: unknown;
  subscriptionStatus?: SubscriptionStatus;
  currentPlan?: string;
  latestSubscriptionId?: string;
  allowedPaymentMethods?: PaymentMethod[];
  isArchived?: boolean;
  archivedAt?: unknown;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DeliveryPartnerProfile {
  partnerId: string;
  ownerId: string;
  fullName: string;
  email: string;
  phone: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  licenseNumber?: string;
  approvalStatus: ApprovalStatus;
  rejectionReason?: string;
  isOnline: boolean;
  availabilityStatus?: 'available' | 'busy' | 'offline' | 'suspended';
  currentLat?: number;
  currentLng?: number;
  lastLocationUpdatedAt?: unknown;
  zoneName?: string;
  serviceZones?: string[];
  city?: string;
  isSimulatedLocation?: boolean;
  activeAssignmentId?: string;
  maxActiveAssignments?: number;
  completedDeliveries: number;
  totalEarnings: number;
  isArchived?: boolean;
  archivedAt?: unknown;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Shop {
  shopId: string;
  merchantId: string;
  ownerId: string;
  name: string;
  description?: string;
  address: string;
  area: string;
  locality?: string;
  city?: string;
  state?: string;
  pincode?: string;
  serviceablePincodes?: string[];
  addressVerificationStatus?: AddressVerificationStatus;
  preciseAddressPending?: boolean;
  lat: number;
  lng: number;
  deliveryRadiusKm: number;
  deliveryMode?: DeliveryMode;
  deliveryAvailable?: boolean;
  selfDeliveryFee?: number;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
  prepTimeMins: number;
  rating?: number;
  reviewCount?: number;
  imageUrl?: string;
  approvalStatus: ApprovalStatus;
  trialEndAt?: unknown;
  subscriptionStatus?: SubscriptionStatus;
  allowedPaymentMethods?: PaymentMethod[];
  isArchived?: boolean;
  archivedAt?: unknown;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Category {
  categoryId: string;
  name: string;
  slug: string;
  description?: string;
  iconName?: string;
  parentCategoryId?: string;
  visibility?: CategoryVisibility;
  allowedMerchantIds?: string[];
  requestedByMerchantId?: string;
  sortOrder: number;
  isActive: boolean;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CategoryRequest {
  requestId: string;
  merchantId: string;
  merchantOwnerId: string;
  merchantName: string;
  shopId?: string;
  requestedName: string;
  description?: string;
  suggestedParentCategoryId?: string;
  iconName?: string;
  imageUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  visibility: CategoryVisibility;
  allowedMerchantIds?: string[];
  assignedParentCategoryId?: string;
  approvedCategoryId?: string;
  adminNotes?: string;
  reviewedBy?: string;
  reviewedAt?: unknown;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ProductImageMetadata {
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  storagePath?: string;
}

export interface Product {
  productId: string;
  shopId: string;
  merchantId: string;
  ownerId: string;
  categoryId: string;
  categoryName?: string;
  name: string;
  description?: string;
  imageUrl?: string;
  imageSourceType?: ImageSourceType;
  imageMetadata?: ProductImageMetadata;
  galleryImages?: string[];
  sellingPrice: number;
  mrp: number;
  discountPercent?: number;
  unit: string;
  packSize?: number;
  unitType?: UnitType;
  isCustomPackSize?: boolean;
  customUnitLabel?: string;
  stockQuantity: number;
  isAvailable: boolean;
  dietaryType: DietaryType;
  searchKeywords?: string[];
  isPopular?: boolean;
  isBestSeller?: boolean;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CartItem {
  productId: string;
  shopId?: string;
  shopName?: string;
  name: string;
  unit: string;
  packSize?: number;
  unitType?: UnitType;
  sellingPrice: number;
  mrp: number;
  imageUrl?: string;
  quantity: number;
}

export interface MerchantCartGroup {
  shopId: string;
  shopName: string;
  items: CartItem[];
  couponCode: string;
}

export interface Cart {
  userId: string;
  shopId?: string;
  shopName?: string;
  items: CartItem[];
  couponCode?: string;
  updatedAt: unknown;
}

export interface Address {
  addressId: string;
  userId: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2?: string;
  landmark?: string;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
  isDefault: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface OrderItemSnapshot {
  productId: string;
  name: string;
  unit: string;
  packSize?: number;
  unitType?: UnitType;
  unitPrice: number;
  mrp: number;
  quantity: number;
  lineTotal: number;
  imageUrl?: string;
}

export interface OrderAddressSnapshot {
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2?: string;
  landmark?: string;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
}

export interface DeliveryProof {
  storagePath: string;
  downloadUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: unknown;
  uploadedBy: string;
}

export interface Order {
  orderId: string;
  idempotencyKey: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  merchantId: string;
  merchantOwnerId: string;
  shopId: string;
  shopName: string;
  shopAddress?: string;
  shopLat?: number;
  shopLng?: number;
  deliveryMode?: DeliveryMode;
  selfDeliveryStaffName?: string;
  selfDeliveryStaffPhone?: string;
  selfDeliveryDispatchedAt?: unknown;
  deliveryPartnerId?: string;
  deliveryPartnerOwnerId?: string;
  deliveryPartnerName?: string;
  activeAssignmentId?: string;
  assignmentStatus?: OrderAssignmentStatus;
  assignedAt?: unknown;
  assignmentExpiresAt?: unknown;
  partnerAcceptedAt?: unknown;
  merchantConfirmedAt?: unknown;
  preparingAt?: unknown;
  readyAt?: unknown;
  pickedUpAt?: unknown;
  outForDeliveryAt?: unknown;
  deliveredAt?: unknown;
  completedAt?: unknown;
  cancelledAt?: unknown;
  rejectedAt?: unknown;
  pickupVerified?: boolean;
  pickupVerifiedAt?: unknown;
  confirmVerified?: boolean;
  confirmVerifiedAt?: unknown;
  deliveryProof?: DeliveryProof;
  lastOtpFailureAt?: unknown;
  overrideNote?: string;
  overriddenBy?: string;
  overriddenAt?: unknown;
  items: OrderItemSnapshot[];
  itemSubtotal: number;
  discount: number;
  couponCode?: string;
  deliveryFee: number;
  platformFee: number;
  tax: number;
  total: number;
  merchantPayable?: number;
  platformCommission?: number;
  refundAmount?: number;
  settlementStatus?: SettlementStatus;
  settlementId?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  upiTransactionRef?: string;
  orderStatus: OrderStatus;
  deliveryAddressSnapshot: OrderAddressSnapshot;
  deliveryInstructions?: string;
  otpVerified: boolean;
  otpExpiresAt?: unknown;
  rating?: number;
  reviewComment?: string;
  rejectionReason?: string;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface OrderSecret {
  orderId: string;
  customerId: string;
  otpCode: string;
  otpHash: string;
  otpSalt: string;
  used: boolean;
  submittedOtp?: string;
  attempts?: number;
  maxAttempts?: number;
  lastFailedAt?: unknown;
  lockedUntil?: unknown;
  resentAt?: unknown;
  expiresAt: unknown;
  createdAt: unknown;
}

export interface OrderStageSecret {
  orderId: string;
  merchantOwnerId: string;
  customerId: string;
  pickupPin: string;
  pickupPinHash: string;
  pickupSalt: string;
  pickupUsed: boolean;
  submittedPickupPin?: string;
  pickupAttempts: number;
  maxAttempts: number;
  pickupExpiresAt: unknown;
  pickupLastFailedAt?: unknown;
  confirmPin?: string;
  confirmPinHash?: string;
  confirmSalt?: string;
  confirmUsed?: boolean;
  submittedConfirmPin?: string;
  confirmAttempts?: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Coupon {
  couponId: string;
  code: string;
  description?: string;
  discountType: 'flat' | 'percent';
  discountValue: number;
  minOrderAmount: number;
  maxDiscount: number;
  isActive: boolean;
  validUntil?: unknown;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DeliveryAssignment {
  assignmentId: string;
  orderId: string;
  shopId: string;
  merchantId: string;
  customerId: string;
  deliveryPartnerId: string;
  deliveryPartnerOwnerId: string;
  deliveryPartnerName?: string;
  status: 'assigned' | 'accepted' | 'picked_up' | 'out_for_delivery' | 'delivered' | 'reassigned' | 'cancelled';
  assignedBy?: 'merchant_manual' | 'partner_claim' | 'admin';
  acceptedAt?: unknown;
  declinedAt?: unknown;
  declineReason?: string;
  pickedUpAt?: unknown;
  deliveredAt?: unknown;
  earningAmount: number;
  codAmountToCollect: number;
  partnerLat?: number;
  partnerLng?: number;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export type EmailStatus = 'queued' | 'sent' | 'manual_ready' | 'failed';

export interface NotificationItem {
  notificationId: string;
  userId: string;
  title: string;
  message: string;
  type: 'order' | 'delivery' | 'promo' | 'system' | 'low_stock' | 'alert' | 'security';
  relatedOrderId?: string;
  relatedProductId?: string;
  alertId?: string;
  dedupeKey?: string;
  isDemo?: boolean;
  isRead: boolean;
  createdAt: unknown;
}

export interface RefillAlert {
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
  recipientEmail: string;
  currentStock: number;
  threshold: number;
  suggestedRefillQty: number;
  sellingPrice: number;
  mrp: number;
  emailStatus: EmailStatus;
  emailSubject: string;
  emailBody: string;
  isResolved: boolean;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Review {
  reviewId: string;
  orderId: string;
  customerId: string;
  customerName: string;
  shopId: string;
  rating: number;
  comment?: string;
  createdAt: unknown;
}

export interface UpiProfileConfig {
  upiId: string;
  displayName: string;
  qrUrl?: string;
  isActive: boolean;
  notes?: string;
}

export interface PlatformUpiConfig {
  subscriptionUpi: UpiProfileConfig;
  customerOrderUpi: UpiProfileConfig;
  settlementConfig: {
    settlementMode: string;
    payoutWindowHours: number;
    payoutReferencePrefix: string;
    isActive: boolean;
    notes?: string;
  };
}

export interface PlatformSettings {
  settingId: string;
  deliveryFee: number;
  freeDeliveryThreshold: number;
  platformFee: number;
  taxRatePercent: number;
  commissionPercent: number;
  partnerBaseEarning: number;
  minOrderValue: number;
  monthlySubscriptionPrice?: number;
  trialDurationDays?: number;
  onlinePaymentsEnabled?: boolean;
  globalCodEnabled?: boolean;
  globalUpiEnabled?: boolean;
  autoSettlementsEnabled?: boolean;
  upiConfig?: PlatformUpiConfig;
  announcementBanner?: string;
  updatedBy?: string;
  updatedAt: unknown;
}

export interface MerchantSubscription {
  subscriptionId: string;
  merchantId: string;
  merchantOwnerId: string;
  merchantName?: string;
  planCode: string;
  planPriceInr: number;
  status: SubscriptionStatus | 'pending_verification';
  trialStartAt?: unknown;
  trialEndAt?: unknown;
  periodStartAt?: unknown;
  periodEndAt?: unknown;
  paymentReference?: string;
  verifiedByAdmin?: boolean;
  notes?: string;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface FinancialLedgerEntry {
  entryId: string;
  orderId: string;
  customerId: string;
  merchantId: string;
  merchantOwnerId: string;
  shopId: string;
  shopName: string;
  deliveryMode: DeliveryMode;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  upiTransactionRef?: string;
  grossAmount: number;
  itemSubtotal: number;
  discount: number;
  deliveryFee: number;
  platformFee: number;
  tax: number;
  platformCommission: number;
  merchantPayable: number;
  refundAmount: number;
  settlementStatus: SettlementStatus;
  payoutReference?: string;
  settlementScheduledAt?: unknown;
  settledAt?: unknown;
  notes?: string;
  isDemo?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ServiceArea {
  areaId: string;
  name: string;
  city: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  deliveryFeeOverride?: number;
  isActive: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AuditLog {
  logId: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  details: string;
  createdAt: unknown;
}
