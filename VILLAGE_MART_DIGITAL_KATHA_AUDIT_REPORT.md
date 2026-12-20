# VILLAGE MART – ADVANCED DIGITAL KATHA / CUSTOMER CREDIT LEDGER MANAGEMENT SYSTEM
## PHASE 1 & PHASE 2 COMPLETE PROJECT INSPECTION & AUDIT REPORT (READ-ONLY)

**Audit Date:** December 17, 2026  
**Project:** VillageMart Multi-Shop E-Commerce Platform (`applet_id: 1bb87313-8e78-4982-bdf3-44e08c224b45`)  
**Firestore Database:** `ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45` (Project: `gen-lang-client-0013713619`)  
**Current Gate Status:** **PHASE 3 STOP GATE — AWAITING EXPLICIT USER APPROVAL.**  
> Zero existing source files, UI layouts, database rules, blueprints, or database records have been modified during this inspection.

---

## 1. Existing Architecture Summary

While the development prompt referenced PHP/MySQL terminology as a general template while instructing *"First inspect the actual project. Never assume its architecture or existing functionality"*, direct inspection of the workspace confirms the live production architecture is:

- **Frontend Stack:** React `19.0.1`, TypeScript `5.8.2`, Vite `6.2.3`, Tailwind CSS v4 (`@tailwindcss/vite`), `react-router-dom` `7.15.0`, `lucide-react`, `motion/react`, `qrcode`.
- **Entry & Role Routing (`/src/App.tsx`, `/src/lib/AuthContext.tsx`):**
  - `AuthProvider` listens to Firebase Auth + `users/{uid}` and resolves `role`: `"customer" | "shopkeeper" | "admin"` (with verified bootstrap admin override for `aravindkasarla5@gmail.com` when `emailVerified === true`).
  - `ProtectedRoute` enforces `allowedRoles` and `profile.isBlocked` suspension gates across:
    - `/customer/*` → `src/components/customer/CustomerDashboard.tsx`
    - `/shopkeeper/*` → `src/components/shopkeeper/ShopkeeperDashboard.tsx`
    - `/admin/*` → `src/components/admin/AdminDashboard.tsx`
- **Backend Server (`/server.ts` + `/src/server/membershipRoutes.ts`):**
  - Express `4.21.2` running via `tsx server.ts` on port `3000` (Vite middleware in dev; `dist/` in prod).
  - Security middleware: `csrfOriginGuard` (`Origin`/`Referer` + `X-Requested-With` on `/api/*`), sliding-window per-route rate limiters (`createRateLimiter`), Helmet-equivalent CSP/security headers, Firebase ID Token verification via Identity Toolkit REST (`verifyFirebaseBearerToken`), HMAC-SHA256 verification signing (`PAYMENT_SIGNING_SECRET`, `signVerificationToken`), and dual OCR (`gemini-4-hydrogen` + `tesseract.js` dark-mode preprocessing).
  - **Key Backend Pattern:** Because `FIREBASE_SERVICE_ACCOUNT_JSON` is not configured on Starter Tier by default, `server.ts` does **not** mutate Firestore directly via `firebase-admin`. Instead, `server.ts` authenticates the caller's Firebase ID Token, reads authoritative Firestore state via authenticated REST API (`fetchFirestoreDocument`), computes integer-paise totals & validation checks server-side, issues HMAC-signed action tokens (`signVerificationToken`), and client services commit atomic Firestore `runTransaction` writes validated by Zero-Trust `firestore.rules`.
- **Visual Design Language (to Reuse Without Altering Existing Pages):**
  - Warm editorial canvas `#f7f6f2`, crisp white cards (`border-stone-200`), dark obsidian canopies `#151412` with amber `#F59E0B` / orange `#EA580C` / emerald `#047857` accents, serif display headings (`'Fraunces', Georgia, serif`), monospace tabular IDs/amounts (`tabular-nums`).

---

## 2. Existing Database Structure (`firebase-blueprint.json` & `firestore.rules`)

No MySQL or SQLite engine exists; data resides in **Google Cloud Firestore Enterprise Edition** across **26 existing collections**:

1. `users` — customer/shopkeeper/admin profiles (`role`, `name`, `email`, `phone`, `isBlocked`, `referralCode`). Restricted: `get` only to owner or admin; `list` strictly **admin-only** (shopkeepers cannot list `/users`).
2. `shops` — shop metadata keyed by Shop Owner UID (`ownerUid == shopId`), `name`, `phone`, `address`, `isApproved`, `isOpen`, `upiId`, `upiQrUrl`, `paymentMethods` flags.
3. `products` — shop-owned catalog (`shopId`, `name`, `price`, `unit`, `category`, `inventoryCount`).
4. `combos`, `orders`, `payments`, `paymentClaims`, `paymentAlerts`, `notifications`, `categories`, `reviews`, `referralCodes`, `referralPrograms`, `referrals`, `wallets`, `walletTransactions`, `auditLogs`, `pushDevices`, `pushEvents`.
5. Membership suite: `shopMembershipSettings`, `membershipApplications`, `membershipPayments`, `membershipCards`, `membershipDiscountSnapshots`, `membershipAuditLogs`, `customerLookupKeys` (SHA-256 hash-keyed `em_<hash>`, `ph_<hash>`, `uid_<hash>` docs for privacy-preserving shopkeeper lookup).

