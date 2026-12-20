# Village Mart — Complete Payment System Security Audit & Upgrade Plan

**Audit Date:** December 15, 2026  
**Project:** Village Mart (`applet_id: 1bb87313-8e78-4982-bdf3-44e08c224b45`)  
**Scope:** End-to-End Payment Architecture, Shop Owner Payment Settings, Checkout, UPI QR & OCR Verification, Online Payment Flow, Customer Wallet & Partial Payments, Refunds & Cancellations, Multi-Shop Orders, Firestore Rules, Server Endpoints, and Dependencies  
**Status:** Stage 1 Complete (Read-Only Audit — **Zero application code, schema, or Firestore rule changes have been made**)

---

## 1. Executive Summary & Technology Stack Verification

> **Architecture Note:** While the request referenced PHP/MySQL terminology, inspection of the live workspace confirms that Village Mart is built on **React 19 + TypeScript + Vite 6** (frontend), **Express + TypeScript (`server.ts`)** (backend API), and **Firebase Authentication + Cloud Firestore** (database `ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45` in project `gen-lang-client-0013713619`). All findings, fixes, and upgrade recommendations below are tailored directly to this exact live stack while preserving 100% of existing UI/UX, theme, layouts, data, and features.

### Findings Breakdown

| Severity | Count | Summary |
|---|---|---|
| **CRITICAL** | 4 | Client-direct Firestore order creation allowing price/total/status tampering; simulated online payment returning `verified: true` without real charge; direct customer UTR submission bypassing duplicate/OCR/format checks; overly permissive shopkeeper Firestore rules allowing arbitrary wallet credits up to ₹10,000 to any customer |
| **HIGH** | 6 | Wallet + QR/Online partial-payment amount mismatch bug; missing per-shop payment method enable/disable toggles & server enforcement; missing shop approval/blocked-owner validation and unvalidated/unaudited UPI/QR edits; customer order cancellation not refunding wallet or restoring stock; multi-shop checkout non-atomic partial failure & duplicate `payments` doc IDs; `comboService.ts` ignoring daily 7:00 AM–9:30 PM auto-close schedule |
| **MEDIUM** | 6 | `paymentClaims` readable by any signed-in user; `csrfOriginGuard` allowing headerless requests & in-memory rate-limit/idempotency maps resetting on cold starts; customers able to mutate `paymentStatus`/`paymentMethod` on already-verified/closed orders; `paymentRejectionReason` 380-char UI slice vs 300-char Firestore rule mismatch; COD settlement lacking separate collection-status tracking & verify/reject audit logs; transitive `npm audit` dependency vulnerabilities |
| **LOW** | 2 | `verifyFirebaseBearerToken` not rejecting blocked accounts on Express API routes (allowing Gemini OCR quota abuse); `/api/payment/validate-submission` trusting client-supplied OCR fields instead of a server-signed OCR analysis token |
| **NOT VULNERABLE / MITIGATED** | 7 | XSS in receipts/invoices/CSV export, frontend secret exposure, customer wallet self-crediting, self-referral/duplicate referral rewards, delivery-fee manipulation, unauthorized admin wallet adjustment, NoSQL document ID injection |
| **NOT APPLICABLE** | 1 | SQL Injection (NoSQL Cloud Firestore backend; no SQL database or queries) |

---

## 2. Existing Payment Architecture Map

### 2.1 Frontend Components & Services
| File | Responsibility |
|---|---|
| `src/components/customer/CustomerDashboard.tsx` | Cart storage (`localStorage`), `Checkout()` flow (lines 3010–4894), multi-shop order placement, Smart Wallet toggle, payment method selection (`online`, `qr`, `cod`, `later`), and `Orders()` retry/UTR submission/cancellation (lines 4897–6420) |
| `src/components/ShopQrPaymentPanel.tsx` | Shop-specific UPI QR rendering, UPI deep link generation, screenshot upload & client preprocessing, Gemini OCR call (`/api/payment/analyze-screenshot`), and server validation (`/api/payment/validate-submission`) |
| `src/components/OnlinePaymentModal.tsx` | Simulated "VillageMart Pay" checkout modal (UPI / Card / NetBanking tabs) calling `/api/payment/verify-online` (or local fallback) |
| `src/components/PaymentHistory.tsx` | Customer, Shopkeeper, and Admin (`/admin/payments`) payment ledgers, receipt/invoice preview, CSV export, suspicious payment alert banner, and verify/reject actions |
| `src/components/shopkeeper/ShopkeeperDashboard.tsx` | Shop order status transitions, `verifyPayment` / `handleRejectPayment` (lines 1710–1900), and `ShopSettings` UPI ID / UPI QR URL management (lines 2865–3360) |
| `src/lib/smartPaymentService.ts` | Client API wrappers for `/api/payment/analyze-screenshot`, `/api/payment/validate-submission`, `/api/payment/verify-online`, plus Firestore `paymentClaims` uniqueness checks and `paymentAlerts` creation |
| `src/lib/referralWalletService.ts` | `/api/wallet/prepare-checkout`, wallet debit/refund helpers, referral attribution & delivery reward processing |
| `src/lib/comboService.ts` | `createOrderWithAtomicCheckout()` (Firestore transaction for stock deduction, combo usage increment, wallet debit, and `orders/{id}` creation) |
| `src/lib/shopAvailabilityService.ts` | Shop open/closed status evaluation including daily `07:00–21:30` schedule (`isShopClosed`) |
| `src/lib/paymentUtils.ts` | Receipt/invoice HTML generator (with `escapeHtml`), CSV export (with formula-injection neutralization), and payment reference formatter |

