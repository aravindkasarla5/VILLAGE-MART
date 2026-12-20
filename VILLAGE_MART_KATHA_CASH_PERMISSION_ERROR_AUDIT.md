# VILLAGE MART — DIGITAL KATHA CASH PAYMENT PERMISSION ERROR AUDIT

## 1. Architecture Clarification
- **Actual Application Stack**: React 19 + Vite + TypeScript frontend (`src/`), Express + TypeScript backend (`server.ts`, `src/server/kathaRoutes.ts`), Firebase Authentication, and Cloud Firestore Enterprise Edition (`databaseId: ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45` in `firebase-applet-config.json`).
- **No PHP/MySQL/Supabase Layer**: All Digital Katha cash collection workflows run through `/api/katha/shopkeeper/record-cash` and an atomic Firestore client `runTransaction` governed by `firestore.rules`.

---

## 2. Exact Error Observed
- **Displayed UI Toast**: `"Missing or insufficient permissions."` (`permission-denied`)
- **Failing Atomic Write Path**:
  `kathaRecords/{recordId} + kathaPayments/{paymentId} + kathaReceipts/{receiptId} + kathaAuditLogs/{logId}`
- **Runtime Diagnostics Recorded Prior to Final Rules Fix**:
  - `authInfo`: `userId="WkSgxEy8cBcK5Aq3xeN9v7BAmOD2"`, `email="admin@villagemart.com"`
  - `userDiag`: `role=shopkeeper,blocked=false`
  - `recDiag`: `shopMatch=true,status=open,bad=[]`
  - `remainingBalance`: `₹268`, attempted partial cash payment: `₹134` (`KTH-WKSG-261218-D209`, `krec_mxssvg1r_acd9b58c`).

---

## 3. End-to-End Request & Transaction Trace

### A. Frontend Modal & Handler (`src/components/shopkeeper/ShopkeeperKathaPanel.tsx`)
- Modal: `"Receive Cash Payment"` (lines 2139–2217).
- Submit handler: `handleCashSubmit` (lines 617–649).
- Verified inputs passed cleanly:
  - `shopId`: `user.uid` (`WkSgxEy8cBcK5Aq3xeN9v7BAmOD2`)
  - `actorUid`: `user.uid`
  - `record`: `selectedRecord` (`recordId: krec_mxssvg1r_acd9b58c`, `shopId === user.uid`)
  - `amount`: `134`
  - `cashConfirmed`: `true`
  - `notes`: `cashNotes`
- **Frontend IDs, checkbox, and button state were NOT the cause.** Double-submit guard (`savingCash`) was active.

### B. Backend Pre-Calculation Endpoint (`src/server/kathaRoutes.ts`)
- Endpoint: `POST /api/katha/shopkeeper/record-cash` (lines 688–818).
- Auth & Role Check (`requireVerifiedShopkeeperOrAdmin`):
  - Verifies Firebase ID token from `Authorization: Bearer <token>`.
  - Fetches `users/{uid}` and verifies `isBlocked !== true` and (`isAdmin` OR `role === "shopkeeper" && shopId === authUser.uid`).
- Balance & Overpayment Check:
  - Fetches `kathaRecords/{recordId}` via Firestore REST API using caller's bearer token.
  - Rejects closed records, incomplete metadata, `<= 0` amounts, and amounts exceeding `remainingBalancePaise`.
  - Computes paise-exact balances, `nextStatus`, IST timestamps, `receiptNumber` (`CASH-KTH-YYMMDD-XXXXXX`), and HMAC `verificationToken`.
- **This endpoint returned `200 OK` successfully (`kpay_cash_...`, `krcpt_...` were generated before the Firestore write).**

### C. Atomic Ledger Commit (`src/lib/kathaService.ts`)
- Function: `recordKathaCashPaymentTransaction` (lines 745–960).
- Executes a 4-write `runTransaction(db, ...)`:
  1. `tx.set(payRef)` -> `kathaPayments/{paymentId}` (`create`)
  2. `tx.set(rcptRef)` -> `kathaReceipts/{receiptId}` (`create`)
  3. `tx.update(recRef)` -> `kathaRecords/{recordId}` (`update`)
  4. `tx.set(logRef)` -> `kathaAuditLogs/{logId}` (`create`)