> **Note on Existing `"later"` / `"khata"` References:** Codebase grep confirms `Order.paymentMethod` and `Payment.method/channel` (`src/lib/paymentUtils.ts`, `PaymentHistory.tsx`, `OrderSuccessModal.tsx`, `firestore.rules`) currently have a legacy `"later"` (`"Pay Later (Khata)"`) enum string for online cart checkout orders, **with zero ledger tracking, partial payment tracking, customer book, cash receipts, or credit aging**. The new **Digital Katha Management System** will be built cleanly in dedicated `katha*` collections for in-store credit notebooks without altering existing `"later"` online checkout orders.

---

## 3. Existing Roles and Permissions

| Role | Current Capabilities | Katha Permission Boundary (Approved Design) |
|---|---|---|
| **Shop Owner (`shopkeeper`)** | Owns `shops/{uid}`, manages own `products`, `combos`, `orders`, `payments`, `shopMembershipSettings`, `membershipCards` where `shopId == auth.uid`. | **Full Shop-Scoped Katha Access** strictly where `shopId == request.auth.uid`: create/edit shop's Katha customers & credit records, add multi-item purchases, receive cash payments, submit/verify online payments, generate payment links, send WhatsApp statements, close & view archived records. Never accesses other shops' Katha data. |
| **Admin (`admin`)** | Full read & oversight across shops, users, payments, alerts, memberships, audit logs (`isAdmin()` checks `users/{uid}.role == 'admin'` or verified `aravindkasarla5@gmail.com`). | **Cross-Shop Audit & Oversight**: view/search/filter all Katha records across shops, inspect cash & online collections, outstanding balances, `kathaAuditLogs`, archived records, and suspicious transaction flags. |
| **Customer (`customer`)** | Uses `/customer/*` marketplace, cart, orders, memberships, wallet, referrals. | **NO Katha Dashboard Access**: blocked from `/shopkeeper/katha`, `/admin/katha`, all Katha APIs (`403`), and Firestore `katha*` reads. No customer Katha portal is created. No private ledger URL is publicly exposed. |

---

## 4. Existing Payment Gateway Capabilities & Honest Limitations

Thorough inspection of `server.ts`, `OnlinePaymentModal.tsx`, `ShopQrPaymentPanel.tsx`, and `smartPaymentService.ts` verifies **two** digital collection mechanisms currently exist:

1. **Per-Shop Direct UPI QR + Screenshot + Server OCR + Anti-Replay (`ShopQrPaymentPanel.tsx`, `/api/payment/analyze-screenshot`, `/api/payment/validate-submission`):**
   - Strictly shop-isolated: uses `shops/{shopId}.upiId` and `shops/{shopId}.upiQrUrl` only.
   - Generates amount-locked `upi://pay?pa=...&pn=...&am=...` QR codes.
   - Real server-side Gemini Vision OCR + Tesseract fallback extracts paid amount, status, and UTR number, checking global `paymentClaims` (`utr_*` and `hash_*`) to reject reused UTRs or reused screenshots across orders, memberships, and (once added) Katha payments.
2. **In-App `OnlinePaymentModal` (`/api/payment/verify-online`):**
   - **CRITICAL LIMITATION IDENTIFIED:** VillageMart does **NOT** currently integrate any external live payment gateway (no Razorpay, Cashfree, Stripe, or PayU API keys, no external gateway Checkout SDK, no gateway payment-link creation API, and no asynchronous bank webhook listener). `/api/payment/verify-online` currently acts as a simulated online reference generator (`VM-UPI-*`, `VM-CRD-*`, `VM-NBK-*`) computing authoritative totals and signing an internal HMAC token without charging an external bank account or settling funds directly into a shopkeeper's bank account.

**Implications for Katha Online Payments & Payment Links:**
- **Never fabricate fake external gateway payment links or falsely auto-mark an unverified payment as settled.**
- If an external gateway (Razorpay/Cashfree Payment Links) is not configured, any generated link **cannot** automatically know whether a customer actually transferred money in their UPI app unless either:
  - **(A) Shop Direct UPI QR Proof + UTR + OCR + Shop Owner Verification** is completed, OR
  - **(B) Real external gateway credentials & signed webhook (`RAZORPAY_KEY_ID` / `RAZORPAY_WEBHOOK_SECRET`)** are configured in the environment.

---

## 5. Existing WhatsApp Integration Capabilities & Limitations

