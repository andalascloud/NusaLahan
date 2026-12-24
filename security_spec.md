# NusaLahan Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Role Integrity**: A non-admin user can only register with `role: "buyer"` and can never modify their own `role`. Only verified bootstrapped admin (`dedymaryadi@gmail.com` with `email_verified: true`) or existing `admin` role documents can change roles.
2. **Public Catalog vs Private PII**: `projects`, `clusters`, `houseTypes`, `lots`, and `customLayers` contain no PII and are publicly readable. `users`, `bookings`, and `financialTransactions` contain PII/financial data and enforce strict `isOwner || isSales || isAdmin` access (with `users` strictly `isOwner || isAdmin`).
3. **Atomic Anti-Double-Booking**: Creating a booking MUST verify that `lots/{lotId}` exists with `status == "available"` and atomically transition it via `getAfter()` to `status == "booked"` with `activeBookingId == bookingId`.
4. **No Shadow Fields**: Every `create` verifies both `hasAll` and `hasOnly`. Every `update` verifies `affectedKeys().hasOnly(...)` inside an action branch AND begins with `isValid[Entity](incoming())`.
5. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update MUST equal `request.time`.
6. **ID Hardening**: Every single-document `get`, `create`, `update`, and `delete` enforces `isValidId()` (`^[a-zA-Z0-9_\-]+$`, length `<= 128`).
7. **Parent Existence**: `customLayers/{layerId}/chunks/{chunkId}` verifies the parent `customLayers/{layerId}` document exists.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield PERMISSION_DENIED)
1. Self-promotion on signup: buyer creates `/users/{uid}` with `role: "admin"`.
2. Role escalation on update: buyer updates `/users/{uid}` changing `role` to `"sales"`.
3. Email spoofing: unverified token with `email: "dedymaryadi@gmail.com"`, `email_verified: false` tries to create a project.
4. Shadow field injection: buyer creates `/bookings/b1` with extra field `isApproved: true`.
5. Double booking race: buyer creates `/bookings/b2` targeting a lot whose status is `"booked"` or `"sold"`.
6. Non-atomic booking: buyer creates `/bookings/b3` without atomically updating `/lots/{lotId}.status` to `"booked"`.
7. PII scraping via list: buyer lists `/bookings` without `where("buyerUid", "==", uid)`.
8. Fake timestamp: buyer creates `/bookings/b4` with backdated `createdAt: "2020-01-01T00:00:00Z"`.
9. Lot price tampering: buyer updates `/lots/lot-a1` changing `price` to `1`.
10. ID poisoning: attacker creates `/bookings/bad$id;drop` or a 200-char ID.
11. Financial fraud: buyer creates `/financialTransactions/t1` with `type: "kpr_disbursement"` or `status: "verified"`.
12. Terminal state rewrite: sales user modifies a booking whose status is already `"akad_sold"`.
