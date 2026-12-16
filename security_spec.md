# ZINGO Security Specification & Payload-First TDD

## 1. Data Invariants

1. **Identity & Role Integrity**: A user document in `/users/{userId}` can only be created by the matching authenticated user (`request.auth.uid == userId`) with `email_verified == true` and `role == 'customer'` (except the designated verified super admin `jeetendrakulkarni1@gmail.com`). Ordinary users cannot mutate `role` or `status`.
2. **Admin Registry Isolation**: Only verified `jeetendrakulkarni1@gmail.com` or an existing `/admins/{uid}` document holder can access `/admin/*` mutations, read `/auditLogs`, or update `/settings` and `/serviceAreas`.
3. **Merchant & Partner Approval Gate**: Merchants and Delivery Partners start with `approvalStatus: 'pending'`. They cannot self-approve (`approvalStatus: 'approved'`) or self-assign `totalEarnings` / `completedDeliveries`.
4. **Shop & Product Ownership**: Only the shop owner (`ownerId == request.auth.uid`) or an admin can edit shop details, add products, or modify prices/availability. Customers can only decrement `stockQuantity` during checkout (never increase stock or alter prices).
5. **Single-Shop Cart & Order Atomicity**: An order in `/orders/{orderId}` cannot be created without a corresponding restricted `/orderSecrets/{orderId}` document created in the same atomic transaction (`existsAfter`).
6. **OTP Secrecy & Replay Prevention**: Plaintext 4-digit delivery OTPs in `/orderSecrets/{orderId}` are readable **only** by the order's `customerId` and `isAdmin()`. Delivery partners cannot read `/orderSecrets/{orderId}`. Completion requires matching SHA-256 OTP verification (`hashing.sha256`), `used == false`, and `request.time < expiresAt`.
7. **Order State Machine & Terminal Locking**: Merchants cannot mark orders `delivered` or alter `total`/`paymentStatus`. Delivery partners cannot claim already-assigned orders or complete delivery without OTP verification. Terminal orders (`delivered`, `rejected`, `cancelled`) cannot revert to active states by non-admins.
8. **Immutable Audit Logs**: `/auditLogs/{logId}` records can only be created by verified admins and can never be updated or deleted.

---

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Expected Result |
|---|-------------------|---------------|-----------------|
| 1 | `/users/{uid}` | Privilege Escalation: Customer creates or updates profile with `role: "super_admin"`. | `PERMISSION_DENIED` |
| 2 | `/admins/{uid}` | Email Spoofing: Attacker signs in with `jeetendrakulkarni1@gmail.com` where `email_verified == false` and tries to create `/admins/{uid}`. | `PERMISSION_DENIED` |
| 3 | `/merchants/{id}` | Self-Approval: Merchant updates own doc with `approvalStatus: "approved"`. | `PERMISSION_DENIED` |
| 4 | `/deliveryPartners/{id}` | Earnings Tampering: Partner updates own `totalEarnings: 999999` or `completedDeliveries: 500`. | `PERMISSION_DENIED` |
| 5 | `/products/{id}` | Shadow Update / Price Manipulation: Customer sends `sellingPrice: 1` during checkout stock update. | `PERMISSION_DENIED` |
| 6 | `/products/{id}` | Negative Inventory: Merchant or customer sets `stockQuantity: -5`. | `PERMISSION_DENIED` |
| 7 | `/orders/{id}` | Cross-Tenant Read / PII Leak: Customer B calls `get` or `list` on Customer A's order. | `PERMISSION_DENIED` |
| 8 | `/orders/{id}` | Merchant Payment Tampering: Merchant updates `total: 9999` or `orderStatus: "delivered"`. | `PERMISSION_DENIED` |
| 9 | `/orderSecrets/{id}` | OTP Sniffing: Assigned Delivery Partner reads `/orderSecrets/{orderId}` to view `otpCode`. | `PERMISSION_DENIED` |
| 10 | `/orderSecrets/{id}` | Wrong or Reused OTP: Delivery partner submits wrong `submittedOtp: "0000"` or replays after `used == true`. | `PERMISSION_DENIED` |
| 11 | `/orders/{id}` | Resource Poisoning: Attacker attempts to create doc with 2KB ID string (`isValidId` check) or ghost field `isHacked: true`. | `PERMISSION_DENIED` |
| 12 | `/auditLogs/{id}` | Evidence Tampering: Any user attempts to `update` or `delete` an audit log entry. | `PERMISSION_DENIED` |