- Codebase inspection (`src/components/customer/ReferAndEarnPage.tsx:144-150`) confirms VillageMart currently uses **official WhatsApp Click-to-Chat** (`https://wa.me/?text=...`) — there is **no WhatsApp Business Cloud API** (`WHATSAPP_ACCESS_TOKEN`, Meta Graph API, or delivery status webhook) configured in `.env.example` or `server.ts`.
- Therefore, sending automatic silent server-to-phone WhatsApp messages is **not possible** without paid Meta WhatsApp Business API onboarding; instead, the approved workflow uses official `https://wa.me/91<10digits>?text=<encoded>` deep links preceded by an explicit **Message Preview Modal (`CANCEL` / `OPEN WHATSAPP`)** and logs composer-launch events honestly without falsely claiming `"delivered"`.

---

## 6. Proposed Digital Katha Database Architecture (Firestore Collections)

Mapped cleanly from the conceptual ledger entities into VillageMart's **Cloud Firestore Enterprise Edition** architecture (`firebase-blueprint.json` + `firestore.rules`):

1. **`kathaCustomers/{kathaCustomerId}`** *(Shop-Scoped Customer Directory)*
   - Key format: `kc_{shopId}_{10digitMobile}` (or sanitized unique customer key per shop) to guarantee duplicate prevention per mobile inside a shop.
   - Fields: `kathaCustomerId`, `shopId`, `shopName`, `normalizedPhone` (10 digits), `alternatePhone`, `customerName`, `nickname`, `address`, `registeredCustomerId` (optional link to existing registered user UID), `activeKathaRecordId` (null if none open), `totalRecordsCount`, `createdAt`, `updatedAt`.
   - Allows multiple shops to independently keep records for the same person while keeping every shop's book isolated.
2. **`kathaOpenLocks/{shopId}_{kathaCustomerId}`** *(Atomic 1-OPEN-Record-Per-Shop-Customer Sentinel)*
   - **Hard DB-level duplicate guard:** Stores `{ shopId, kathaCustomerId, kathaRecordId, createdAt }`. Created atomically in the same Firestore `runTransaction` when opening a `kathaRecord`, and deleted inside the closing `runTransaction` when the record closes (`remainingBalance == 0`). `firestore.rules` enforces `existsAfter` / `!exists()` so **two concurrent or repeated attempts can never create two OPEN records for the same `(shopId, kathaCustomerId)`**.
3. **`kathaRecords/{recordId}`** *(Main Digital Katha Ledger)*
   - Fields: `recordId`, `kathaNumber` (unique human-readable ID e.g. `KTH-{SHOP4}-{YYMMDD}-{HEX4}`), `shopId`, `shopName`, `kathaCustomerId`, `customerName`, `nickname`, `normalizedPhone`, `alternatePhone`, `address`, `registeredCustomerId`, `status` (`"open" | "partial" | "overdue" | "settled" | "closed" | "archived"`), `creditLimit` (optional number), `dueDate` (`YYYY-MM-DD` IST), `dueAtMs`, `totalCreditAmount` (rupees), `totalCreditPaise`, `totalPaidAmount`, `totalPaidPaise`, `cashPaidAmount`, `onlineVerifiedAmount`, `remainingBalance`, `remainingBalancePaise`, `itemsCount`, `purchasesCount`, `paymentsCount`, `lastPurchaseAt`, `lastPurchaseDateIst`, `lastPaymentAt`, `closedAt`, `closedBy`, `notes`, `isSuspicious`, `suspiciousReason`, `createdBy`, `createdAt`, `updatedAt`.
4. **`kathaPurchases/{purchaseId}`** *(Credit Purchase Entries + Line Items, mirroring `katha_purchase_items`)*
   - Fields: `purchaseId`, `recordId`, `kathaNumber`, `shopId`, `kathaCustomerId`, `billReference`, `billNote`, `dateIst` (`YYYY-MM-DD` in `Asia/Kolkata`), `items` (bounded array `<= 50` of `{ itemType: "product" | "custom", productId, productName, quantity, unit, unitPrice, lineTotal, lineTotalPaise }`), `subtotalAmount`, `subtotalPaise`, `previousBalance`, `newBalance`, `createdBy`, `createdAt`.
5. **`kathaPayments/{paymentId}`** *(Cash & Online Collections Ledger)*
   - Fields: `paymentId`, `recordId`, `kathaNumber`, `shopId`, `shopName`, `kathaCustomerId`, `customerName`, `normalizedPhone`, `mode` (`"cash" | "online_qr" | "online_link" | "online_manual"`), `amount`, `amountPaise`, `balanceBefore`, `balanceAfter`, `dateIst` (`YYYY-MM-DD` in `Asia/Kolkata`), `verificationStatus` (`"verified" | "pending_verification" | "rejected"`), `receiptNumber` (`CASH-KTH-YYMMDD-XXXX` or `ONL-KTH-YYMMDD-XXXX`), `utrNumber`, `screenshotHash`, `screenshotPreview`, `gatewayTransactionId`, `paymentLinkId`, `cashConfirmed`, `rejectionReason`, `collectedBy`, `verifiedBy`, `verifiedAt`, `notes`, `isSuspicious`, `createdAt`, `updatedAt`.
