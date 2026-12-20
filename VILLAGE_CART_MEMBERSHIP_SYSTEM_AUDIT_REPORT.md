# VILLAGE CART (VILLAGEMART) – SHOP-SPECIFIC PAID DIGITAL MEMBERSHIP CARD SYSTEM
## PHASE 1 & PHASE 2 COMPLETE SYSTEM AUDIT REPORT (READ-ONLY — ZERO CHANGES APPLIED)

**Audit Date:** December 16, 2026  
**Project Workspace:** VillageMart Multi-Shop E-Commerce Platform  
**Status:** **AWAITING EXPLICIT USER APPROVAL (PHASE 3 STOP GATE)** — Zero code files, security rules, blueprints, or database records have been modified.

---

## 1. Existing Project Architecture Summary

- **Application Brand & Frontend Stack:**
  - Branded as **VillageMart** in the codebase (`React 19.0.0`, `Vite 6.2.0`, `TypeScript 5.8.2`, `Tailwind CSS v4`, `react-router-dom v7.13`, `lucide-react`, `motion/react`, `qrcode`).
  - Root entry & role-gated routing live in `/src/App.tsx`, wrapping views in `ProtectedRoute` per Firebase Auth user role:
    - `/customer/*` → `src/components/customer/CustomerDashboard.tsx`
    - `/shopkeeper/*` → `src/components/shopkeeper/ShopkeeperDashboard.tsx`
    - `/admin/*` → `src/components/admin/AdminDashboard.tsx`
    - Shared views: `/src/components/NotificationsView.tsx`, `/src/components/PaymentHistory.tsx`, `/src/components/Navbar.tsx`, `/src/components/Footer.tsx`.
- **Backend Server (`/server.ts`):**
  - Express server on **port 3000** serving Vite middleware in dev and static assets in production.
  - Security stack already active:
    - Strict `csrfOriginGuard` on `/api/*` checking `Origin` / `Referer` + `X-Requested-With`.
    - Sliding-window IP/User rate limiters (`createRateLimiter`).
    - Security response headers (`CSP`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, conditional `HSTS`).
    - Firebase ID Token verification (`verifyFirebaseBearerToken`) via Google Identity Toolkit REST API.
    - HMAC-SHA256 verification signing (`PAYMENT_SIGNING_SECRET`, `signVerificationToken`).
    - Dual OCR pipeline (`analyze-screenshot` using Gemini Vision with server Tesseract fallback + dark-mode pixel inversion).
    - FCM HTTP v1 dispatch scaffolding (`src/server/fcmService.ts`) paired with live Firestore `notifications` push bridge (`PushNotificationBridge.tsx`).

---

## 2. Existing Database Architecture (`firebase-blueprint.json` & `firestore.rules`)

- **Database Engine:** Cloud Firestore Enterprise (`projectId`: `gen-lang-client-0013713619`, `databaseId`: `ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45` configured in `firebase-applet-config.json`).
- **19 Existing Collections:**
  1. `users` (profiles, `role`: `customer | shopkeeper | admin`, `isBlocked`, `referralCode`, FCM preferences)
  2. `shops` (shop profile, `ownerUid`, `isVerified`, `isOpen`, `upiId`, `upiQrUrl`)
  3. `products` (shop-scoped via `shopId`, pricing, `inventoryCount`)
  4. `combos` (shop-scoped percentage bundle offers via `shopId`, `discountPercentage`, `items`, `stockLimit`)
  5. `orders` (per-shop orders with `customerId`, `shopId`, `totalAmount`, `paymentMethod`, `paymentStatus`, `comboSnapshots`, `walletAmountUsed`)
  6. `payments` (transaction & verification ledger tied to `orderId`, `shopId`, `customerId`, `utrNumber`, `screenshotHash`)
  7. `paymentClaims` (anti-replay uniqueness registry keyed by `utr_{normalizedUtr}` and `hash_{sha256}`)
  8. `paymentAlerts` (suspicious screenshot/UTR fraud alert logs)
  9. `notifications` (real-time in-app & browser notification feed)
  10. `categories` (global product categories)
  11. `reviews` (customer product/order reviews)
  12. `referralCodes` (public non-PII referral code mapping)
  13. `referralPrograms` (shop-specific referral config keyed by `shopId`)
  14. `referrals` (customer referral attribution & reward lifecycle)
  15. `wallets` (customer Smart Wallet balances keyed by `userId`)
  16. `walletTransactions` (immutable wallet credit/debit ledger)
  17. `auditLogs` (immutable audit trail)
  18. `pushDevices` (registered FCM tokens)
  19. `pushEvents` (push dispatch delivery telemetry)
