# VillageMart — Advanced Receive Cash Payment Form Implementation Report

**Date (IST):** 2026-12-18  
**Architecture:** React 19 + TypeScript + Vite (`ShopkeeperKathaPanel.tsx`, `kathaService.ts`) + Express (`kathaRoutes.ts`) + Firebase Auth & Cloud Firestore (`ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`)  
**Backups Created:** `backups/pre-advanced-cash-form/` (`ShopkeeperKathaPanel.tsx`, `kathaService.ts`, `kathaRoutes.ts`, `firestore.rules`)

---

## 1. Old Form File & Component Replaced
- **Component:** `ShopkeeperKathaPanel` inside `src/components/shopkeeper/ShopkeeperKathaPanel.tsx`
- **Replaced Section:** `{cashModalOpen && selectedRecord && (...)}` (`MODAL: RECEIVE CASH`), `openReceiveCashModal` / `handleCashSubmit`, and supporting receipt/transaction helpers in `src/lib/kathaService.ts` and `src/server/kathaRoutes.ts`.
- **Scope Guarantee:** No separate page, cash collection register, or second payment module was created. No unrelated UI, navigation, theme, orders, products, wallet, or customer flows were modified.

---

## 2. Exact Root Cause & Resolution of `"Missing or insufficient permissions."`
1. **Stage 1 Cause (Previously Deployed):** `firestore.rules` performed cross-document `getKathaRecordDoc` / `getAfterKathaRecord` lookups inside `kathaPayments`, `kathaPurchases`, and `kathaAdjustments` `allow create` rules while simultaneously mutating `kathaRecords/{recordId}` inside the same 4-document `runTransaction`.
2. **Stage 2 Cause:** Each write rule then called `(isAdmin() && isNotBlocked()) || (isShopkeeper() && isNotBlocked())`, which evaluated `exists()` + `get()` on `users/{uid}` 6 times per document (`6 × 4 = 24` rule reads across the 4-document cash transaction), exceeding Firestore's hard **20-read limit per multi-document transaction/batch** and still returning `Missing or insufficient permissions.`.
3. **Final Deployed Fix:** Consolidated `kathaRecords`, `kathaPayments`, `kathaReceipts`, and `kathaAuditLogs` write rules to use a single `getUserDoc()` parameter (`isAllowedKathaRecordUpdate` / `isActiveKathaAdminOrShopOwner`) with `request.resource.data.diff(resource.data).affectedKeys()` inline—reducing rule reads per cash transaction from **24 down to 4** (`5` total including `tx.get`)—and deployed to `ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45` alongside server & Firestore `runTransaction` stale-balance guards.

---

## 3. Upgraded Form & Cash Denomination Calculator Details
Inside the exact existing Receive Cash Payment modal:
- **Method A — Quick Amount Entry:**
  - Large currency input (`inputMode="decimal"`, max 2 decimals)
  - Full Outstanding Balance button, Half Outstanding Balance button, Custom Amount focus button, Clear button, and up to 4 balance-aware quick amount suggestions
  - Live strip showing Outstanding Balance, Cash Entered, and Remaining Balance After Payment
- **Method B — Cash Denomination Calculator:**
  - All 9 Indian denominations (`₹500`, `₹200`, `₹100`, `₹50`, `₹20`, `₹10` notes; `₹5`, `₹2`, `₹1` coins)
  - Stepper buttons (`-` / `+`) + direct integer input (`0`–`10,000`) with per-row `Denomination × Quantity = Subtotal`
  - Auto-populates `Cash Amount Received` with counted total (`₹100×1 + ₹20×1 + ₹10×1 + ₹2×2 = ₹134`)
  - Preserves entered values when switching between `Quick Amount Entry` and `Denomination Calculator`
  - Creates **exactly ONE** cash payment transaction (never saves denominations as separate Katha payments)
- **Smart Payment Summary & Metadata:**
  - Shows Customer, Katha ID, Shop Name, Current Outstanding Balance, Cash Being Received, Previous Paid Amount, New Total Paid Amount, Remaining Balance After Collection, Payment Status preview, Collection Date (IST default), Optional Notes, and Logged-in Shop Owner info.
  - Zero-balance records display `"No Outstanding Balance"` and disable cash submission.
- **Physical Cash Confirmation & Submission:**
  - Mandatory unchecked-by-default checkbox: `"I confirm that I have physically received this cash amount from the customer in hand."`
  - Submit button: `"Confirm Cash Received & Generate Receipt"` with loading state `"Processing Cash Payment..."` and synchronous ref lock (`cashSubmitLockRef`) + unique `idempotencyKey`.
- **Premium Post-Payment Receipt Experience:**
  - Displays Shop Name, Receipt Number, Customer Name, Customer Mobile, Katha ID, Payment Date & Time, Amount Received, Method (`CASH`), Previous & Remaining Balances, Received by Shop Owner, and Optional Notes.
  - Includes **View Receipt**, **Print Receipt** (via hidden iframe—no `window.open`), and **Download Receipt** (`.html` export).