6. **`kathaPaymentLinks/{linkId}`** *(Shop-Generated Payment Links — Tokenized & Expiry-Guarded)*
   - Fields: `linkId`, `shopId`, `shopName`, `recordId`, `kathaNumber`, `kathaCustomerId`, `expectedAmount`, `maxPayableAmount`, `last4PhoneHint`, `tokenHash` (SHA-256 of secret HMAC token; raw token never stored in plaintext DB), `status` (`"active" | "proof_submitted" | "used" | "expired" | "revoked"`), `expiresAtMs`, `usedPaymentId`, `createdBy`, `createdAt`, `updatedAt`.
7. **`kathaReceipts/{receiptId}`** *(Immutable Receipt & Closure Snapshots)*
   - Fields: `receiptId`, `receiptNumber`, `receiptType` (`"cash_payment" | "online_payment" | "katha_closure"`), `shopId`, `shopName`, `recordId`, `kathaNumber`, `paymentId`, `kathaCustomerId`, `customerName`, `amount`, `balanceBefore`, `balanceAfter`, `issuedAtIst`, `createdBy`, `createdAt`.
8. **`kathaWhatsappLogs/{logId}`** *(WhatsApp Statement Composer Launch Log)*
   - Fields: `logId`, `shopId`, `recordId`, `kathaNumber`, `kathaCustomerId`, `recipientPhoneMasked`, `statementType` (`"summary" | "reminder" | "payment_link" | "closure"`), `balanceSnapshot`, `action` (`"previewed" | "opened_whatsapp"`), `actorUid`, `createdAt`.
9. **`kathaAuditLogs/{logId}`** *(100% Immutable Audit Trail)*
   - Fields: `logId`, `shopId`, `recordId`, `kathaNumber`, `actorUid`, `actorRole`, `action` (`"katha_created" | "customer_updated" | "purchase_added" | "cash_payment_recorded" | "online_proof_submitted" | "online_payment_verified" | "online_payment_rejected" | "payment_link_created" | "payment_link_revoked" | "whatsapp_opened" | "katha_closed" | "suspicious_flagged"`), `summary`, `amountDelta`, `metadata`, `dateIst`, `createdAt`.

---

## 7. Customer Identification Logic

- **Mandatory Identifier:** **10-digit Indian Mobile Number** (normalized by stripping `+91`, spaces, dashes; validated `/^[6-9]\d{9}$/`).
- **Supporting Fields:** Alternate Phone (optional), Customer Name (optional on record creation if unknown, defaults neatly or uses existing record name), Nickname (optional, helpful for local identification e.g. *"Ramesh Dairy"*), Address (optional).
- **Optional Registered Account Matching (Never Overwrites Existing Customer):**
  - When a Shop Owner searches a mobile number / name in Digital Katha:
    1. First checks `kathaCustomers` scoped strictly to `shopId` (`kc_{shopId}_{phone}`). If found, displays existing customer profile + open/closed Katha status (`OPEN` or `NO_OPEN_RECORD`) without overwriting their name/address unless explicitly edited.
    2. Second, via backend-only rate-limited endpoint (`POST /api/katha/shopkeeper/lookup-customer`), hashes the normalized mobile number with SHA-256 (`ph_<sha256>`) and checks the existing privacy-preserving `customerLookupKeys` collection to offer an optional link to a registered VillageMart customer (`registeredCustomerId`, displaying only masked name/hint).
    3. Multiple distinct customers (even with similar names) are strictly differentiated by unique `kathaCustomerId` (`kc_{shopId}_{normalizedPhone}`) plus Shop-visible phone/nickname/address.

---

## 8. Duplicate OPEN Record Prevention Logic

1. **Deterministic Sentinel Document (`kathaOpenLocks/{shopId}_{kathaCustomerId}`):**
   - `OPEN` / `PARTIAL` / `OVERDUE` records maintain an active lock document in `kathaOpenLocks`.
2. **Three-Layer Enforcement:**
   - **UI Layer:** Looking up a customer who already has an active lock automatically blocks `"Create New Katha"` and offers `"Open Existing Katha Ledger (KTH-...) / Add Purchase / Record Payment"`.
   - **Backend Validation Layer (`POST /api/katha/create-record`):** Inspects both `kathaOpenLocks/{shopId}_{kathaCustomerId}` and `kathaRecords` (`where shopId == shopId`, `where kathaCustomerId == ...`, `status in ["open", "partial", "overdue"]`). Returns HTTP `409 DUPLICATE_OPEN_KATHA` if one exists.
   - **Firestore Rules + Transaction Layer:** Creating a new `kathaRecords/{id}` requires atomically creating `kathaOpenLocks/{shopId}_{kathaCustomerId}` in the same transaction (`exists()` is false before write). Firestore aborts any concurrent duplicate creation automatically.