- **Key Ownership & Isolation Pattern:**
  - Throughout VillageMart, **`shops/{shopId}` uses the Shop Owner's `uid` as `shopId`** (`shopId === ownerUid`, also mirrored on `shops.ownerUid`, `products.shopId`, `combos.shopId`, `orders.shopId`, `payments.shopId`, and `referralPrograms/{shopId}`).
- **Critical Platform Constraint Identified:**
  - `FIREBASE_SERVICE_ACCOUNT_JSON` is not set in the runtime environment, meaning `server.ts` does **not** use Firebase Admin SDK (`firebase-admin`). Instead, `server.ts` performs authenticated Firestore REST calls using the caller's Firebase ID token (`fetchFirestoreDocument`) and issues HMAC-signed payloads/tokens verified by atomic `runTransaction` calls and `firestore.rules`. Any new membership backend logic must respect this exact pattern so all reads/writes succeed cleanly under Firestore Security Rules without weakening zero-trust protection.

---

## 3. Existing Payment Architecture

1. **Per-Shop Direct UPI QR (`src/components/ShopQrPaymentPanel.tsx` + `src/lib/smartPaymentService.ts`):**
   - Strictly isolated by `shopId`: reads `shops/{shopId}.upiId` and `shops/{shopId}.upiQrUrl` directly for that shop only (zero cross-shop fallback).
   - Generates dynamic amount-locked UPI QR (`upi://pay?pa=...&pn=...&am=...`).
   - Validates payment proof via `/api/payment/analyze-screenshot` (OCR + SHA-256 hash) and `/api/payment/validate-submission` (UTR syntax, paise amount verification, duplicate checks against `paymentClaims`), logging to `payments` for Shop Owner review in `PaymentHistory`.
2. **Online Payment Modal (`src/components/OnlinePaymentModal.tsx` -> `/api/payment/verify-online`):**
   - **Important Honest Technical Observation:** Currently operates as an **in-app payment simulator / server-signed reference generator** (`VM-UPI-...`, `VM-CRD-...`, `VM-NBK-...`) calculating authoritative server totals without connecting to live Razorpay/Stripe/Cashfree merchant accounts and **without** automatic direct payouts to individual Shop Owners' bank accounts.
3. **Cash on Delivery (`cod`) & Smart Wallet (`wallets`):**
   - `cod` marks orders `pending` cash collection on delivery (not suitable for unverified online digital membership activation; replaced by Shop Owner in-person **Offline Cash Manual Assignment** for memberships).
   - Smart Wallet deducts credits atomically during `createOrderWithAtomicCheckout` in `src/lib/comboService.ts` using server-signed splits from `/api/wallet/prepare-checkout`.

---

## 4. Existing Customer, Shop Owner & Admin Workflows

- **Customer Workflow (`CustomerDashboard.tsx`):**
  - Browse marketplace & click a specific shop pill/card to filter (`selectedShop` state renders the shop banner in `Browse`).
  - Add standalone products or Combo Offers (`ComboOfferDoc`) into the persistent basket.
  - Multi-shop Checkout automatically groups cart items by `shopId` (`shopCheckoutGroups`), lets customers toggle Smart Wallet balance split, pick payment method (`online`, `qr`, `cod`), and places one `orders/{orderId}` document per shop atomically via `createOrderWithAtomicCheckout`.
  - Track orders in My Orders & receipts in Payment History.
- **Shop Owner Workflow (`ShopkeeperDashboard.tsx`):**
  - Navigation tabs: Dashboard Overview, Products & Stock, Combos (`ShopkeeperCombos.tsx`), Orders, Referrals (`ShopkeeperReferrals.tsx`), Payments (`PaymentHistory.tsx` scoped strictly via `where("shopId", "==", user.uid)`), Notifications, Shop Profile (logo, `upiId`, `upiQrUrl`, Open/Closed toggle).
- **Admin Workflow (`AdminDashboard.tsx`):**
  - Navigation tabs: Overview/Users, Shop Approvals, Categories, Payments & Fraud Alerts, Wallets & Referrals (`AdminReferralWalletPanel.tsx`), Analytics, Notifications.