### 2.2 Express Backend Endpoints (`server.ts`)
| Endpoint | Purpose | Current Protection |
|---|---|---|
| `POST /api/payment/analyze-screenshot` | Validates image magic bytes, fetches shop & authoritative cart total, calls Gemini Vision OCR | Firebase Bearer token, rate limit, `csrfOriginGuard` |
| `POST /api/payment/validate-submission` | Validates UTR format/plausibility, screenshot hash, amount match, payee UPI match, returns HMAC `verificationToken` | Firebase Bearer token, rate limit, `csrfOriginGuard` |
| `POST /api/payment/verify-online` | Computes `serverTotal` and immediately generates a `VM-*` transaction ID returning `{ verified: true }` | Firebase Bearer token, rate limit, `csrfOriginGuard` |
| `POST /api/wallet/prepare-checkout` | Computes authoritative per-shop totals and deterministic wallet split, returns HMAC `checkoutSignature` | Firebase Bearer token, rate limit, `csrfOriginGuard` |
| `POST /api/referrals/validate-code` | Validates referral code before signup/checkout | Firebase Bearer token, rate limit |
| `POST /api/referrals/process-delivery` | Validates delivered order eligibility for referral rewards | Firebase Bearer token, rate limit |
| `POST /api/shopkeeper/referral-config` | Validates shopkeeper referral configuration | Firebase Bearer token, shopkeeper check |
| `POST /api/admin/wallet-adjust` | Admin-only manual wallet credit/debit | Firebase Bearer token, `isVerifiedAdmin()` |
| `GET /api/security/csrf-token` | Issues HMAC token (currently unused by frontend) | None |

### 2.3 Firestore Collections & Security Rules (`firestore.rules` & `firebase-blueprint.json`)
- `shops/{shopId}` — Store profile, `isOpen`, `upiId`, `upiQrUrl`, `isApproved` (**no per-shop payment method toggles yet**)
- `products/{productId}` & `combos/{comboId}` — Catalog pricing and inventory
- `orders/{orderId}` — One document per shop per checkout (deterministic ID from `idempotencyKeyRef`)
- `payments/{paymentId}` — Payment ledger records (currently random `addDoc` IDs)
- `paymentClaims/{claimId}` — Uniqueness lock documents (`utr_<UTR>`, `hash_<SHA256>`)
- `paymentAlerts/{alertId}` — Suspicious/fraud alert records shown to Shopkeepers/Admins
- `wallets/{userId}` & `walletTransactions/{txId}` — Customer Smart Wallet balances & immutable ledger
- `auditLogs/{logId}` — Security/admin audit log (not yet used for payment setting changes or payment verification/rejection)

---

## 3. End-to-End Payment Workflow Trace

```
[1] CUSTOMER CART (localStorage)
      └─ Items store productId / comboId, shopId, quantity, and cached client price.
            │
[2] CHECKOUT PAGE (CustomerDashboard.tsx:3010–4894)
      ├─ Filters out CLOSED shops via isShopClosed() (7:00 AM–9:30 PM + manual toggle).
      ├─ Groups open items by shopId into shopCheckoutGroups.
      ├─ Calls POST /api/wallet/prepare-checkout if Smart Wallet is toggled ON.
      └─ Displays HARDCODED payment methods (Online, Shop UPI QR, COD, Pay Later)
         for ALL shops — no per-shop enable/disable configuration exists yet.
            │
[3] SHOP IDENTIFICATION & METHOD DISPLAY
      ├─ For Shop UPI QR: ShopQrPaymentPanel loads shops/{shopId}.upiQrUrl & upiId
      │  and supports multi-shop switching.
      ├─ BUG: ShopQrPaymentPanel receives FULL shop subtotal instead of remainingPayable
      │  when Smart Wallet covers part of the order.
      └─ For Online: OnlinePaymentModal receives remainingPayablePreview, while
         /api/payment/verify-online computes full shop subtotal without wallet deduction.
            │
[4] PAYMENT INITIATION & VERIFICATION
      ├─ Shop UPI QR: Customer pays externally -> uploads screenshot & UTR ->
      │  /api/payment/analyze-screenshot (Gemini OCR) -> /api/payment/validate-submission
      │  -> returns HMAC verificationToken (NEVER verified on order creation!).
      ├─ Online: OnlinePaymentModal calls /api/payment/verify-online -> instantly
      │  returns { verified: true, transactionId: "VM-..." } with NO real gateway charge.
      └─ COD / Pay Later / Full Wallet: Proceeds directly to order placement.
            │
[5] ORDER CREATION (CLIENT-DIRECT FIRESTORE WRITE)
      ├─ Loops per shopId -> createOrderWithAtomicCheckout() runs client Firestore tx:
      │    • Checks shop.isOpen === false (BUG: misses daily 7:00 AM–9:30 PM schedule)
      │    • Deducts product stock / increments combo soldCount
      │    • Debits wallets/{uid} + writes walletTransactions
      │    • Writes orders/{deterministicOrderId} directly from client payload!
      ├─ Post-tx (outside tx, silent catch): claimPaymentUniqueness() writes paymentClaims.
      ├─ Post-tx (outside tx, random ID): addDoc(collection(db, "payments"), ...).
      └─ Clears localStorage cart only after ALL shops succeed.
            │
[6] POST-ORDER ACTIONS, VERIFICATION & REFUNDS
      ├─ Customer Orders page: submitTransaction() writes txId & paymentStatus="paid"
      │  directly to Firestore bypassing ALL OCR, UTR format, and duplicate checks.
      ├─ Customer Cancel: sets status="cancelled" WITHOUT refunding walletAmountUsed
      │  or restoring stock.
      └─ Shopkeeper Dashboard / PaymentHistory: verifies/rejects payment (BUG: UI allows
         380-char rejection reason while Firestore rule rejects >300 chars) and marks
         COD orders delivered -> auto-sets paymentStatus="verified".
```