3. **Clean Re-Opening Lifecycle:**
   - Only when `remainingBalancePaise === 0` (`status === "settled"`) and the Shop Owner explicitly clicks **"Close Katha Record"** does the transaction update `kathaRecords/{id}` to `status: "closed"` (preserving it permanently in Closed/Archived history) and delete `kathaOpenLocks/{shopId}_{kathaCustomerId}`. Afterward, the same customer can open a brand-new `katha_number` without losing or overwriting historical records.

---

## 9. Cash Payment Workflow

1. Shop Owner opens an active Katha (`open` / `partial` / `overdue`, `remainingBalance > 0`) and clicks **"Receive Cash Payment"**.
2. Enters `amountPaid` (must be `> 0` and `<= remainingBalance` — overpayment blocked server-side and in Firestore rules) plus optional collector note.
3. **Mandatory Confirmation Gate:** UI shows exact calculation preview (`Current Due`, `Cash Received`, `Remaining Balance After Payment`) and requires explicit check/button confirmation: **"Confirm Cash Payment Received in Hand"**.
4. Backend `POST /api/katha/payments/record-cash` validates ownership (`shopId == auth.uid`), live balance, non-negative math in integer paise, generates unique receipt `CASH-KTH-{YYMMDD}-{HEX}` and HMAC verification token, and returns validated payload.
5. Client atomic `runTransaction` updates `kathaRecords` (`totalPaidAmount`, `cashPaidAmount`, `remainingBalance`, `status` → `"partial"` or `"settled"` if `0`), writes `kathaPayments` (`verificationStatus: "verified"`, `mode: "cash"`, `dateIst`), `kathaReceipts`, and `kathaAuditLogs`.
6. Shop Owner can immediately print/download the HTML cash receipt (`escapeHtml`-hardened) or share an updated WhatsApp statement.

---

## 10. Online Payment & Payment Link Workflow (With Gateway Reality Check)

### What Is Supported Without External Payment Gateways:
1. **Shop-Recorded / Shop-Direct UPI QR Online Payment (Inside Shop Owner Dashboard):**
   - Shop Owner selects **"Record Online Payment / Verify UPI Proof"** for a customer's Katha (for example when customer pays via the Shop's UPI QR in-store or sends a UPI receipt screenshot).
   - Displays **only** that Shop Owner's own verified `shops/{shopId}.upiQrUrl` / `upiId` (locked to `amountPaid`).
   - Requires either:
     - **Payment Screenshot Upload + UTR** → runs `/api/payment/analyze-screenshot` (supports `purpose: "katha"`) checking amount match, payment status, duplicate SHA-256 screenshot hash & duplicate UTR against global `paymentClaims`; OR
     - **Shop Owner Verified Bank/UPI UTR Entry** → normalizes & validates UTR (`8–35` alphanumeric, non-phone) and locks `utr_<UTR>` in `paymentClaims` so the same UTR cannot be claimed twice across any order, membership, or Katha payment.
   - Records `kathaPayments` (`mode: "online_qr"`, `receiptNumber: "ONL-KTH-..."`) only after UTR/proof validation and explicit Shop Owner confirmation (`verified`) — OR stays `pending_verification` if submitted via customer payment link until Shop Owner approves receipt!

2. **Secure Shop-Generated Payment Link Alternative (No Fake Auto-Settlement, No Public Ledger PII Exposure):**
   - Because VillageMart has no external Razorpay/Stripe webhook listener, we propose a **strictly scoped, signed VillageMart Shop UPI Payment Link**:
     - Shop Owner generates an expiry-bounded link (`24h` / `72h`) for exact due amount (or partial requested amount) via `POST /api/katha/payment-links/create`.
     - Link URL: `/katha-pay/{linkId}?sig={hmacToken}` (**no customer name, phone, address, or items in URL**).
     - **Zero Public Exposure Gate:** Visiting `/katha-pay/{linkId}` does **not** render private Katha purchase history or full PII! The page shows only Shop Name + Masked First Initial/Last-2 digits (`R*** ••••89`) and **requires verification of the last 4 digits of the customer's registered phone number** before unlocking Shop `{shopName}`'s Direct UPI QR + Payable Amount form.
     - After scanning Shop's UPI QR and paying in GPay/PhonePe/Paytm, the customer uploads the screenshot & UTR on that page. The server runs real OCR + amount match + `paymentClaims` duplicate guard and creates a **`PENDING_VERIFICATION`** `kathaPayments` entry.
     - **Balance Does NOT Drop Until Verified:** Shop Owner reviews the proof/UTR inside `/shopkeeper/katha` ("Pending Online Verifications") and clicks **"Verify & Settle Payment"** (or **"Reject Proof"** with reason). Only on Shop Owner verification does the ledger balance decrease and a receipt issue.