---

## 5. Existing Cart & Checkout Architecture

- **Storage & Grouping:** Cart items live in `localStorage` under `"cart"` with `shopId`, `shopName`, `price`, `quantity`, plus optional `itemType: "combo"`, `comboId`, `comboItems`.
- **Pricing Precision:** Both frontend (`calculateComboPricing` in `src/lib/comboService.ts`) and backend (`calculatePaiseComboPricing` in `server.ts`) compute money strictly in integer **paise** (`Math.round(amount * 100)`) to avoid floating-point drift.
- **Checkout Flow:**
  1. Revalidates live inventory, shop Open/Closed status, and combo pricing via `/api/wallet/prepare-checkout` (and `/api/combos/revalidate-cart`).
  2. Computes per-shop totals and optional Smart Wallet allocation (`perShopSplit[shopId]`).
  3. Validates payment channel (`/api/payment/verify-online` or `/api/payment/validate-submission`).
  4. Executes `createOrderWithAtomicCheckout` (`runTransaction`) per shop to decrement inventory, increment combo sales, debit wallet + write `walletTransactions`, and persist `orders` + `payments` + `paymentClaims`.

---

## 6. Proposed Shop-Specific Paid Digital Membership Architecture

### Core Business Rules (100% Enforced Backend + Rules + UI)
1. **Paid-Only Membership:** Free memberships (`₹0` or negative) are blocked at UI, Express API (`price >= 1 && price <= 50000`), and `firestore.rules`.
2. **Independent Per-Shop Pricing & Config:** Each Shop Owner sets their own membership price, validity duration (`30`, `90`, `180`, `365` days), terms & conditions, renewals toggle, supported payment methods, payment details, and primary card color.
3. **Fixed 2% Discount:** Hardcoded `MEMBERSHIP_DISCOUNT_PERCENT = 2` on server and client. Shop Owners cannot modify the percentage anywhere.
4. **Historical Snapshot Immunity:** Changing price, validity, or terms—or disabling future membership applications—never alters or deactivates already-purchased valid `membershipCards`.
5. **Independent Multi-Shop Cards:** A customer can hold Shop A, Shop B, and Shop C cards simultaneously, each isolated strictly to its issuing `shopId`.

### Unique Shop Color Assignment & Card System
- **Curated High-Contrast Card Themes (10 distinct palettes):** Emerald Forest, Royal Sapphire, Deep Amethyst, Crimson Velvet, Burnt Amber, Teal Lagoon, Indigo Slate, Copper Rose, Charcoal Gold, Ocean Cyan.
- **Anti-Duplicate Shop Color Guard:** When a Shop Owner picks or initializes their primary card color, the backend (`POST /api/memberships/shopkeeper/settings`) tracks assigned shop colors across `shopMembershipSettings`, assigns a unique unused color by default when initializing, and warns/prevents selecting a color already actively used by another shop (unless all 10 base themes are exhausted, in which case distinct deterministic accent shading differentiates them), persisting the choice on `shopMembershipSettings/{shopId}`.
- **Digital Membership Card Component (`src/components/membership/DigitalMembershipCard.tsx`):**
  - Clean card UI (front & flip/details back) styled dynamically in the issuing shop's primary color.
  - Displays: Shop Name & Logo, Cardholder Name, Unique Membership Number (`VM-MEM-{SHOP_CODE}-{6_CHAR}`), `"ACTIVE"` / `"EXPIRED"` status badge, `"FIXED 2% OFF • ELIGIBLE SHOP PRODUCTS ONLY"`, Valid From & Expiry Date, Shop-only restriction notice, and an **HMAC-SHA256 signed QR Verification Code** (`qrcode`).
  - Customer Card Actions: View Card, Download Card Image (HTML5 Canvas PNG export with zero external calls), Share/Copy Verification Code, Verify via QR Modal, View 2% Discount Usage History, Check Expiry & Days Remaining, and **Renew Membership** (visible only when Shop Owner has `renewalsEnabled === true`).

