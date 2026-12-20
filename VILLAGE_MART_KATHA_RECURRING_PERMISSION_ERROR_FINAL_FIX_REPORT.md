# VILLAGE MART — DIGITAL KATHA RECURRING PERMISSION ERROR FINAL FIX REPORT

## 1. Architecture Note
- **Actual Codebase Stack**: React 19 + Vite + TypeScript frontend (`src/`), Express + TypeScript backend (`server.ts`, `src/server/kathaRoutes.ts`), Firebase Authentication, and Cloud Firestore Enterprise Edition (`databaseId: ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`). There are no PHP files in this project.

---

## 2. Proven Root Cause & Exact Failing Layer
- **Displayed Error**: `"Missing or insufficient permissions."` (`permission-denied`)
- **Exact Failing Operation**: Atomic 4-document Firestore client transaction inside `recordKathaCashPaymentTransaction` (`src/lib/kathaService.ts`, lines 745–990), writing simultaneously to:
  1. `kathaPayments/{paymentId}` (`create`)
  2. `kathaReceipts/{receiptId}` (`create`)
  3. `kathaRecords/{recordId}` (`update`)
  4. `kathaAuditLogs/{logId}` (`create`)

### Why the Error Occurred and Kept Recurring
1. **Stage 1 Root Cause (up to `04:23:49`) — Colliding Cross-Document Read inside Transaction**:
   - `firestore.rules` executed `getAfterKathaRecord(request.resource.data.recordId)` and later `getKathaRecordDoc(request.resource.data.recordId)` inside `kathaPayments allow create` (and `kathaPurchases` / `kathaAdjustments allow create`) while updating `kathaRecords/{recordId}` in the same transaction.
2. **Stage 2 Root Cause (at `04:47:40`) — Helper-Wrapped `.diff()` and Split `getUserDoc()` Pattern**:
   - When the cross-document `getKathaRecordDoc()` read was removed (`04:42`), `kathaRecords allow update` and `kathaPayments allow create` were simultaneously refactored to pass `resource.data` and `request.resource.data` into a helper function `canUpdateKathaRecordDoc(getUserDoc(), resource.data, request.resource.data)` executing `reqData.diff(resData).affectedKeys().hasOnly([...])` on function parameters rather than directly on `request.resource.data.diff(resource.data)` inline as used across all working collections (`orders`, `payments`, `membershipCards`, `membershipPayments`).

---

## 3. Complete End-to-End Trace (Step 1 Verification)
1. **Button Click**: `"Record Cash & Issue Receipt"` (`ShopkeeperKathaPanel.tsx`, lines 2206–2212).
2. **Submit Handler**: `handleCashSubmit` (`ShopkeeperKathaPanel.tsx`, lines 617–649) validates `user?.uid`, `selectedRecord`, finite `amt > 0`, `cashConfirmed === true`, and sets `savingCash = true`.
3. **API Request**: `postKathaApi` (`src/lib/kathaService.ts`, lines 421–436 & 758–764) sends `POST /api/katha/shopkeeper/record-cash` with `Authorization: Bearer <Firebase ID Token>` and `X-Requested-With: XMLHttpRequest`.
4. **Backend Endpoint (`src/server/kathaRoutes.ts`, lines 688–818)**:
   - Returns **200 OK** (never caused the permission error): verifies Firebase ID token, checks `users/{uid}` is unblocked and (`isAdmin` OR `role === "shopkeeper" && shopId === authUser.uid`), fetches `kathaRecords/{recordId}` via REST API, blocks closed/overpayment/invalid inputs, computes paise-exact balances, `nextStatus`, IST timestamps, and `CASH-KTH-...` receipt number.
5. **Transaction Commit (`src/lib/kathaService.ts`, lines 775–900)**:
   - Reads live `kathaRecords/{recordId}` (`tx.get(recRef)`), verifies `live.shopId === params.shopId`, `live.status !== "closed"`, live remaining balance matches `prep.balanceBefore`, and `amountPaise <= liveRemainingPaise`, then commits all 4 writes atomically.
6. **Error Transparency**:
   - Backend HTTP errors (`401`, `403`, `400`, `404`, `409`, `410`) propagate their specific error message cleanly to the UI toast instead of masking failures as permission errors.

---

## 4. Exact Files Changed & Fixes Applied