> *(Note for your approval: Do you approve this two-step `UPI QR + Proof Verification` Payment Link workflow so customers can pay remotely without creating any Customer Katha Dashboard and without ever faking automatic gateway confirmation?)*

---

## 11. WhatsApp Workflow

1. Inside a Katha record detail view, Shop Owner clicks **"Send WhatsApp Statement"**.
2. If mobile number is valid (10 digits), backend/client builds a clean **IST-formatted** statement (`Shop Name`, `Customer Name`, `Katha #`, `Last Purchase Summary`, `Total Credit`, `Total Paid`, `Remaining Due`, `Due Date`, plus optional Payment Link URL / Shop UPI ID).
3. **Mandatory Preview Modal:** Displays the exact editable/read-only message preview + recipient mobile number (`+91 XXXXXXXXXX`) with two explicit choices:
   - `Cancel` (writes zero send log / closes cleanly)
   - `Open WhatsApp` → logs `"opened_whatsapp"` in `kathaWhatsappLogs` & `kathaAuditLogs`, then opens official `https://wa.me/91<10digits>?text=<URL_ENCODED_TEXT>` (`rel="noopener noreferrer"`).
4. **Honest Status Labeling:** UI records this as *"WhatsApp Composer Opened"* (never falsely claiming automatic delivery via Business API).

---

## 12. New Files Needed (Modular Architecture)

1. **`/src/server/kathaRoutes.ts`** — Dedicated Express routes mounted cleanly in `/server.ts`:
   - `POST /api/katha/shopkeeper/lookup-customer` (shop-scoped lookup + masked `customerLookupKeys` phone match)
   - `POST /api/katha/shopkeeper/summary` (server-verified 10 IST summary KPIs & validation)
   - `POST /api/katha/shopkeeper/create-record` (enforces 1 OPEN rule, generates unique `kathaNumber`, signs token)
   - `POST /api/katha/shopkeeper/add-purchase` (server integer-paise line math, validates shop products/custom items, signs update token)
   - `POST /api/katha/shopkeeper/record-cash` (cash confirmation gate, prevents overpayment, receipt generation, signed token)
   - `POST /api/katha/shopkeeper/record-online` / `verify-online-proof` / `reject-online-proof` (UTR & `paymentClaims` uniqueness validation, OCR integration)
   - `POST /api/katha/shopkeeper/close-record` (blocks if `remainingBalancePaise > 0`)
   - `POST /api/katha/payment-links/create` & `POST /api/katha/payment-links/revoke`
   - `POST /api/katha/pay-link/unlock` & `POST /api/katha/pay-link/submit-proof` (token + 4-digit phone verification + OCR screenshot proof submission — no ledger items exposed!)
   - `POST /api/katha/admin/overview` (Admin-only cross-shop audit/metrics helper)
2. **`/src/lib/kathaService.ts`** — Client TypeScript interfaces, integer paise helpers, IST date helpers (`Asia/Kolkata`), atomic Firestore `runTransaction` helpers (mirroring `membershipService.ts`), HTML printable receipt generator (using `escapeHtml`), and CSV statement exporter (formula-injection safe).
3. **`/src/components/shopkeeper/ShopkeeperKathaPanel.tsx`** — Premium Shop Owner Digital Katha dashboard inside VillageMart theme:
   - 10 live Summary KPI Cards (with IST "Today's" filters)
   - Views/Tabs: `Active & Overdue Ledgers`, `Pending Online Proofs`, `Katha Customers`, `Closed & Archived`, `Audit Trail`
   - Multi-Item Credit Purchase Builder (with shop product quick-picker + custom items), Cash Collection Modal, Online UPI QR / UTR Verification Modal, Payment Link Generator Modal, WhatsApp Statement Preview Modal, Printable Receipt Modal, and Safe Closure Confirmation.
4. **`/src/components/admin/AdminKathaPanel.tsx`** — Admin oversight console for cross-shop Katha search, filtering by shop/status/overdue/suspicious, payment & collection inspection, archived history, and immutable `kathaAuditLogs` viewer.
5. **`/src/components/katha/KathaPaymentLinkPage.tsx`** — Minimal, zero-dashboard, 4-digit-phone-verified UPI payment submission page for `/katha-pay/:linkId` (no purchase history or private Katha dashboard exposed).

---

## 13. Existing Files That Need Minimal Modification (+ Exact Reasons)

Every existing customer shopping, cart, checkout, order, wallet, referral, membership, combo, product, and notification workflow remains **100% untouched**:

1. **`/server.ts`** *(Minimal Additive Mount + OCR Purpose Extension)*
   - Import & call `registerKathaRoutes(app, deps)` alongside `registerMembershipRoutes`.
   - Extend `/api/payment/analyze-screenshot` `purpose` check (`"order" | "membership" | "katha"`) so Katha QR screenshots reuse the exact existing Gemini + Tesseract OCR + duplicate `paymentClaims` engine without duplicating OCR code.
   - *(All existing `/api/payment/*`, `/api/wallet/*`, `/api/referrals/*`, `/api/combos/*`, `/api/memberships/*` routes stay identical.)*