### Role Dashboards Integration (Zero Existing Redesign)
- **Shop Owner (`/shopkeeper/memberships`):** Dedicated settings & management panel linked in existing sidebar/drawer (`Navbar.tsx` + `ShopkeeperDashboard.tsx`) with tabs: Settings & Payment Config, Applications Review (Pending/Approved/Rejected), Active & Expired Cards, **Assign Membership Manually (Offline Cash)**, and Membership Revenue & Logs.
- **Customer (`/customer/memberships`):** Dedicated `"My Memberships"` portal showing all shop cards, active applications with live status timeline (`Application Submitted` → `Payment Pending` → `Payment Submitted` → `Payment Verification Pending` → `Under Shop Owner Review` → `Approved` / `Active` / `Rejected`), discount usage history, and renewals.
- **Admin (`/admin/memberships`):** Read-only/oversight monitor of all shop membership settings, revenue metrics, suspicious applications, and membership audit trail inside `AdminDashboard.tsx`.

---

## 7. Strict Shop-Specific Payment Isolation Architecture

- **Zero Cross-Shop Fallback:**
  - When purchasing/applying for Shop A's membership, the UI & backend load **only** `shopMembershipSettings/{shopAId}` and `shops/{shopAId}`.
  - Shop A's UPI ID / UPI QR URL is never shared with, defaulted from, or replaced by Shop B or a platform QR. If Shop A enabled UPI QR for memberships without a valid `upiId` or `upiQrUrl`, the system explicitly blocks QR checkout with a shop-specific configuration message.
- **Supported Membership Payment Channels (Per-Shop Configurable):**
  1. **Shop Direct UPI QR (`shop_qr`):** Renders Shop A's specific UPI QR / dynamic `upi://pay` QR locked to Shop A's membership price, verifies screenshot + UTR via existing OCR & `paymentClaims` uniqueness guard (preventing cross-reuse of order screenshots for memberships or duplicate UTRs), and sends the application to Shop A's Owner for review & approval.
  2. **Online Gateway Channel (`online`) *(Transparent Disclosure)*:** Reuses the platform's `/api/payment/verify-online` HMAC-signed payment flow if enabled by the Shop Owner. **Honest Settlement Notice:** Because VillageMart does not currently have live connected merchant sub-accounts (Razorpay Route / Stripe Connect) wired into `OnlinePaymentModal`, this channel generates a server-verified online payment reference rather than executing direct bank-to-shop-owner settlement. Until live split payouts are integrated, **Shop Direct UPI QR** (direct to the shop's configured UPI) and **Offline Cash Assignment** represent the direct shop-owner collection channels; the UI will label online payment verification transparently without claiming direct merchant bank settlement.
  3. **Offline Cash at Shop (`offline_cash`):** Handled in-store by Shop A's Owner via **"ASSIGN MEMBERSHIP MANUALLY"**.
- **Strict Database Isolation:** Every `membershipApplications` and `membershipPayments` record permanently binds `shopId` + `customerId` + `applicationId` and is query-restricted by `firestore.rules` so Shop B can never read, list, approve, or modify Shop A's applications, payments, or members.

---

## 8. Customer Online Membership Application & Verification Workflow

1. Customer opens a specific shop (`selectedShop`) in `CustomerDashboard.tsx`.
2. If `shopMembershipSettings/{shopId}.enabled === true`:
   - **If customer has NO active membership for that shop:** Render a compact, non-intrusive banner below the shop header:
     - Headline: `"Become a Member of This Shop & Enjoy 2% OFF on Every Eligible Order!"`
     - Displays: Shop Logo, Shop Name, Membership Price (`₹X`), `2% OFF` benefit badge, Validity duration (`Y Days`), explicit notice `"This membership is valid ONLY for eligible products purchased from this particular shop. It cannot be used at other shops."`, and `"APPLY NOW"` CTA button.
   - **If customer ALREADY has an active membership for that shop:** Show compact `"Active Shop Member • 2% OFF Auto-Applied"` status strip + `"View Card"` link (blocks duplicate active membership purchase).
   - **If customer has a pending application for that shop:** Show current application stage + `"Track Application"` link (blocks duplicate concurrent applications).
3. Clicking `"APPLY NOW"` opens the Membership Application modal showing Shop A's exact snapshotted price, validity, benefits, and configured Terms & Conditions (requiring explicit Terms acceptance checkbox).
4. Customer chooses from Shop A's enabled payment methods only (`shop_qr` or `online`).
5. **Pre-Activation Security Gate (Strictly Enforced):**
   - Submitting creates `membershipApplications/{appId}` and `membershipPayments/{payId}`.
   - Supported status progression:
     - `Application Submitted` → `Payment Pending` → `Payment Submitted` → `Payment Verification Pending` → `Under Shop Owner Review` → `Approved` → `Active` (or `Rejected`).
   - While in any status prior to `Approved`/`Active`:
     - **No** active `membershipCards` document exists.
     - **No** QR verification token is generated.
     - **0%** membership discount is applied at Cart/Checkout.
