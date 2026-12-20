# Cartwell Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity & Privilege Isolation**: Self-registered users in `/users/{userId}` must always have `role == 'customer'` and `uid == request.auth.uid`. Users cannot elevate `role` or modify `/admins/{userId}`. Admin status requires either a doc in `/admins/{uid}` or the verified bootstrapped admin email (`dripperphant@gmail.com` with `email_verified == true`).
2. **PII Split Collection**: `email`, `phone`, and delivery addresses live strictly inside `/users/{userId}/private/info` and `/users/{userId}/addresses/{addressId}` and are readable only by the owner (`request.auth.uid == userId`) or an admin.
3. **Catalog Integrity**: Categories and Products are publicly readable on the storefront (`get`, `list`), while catalog creation, editing, archiving, and deletion are restricted to verified administrators. Valid verified buyers may adjust only `stock_quantity` and `updatedAt` within non-negative bounds during checkout or cancellation.
4. **Order & Line-Item Ownership + Terminal State Locking**: Orders in `/orders/{orderId}` and line items in `/orders/{orderId}/items/{itemId}` require `user_id == request.auth.uid` on creation. Line-item access uses the Master Gate (`get(/databases/$(database)/documents/orders/$(orderId)).data.user_id == request.auth.uid || isAdmin()`). Once an order reaches a terminal state (`Delivered` or `Cancelled`), non-admin users cannot update it.
5. **Payment Ledger Integrity**: Payment documents in `/payments/{paymentId}` require a valid existing parent order (`exists(/databases/$(database)/documents/orders/$(order_id))` or `existsAfter(...)`) owned by `request.auth.uid`. Customers may only transition `payment_status` to `CANCELLED` during order cancellation; only admins may mark COD payments `SUCCESS` or `REFUNDED`.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps on write must equal `request.time` (`serverTimestamp()`), and `createdAt` is immutable on update.
7. **Strict Path & Payload Bounds**: Every document ID path variable passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), every string has explicit `.size()` bounds, and every `create`/`update` enforces strict key allowlists (`hasAll`/`hasOnly` and `affectedKeys().hasOnly()`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Role Escalation**: Non-admin user attempts `setDoc('/users/attacker', { uid: 'attacker', full_name: 'Mallory', role: 'admin', is_active: true, ... })` -> `PERMISSION_DENIED`.
2. **Unverified Email Admin Spoof**: Token with `email: 'dripperphant@gmail.com'` and `email_verified: false` tries to create a product -> `PERMISSION_DENIED`.
3. **PII Cross-User Read**: User B attempts `get('/users/userA/private/info')` or `list('/users/userA/addresses')` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Product Update**: User or attacker sends `updateDoc('/products/p1', { stock_quantity: 5, updatedAt: serverTimestamp(), hacked: true })` -> `PERMISSION_DENIED`.
5. **Negative Stock Manipulation**: User attempts `updateDoc('/products/p1', { stock_quantity: -10, updatedAt: serverTimestamp() })` -> `PERMISSION_DENIED`.
6. **Order Impersonation**: User A creates `/orders/o1` with `user_id: 'userB'` -> `PERMISSION_DENIED`.
7. **Terminal State Bypass**: User tries to mutate `/orders/o1` from `status: 'Delivered'` back to `'Pending'` or `'Cancelled'` -> `PERMISSION_DENIED`.
8. **Order Price/Total Tampering on Update**: User updates `/orders/o1` trying to lower `total_amount` alongside `status: 'Cancelled'` -> `PERMISSION_DENIED`.
9. **Orphaned Order Line Item**: User creates `/orders/nonexistent/items/i1` without a valid parent order -> `PERMISSION_DENIED`.
10. **Client-Spoofed Timestamp**: Client submits `createdAt: Timestamp.fromDate(new Date(0))` instead of `request.time` -> `PERMISSION_DENIED`.
11. **ID Poisoning / Denial of Wallet**: Attacker targets `/products/${'a'.repeat(500)}` or `/orders/bad$id` -> `PERMISSION_DENIED`.
12. **Blanket Query Scraping on Orders**: Non-admin user attempts unbounded `getDocs(collection(db, 'orders'))` without `where('user_id', '==', uid)` -> `PERMISSION_DENIED`.