2. **`/src/components/shopkeeper/ShopkeeperDashboard.tsx`** *(1 Nav Entry + 1 Route)*
   - Add `{ name: "Digital Katha", shortName: "Katha", path: "/shopkeeper/katha", icon: BookOpenCheck }` to `navItems` and `<Route path="/katha" element={<ShopkeeperKathaPanel />} />`. No existing tab or overview layout modified.
3. **`/src/components/admin/AdminDashboard.tsx`** *(1 Nav Entry + 1 Route)*
   - Add `{ name: "Digital Katha", shortName: "Katha", path: "/admin/katha", icon: BookOpenCheck }` to `navItems` and `<Route path="/katha" element={<AdminKathaPanel />} />`.
4. **`/src/components/Navbar.tsx`** *(2 Role Drawer Links)*
   - Add `"Digital Katha"` link to the `shopkeeper` and `admin` `drawerLinks` arrays (never to `customer` links).
5. **`/src/App.tsx`** *(Optional — Only If Payment Link Route Approved)*
   - Add `<Route path="/katha-pay/:linkId" element={<KathaPaymentLinkPage />} />` if the shop-generated UPI payment link flow is approved. Customers never get any Katha dashboard route.
6. **`/firebase-blueprint.json` & `/firestore.rules`** *(Strictly Additive Collections & Rules)*
   - Append the 9 `katha*` entity definitions/collections and Eight-Pillar Zero-Trust security rules (`isShopkeeper()` scoped to `shopId == request.auth.uid`, `isAdmin()` oversight, total denial for `customer` / unauthenticated users; append `claimScope: "katha"` option on `paymentClaims`). No existing collection rules relaxed or altered.

---

## 14. Security Risks & Mitigations

| Threat / Risk | Attack Vector | Mitigation Enforced |
|---|---|---|
| **Duplicate OPEN Record Race** | Double-click or concurrent request creates 2 OPEN Katha ledgers for same mobile at same shop. | Deterministic sentinel `kathaOpenLocks/{shopId}_{kathaCustomerId}` checked server-side + created inside atomic Firestore `runTransaction`. |
| **Cross-Shop IDOR / Leakage** | Shop B queries/modifies Shop A's Katha customers, purchases, payments, or links. | Express APIs assert `shopId === authUser.uid`; `firestore.rules` enforce `resource.data.shopId == request.auth.uid` on `get`, `list`, `create`, `update`. |
| **Customer Unauthorized Access** | Customer navigates to `/shopkeeper/katha` or queries Firestore `kathaRecords`. | `ProtectedRoute` restricts route roles; all `katha*` Firestore rules explicitly deny non-admin, non-owning-shopkeeper reads/writes (`allow read: if isAdmin() || (isShopkeeper() && shopId == request.auth.uid)`). |
| **Public Payment Link PII Leak** | Attacker enumerates `/katha-pay/:linkId` URLs to read customer names, phones, or credit items. | Unpredictable link ID + HMAC signature (`tokenHash` stored, never plaintext token) + mandatory last-4-digit phone verification before displaying Shop UPI QR & amount; **purchase line items and other records are never sent to this page**. |
| **Balance / Overpayment Tampering** | Client sends negative purchase price, `$0.01` tampered total, or payment `> remainingBalance`. | Server recalculates all line totals & balances in **integer paise**; Firestore rules enforce `amount > 0`, `remainingBalance >= 0`, and non-decreasing immutable history. |
| **UTR / Screenshot Replay** | Same UPI screenshot or UTR reused from an Order, Membership, or another Katha payment. | Global uniqueness claim in `paymentClaims` (`utr_<UTR>` & `hash_<SHA256>`) checked on server and enforced atomically in transaction (`create` fails if already claimed). |
| **Premature Record Closure** | Shopkeeper or script tries to close a Katha ledger with `remainingBalance > 0`. | Both backend `/close-record` and `firestore.rules` block `status == 'closed'` unless `remainingBalancePaise == 0 && remainingBalance == 0`. |
| **CSV Formula Injection / XSS** | Malicious customer name `=CMD(...)` or `<script>` inside printable HTML receipt or CSV export. | Reuse hardened `escapeHtml()` for all HTML receipts/modals and formula prefix neutralization (`'=`...) in CSV exports. |

---

## 15. Backup & Rollback Plan