6. Shop A's Owner reviews the verified payment details + screenshot/UTR (for UPI QR) or server reference in `/shopkeeper/memberships` and clicks **Approve & Activate** (or **Reject** with reason).
7. On approval, `membershipCards/{shopId}_{customerId}` is created with immutable price/validity/terms snapshots, unique `membershipNumber`, HMAC QR signature, `status: "active"`, `expiresAt`, plus customer notification & immutable `membershipAuditLogs` entry.

---

## 9. Offline Cash Membership Assignment Workflow ("ASSIGN MEMBERSHIP MANUALLY")

1. Inside `/shopkeeper/memberships`, Shop Owner clicks **"ASSIGN MEMBERSHIP MANUALLY"**.
2. **Privacy-Preserving Customer Lookup:** Because `firestore.rules` protects `users` PII from non-admin full-collection queries, a new authenticated, rate-limited Express endpoint (`POST /api/memberships/shopkeeper/find-customer`) verifies the caller is an approved Shopkeeper and searches customer accounts by exact email, phone, or UID, returning **only** minimal confirmation fields (`uid`, `name`, masked email/phone) plus whether they already hold an active card for that shop.
3. Shop Owner selects the customer, confirms exact offline cash collected (`₹price` from shop settings snapshot), optionally adds a note, and clicks **Confirm Cash Received & Activate Card**.
4. Backend validation (`POST /api/memberships/shopkeeper/manual-assign`) verifies:
   - Caller owns `shopId === authUser.uid`
   - Membership price `> 0`
   - Customer does not already have an active unexpired card for `shopId`
   - Cash confirmation boolean `true`
5. System generates a unique offline receipt number (`CASH-MEM-{YYMMDD}-{HEX}`), creates records in `membershipApplications` (`status: "active"`, `source: "offline_cash"`), `membershipPayments` (`method: "offline_cash"`, `verificationStatus: "verified"`), activates `membershipCards/{shopId}_{customerId}` immediately with QR verification token, logs `membershipAuditLogs`, and dispatches an activation notification to the customer.

---

## 10. Fixed 2% Multi-Shop Discount Engine & Cart/Checkout Stacking

- **Discount Formula (Exact Integer Paise Math):**
  - For each shop checkout group `shopId` in Cart/Checkout:
    - Eligible subtotal = sum of items in that shop group whose `shopId === card.shopId` (post combo-bundle pricing if combos are present in that shop, and strictly **excluding** any delivery/service/platform fees).
    - If customer holds a verified active card (`status === "active"`, `expiresAt > now`, `card.shopId === shopId`):
      - `discountPaise = Math.round((eligibleShopPaise * 2) / 100)`
      - `netShopPaise = Math.max(0, eligibleShopPaise - discountPaise)`
    - For any other shop (`Shop B`, `Shop C`) in the same cart where customer has **no** active membership for that specific shop: `discountPaise = 0` (`₹0`).
- **Stacking With Existing Smart Wallet & Combos:**
  1. Combo offers discount line items within the shop first (preserving 100% of existing `calculatePaiseComboPricing`).
  2. Shop Membership **2% discount** applies next to that shop's eligible subtotal.
  3. Smart Wallet allocation (`/api/wallet/prepare-checkout`) runs on the post-membership `remainingPayable` so the customer never overpays or over-debits their wallet.
- **Order-Time Re-Validation & Immutable Snapshot:**
  - `POST /api/wallet/prepare-checkout`, `POST /api/payment/validate-submission`, `POST /api/payment/verify-online`, and a new `POST /api/memberships/calculate-cart-discounts` re-verify membership card validity, ownership, shop match, and `expiresAt` server-side before order placement.
  - Inside `createOrderWithAtomicCheckout`, `orders/{orderId}` saves immutable snapshot fields (`membershipId`, `membershipNumber`, `membershipDiscountPercent: 2`, `membershipDiscountAmount`, `membershipDiscountSnapshot`) and creates `membershipDiscountSnapshots/{orderId}` so historical order totals remain accurate forever even if the membership later expires or shop settings change.