### D. Firestore Security Rules Evaluation (`firestore.rules`)
Two root causes were identified inside `firestore.rules` during the multi-write transaction:

1. **Cross-Document Record Read Collision inside Transaction (`kathaPayments allow create`)**:
   - Earlier rule versions executed `getAfterKathaRecord(request.resource.data.recordId)` and then `getKathaRecordDoc(request.resource.data.recordId)` (`get(/databases/.../documents/kathaRecords/$(recordId))`) inside `kathaPayments allow create` (and `kathaPurchases` / `kathaAdjustments allow create`) while simultaneously executing `tx.update(recRef)` on that exact same `kathaRecords/{recordId}` document in the same `runTransaction`.
   - Combining cross-document `get()`/`getAfter()` on a document simultaneously mutated in the same client transaction caused Firestore Enterprise rule evaluation to reject the write with `permission-denied` even when `shopMatch=true`, `role=shopkeeper`, `blocked=false`, and `bad=[]`.

2. **Duplicate `getUserDoc()` Evaluations inside Compound Rules**:
   - `kathaPayments allow create` and `kathaRecords allow update` evaluated both `isActiveKathaAdmin(getUserDoc())` and `isActiveKathaShopkeeper(getUserDoc(), ...)` (or `isActiveKathaAdminOrShopOwner(getUserDoc(), ...)` plus `getUserDoc().data.role == 'admin'`), issuing multiple `get(/databases/.../users/$(uid))` calls per document write inside a 4-document transaction.
   - Additionally, prior deployments initially did not have updated rules deployed live to Firebase until `deploy_firebase` / `DeployRules` ran, and earlier partial fixes still left the `getKathaRecordDoc(...)` collision intact at runtime (`04:23:49`).

---

## 4. Security & Integrity Findings
- **Authorization & Tenant Isolation**: Must strictly require `request.auth != null`, non-blocked caller (`users/{uid}.isBlocked != true`), and (`role == 'admin'` OR (`role == 'shopkeeper' && shopId == request.auth.uid`)).
- **Cash-Only Policy**: Shopkeeper creation in `kathaPayments` must strictly enforce `request.resource.data.mode == 'cash'` and `request.resource.data.verificationStatus == 'verified'`; online Katha routes remain quarantined (`410 Gone`).
- **Missing Hardening Addressed**:
  - `kathaRoutes.ts` `/api/katha/shopkeeper/record-cash` now strictly validates finite numeric bounds (`0 < amount <= 5000000`) and string `notes` type.
  - `kathaService.ts` verifies `auth.currentUser?.uid` before starting the transaction, uses `currentUser.uid` consistently across `collectedBy`/`verifiedBy`/`createdBy`/`actorUid`, and renders `Payment Method` in downloaded HTML receipts.

---

## 5. Untouched Areas Guarantee
- `ShopkeeperKathaPanel.tsx` Receive Cash Payment modal UI, theme, colors, layout, buttons, shortcuts (`Full`, `Half`), and customer/admin dashboards were **not modified**.
- Order payments, referral wallet, membership cards, combo offers, and shop open/closed modules were **not modified**.

---

## 6. Testing & Rollback Plan
- **Automated Tests**: Verified `POST /api/katha/shopkeeper/record-cash` auth/role/shop-ownership/input/overpayment/status-math/double-pay guards, live server `401`/`410` boundaries, static `firestore.rules` structure, `vite build`, and `tsc --noEmit`.
- **Rollback Plan**: Previous project snapshots exist under `/backups/` (`pre-digital-katha`, etc.), and `firestore.rules` / `src/lib/kathaService.ts` / `src/server/kathaRoutes.ts` changes are minimal and directly reversible followed by `deploy_firebase` + `restart_dev_server`.