- **Responsive Mobile-First Layout:**
  - `z-[70]` overlay above bottom navigation, `max-h-[92dvh]` flex sheet, scrollable form body, `min-h-[44px]` touch controls, sticky header and `pb-[max(0.875rem,env(safe-area-inset-bottom))]` footer.

---

## 4. Backend, API & Security Protections
- **`src/server/kathaRoutes.ts` (`POST /api/katha/shopkeeper/record-cash`):**
  - Verifies Firebase ID token (`verifyFirebaseBearerToken`), active non-blocked shopkeeper/admin role (`users/{uid}`), and `recordDoc.shopId === ctx.shopId`. Never trusts browser-supplied shop or customer balances.
  - Enforces strict positive amount regex (`/^\d+(\.\d{1,2})?$/`), finite bounds (`0 < amount <= 5,000,000`), `cashConfirmed === true`, valid `collectionDate <= todayIst`, `expectedRemainingBalance` concurrency check (`409 BALANCE_CHANGED`), and sliding-window `idempotencyKey` duplicate protection (`409 DUPLICATE_SUBMISSION`).
- **`src/lib/kathaService.ts`:**
  - `recordKathaCashPaymentTransaction` checks active `auth.currentUser?.uid`, calls server validation first, then commits all 4 Firestore docs (`kathaPayments`, `kathaReceipts`, `kathaRecords`, `kathaAuditLogs`) atomically via `runTransaction` with live `remainingBalancePaise` verification (automatic rollback on failure).
  - `buildKathaReceiptHtml` escapes all dynamic strings with `escapeHtml` before rendering or printing.
- **Database Rules:** No rule relaxation; `firestore.rules` remains strictly scoped to owning non-blocked shopkeeper or verified admin.

---

## 5. Files Modified
- `src/components/shopkeeper/ShopkeeperKathaPanel.tsx`
- `src/lib/kathaService.ts`
- `src/server/kathaRoutes.ts`
- Backup folder: `backups/pre-advanced-cash-form/`
- Report: `VILLAGE_MART_ADVANCED_CASH_PAYMENT_FORM_REPORT.md`

---

## 6. Verification & Test Cases

| # | Test Case | Environment / Method | Result |
|---|-----------|----------------------|--------|
| 1 | Full outstanding cash payment (`₹268` of `₹268` -> `₹0`, `settled`) | Express route + paise logic test | **PASS** |
| 2 | Half payment (`₹134` of `₹268` -> `₹134`, `partial`) | Express route + paise logic test | **PASS** |
| 3 | Custom partial decimal payment (`₹100.50` -> `₹167.50`) | Express route + paise logic test | **PASS** |
| 4 | Denomination calculator total (`₹100×1 + ₹20×1 + ₹10×1 + ₹2×2 = ₹134`) | Calculator math test | **PASS** |
| 5 | Switching between Quick Entry & Denomination preserves state | Component state inspection & build | **PASS** |
| 6 | Invalid denomination quantities (`-1`, `1.5`, `abc`, `10001`) rejected | Regex & range check test | **PASS** |
| 7 | Overpayment (`₹269 > ₹268`) blocked (`400 OVERPAYMENT_BLOCKED`) | Express route test | **PASS** |
| 8 | Zero, negative, empty, malformed decimal & unconfirmed rejected (`400`) | Express route test | **PASS** |
| 9 | Simultaneous stale balance conflict blocked (`409 BALANCE_CHANGED`) | Express route + `runTransaction` check | **PASS** |
| 10 | Duplicate submission (`idempotencyKey` replay) blocked (`409 DUPLICATE_SUBMISSION`) | Express route test + UI submit ref lock | **PASS** |
| 11 | Unauthenticated / customer / blocked shopkeeper rejected (`401`/`403`) | Live port 3000 + Express route test | **PASS** |
| 12 | Cross-shop Katha access & shopId spoofing rejected (`403`/`404`) | Express route test | **PASS** |
| 13 | Transaction failure rollback behavior (`runTransaction` atomic abort) | Static & transaction check | **PASS** |
| 14 | Receipt HTML fields, print helper & XSS escaping | `buildKathaReceiptHtml` unit test | **PASS** |
| 15–18 | Rules isolation, responsive modal classes, `vite build`, `tsc --noEmit` | `compile_applet`, `lint_applet`, file assertions | **PASS** |

---

## 7. Data Preservation & Remaining Limitations
- **Data Preservation Confirmed:** Zero existing customer, Katha, payment, receipt, or shopkeeper documents were deleted or altered. Live records were untouched during testing.
- **Remaining Limitation:** End-to-end live browser click verification as your signed-in Shopkeeper account (`admin@villagemart.com`) committing to live Firestore cannot run from this headless workspace because user credentials are not stored on the server; please refresh your browser and run one live cash payment test in the upgraded modal.