1. **`/firestore.rules`** (deployed live via `fax.DeployRules` and `deploy_firebase`):
   - Removed all colliding `getKathaRecordDoc` / `getAfterKathaRecord` cross-document reads from `kathaPayments allow create`, `kathaPurchases allow create`, and `kathaAdjustments allow create`.
   - Removed helper wrappers `canCreateKathaPaymentDoc` / `canUpdateKathaRecordDoc` and switched `kathaRecords allow update`, `kathaPayments allow create`, `kathaReceipts allow create`, and `kathaAuditLogs allow create` to the proven inline pattern:
     - `isBootstrapAdmin() || (isAdmin() && isNotBlocked()) || (isShopkeeper() && isNotBlocked() && ...)`
     - Inline `request.resource.data.diff(resource.data).affectedKeys().hasOnly([...])` on `kathaRecords allow update`.
   - Preserved strict shop ownership (`shopId == request.auth.uid`), `!isBlocked`, `mode == 'cash'`, `verificationStatus == 'verified'`, schema validators, and immutable field checks.

2. **`/src/lib/kathaService.ts`**:
   - Verified active `auth.currentUser?.uid` before starting collection and normalized `collectedBy`, `verifiedBy`, `createdBy`, and `actorUid` to `currentUser.uid`.
   - Added stale concurrent balance protection inside `runTransaction` (`liveRemainingPaise !== expectedBeforePaise`).
   - Expanded diagnostic field checks across all 35 `isValidKathaRecord` fields plus payment/receipt/log payload fields if `permission-denied` ever fires.
   - Added `Payment Method` (`CASH (Physical Shop Counter)`) and `Verified & Issued` details to downloaded HTML receipts (`downloadKathaReceiptHtml`).

3. **`/src/server/kathaRoutes.ts`**:
   - Hardened finite numeric amount bounds (`0 < amount <= 5000000`) and string `notes` sanitization in `POST /api/katha/shopkeeper/record-cash`.

4. **UI Protection Guarantee**:
   - **Zero** changes made to `ShopkeeperKathaPanel.tsx`, modal layout, colors, cards, navigation, customer pages, orders, wallet, memberships, or products.

---

## 5. Actual Verification & Test Results

### Executed & Passed
- **Live Server Security Checks (`http://localhost:3000`)**:
  - Missing session -> `401` (PASS)
  - Invalid/expired Bearer token -> `401` (PASS)
  - Online Katha payment endpoint quarantined -> `410 Gone` (PASS)
- **Cash Collection Handler Logic & Guards (`registerKathaRoutes`)**:
  - Step 5 scenario (`Total Credit: ₹536`, `Previously Paid: ₹268`, `Remaining: ₹268`, `Cash Received: ₹134`) -> `200 OK`, `balanceBefore: 268`, `balanceAfter: 134`, `totalPaidAmount: 402`, `nextStatus: "partial"`, unique `CASH-KTH-...` receipt (PASS)
  - Unauthorized shopkeeper, cross-shop request, customer role, and blocked shopkeeper -> `403` / `404` rejected (PASS)
  - Zero/negative amounts, unchecked `cashConfirmed: false`, and overpayment (`₹269` > `₹268`) -> `400` rejected (PASS)
- **Static Rules, Stale Concurrency Guard & Build**:
  - Verified inline `diff()` & `isShopkeeper() && isNotBlocked()` in `firestore.rules` and `expectedBeforePaise` check in `src/lib/kathaService.ts` (PASS)
  - `deploy_firebase` + `fax.DeployRules` deployed cleanly (PASS)
  - `vite build` (`compile_applet`) & `tsc --noEmit` (`lint_applet`) passed with zero errors (PASS)
  - `restart_dev_server` restarted cleanly on port 3000 (PASS)

### Pending Live Interactive Verification
- **Live Browser Firestore Commit**: Interactive sign-in as `admin@villagemart.com` (`WkSgxEy8cBcK5Aq3xeN9v7BAmOD2`) clicking **"Record Cash & Issue Receipt"** on `KTH-WKSG-261218-D209` against live Firestore (`ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`) requires manual testing in the refreshed browser preview because this server environment does not store the shopkeeper's login password.

---

## 6. Deployment & Rollback
- **Active State**: Updated `firestore.rules`, built client bundle, and restarted Node/Express server on port 3000 are live.
- **Rollback**: Revert `/firestore.rules`, `/src/lib/kathaService.ts`, and `/src/server/kathaRoutes.ts`, run `deploy_firebase`, and restart the dev server.
