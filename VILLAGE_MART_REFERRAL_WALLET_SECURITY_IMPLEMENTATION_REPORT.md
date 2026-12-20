# VillageMart — Referral & Earn, Customer Smart Wallet & Security Hardening Implementation Report

**Generated:** 2026-12-15  
**Application:** VillageMart Multi-Vendor Marketplace  
**Stack:** React 19 + Vite 6 + TypeScript + Tailwind CSS v4 + Express (`server.ts`, port 3000) + Firebase Authentication & Cloud Firestore (`ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`)  
**Pre-Change Backup Location:** `/backups/pre-referral-wallet-security/`

---

## 1. Stack Alignment & 100% Preservation Guarantee

The existing VillageMart codebase runs on TypeScript, React, Express (`server.ts`), and Firebase Authentication / Cloud Firestore rather than PHP/MySQL. Following the strict preservation requirement (**do not rebuild the website or replace the existing architecture**), all three upgrades—Two-Sided Referral & Earn, Customer Smart Wallet, and Security Hardening—were implemented natively inside the existing VillageMart stack with zero breaking changes:

- **Preserved 100%:** Existing customer storefront, product catalog, saved items, cart, existing checkout payment methods (COD, Shop QR + Smart OCR/UTR verification, Online, Pay Later), order tracking, payment history, Shop Owner dashboard, Admin dashboard, theme, colors, fonts, authentication flows, and all existing Firestore collections and records.
- **Additive Only:** New customer pages (`/customer/referrals` and `/customer/wallet`), Shop Owner referral management (`/shopkeeper/referrals`), and Admin wallet/referral console (`/admin/wallets`) were added as dedicated modules without redesigning existing pages.
- **Pre-Change Snapshot:** Saved intact at `/backups/pre-referral-wallet-security/` prior to modifying any file.

---

## 2. Database Schema & Deployed Firestore Security Rules

### Additive Fields on Existing Collections (`firebase-blueprint.json`)
- **`users`**: `referralCode`, `referredBy`, `referredByCode`, `referredShopId`, `referralLocked`
- **`orders`**: `walletAmountUsed`, `externalAmountDue`, `paymentSplit`, `walletTransactionId`, `walletRefunded`, `walletRefundTransactionId`, `referralId`
- **`payments`**: Extended `method` and `channel` enums to support `"wallet"` so wallet debits and external payments are stored as separate immutable payment ledger entries.

### New Collections
1. **`referralCodes/{code}`**: Publicly readable non-PII lookup (`code`, `userId`, `referrerName`, `active`, `createdAt`) enabling safe code validation without exposing user emails, phones, or balances.
2. **`referralPrograms/{shopId}`**: Per-shop referral reward configuration managed by each Shop Owner (`shopId`, `shopName`, `enabled`, `referrerReward`, `newCustomerReward`, `minOrderAmount`, `updatedBy`, `updatedAt`).
3. **`referrals/{referredUserId}`**: Keyed deterministically by `referredUserId` so each customer can be referred **at most once**. Tracks `referrerId`, `referralCode`, `shopId`, `firstOrderId`, `status` (`pending` | `qualified` | `rewarded` | `flagged` | `reversed`), `referrerReward`, `newCustomerReward`, `suspiciousFlag`, and timestamps.
4. **`wallets/{userId}`**: Customer Smart Wallet summary (`userId`, `balance`, `totalCredits`, `totalDebits`, `referralEarnings`, `otherCredits`, `updatedAt`).
5. **`walletTransactions/{txId}`**: Append-only immutable ledger (`userId`, `type`, `category`, `amount`, `balanceBefore`, `balanceAfter`, `orderId`, `shopId`, `referralId`, `status`, `actorId`, `actorRole`, `reason`, `createdAt`). Deterministic transaction IDs enforce strict idempotency:
   - `debit_order_{orderId}` — Atomic order checkout debit
   - `refund_order_{orderId}` — Atomic cancelled/rejected order refund
   - `ref_referrer_{referralId}` — Referrer delivery reward
   - `ref_newuser_{referralId}` — Referred customer delivery reward