---

## 4. Existing Safeguards Confirmed Working Correctly

Before listing vulnerabilities, the audit confirmed these existing protections are working well and must be preserved:
1. **XSS & CSV Formula Injection Protection (`NOT VULNERABLE`):** `src/lib/paymentUtils.ts:48-55` escapes all dynamic values via `escapeHtml()` before rendering printable HTML receipts/invoices, and `exportPaymentsCsv()` neutralizes spreadsheet formulas (`=`, `+`, `-`, `@`, `\t`, `\r`). `server.ts:1122-1135` enforces CSP, `X-Frame-Options`, `X-Content-Type-Options`, and `Referrer-Policy`.
2. **Secret Isolation (`NOT VULNERABLE`):** `GEMINI_API_KEY`, `PAYMENT_SIGNING_SECRET`, and FCM service credentials remain exclusively on the server (`process.env`); zero secrets are exposed in Vite client bundles.
3. **Customer Wallet Self-Credit Prevention (`NOT VULNERABLE`):** `firestore.rules:705-710, 726-733` strictly prohibit customers from increasing their own `wallets/{uid}.balance` or `totalCredits`, and `walletTransactions` are immutable (`allow update, delete: if false`).
4. **Referral Self-Abuse & Double-Reward Prevention (`NOT VULNERABLE`):** `referrals/{referredUserId}` is deterministically keyed per user with `referrerId != referredUserId`, and reward transactions use deterministic IDs (`ref_referrer_{id}`, `ref_newuser_{id}`).
5. **Delivery Fee Integrity (`NOT VULNERABLE`):** Delivery fee is fixed at ₹0 (Free) with no client-supplied fee override accepted.
6. **Admin Wallet Adjustment Authorization (`NOT VULNERABLE`):** `/api/admin/wallet-adjust` enforces `isVerifiedAdmin()` and `firestore.rules` enforces `isAdmin()`.
7. **SQL Injection (`NOT APPLICABLE`):** No SQL database is used; Cloud Firestore document IDs are validated via `/^[a-zA-Z0-9_-]{1,128}$/` (`server.ts`) and `isValidId()` (`firestore.rules`).

---

## 5. Detailed Security Vulnerability & Bug Audit Matrix

### CRITICAL Severity