Before modifying a single file in Phase 5:
1. Create `/backups/pre-digital-katha/` mirroring exact existing conventions (`/backups/pre-membership-system/`, `/backups/pre-smart-payment/`, etc.).
2. Back up: `server.ts`, `firestore.rules`, `firebase-blueprint.json`, `package.json`, `src/App.tsx`, `src/components/Navbar.tsx`, `src/components/shopkeeper/ShopkeeperDashboard.tsx`, `src/components/admin/AdminDashboard.tsx`.
3. **Rollback Steps:** Restore the 8 backed-up files, remove the 5 new `katha*` source files (`kathaRoutes.ts`, `kathaService.ts`, `ShopkeeperKathaPanel.tsx`, `AdminKathaPanel.tsx`, `KathaPaymentLinkPage.tsx`), and re-deploy restored `firestore.rules`. Existing orders, shops, products, wallets, memberships, and users stay 100% intact because all Katha data lives in isolated `katha*` collections.

---

## 16. Phased Implementation Plan (Post-Approval)

- **Phase 4:** Full pre-change backup into `/backups/pre-digital-katha/`.
- **Phase 5A (Database Blueprint & Hardened Rules):** Update `firebase-blueprint.json` + `firestore.rules` with Eight-Pillar rules for all 9 `katha*` collections (and `claimScope: "katha"` on `paymentClaims`), validate rules, and deploy via `DeployRules`.
- **Phase 5B (Backend Credit Ledger & Verification Engine):** Build `src/server/kathaRoutes.ts` (customer lookup, 10 IST summary metrics, 1-OPEN enforcement, integer-paise purchase math, cash confirmation, UTR/OCR proof verification, tokenized pay-links) and mount in `server.ts`.
- **Phase 5C (Shop Owner Digital Katha Dashboard):** Build `src/lib/kathaService.ts` + `src/components/shopkeeper/ShopkeeperKathaPanel.tsx` and wire navigation link/route in `ShopkeeperDashboard.tsx` & `Navbar.tsx`.
- **Phase 5D (Payment Link Page & Admin Oversight):** Build `src/components/katha/KathaPaymentLinkPage.tsx` (if approved) + `src/components/admin/AdminKathaPanel.tsx` and wire in `AdminDashboard.tsx`, `App.tsx`, and `Navbar.tsx`.
- **Phase 6 (Automated Security, Boundary & Functional Test Suite):** Run `tsc --noEmit`, `vite build`, and live verification tests covering: 1-OPEN duplicate block, cross-shop IDOR rejection, customer 403 isolation, paise arithmetic accuracy, cash overpayment block, UTR/screenshot replay rejection, premature close rejection, IST Today metrics accuracy, WhatsApp preview modal, and non-regression of existing orders/memberships/wallets.
- **Phase 7:** Deliver `VILLAGE_MART_DIGITAL_KATHA_IMPLEMENTATION_REPORT.md`.

---

## 17. Technical Limitations & Disclosed Constraints

1. **Stack Reality (React + Express + Firestore vs. PHP/MySQL):** No PHP or MySQL runtime is present; implementing cleanly on the project's live TypeScript/Express/Firestore architecture guarantees 100% seamless compatibility without splitting databases or breaking hosting.
2. **No Server-Side `firebase-admin` Credentials in Default Env:** Because `FIREBASE_SERVICE_ACCOUNT_JSON` is optional/unset, backend routes verify Firebase ID tokens and sign HMAC-SHA256 verification payloads while atomic writes run via authenticated client Firestore transactions validated by Zero-Trust `firestore.rules`. Additionally, `/katha-pay/:linkId` proof submissions when the payer is not signed in require careful rule/server handling (explained cleanly in Phase 5 implementation: either requiring payer Google Sign-In or Shop-scoped signed proof relay / temporary guest token — or even cleaner, if payer signs in or uses server-signed proof relay). *Note: Because `server.ts` lacks Admin SDK credentials when `FIREBASE_SERVICE_ACCOUNT_JSON` is unset, a completely unauthenticated guest cannot directly write to Firestore `kathaPayments` under zero-trust rules! Therefore, if a payment link payer is not signed in, either (a) the payment link requires customer VillageMart Sign-In before uploading UPI proof (preserving zero-trust Firestore rules & `paymentClaims`), OR (b) `FIREBASE_SERVICE_ACCOUNT_JSON` is configured on the server.* **We explicitly recommend requiring customer sign-in on `/katha-pay/:linkId` (or using Shop-Direct UPI QR + Shopkeeper UTR verification in-app) unless Service Account credentials are set.**
3. **No Live External Payment Gateway Webhooks:** Without Razorpay/Stripe/Cashfree merchant credentials, payment links use Shop-Direct UPI QR + OCR/UTR proof + Shop Owner manual verification (`Pending Verification` → `Verified`) rather than automatic bank settlement webhooks.
4. **No WhatsApp Business Cloud API:** WhatsApp statement sharing uses official `wa.me` click-to-chat with an in-app preview modal rather than silent background delivery webhooks.
5. **In-Memory Rate-Limit / Idempotency Caches:** Existing `server.ts` rate limiters reset on server restart (atomic `kathaOpenLocks`, `kathaRecords`, and `paymentClaims` in Firestore still guarantee strict DB durability across restarts).