6. **`auditLogs/{logId}`**: Append-only immutable audit trail for admin wallet credits/debits, referral reward payouts, suspicious referral flags, and wallet refunds.

### Live Firestore Rules Deployment
- **`firestore.rules`** was updated and deployed live to Firestore (`deploy_firebase` completed successfully).
- Key rules enforced directly at the database layer:
  - Customers can **never** credit their own wallet (customer wallet updates are strictly restricted to balance decreases matching an atomic checkout debit).
  - Negative wallet balances are forbidden (`balance >= 0`).
  - `walletTransactions` and `auditLogs` are **immutable** (`allow update, delete: if false`).
  - Self-referrals are rejected at both the rules layer (`referredUserId != referrerId`) and backend API layer.
  - Shop Owners can only configure `referralPrograms` for shops they own and can only trigger referral payouts on orders belonging to their own shops.
  - Only Platform Admins can adjust customer wallets manually or inspect global `auditLogs`.

---

## 3. Feature Implementation Summary

### A. Two-Sided Referral & Earn System
- **Customer Refer & Earn Page (`/customer/referrals` — `src/components/customer/ReferAndEarnPage.tsx`)**:
  - Automatically provisions a unique referral code (`VM...`) and shareable signup link (`/signup?ref=CODE`) for each customer.
  - One-click Copy Code, Copy Link, and WhatsApp share actions.
  - Live summary cards (Total Referrals, Pending Delivery, Rewarded Referrals, Total Referral Earnings).
  - Active Participating Shops showcase displaying each shop's live Referrer Reward, New Customer Reward, and Minimum Qualifying Order amount.
  - Real-time Referral History table with status badges (`Pending Delivery`, `Rewarded`, `Flagged`, `Reversed`).
- **Signup Referral Attribution (`src/components/auth/Signup.tsx`)**:
  - Captures `?ref=CODE&shop=SHOPID` from URL parameters and persists through `sessionStorage` so users don't lose attribution across navigation or Google Sign-In.
  - Optional live-validated Referral Code field for Customer signups (both Email/Password and Google OAuth).
  - Blocks self-referral and duplicate attribution; credits **₹0 at signup**.
- **Strict Post-Delivery Reward Credit (`src/lib/referralWalletService.ts` + `POST /api/referrals/process-delivery`)**:
  - When a referred customer places their first order, `bindFirstOrderToReferral` locks the order ID and shop reward snapshot onto `referrals/{referredUserId}` while keeping `status: "pending"`.
  - Rewards are credited **ONLY** after the Shop Owner (or Admin) verifies payment and transitions the order to `delivered`, and the backend validates delivered status, payment status, shop ownership, active program, minimum order value, and non-duplicate payout.
  - Atomic Firestore transaction credits both the referrer's wallet (`ref_referrer_{referralId}`) and the new customer's wallet (`ref_newuser_{referralId}`), writes notifications, and logs to `auditLogs`.

### B. Customer Smart Wallet System
- **Customer Smart Wallet Page (`/customer/wallet` — `src/components/customer/SmartWalletPage.tsx`)**:
  - Dedicated upgraded view displaying Available Wallet Balance, Total Credits, Total Debits, Referral Earnings, and Other Credits.
  - Searchable and filterable immutable transaction history ledger (All, Credits, Debits, Referral Rewards, Order Payments, Refunds, Admin Adjustments) with running `balanceBefore` → `balanceAfter` audit transparency.