---

## 11. Security Risks & Mitigations

| Risk Area | Identified Threat | Mitigation Strategy |
|---|---|---|
| **Self-Activation / Privilege Escalation** | Malicious client writes `membershipCards` or approves own `membershipApplications` directly in Firestore. | `firestore.rules` strictly blocks customers from creating `membershipCards` or setting `status` to `approved`/`active` on `membershipApplications`. Only verified `shopId == request.auth.uid` (or Admin) can approve/issue cards, validated by server-signed action tokens. |
| **Discount Percentage / Cross-Shop Tampering** | Client sends `discountPercent: 50` or applies Shop A's card ID to Shop B's cart items. | Server enforces `FIXED_DISCOUNT = 2`, checks `card.shopId === shopId`, `card.customerId === authUser.uid`, `card.status === "active"`, `expiresAt > now`, and signs final checkout totals with HMAC. `firestore.rules` enforces `membershipDiscountPercent == 2` when present. |
| **Duplicate UTR / Screenshot Replay** | Reusing a product order UPI screenshot/UTR (or another shop's membership receipt) to buy a membership. | Membership QR payments claim `utr_{utr}` and `hash_{sha256}` in the **same global `paymentClaims`** collection used by checkout, plus strict `shopId` matching. |
| **Cross-Shop IDOR & Payment Leakage** | Shop Owner B views/approves Shop A's applications, payments, or overrides Shop A's QR/UPI settings. | Both `server.ts` (`cleanShopId === authUser.uid`) and `firestore.rules` (`resource.data.shopId == request.auth.uid`) strictly isolate all membership settings, payments, cards, and audits per `shopId`. |
| **Duplicate Active Cards / Race Conditions** | Double-clicking Apply or Manual Assign creates two active cards or two pending applications for the same shop. | Deterministic active card ID `{shopId}_{customerId}` (checked inside Firestore transaction & server API), unique idempotency keys, and single pending-application lock per `(customerId, shopId)`. |
| **QR Forgery** | Tampering with QR text on a digital card to fake active status or another user's card. | QR embeds compact JSON signed with server HMAC-SHA256 (`PAYMENT_SIGNING_SECRET`) and verified online via `POST /api/memberships/verify-qr` + live `membershipCards` lookup. |
| **Customer PII Exposure in Offline Lookup** | Allowing Shop Owners to list the entire `users` collection in Firestore client rules would leak customer PII. | Keep `users` read restrictions tight in `firestore.rules`; implement rate-limited server endpoint `POST /api/memberships/shopkeeper/find-customer` returning masked contact details only to verified Shopkeepers. |

---

## 12. Proposed New & Minimal Existing File Changes

### A. New Modular Files (Zero Impact on Existing Code)
- `/src/lib/membershipService.ts` — Paise-accurate fixed 2% discount math, card theme palette definitions, client API helpers, atomic approval/renewal/application/cash-assignment wrappers.
- `/src/components/membership/DigitalMembershipCard.tsx` — Premium themed digital card (front/back, QR verification display, PNG download, copy/share, expiry/renewal controls).
- `/src/components/membership/ShopMembershipPromotionBanner.tsx` — Small shop-scoped promotion banner & active card status badge for shop browse view.
- `/src/components/membership/MembershipApplicationModal.tsx` — Paid online/shop-QR application modal with terms checkbox, isolated shop payment selection, OCR screenshot upload / online payment flow, and status timeline.
- `/src/components/customer/CustomerMembershipsPage.tsx` — Customer `"My Memberships"` portal (cards, pending/rejected applications, QR verification modal, discount usage history, renewals).
- `/src/components/shopkeeper/ShopkeeperMembershipsPanel.tsx` — Shop Owner Membership Settings, Card Color selector, Payment Isolation config, Applications approval queue, Active/Expired/Pending lists, **"ASSIGN MEMBERSHIP MANUALLY"**, and Revenue analytics.
- `/src/components/admin/AdminMembershipsPanel.tsx` — Admin platform oversight view for shop membership configs, revenue, and audit logs.
- `/src/server/membershipRoutes.ts` (or modular router mounted cleanly in `/server.ts`) — All authoritative backend membership APIs cleanly modularized.

### B. Minimal Unavoidable Modifications to Existing Files *(Requires Your Approval)*
Every single touchpoint below is strictly additive and preserves 100% of existing layouts, themes, and workflows:
1. **`/src/App.tsx`** — Add 3 lazy/standard `<Route>` entries (`/customer/memberships`, `/shopkeeper/memberships`, `/admin/memberships`).
2. **`/src/components/Navbar.tsx`** — Add 1 drawer/menu item per role linking to the new Membership route (no visual redesign of navbar).
3. **`/src/components/customer/CustomerDashboard.tsx`** —
   - Inside `Browse()` immediately beneath the existing `selectedShop` header: mount `<ShopMembershipPromotionBanner />` when viewing a specific shop.
   - Inside `Cart()` & `Checkout()`: compute & display optional Shop-wise **2% Membership Discount** line item per eligible shop group and pass active `membershipCardIds` into checkout preparation & order creation (if customer has no membership, cart/checkout renders identically to today).
4. **`/src/components/shopkeeper/ShopkeeperDashboard.tsx` & `/src/components/admin/AdminDashboard.tsx`** — Register the new `"Memberships"` tab route & sidebar entry without altering any existing tab or layout.
5. **`/src/lib/comboService.ts`** — In `createOrderWithAtomicCheckout`, accept optional `membershipSnapshot` to write the immutable `membershipDiscountSnapshot` on `orders/{orderId}` + `membershipDiscountSnapshots/{orderId}` + update card `totalSavings` / `usageCount` atomically inside the existing order transaction (non-member orders execute the exact same path as before).
6. **`/server.ts`** — Mount `/api/memberships/*` routes and update `computeAuthoritativeShopTotal` / `/api/wallet/prepare-checkout` / `/api/payment/validate-submission` / `/api/payment/verify-online` to recognize optional verified shop membership cards when applying the fixed 2% shop-level discount.
7. **`/firebase-blueprint.json` & `/firestore.rules`** — Add schema definitions and strict zero-trust security rules for the 6 new membership collections + optional membership snapshot fields on `orders`/`shops`.

---

## 13. Proposed Additive Database Changes

Zero existing collections, documents, or field names are deleted or renamed. Six strictly additive collections are proposed:

1. **`shopMembershipSettings/{shopId}`**
   - `shopId`, `shopName`, `shopLogoUrl`, `enabled` (boolean), `price` (number, `>= 1`), `discountPercent` (locked `2`), `validityDays` (30 | 90 | 180 | 365), `termsText`, `renewalsEnabled` (boolean), `supportedPaymentMethods` (`["shop_qr" | "online" | "offline_cash"]`), `cardColorId`, `cardColorHex`, `upiId`, `upiQrUrl`, `cashInstructions`, `updatedAt`.
2. **`membershipApplications/{applicationId}`**
   - `applicationId`, `shopId`, `shopName`, `customerId`, `customerName`, `customerEmail`, `applicationType` (`"new" | "renewal"`), `paymentMethod` (`"shop_qr" | "online" | "offline_cash"`), `priceSnapshot`, `validityDaysSnapshot`, `discountPercentSnapshot: 2`, `termsSnapshot`, `termsAcceptedAt`, `status` (`"submitted" | "payment_pending" | "payment_submitted" | "verification_pending" | "under_review" | "approved" | "active" | "rejected"`), `rejectionReason`, `paymentId`, `cardId`, `createdAt`, `updatedAt`.
3. **`membershipPayments/{paymentId}`**
   - `paymentId`, `applicationId`, `shopId`, `customerId`, `amount`, `paymentMethod`, `verificationStatus` (`"pending" | "submitted" | "verified" | "rejected"`), `utrNumber`, `screenshotHash`, `screenshotPreview`, `gatewayTransactionId`, `receiptReference`, `verificationToken`, `verifiedBy`, `verifiedAt`, `createdAt`.
4. **`membershipCards/{shopId}_{customerId}`**
   - `cardId`, `membershipNumber`, `shopId`, `shopName`, `shopLogoUrl`, `customerId`, `customerName`, `status` (`"active" | "expired" | "suspended"`), `discountPercent: 2`, `pricePaidSnapshot`, `validityDaysSnapshot`, `termsSnapshot`, `cardColorId`, `cardColorHex`, `source` (`"online_application" | "offline_cash" | "renewal"`), `receiptReference`, `qrSignature`, `issuedAt`, `expiresAt`, `renewedCount`, `usageCount`, `totalDiscountSaved`, `createdAt`, `updatedAt`.
5. **`membershipDiscountSnapshots/{orderId}`**
   - `orderId`, `shopId`, `customerId`, `cardId`, `membershipNumber`, `discountPercent: 2`, `eligibleSubtotal`, `discountAmount`, `netShopTotal`, `createdAt`.
6. **`membershipAuditLogs/{logId}`**
   - `logId`, `shopId`, `actorUid`, `actorRole`, `targetCustomerId`, `action`, `summary`, `metadata`, `createdAt`.
- **Optional Additive Fields on Existing Docs:**
  - `orders`: optional `membershipId`, `membershipNumber`, `membershipDiscountPercent`, `membershipDiscountAmount`, `membershipDiscountSnapshot`.
  - `shops`: optional cached flags `membershipEnabled`, `membershipPrice`, `membershipCardColor`.

---

## 14. Phased Implementation Plan (Post-Approval)

- **Phase 4 – Mandatory Full Backup:** Copy all touchpoint source files, `server.ts`, `firestore.rules`, `firebase-blueprint.json`, and `package.json` into `/backups/pre-membership-system/` before modifying anything.
- **Phase 5A – Database Blueprint & Zero-Trust Rules:** Add the 6 new collections + strict rules to `firebase-blueprint.json` and `firestore.rules`, then deploy rules via `DeployRules` RPC.
- **Phase 5B – Backend APIs & 2% Pricing Engine:** Build `/src/server/membershipRoutes.ts`, shop color uniqueness registry, customer masked lookup, OCR/claim integration for membership QR proofs, QR verification endpoint, and cart/checkout 2% paise recalculation in `/server.ts`.
- **Phase 5C – Shop Owner Dashboard:** Build `ShopkeeperMembershipsPanel.tsx` (Settings, Card Color Picker, Isolated Payment Details, Applications Queue, Active/Expired/Pending lists, **"ASSIGN MEMBERSHIP MANUALLY"**, Revenue stats).
- **Phase 5D – Customer Experience & Multi-Shop Cart/Checkout:** Build `ShopMembershipPromotionBanner.tsx`, `MembershipApplicationModal.tsx`, `DigitalMembershipCard.tsx`, `CustomerMembershipsPage.tsx`, and minimal Cart/Checkout 2% per-shop discount integration.
- **Phase 5E – Admin Oversight & Notifications:** Build `AdminMembershipsPanel.tsx` and wire notification events (`sendNotification`) for application submission, approval, rejection, cash assignment, and expiry/renewal.
- **Phase 6 – Full 30-Case Automated & Security Verification Suite:** Test every business rule, fixed 2% math, cross-shop isolation, payment claim replay guard, pre-activation blocking, offline cash assignment, QR token verification, renewal, and non-regression of existing orders/combos/wallet flows.
- **Phase 7 – Final Implementation Report:** Deliver `VILLAGE_CART_MEMBERSHIP_SYSTEM_IMPLEMENTATION_REPORT.md`.

---

## 15. Backup & Rollback Plan

- **Backup Directory:** `/backups/pre-membership-system/` created cleanly before Phase 5 edits, storing complete copies of:
  - `server.ts`, `firestore.rules`, `firebase-blueprint.json`, `package.json`, `src/App.tsx`, `src/components/Navbar.tsx`, `src/components/customer/CustomerDashboard.tsx`, `src/components/shopkeeper/ShopkeeperDashboard.tsx`, `src/components/admin/AdminDashboard.tsx`, `src/lib/comboService.ts`, `src/lib/smartPaymentService.ts`.
- **Zero-Downtime Rollback Procedure:**
  1. Restore the backed-up files from `/backups/pre-membership-system/`.
  2. Delete the newly added modular files (`src/components/membership/`, `src/components/customer/CustomerMembershipsPage.tsx`, `src/components/shopkeeper/ShopkeeperMembershipsPanel.tsx`, `src/components/admin/AdminMembershipsPanel.tsx`, `src/lib/membershipService.ts`, `src/server/membershipRoutes.ts`).
  3. Re-deploy the restored `firestore.rules` via `DeployRules` RPC.
  4. Because all 6 membership collections and order fields are purely additive, existing users, shops, products, combos, wallets, orders, and payments remain 100% untouched.