#### C-1. Client-Direct Order Creation Enables Total, Price, Payment Status & Closed-Shop Tampering
- **Classification:** `CRITICAL`
- **Locations:** `firestore.rules:426-431`, `src/components/customer/CustomerDashboard.tsx:3339-3410, 3525-3536`, `src/lib/comboService.ts:471-555`, `server.ts:1750, 2112`
- **Evidence:** Although `/api/wallet/prepare-checkout` returns an HMAC `checkoutSignature` and `/api/payment/validate-submission` returns an HMAC `verificationToken`, neither signature is ever verified before an order is persisted. The browser directly creates `orders/{orderId}` via Firestore SDK. `firestore.rules:426-431` only validates `customerId == request.auth.uid`, `status == 'pending'`, `paymentStatus != 'verified'`, and `totalAmount >= 0`. Additionally, standalone item prices in `orderItemsPayload` (`CustomerDashboard.tsx:3339-3346`) come from `localStorage` rather than server-recomputed Firestore prices.
- **Exploit Scenario:** An authenticated attacker calls Firestore directly with `totalAmount: 1`, `paymentStatus: "paid"`, `paymentMethod: "online"`, arbitrary `transactionId`, or even a `shopId` that is CLOSED or unapproved—bypassing all pricing, stock, payment validation, and shop-availability checks.
- **Fix Approach:** Introduce a server-authoritative order-creation/validation endpoint (`POST /api/orders/create-verified`) that recomputes live Firestore prices, enforces shop open + approved + enabled payment methods, validates signed OCR/wallet tokens, locks UTR/screenshot uniqueness *before* committing, and executes Firestore writes with strict `firestore.rules` alignment (compatible with AI Studio Starter Tier Firebase using the authenticated caller's token + server-validated write constraints and hardened rules preventing fake `'paid'`/zero-total orders).

#### C-2. Simulated Online Payment Returns `verified: true` Without Any Real Gateway Charge
- **Classification:** `CRITICAL`
- **Locations:** `src/components/OnlinePaymentModal.tsx:145-171`, `server.ts:1812-1889`, `firestore.rules:439-463`
- **Evidence:** `POST /api/payment/verify-online` computes `serverTotal` and immediately generates a `VM-UPI/CRD/NBK-*` reference returning `{ ok: true, verified: true }` without initiating or verifying any real payment gateway charge or webhook. Worse, `OnlinePaymentModal.tsx:146-159` contains a local `else` branch that fabricates a client-side transaction reference with zero server call if `shopItemsByShop` and `orderId` are omitted. Finally, `firestore.rules:439-463` lets customers set `paymentStatus: 'paid'` and `paymentMethod: 'online'` directly on their own orders.
- **Exploit Scenario:** Any customer can select "Online Payment" and complete an order marked `paid` without ever transferring money.
- **Fix Approach:**
  1. Remove the insecure client-side fake fallback in `OnlinePaymentModal.tsx`.
  2. Never auto-verify or fake-capture an online payment without a real gateway signature/webhook.
  3. Add genuine **Gateway Adapter & Signed Webhook Verification** support (Razorpay / Cashfree / Stripe via server-side environment keys) so that when live gateway credentials are configured, real gateway orders + HMAC signature verification + webhook reconciliation run server-side.
  4. When no live external gateway credentials are configured on the server, clearly disable auto-confirmed online card/netbanking capture (or route strictly through verified Shop UPI QR / COD / Wallet / Pay Later based on shop settings) instead of silently faking `{ verified: true }`.

#### C-3. Direct Customer UTR Submission & Silent `claimPaymentUniqueness` Bypass Anti-Fraud Controls
- **Classification:** `CRITICAL`
- **Locations:** `src/components/customer/CustomerDashboard.tsx:3557-3572, 5119-5177`, `firestore.rules:439-463`
- **Evidence:**
  1. In `Orders()` (`CustomerDashboard.tsx:5119-5177`), `submitTransaction(order)` writes any user-entered `txId` directly to `orders/{orderId}` (`paymentStatus: "paid"`) and `payments` without calling `/api/payment/validate-submission`, without checking UTR plausibility, and without checking or writing `paymentClaims`.
  2. In `Checkout()` (`CustomerDashboard.tsx:3557-3572`), `claimPaymentUniqueness()` runs *after* order creation inside a silent `try { ... } catch {}` block. If two concurrent checkouts reuse the same UTR or screenshot hash, both orders succeed with `paymentStatus: "paid"`.
- **Exploit Scenario:** A customer pays ₹100 once, then submits the same UTR across 10 orders via `Orders()` or concurrent checkouts; all 10 orders show `paid` and no duplicate claim blocks them.
- **Fix Approach:** Route `submitTransaction` through `/api/payment/validate-submission` (requiring valid UTR + duplicate check + `paymentClaims` lock before order update), move `paymentClaims` uniqueness creation *inside* the atomic checkout transaction (so any duplicate UTR/hash rolls back the entire order), and restrict direct customer updates to `orders` in `firestore.rules`.

#### C-4. Any Shopkeeper Can Read & Arbitrarily Credit Any Customer's Wallet Up to ₹10,000
- **Classification:** `CRITICAL`
- **Locations:** `firestore.rules:698, 713-741, 768-774`
- **Evidence:**
  - Line 698: `allow get: if isShopkeeper();` lets any shopkeeper read any customer's private wallet balance, total credits, and debits regardless of whether they have an order together.
  - Lines 735-741: `isShopkeeper()` allows any shopkeeper to update **any** `wallets/{userId}` document by adding up to `₹10,000` per write repeatedly, without verifying a delivered referral or a cancelled wallet-paid order belonging to that shopkeeper.
  - Lines 768-774: Any shopkeeper can insert unlimited `walletTransactions` with `source in ['referral_referrer', 'referral_new_customer', 'order_refund']` and `amount <= 10000`.
- **Exploit Scenario:** A compromised or rogue shopkeeper account (or newly registered unapproved shopkeeper!) credits ₹10,000 repeatedly to a colluding customer account and drains other shops' inventory using Smart Wallet.
- **Fix Approach:** Tighten `firestore.rules` on `wallets` and `walletTransactions` so shopkeepers can ONLY credit a refund when referencing an actual order belonging to `request.auth.uid` whose `status in ['cancelled', 'rejected']` and `walletAmountUsed == creditDelta` (using `get()` in Firestore rules to cross-verify the order document!), and referral credits require verified `referrals/{referredUserId}` linkage + `isApproved` shop status; remove blanket `allow get: if isShopkeeper()` across unrelated customers.

---

### HIGH Severity

#### H-1. Wallet + QR / Online Partial Payment Amount Mismatch Bug
- **Classification:** `HIGH`
- **Locations:** `src/components/customer/CustomerDashboard.tsx:3135-3167, 3306-3316, 6311, 6370`, `server.ts:1218-1260, 1677-1753, 1836-1851`
- **Evidence:** When a customer applies Smart Wallet for partial payment (e.g., ₹500 order − ₹200 wallet = ₹300 remaining):
  - `shopCheckoutGroups` passes the full `₹500` subtotal (not `remainingPayable = ₹300`) to `ShopQrPaymentPanel`.
  - `/api/payment/analyze-screenshot`, `/api/payment/validate-submission`, and `/api/payment/verify-online` calculate `authoritativeTotal = ₹500` without subtracting the server-computed `walletAmountUsed` (`₹200`).
  - `Orders()` retry QR/online payment passes `order.totalAmount` instead of `order.remainingPayable`.
- **Impact:** Customers using Smart Wallet + UPI QR are either overcharged or falsely rejected with `AMOUNT_MISMATCH`.
- **Fix Approach:** Pass `walletAllocation` / `remainingPayable` cleanly into `shopCheckoutGroups` and `ShopQrPaymentPanel`, compute authoritative `remainingPayable = max(0, serverTotal - authoritativeWalletDeduction)` inside `/api/payment/analyze-screenshot`, `/api/payment/validate-submission`, and `/api/payment/verify-online`, and use `order.remainingPayable ?? order.totalAmount` on retry flows.

#### H-2. Missing Per-Shop Payment Method Configuration & Backend Enforcement
- **Classification:** `HIGH`
- **Locations:** `src/components/customer/CustomerDashboard.tsx:4007-4043`, `src/components/shopkeeper/ShopkeeperDashboard.tsx:2865-3360`, `firebase-blueprint.json`, `server.ts`
- **Evidence:** `shops/{shopId}` currently stores only `upiId` and `upiQrUrl` and has **no per-shop payment method toggles**. `Checkout()` displays all 4 methods (`online`, `qr`, `cod`, `later`) for every shop, and backend routes never verify whether the shop allows the chosen method or if the shop disabled it mid-checkout.
- **Impact:** Shop owners cannot control which payment methods (e.g., disabling Pay Later/Khata or COD, or enabling only UPI QR + COD) their shop accepts, and customers can force unsupported payment methods.
- **Fix Approach:** Add backward-compatible optional `paymentSettings` on `shops/{shopId}` (`acceptCod`, `acceptUpiQr`, `acceptOnline`, `acceptPayLater`, `acceptWallet`, `minCodAmount`, `maxCodAmount` — defaulting to current behavior for existing shops so zero existing shops break!), expose clean toggles inside existing `ShopSettings` without altering the page layout, filter Checkout methods per shop (and intersect across multi-shop carts with clear per-shop indicators), and enforce enabled methods on both server endpoints and Firestore rules.

#### H-3. Missing Shop Approval / Blocked-Owner Checks & Unvalidated/Unaudited UPI/QR Edits
- **Classification:** `HIGH`
- **Locations:** `server.ts:796-807, 1198-1214, 1657-1673`, `src/components/shopkeeper/ShopkeeperDashboard.tsx:2968-2984, 3240`
- **Evidence:**
  1. `computeAuthoritativeShopTotal` and all payment endpoints do not verify `shopDoc.isApproved === true` or that the shop owner's user profile is not blocked (`isBlocked !== true`).
  2. Shop owners edit `upiId` and `upiQrUrl` directly via client `setDoc` with zero server-side VPA regex check, zero QR URL scheme validation (line 3240 renders `src={form.upiQrUrl.trim()}` directly), zero audit log entry in `auditLogs`, and zero admin alert when payout UPI/QR details are modified.
- **Impact:** Unapproved or blocked shops could collect payments; a compromised shopkeeper account could silently swap `upiId`/`upiQrUrl` to hijack payouts without any audit trail or admin alert.
- **Fix Approach:** Validate `shopDoc.isApproved !== false` (respecting existing approved shops) and `!ownerDoc.isBlocked` on payment endpoints; route Shop Owner payment settings updates through a server-validated endpoint (`POST /api/shopkeeper/payment-settings`) that validates VPA format + safe HTTPS/data QR image URLs, writes an immutable `auditLogs` entry (old vs new masked UPI/QR change, timestamp, IP), and creates a `paymentAlerts` notice for Admin review on sensitive payout changes.

#### H-4. Customer Order Cancellation Does Not Refund Wallet or Restore Inventory
- **Classification:** `HIGH`
- **Locations:** `src/components/customer/CustomerDashboard.tsx:5328-5355`, `src/components/shopkeeper/ShopkeeperDashboard.tsx:1754-1764`
- **Evidence:** When a customer cancels a `pending` order via `cancelOrder`, only `orders/{id}.status = "cancelled"` is written. Neither `walletAmountUsed` is refunded nor are decremented product `inventoryCount` / combo `soldCount` restored. Conversely, shopkeeper-triggered `refundWalletForOrder` does not verify atomically that `paymentStatus` transitions to `'refunded'` and `refundStatus` is recorded.
- **Impact:** Customers lose wallet money upon cancelling a pending order, and shop inventory leaks permanently.
- **Fix Approach:** Add a safe atomic cancellation/refund workflow: when a customer cancels a pending order, mark `refundStatus: "pending"` (or trigger an automatic server-verified refund + atomic stock restoration + `walletTransactions` credit + `paymentStatus: "refunded"`), ensuring idempotency so double-refunds are impossible (`refundedAt` / deterministic `refund_{orderId}` tx ID).

#### H-5. Multi-Shop Checkout Non-Atomic Loop, Duplicate Retry Risk & Random `payments` Doc IDs
- **Classification:** `HIGH`
- **Locations:** `src/components/customer/CustomerDashboard.tsx:3036, 3334-3724`
- **Evidence:**
  1. Multi-shop checkout loops sequentially over `shopsInCart`, running a separate Firestore transaction per shop. If Shop 1 succeeds and Shop 2 fails, Shop 1 stays placed while the cart is not cleared. Refreshing the page generates a brand-new `idempotencyKeyRef`, allowing duplicate orders for Shop 1.
  2. `payments` records use `addDoc(...)` (random IDs) outside the transaction, allowing duplicate payment ledger entries on retries.
- **Fix Approach:** Persist the active checkout session `idempotencyKey` in `sessionStorage` keyed by cart hash until checkout finishes, remove each successfully placed shop's items from the cart immediately after its transaction succeeds (so Shop 1 is never re-ordered if Shop 2 fails!), and use deterministic `payments` document IDs (`pay_${orderId}` / `pay_${orderId}_${attemptNo}`) written consistently.

#### H-6. `comboService.ts` Shop-Open Check Ignores Daily 7:00 AM–9:30 PM Auto-Close Schedule
- **Classification:** `HIGH`
- **Locations:** `src/lib/comboService.ts:204, 481`
- **Evidence:** `createOrderWithAtomicCheckout()` (line 481) and `evaluateComboLive()` (line 204) only check `shopDoc.isOpen === false` instead of calling `isShopClosed(shopDoc)` from `shopAvailabilityService.ts`.
- **Impact:** Outside daily operating hours (9:30 PM–7:00 AM), when `isOpen` is still `true` in Firestore, combo availability badges and client-side checkout transactions disagree with the backend schedule check.
- **Fix Approach:** Replace raw `shopDoc.isOpen === false` checks in `comboService.ts` with `isShopClosed(shopDoc)` so daily schedule enforcement is 100% consistent across products, combos, checkout, and server APIs.

---

### MEDIUM Severity

#### M-1. `paymentClaims` Collection Readable by Any Signed-In User
- **Classification:** `MEDIUM`
- **Locations:** `firestore.rules:542`
- **Evidence:** `match /paymentClaims/{claimId} allow get: if isValidId(claimId) && isSignedIn();` allows any authenticated user to query known/guessed UTR IDs (`utr_<12-digit>`) and read another customer's `orderId`, `shopId`, `customerId`, and `amount`.
- **Fix Approach:** Store only minimal non-PII lock metadata (`claimedAt`, `claimType`, `ownerUid`, `shopId`) and restrict `allow get` to `isAdmin() || resource.data.ownerUid == request.auth.uid || resource.data.shopId == request.auth.uid`, performing duplicate checks via server endpoint (`POST /api/payment/validate-submission`) or create-only transaction collision (`!exists(...)` inside Firestore rule).

#### M-2. `csrfOriginGuard` Permits Headerless Requests & In-Memory Rate Limits Reset on Cold Start
- **Classification:** `MEDIUM`
- **Locations:** `server.ts:46-51, 524-546, 1143`
- **Evidence:** `csrfOriginGuard` allows requests missing both `Origin` and `Referer` headers (partially mitigated by Bearer token auth, but `X-Requested-With` is not enforced and `/api/security/csrf-token` is dead code). In-memory `rateLimitBuckets`, `failedAttemptsByUser`, and `idempotencyCache` reset across Cloud Run instance restarts or scale-out.
- **Fix Approach:** Enforce custom `X-VM-Client: web` header on mutating `/api/*` routes (blocking simple cross-site form/Beacon CSRF), remove or wire `/api/security/csrf-token`, and back payment attempt idempotency & suspicious-attempt counters with Firestore `paymentAttempts` / `paymentAlerts` persistence alongside in-memory burst limits.

#### M-3. Customers Can Mutate `paymentStatus`/`paymentMethod` on Already-Verified or Closed Orders
- **Classification:** `MEDIUM`
- **Locations:** `firestore.rules:439-463`
- **Evidence:** Customer order update rule checks `request.resource.data.paymentStatus != 'verified'` but fails to check `resource.data.paymentStatus in ['pending', 'failed']` and `resource.data.status in ['pending', 'accepted']`. A customer can overwrite an already-`verified` or `delivered`/`cancelled` order's `paymentStatus` back to `'pending'` or `'paid'`.
- **Fix Approach:** Lock customer payment field updates strictly to orders where `resource.data.paymentStatus in ['pending', 'failed']` AND `resource.data.status in ['pending', 'accepted']`.

#### M-4. `paymentRejectionReason` Character Limit Mismatch (380 vs 300 Chars)
- **Classification:** `MEDIUM`
- **Locations:** `src/components/PaymentHistory.tsx:482, 489`, `src/components/shopkeeper/ShopkeeperDashboard.tsx:1845, 1851`, `firestore.rules:127, 152`
- **Evidence:** UI truncates rejection reasons to 380 characters while `firestore.rules` enforces `isValidString(..., 300)`. Submitting 301–380 chars causes a `PERMISSION_DENIED` write failure.
- **Fix Approach:** Align UI truncation (`<= 300` chars) and validation cleanly with `firestore.rules`.

#### M-5. COD Settlement Tracking & Payment Verification Audit Logs Missing
- **Classification:** `MEDIUM`
- **Locations:** `src/components/shopkeeper/ShopkeeperDashboard.tsx:1726-1727, 1785-1865`, `src/components/PaymentHistory.tsx:420-505`
- **Evidence:** Marking a COD order delivered immediately flips `paymentStatus` to `"verified"` without recording `codCollectionStatus` (`pending_collection` / `collected` / `failed_delivery`) or writing a `payments` settlement entry; `verifyPayment` and `handleRejectPayment` do not write immutable `auditLogs` entries; `/admin/payments` lacks filter chips for high-risk/suspicious/unverified payments and refund tracking.
- **Fix Approach:** Add optional `codCollectionStatus`, `refundStatus`, and `riskScore`/`riskFlags` fields to orders & payments, record immutable `auditLogs` on payment verify/reject/refund/settings updates, and add compact filter tabs inside the existing `/admin/payments` view without changing its layout or styling.

#### M-6. Transitive Dependency Vulnerabilities (`npm audit`)
- **Classification:** `MEDIUM`
- **Locations:** `package.json`, `package-lock.json`
- **Evidence:** `npm audit` reports 17 vulnerabilities (2 critical: `proxy-addr`, `websocket-driver`; 10 high including `body-parser`, `react-router`, `vite`, `@grpc/grpc-js`, `ws`; 2 moderate; 3 low).
- **Fix Approach:** Apply safe non-breaking dependency updates (`npm audit fix` / targeted minor patches without breaking React 19 / Vite 6 / Express) and re-verify full compilation and runtime health.

---

### LOW Severity

#### L-1. `verifyFirebaseBearerToken` Does Not Block Suspended Users on Express API Routes
- **Classification:** `LOW`
- **Locations:** `server.ts:355-386`
- **Evidence:** Blocked users (`users/{uid}.isBlocked == true`) are rejected by Firestore rules on writes, but can still call `/api/payment/analyze-screenshot` (consuming Gemini Vision OCR quota) and other payment endpoints.
- **Fix Approach:** Fetch `users/{uid}` (with short TTL cache) inside auth middleware on sensitive/costly endpoints and return `403 Forbidden` if `isBlocked === true`.

#### L-2. `/api/payment/validate-submission` Trusts Client-Passed OCR Result Fields
- **Classification:** `LOW`
- **Locations:** `server.ts:1627-1630`
- **Evidence:** Client submits `extractedAmount`, `transactionStatus`, `amountMatchStatus`, and `isPaymentScreenshot` in `req.body` instead of passing a server-signed OCR receipt token issued by `/api/payment/analyze-screenshot`.
- **Fix Approach:** Have `/api/payment/analyze-screenshot` return an HMAC-signed `ocrAssertionToken` binding `{ userId, shopId, screenshotHash, extractedAmount, extractedUtr, payeeUpi, transactionStatus, isPaymentScreenshot, exp }`, and require `/api/payment/validate-submission` to verify that token cryptographically.

---

## 6. Proposed Minimal Implementation Plan (Phases 4–17)

All upgrades are strictly **additive and backward-compatible**. Zero existing UI themes, colors, fonts, layouts, navigation, product cards, combos, shop open/closed controls, or existing database records will be modified or removed.

1. **Phase 4 — Safe Backup & Rollback Snapshot**
   - Create timestamped backups of all files to be touched (`server.ts`, `firestore.rules`, `firebase-blueprint.json`, `CustomerDashboard.tsx`, `ShopkeeperDashboard.tsx`, `ShopQrPaymentPanel.tsx`, `OnlinePaymentModal.tsx`, `PaymentHistory.tsx`, `smartPaymentService.ts`, `comboService.ts`, `paymentUtils.ts`) into `/backups/payment_security_audit_2026-12-15/`.
2. **Phase 5 & 6 — Per-Shop Payment Method Configuration & Checkout Enforcement**
   - Extend `shops/{shopId}` with optional `paymentSettings` (`acceptCod`, `acceptUpiQr`, `acceptOnline`, `acceptPayLater`, `acceptWallet`, `maxCodAmount` — defaulting to existing behavior for backward compatibility).
   - Add clean Shop Owner toggle controls inside existing `ShopSettings` routed through `POST /api/shopkeeper/payment-settings` (VPA regex check, safe QR URL validation, immutable `auditLogs` entry, Admin `paymentAlerts` notification on UPI/QR changes).
   - Filter available Checkout payment methods dynamically per shop (and intersect across multi-shop carts with clear inline messages) and re-validate on the server right before order creation.
3. **Phase 7 & 8 — Fix Critical Payment Verification, Fake Online Payment & Wallet Partial-Payment Math**
   - Fix Wallet + QR / Online `remainingPayable` calculation across `CustomerDashboard.tsx`, `ShopQrPaymentPanel.tsx`, `Orders()` retries, and `server.ts` (`/api/payment/analyze-screenshot`, `/api/payment/validate-submission`, `/api/payment/verify-online`).
   - Bind `/api/payment/analyze-screenshot` -> `/api/payment/validate-submission` with a server-signed HMAC `ocrAssertionToken` (15-min expiry, bound to `userId`, `shopId`, `screenshotHash`, and `remainingPayable`).
   - Add real **Payment Gateway Adapter + Signed Webhook Endpoint** (`POST /api/payment/gateway/create-order`, `POST /api/payment/gateway/verify`, `POST /api/payment/webhook/razorpay`) activated when merchant gateway keys are configured in environment variables; remove fake client-side online success fallback so online payments can never be spoofed as `verified` without genuine gateway capture.
   - Route `Orders()` `submitTransaction` through server validation and move `paymentClaims` uniqueness creation *inside* the atomic checkout transaction.
4. **Phase 9 & 10 — Multi-Shop Atomicity, Idempotency, Cancellation Refunds & Schedule Alignment**
   - Persist checkout `idempotencyKey` per cart fingerprint in `sessionStorage`, remove each shop's items from cart immediately upon its transaction succeeding, and switch `payments` docs to deterministic IDs (`pay_${orderId}`).
   - Fix `comboService.ts` to use `isShopClosed(shopDoc)` (daily 7:00 AM–9:30 PM schedule).
   - Fix customer `cancelOrder` to restore stock/combo counts and trigger idempotent wallet refund (`refundStatus` + `paymentStatus: "refunded"` + deterministic refund tx ID).
   - Align `paymentRejectionReason` truncation (300 chars) and add `codCollectionStatus` tracking on COD deliveries.
5. **Phase 11 & 12 — Firestore Security Rules & Backend Hardening**
   - Harden `firestore.rules` (and update `firebase-blueprint.json` + deploy via `deploy_firebase`):
     - Close shopkeeper blanket wallet read/credit loophole (require verified shop-owned cancelled/rejected order or verified referral).
     - Restrict `paymentClaims` reads to owner/shopkeeper/admin.
     - Prevent customers from modifying `paymentStatus`/`paymentMethod` on already-verified/closed orders.
     - Enforce `paymentSettings` & `codCollectionStatus`/`refundStatus`/`riskScore` schemas.
   - Enforce blocked-user check in `verifyFirebaseBearerToken`, enforce `X-VM-Client` header on mutating APIs, and add server-side payment risk scoring (`riskScore`, `riskFlags`) logging suspicious patterns to `paymentAlerts` & `auditLogs`.
6. **Phase 13 — Minimal Admin & Shopkeeper Visibility Additions (Inside Existing Views)**
   - Inside existing `/admin/payments` (`PaymentHistory.tsx` `scope="admin"`), add compact filter pills (All / Suspicious / Pending Verification / Refunded / COD Pending) and surface payment-settings change audit alerts without altering page theme or layout.
   - Apply safe non-breaking security patches for `npm audit` findings.
7. **Phase 14 & 15 — Verification, Real Tests & Final Report**
   - Run `compile_applet`, `lint_applet`, deploy updated `firestore.rules`, restart dev server, and run end-to-end API & security verification tests covering single-shop, multi-shop, partial wallet+QR, closed-shop block, duplicate UTR block, price-tamper rejection, disabled payment method rejection, and refund/cancellation integrity.
   - Generate `/VILLAGE_MART_PAYMENT_SECURITY_UPGRADE_IMPLEMENTATION_REPORT.md`.

---

## 7. External Provider Configuration Notes

- **Already Configured:** Firebase Auth & Cloud Firestore (`gen-lang-client-0013713619`), Gemini Vision OCR (`GEMINI_API_KEY` on server), FCM push notifications.
- **Recommended Environment Variables (Server `.env`, never exposed to frontend):**
  - `PAYMENT_SIGNING_SECRET` — Strong 32+ byte random secret for HMAC checkout/OCR/payment tokens (falls back to ephemeral secret if unset; set persistently in production so tokens survive restarts).
  - *Optional (only if you want live card/netbanking/UPI gateway auto-capture via Online Payment):* `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (or equivalent Cashfree/Stripe keys). Without live gateway keys, Village Mart will securely keep Shop UPI QR, Smart Wallet, COD, and Pay Later operational without allowing spoofed online payments.

---

**Next Step:** Awaiting your approval to proceed to **Stage 2 (Backup, Fixes & Compatible Upgrades)**.