- **Checkout Wallet Integration (`src/components/customer/CustomerDashboard.tsx` + `POST /api/wallet/prepare-checkout`)**:
  - Displays live available Smart Wallet balance at checkout with an opt-in toggle to apply full or partial wallet balance.
  - Calls authoritative backend route `POST /api/wallet/prepare-checkout` which recomputes item totals directly from live Firestore product prices and computes exact `walletAmountUsed` and `externalAmountDue`.
  - Executes `createOrderWithAtomicWalletDebit` inside a Firestore `runTransaction` so order creation, wallet balance deduction, and the immutable `debit_order_{orderId}` ledger entry either succeed atomically or roll back together.
  - Records separate `payments` entries for the wallet portion (`method: "wallet"`) and any remaining external payment (`cod`, `qr`, `online`, or `later`).
  - Automatic atomic wallet refund (`refundWalletForOrder`) runs when a Shop Owner rejects or cancels an order that used wallet funds.

### C. Shop Owner & Platform Admin Controls
- **Shop Owner Referral Management (`/shopkeeper/referrals` — `src/components/shopkeeper/ShopkeeperReferrals.tsx`)**:
  - Enable/disable store referral program, set Referrer Reward (₹0–₹5,000), New Customer Reward (₹0–₹5,000), and Minimum Qualifying Order amount via `POST /api/shopkeeper/referral-config`.
  - Store-scoped KPIs, referred customer list, payout expense totals, and delivery-triggered auto-credit integration in `ShopkeeperDashboard.tsx`.
- **Admin Wallets, Referrals & Audit Console (`/admin/wallets` — `src/components/admin/AdminReferralWalletPanel.tsx`)**:
  - View all customer Smart Wallets with search and live balances.
  - Inspect any customer's complete immutable wallet ledger in a slide-over viewer.
  - Perform **Manual Add Money (Credit)** or **Debit** adjustments with mandatory audit reason (`POST /api/admin/wallet-adjust`), non-negative balance protection, customer notification, and immutable `auditLogs` entry.
  - Monitor all referrals across all shops, inspect shop referral programs, flag/unflag suspicious referrals, and inspect global `auditLogs`.

---

## 4. Security Audit & Hardening Controls Implemented

| Security Area | Control Implemented | Enforcement Layer |
| :--- | :--- | :--- |
| **HTTP Security Headers** | Added `Content-Security-Policy` (Firebase/Vite/Google Fonts compatible, preview-iframe safe), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, conditional `Strict-Transport-Security`, and disabled `X-Powered-By`. | Express middleware (`server.ts`) |
| **CSRF Protection** | Added `csrfOriginGuard` rejecting cross-origin `POST`/`PUT`/`PATCH`/`DELETE` calls to `/api/*` with `403 CSRF_ORIGIN_REJECTED`, plus HMAC-signed `GET /api/security/csrf-token`. | Express middleware (`server.ts`) |
| **Rate Limiting** | Added per-IP sliding-window `createRateLimiter` with `429 RATE_LIMITED` + `Retry-After` headers across referral validation (20/min), wallet checkout prep (25/min), referral delivery payout (20/min), shopkeeper config (20/min), admin wallet adjustment (30/min), and payment verification routes. | Express middleware (`server.ts`) |
| **Authentication & RBAC** | Every protected backend route verifies the caller's Firebase ID Token (`verifyFirebaseIdToken`) and resolves role/ownership directly against Firestore before allowing checkout preparation, referral payout, shop config changes, or admin wallet adjustments. | Express (`server.ts`) + `firestore.rules` |
| **Wallet & Financial Integrity** | Server-side price recomputation from Firestore products; atomic Firestore `runTransaction` for wallet debits, refunds, and referral payouts; deterministic transaction IDs preventing double-spend and double-credit; non-negative balance invariant; immutable ledgers. | `server.ts` + `referralWalletService.ts` + `firestore.rules` |
| **Referral Fraud Prevention** | Deterministic `referrals/{referredUserId}` prevents duplicate referral claims; self-referral blocked in UI, API, and Firestore rules; ₹0 credited at signup; rewards only released after verified `delivered` order meeting shop minimum. | `server.ts` + `referralWalletService.ts` + `firestore.rules` |
| **XSS & Input Sanitization** | Static scan confirmed zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `window.open` across the codebase; referral codes strictly sanitized to `[A-Z0-9]` (4–24 chars); numeric reward/adjustment bounds validated server-side; no stack traces or reflected HTML in API errors. | Static audit + `server.ts` |

---

## 5. Verification & Test Matrix

| # | Test Case | Status | Evidence / Notes |
| :---: | :--- | :---: | :--- |
| 1 | TypeScript strict type-check (`npm run lint` / `tsc --noEmit`) | **PASS** | Completed with exit code `0`, 0 errors. |
| 2 | Production Vite build (`compile_applet` / `npm run build`) | **PASS** | Build succeeded cleanly. |
| 3 | Firestore security rules deployment (`deploy_firebase`) | **PASS** | `Firestore rules deploy completed` on project database. |
| 4 | Security headers check (`GET /api/payment/health`) | **PASS** | Verified `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, and absence of `X-Powered-By`. |
| 5 | CSRF cross-origin rejection (`POST /api/referrals/validate-code` with forged `Origin`) | **PASS** | Returned `HTTP 403` with `{"code":"CSRF_ORIGIN_REJECTED"}`. |
| 6 | AuthN & forged JWT rejection across all 4 new protected APIs | **PASS** | `/api/wallet/prepare-checkout`, `/api/referrals/process-delivery`, `/api/shopkeeper/referral-config`, and `/api/admin/wallet-adjust` all returned `HTTP 401` for both missing auth and forged Bearer JWTs. |
| 7 | Input sanitization & XSS non-reflection (`POST /api/referrals/validate-code`) | **PASS** | `<script>alert(1)</script>` sanitized without reflection (`HTTP 404` generic message); short invalid code `"A"` rejected with `HTTP 400`. |
| 8 | Signed CSRF token issuance (`GET /api/security/csrf-token`) | **PASS** | Returned `HTTP 200` with signed token payload. |
| 9 | Sliding-window rate limiting (`POST /api/referrals/validate-code`, >20 req/min) | **PASS** | Requests beyond limit returned `HTTP 429 Too Many Requests` with `Retry-After` header and `RATE_LIMITED` JSON body. |
| 10 | Frontend SPA route reachability (`/`, `/customer/referrals`, `/customer/wallet`, `/shopkeeper/referrals`, `/admin/wallets`) | **PASS** | All 5 routes returned `HTTP 200`. |
| 11 | Multi-account interactive browser E2E flow (Signup with `?ref=` → Order with Wallet → Shop Owner marks Delivered → Dual Reward Credit → Admin Manual Credit) | **NOT TESTED** | Requires live multi-user Firebase Auth browser sessions (Customer A, Customer B, Shop Owner, Super Admin). All underlying APIs, atomic transactions, UI components, and deployed Firestore rules are implemented and compile-verified. |
| 12 | Gemini Vision OCR API key (`GEMINI_API_KEY`) for Shop QR payment screenshot extraction | **NEEDS CONFIGURATION** | Prior live test showed `GEMINI_API_KEY` returning `403 PERMISSION_DENIED` (leaked key). Server-side Tesseract OCR fallback remains active; rotate `GEMINI_API_KEY` in environment secrets to restore Gemini Vision primary OCR. |

---

## 6. Operational Recommendations Before Production Rollout

1. **Rotate `GEMINI_API_KEY`** in your deployment secrets so Gemini Vision primary OCR resumes alongside the active Tesseract fallback.
2. **Review `firestore.rules`** in Firebase Console and confirm the Super Admin email allowlist (`aravindkasarla5@gmail.com`) matches your intended production administrators.
3. **Run an interactive 4-role UAT walkthrough** (Customer A referrer, Customer B referred buyer, Shop Owner, Platform Admin) to verify end-to-end live notifications and email/Google signup flows in your target domain.
