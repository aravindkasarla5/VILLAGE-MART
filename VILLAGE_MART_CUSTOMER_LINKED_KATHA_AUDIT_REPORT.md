# VILLAGE MART — CUSTOMER-LINKED DIGITAL KATHA + PREMIUM CUSTOMER KATHA PORTAL
## PHASE 1 & PHASE 2 ARCHITECTURE AUDIT & IMPLEMENTATION PLAN

**Status:** READ-ONLY AUDIT COMPLETE — **AWAITING EXPLICIT USER APPROVAL BEFORE ANY CODE, RULE, OR DATABASE CHANGES**  
**Scope:** Existing VillageMart Web Platform (`ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`)  
**Policy Rule:** Zero changes to unrelated features (Online Shopping, Cart, Checkout, Orders, Payments, Smart Wallet, Referrals, Memberships, Combos, Shop Availability, Notifications infrastructure).

---

## 1. ACTUAL PROJECT ARCHITECTURE AUDIT (NO ASSUMPTIONS)

> **Important Stack Clarification:** While the prompt refers generically to *"PHP project"* and *"MySQL database"*, direct inspection of the workspace confirms VillageMart is built on a **TypeScript full-stack Firebase + Express architecture**:

| Layer | Actual Implementation Inspected |
| :--- | :--- |
| **Frontend** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + React Router v7 + Lucide Icons + Motion |
| **Backend API** | Node.js + Express (`server.ts` + modular `src/server/*Routes.ts` mounted with `vite.middlewares`) |
| **Authentication** | Firebase Authentication (`Email/Password` + `Google Sign-In` via `signInWithPopup`) verified via Firebase ID Tokens (`verifyFirebaseBearerToken` in `server.ts`) |
| **Database** | Google Cloud Firestore Enterprise Edition (`databaseId: "ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45"`, project `gen-lang-client-0013713619`) |
| **Authorization** | Dual-enforced: Firestore Security Rules (`/firestore.rules` + `/firebase-blueprint.json`) + Express server token & role validation |
| **Notifications** | In-app `notifications` collection (`sendNotification` in `src/lib/firebase.ts`) + optional Web Push via FCM (`src/lib/pushNotificationService.ts`) |
| **Design System** | Warm stone canvas `#f7f6f2`, white `#ffffff` cards with `zinc-200/80` borders, emerald/amber/orange accents, tabular-nums INR currency (`₹`), IST timezone formatting |

---

## 2. EXISTING AUTHENTICATION, ROLES & CUSTOMER IDENTIFICATION AUDIT

### 2.1 Auth & Role Model (`src/lib/AuthContext.tsx`, `src/components/auth/Login.tsx`, `src/components/auth/Signup.tsx`)
- Roles on `users/{uid}`: `"customer" | "shopkeeper" | "admin"` (`isBlocked` boolean respected in both `ProtectedRoute` in `src/App.tsx` and `isNotBlocked()` in `firestore.rules`).
- Customer login methods:
  - Email + Password (`signInWithEmailAndPassword`)
  - Google Sign-In (`signInWithPopup` with `googleProvider`)
- Customer mobile number capture:
  - `Signup.tsx` collects `phone` (`phone.trim()`, optional during signup; also Google users initially have no `phone` until edited in Profile).
  - `CustomerDashboard.tsx` (`Profile` component, lines 6595–6692) lets customers edit `name` and `phone` in `users/{uid}`.
  - Whenever `CustomerDashboard` mounts or `profile.phone`/`profile.name` updates (`CustomerDashboard.tsx:160-163`), `syncCustomerLookupKeys(user, profile)` (`src/lib/membershipService.ts:406-448`) hashes normalized email & 10-digit mobile into non-listable single-get docs in `customerLookupKeys/{keyId}` (`ph_${sha256("phone:" + digits10).slice(0, 40)}`).

### 2.2 Critical Findings in Current Auth & Phone Verification
1. **No SMS / Phone OTP Verification Exists Yet:**
   - Searching the codebase (`grep` across `src/` and `server.ts`) confirms **zero** `PhoneAuthProvider`, `RecaptchaVerifier`, `linkWithPhoneNumber`, or SMS OTP backend routes currently exist.
   - Customer `phone` in `users/{uid}` is currently self-entered plain text (unverified).
   - **Security Impact on Scenario 3 (Walk-In Registers Later):** Because anyone could type another person's mobile number in Profile without OTP, auto-linking or revealing a walk-in Katha purely by unverified phone string would be a **severe account-takeover / privacy breach**. Scenario 3 **must** enforce OTP verification + Shop Owner/Admin approval before linking.
   - **Operational Prerequisite for Real SMS OTP:** To use Firebase Phone Auth OTP (`linkWithPhoneNumber` / `PhoneAuthProvider` + invisible `RecaptchaVerifier`), **Phone sign-in provider must be enabled in Firebase Console** for project `gen-lang-client-0013713619` (or an external SMS OTP gateway key configured on `server.ts`). The audit plan covers enabling Firebase Phone Auth OTP cleanly + handling graceful errors if the provider is not yet enabled in Console.
2. **Critical Hash Mismatch Bug Found in Existing Katha Customer Lookup:**
   - `membershipService.ts:428` and `membershipRoutes.ts:982` write/read phone lookup keys using:
     ```ts
     `ph_${sha256Hex(`phone:${digits10}`).slice(0, 40)}`
     ```
   - However, `src/server/kathaRoutes.ts:198` currently computes:
     ```ts
     `ph_${sha256Hex(mobileRes.normalized)}`.slice(0, 128) // Missing "phone:" prefix and .slice(0, 40)!
     ```
   - **Result:** Existing `POST /api/katha/shopkeeper/lookup-customer` **silently fails to match** registered VillageMart customers by mobile number! Fixing this hash alignment is essential for Scenario 1.

---

## 3. EXISTING DIGITAL KATHA SYSTEM AUDIT

### 3.1 Existing Firestore Collections & Security Rules (`firestore.rules:1444-1768`, `firebase-blueprint.json:690-1091`)
| Collection | Purpose | Current Customer Access | Gap / Change Needed |
| :--- | :--- | :--- | :--- |
| `kathaCustomers` | Shop-scoped credit customer directory (`kc_{shopId}_{phone10}`) | **NONE** (`isAdmin() \|\| shopId == auth.uid`) | Keep shop-private (customers do not need full directory access; only linked record summary) |
| `kathaOpenLocks` | Deterministic `{shopId}_{kathaCustomerId}` max-1-OPEN-Katha lock | **NONE** | No change needed |
| `kathaRecords` | Main Katha ledger book (balances in INR + integer paise, status, due date) | **NONE** | Add `linkStatus`, `linkedAt`, `linkedBy`, `linkApprovedBy`, `shopLocation`; allow customer `get` & `list` **ONLY IF** `registeredCustomerId == request.auth.uid && linkStatus in ['linked_registered', 'claimed_verified']` |
| `kathaPurchases` | Append-only multi-item credit entries | **NONE** | Allow customer `get`/`list` **ONLY IF** parent `kathaRecords/{recordId}` belongs to `request.auth.uid` and is verified-linked |
| `kathaPayments` | Payment entries (`cash`, `online_qr`, `online_link`, `online_manual`) | Only `submittedByUid == auth.uid` `get` | Restrict NEW creations to `mode == 'cash'`; allow customer `get`/`list` on verified-linked `kathaRecords` (existing historical rows readable safely) |
| `kathaPaymentLinks` | Tokenized online UPI pay links (`/katha-pay/:linkId`) | Single-doc `get` & proof submit | **DECOMMISSION / BLOCK NEW CREATION** per Cash-Only requirement |
| `kathaReceipts` | Immutable receipt & closure certificates | **NONE** | Allow customer `get`/`list` on receipts belonging to their verified-linked `kathaRecords` |
| `kathaWhatsappLogs` | Shopkeeper WhatsApp composer log | **NONE** | Keep Shopkeeper/Admin only |
| `kathaAuditLogs` | Immutable ledger & security audit log | **NONE** | Allow customer `get`/`list` for **safe activity timeline** ONLY on verified-linked `recordId` (or maintain safe customer timeline / filter sensitive internal metadata) |

### 3.2 Existing Files Inspected
- **Frontend Service:** `src/lib/kathaService.ts` (1,550 lines)
- **Backend Routes:** `src/server/kathaRoutes.ts` (1,443 lines)
- **Shopkeeper UI:** `src/components/shopkeeper/ShopkeeperKathaPanel.tsx` (2,675 lines)
- **Admin UI:** `src/components/admin/AdminKathaPanel.tsx` (806 lines)
- **Customer Online Link UI (TO DISABLE):** `src/components/katha/KathaPaymentLinkPage.tsx` + Route `/katha-pay/:linkId` in `src/App.tsx:137`
- **Customer Nav & Dashboard:** `src/components/Navbar.tsx` (`drawerLinks`), `src/components/customer/CustomerDashboard.tsx` (`<Routes>` at lines 190–203)

---

## 4. CRITICAL POLICY DELTA: STRICTLY CASH-ONLY KATHA PAYMENTS

Your new specification states:
> *"Customers must NOT be allowed to pay Katha balances online. All Katha payments must happen physically at the respective shop. No online payment, wallet deduction, or payment link for Katha."*

Currently implemented in Digital Katha (**conflicts with new rule**):
1. `ShopkeeperKathaPanel.tsx` contains **"Record Online / UPI"** modal, **"Payment Link"** modal, QR proof review tab (`pending_proofs`), and WhatsApp template references to UPI/payment link.
2. `App.tsx` exposes `/katha-pay/:linkId` -> `KathaPaymentLinkPage.tsx`.
3. `kathaRoutes.ts` has `/api/katha/shopkeeper/prepare-online-payment`, `/api/katha/shopkeeper/review-online-proof`, `/api/katha/payment-links/create`, `/api/katha/pay-link/unlock`, `/api/katha/pay-link/prepare-proof`.
4. `firestore.rules` permits `mode in ['cash', 'online_qr', 'online_link', 'online_manual']` and `kathaPaymentLinks` writes.

### Safe Decommissioning Strategy (Zero Data Loss)
- **Existing historical records:** Any already-recorded `online_*` rows in `kathaPayments` or historical `onlineVerifiedAmount` totals stay **preserved read-only** in the database so existing ledger math is never corrupted.
- **New Katha transactions:**
  - `firestore.rules` on `kathaPayments` `allow create` will enforce `request.resource.data.mode == 'cash'` and `request.resource.data.verificationStatus == 'verified'` (blocking any new `online_*` creation at database rule level).
  - `kathaPaymentLinks` `allow create` set to `if false` (and route `/katha-pay/:linkId` shows a clear *"Online Katha payments are disabled — please pay physically in cash at the shop"* notice rather than accepting proofs).
  - `ShopkeeperKathaPanel.tsx`: Remove **"Record Online / UPI"** and **"Create Payment Link"** buttons/modals from Katha actions; keep **"Receive Cash Payment"** prominent; update WhatsApp statement builder in `kathaService.ts` to omit `shopUpiId` / `paymentLinkUrl` and state *"Please visit the shop to pay in cash"*.
  - `kathaRoutes.ts`: Return `410 Gone` (`ONLINE_KATHA_DISABLED`) on online/payment-link endpoints.
  - **Admin Panel (`AdminKathaPanel.tsx`):** Retain read-only display for historical online entries if any exist, while highlighting Cash Collections as the active method.
  - **Customer Portal (`CustomerKathaPage` & `CustomerKathaDetailPage`):** Show a clear **"Physical Shop Cash Payment Only"** notice. Zero `Pay Now`, `UPI`, `Card`, `Net Banking`, `Wallet`, or `Payment Link` buttons anywhere.

---

## 5. CUSTOMER-LINKING & WALK-IN CLAIM STRATEGY (SCENARIOS 1, 2, 3)

### 5.1 Mobile Normalization (`normalizeIndianMobile`)
- Strip non-digits; handle `+91`, `91XXXXXXXXXX`, `0XXXXXXXXXX`, spaces, hyphens -> canonical 10-digit Indian mobile matching `/^[6-9]\d{9}$/`.

### 5.2 Scenario 1 — Customer Already Has a VillageMart Account
1. Shop Owner enters Customer Mobile Number in Create Katha form -> calls `POST /api/katha/shopkeeper/lookup-customer` (with fixed `ph_${sha256("phone:" + digits10).slice(0, 40)}` hash).
2. Backend checks `customerLookupKeys` and fetches **only minimal safe confirmation fields** (verified customer UID, full name, masked email/mobile hint — **never** passwords, wallet balance, cart, orders, or unrelated shop data).
3. UI displays clear status banner:
   - **`"EXISTING VILLAGE MART CUSTOMER"`** card showing verified Name + masked hint (`r***@gmail.com · ••••••3210`).
4. Shop Owner clicks **"Confirm & Link This Customer"** (or enters details if creating for an unlinked walk-in explicitly).
5. On creation:
   - Sets `registeredCustomerId = <uid>`
   - Sets `linkStatus = "linked_registered"`
   - Sets `linkedAt`, `linkedBy = shopId`
   - Zero duplicate accounts created; customer's password/profile/wallet remain untouched.

### 5.3 Scenario 2 — Customer Does NOT Have a VillageMart Account (Walk-In)
1. Lookup returns `registeredMatch: null`.
2. UI displays clear status banner:
   - **`"WALK-IN CUSTOMER — NO VILLAGE MART ACCOUNT FOUND"`**
3. Shop Owner proceeds with Name, Mobile Number, optional WhatsApp/alt phone, address, notes.
4. On creation:
   - `registeredCustomerId = ""`
   - `linkStatus = "walkin"`
   - Katha stays **100% private to the shop & Admin**.
   - **Never** generates fake emails, shadow accounts, or default passwords.

### 5.4 Scenario 3 — Walk-In Customer Registers Later (Secure Claim Flow — Zero Auto-Link!)
> **Strict Rule:** A newly registered customer who shares the same phone number as an existing `walkin` Katha MUST **NEVER** automatically see or claim that Katha record on signup/login.

**Proposed Secure 3-Step Claim Workflow (`kathaClaimRequests` collection):**
1. **Discovery Hint (Privacy-Safe, No Ledger Leak):**
   - On `/customer/katha`, customer has a **"Link Existing In-Store Katha"** button (or sees a **non-sensitive count/prompt** only after OTP-verifying their phone: e.g., *"Verify your mobile number via OTP to check if any shop holds a walk-in Katha for you"* — zero shop balances, items, or amounts shown prior to Shop approval!).
2. **Mobile OTP Verification:**
   - Customer completes mobile OTP verification for the 10-digit number using Firebase Phone Auth (`RecaptchaVerifier` + `linkWithPhoneNumber` / `verifyPhoneNumber` — requires Firebase Console Phone Auth enabled) so `users/{uid}` records `verifiedPhone` & `phoneVerifiedAtMs` (server-verified via Firebase Auth `idToken` `phone_number` claim on `POST /api/katha/customer/claim-request`!).
   - Backend checks `kathaRecords` where `normalizedPhone == verifiedPhone10 && linkStatus == "walkin"` and creates `kathaClaimRequests/{claimId}` (`status: "pending_shop_approval"`, `customerUid`, `verifiedPhone`, `shopId`, `recordId`, `kathaNumber`, `customerNameSnapshot`, `otpVerifiedAt`).
   - *Fallback/Note:* If Firebase Phone Auth is not yet enabled in Firebase Console, the backend refuses claim requests with a clear setup notice rather than bypassing OTP!
3. **Shop Owner / Admin Approval + Audit Trail:**
   - Shop Owner sees **"Pending Customer Claim Requests"** inside `ShopkeeperKathaPanel` (with verified customer name, masked email, OTP-verified phone, and matching walk-in Katha #). Admin can also review/approve/reject in `AdminKathaPanel`.
   - Upon approval (`POST /api/katha/claims/review` + Firestore transaction):
     - Sets `kathaRecords/{recordId}`: `registeredCustomerId = claim.customerUid`, `linkStatus = "claimed_verified"`, `linkedAt`, `linkApprovedBy = reviewerUid`, `linkApprovalRole = "shopkeeper" | "admin"`.
     - Updates `kathaCustomers/{kathaCustomerId}`: `registeredCustomerId = claim.customerUid`.
     - Updates `kathaClaimRequests/{claimId}`: `status = "approved"`, `reviewedBy`, `reviewedAt`, `decisionNote`.
     - Appends immutable `kathaAuditLogs` entry (`action: "walkin_katha_claimed"`) recording who approved, when (IST), and preserving 100% of existing purchases, payments, receipts, and returns.
     - Sends notification to customer.

---

## 6. PROPOSED DATABASE EXTENSIONS (`firebase-blueprint.json` & `firestore.rules`)

### 6.1 Additions to Existing Entities
- **`KathaRecord` (`kathaRecords`):**
  - `shopLocation?: string` (shop village/address snapshot so customer portal shows Shop Name + Logo + Location cleanly without extra unrestricted reads)
  - `shopLogoUrl?: string`
  - `linkStatus: "linked_registered" | "walkin" | "claimed_verified"`
  - `linkedAtMs?: number`
  - `linkApprovedBy?: string`
  - `lastPaymentDateIst?: string`
  - `adjustmentsCount?: number`
  - `totalAdjustmentAmount?: number`
  - `totalAdjustmentPaise?: number`
- **`KathaPurchase` (`kathaPurchases`):**
  - Allow optional `productImageUrl` on items in `items[]` (snapshot from `products` when product exists) and `registeredCustomerId?: string` (denormalized safely at write time or kept consistent via parent record).
- **`KathaPayment` (`kathaPayments`):**
  - Add optional `registeredCustomerId?: string` (only populated when linked/claimed) so customer queries `where("registeredCustomerId", "==", uid)` or parent-verified gets work seamlessly with `firestore.rules` list constraints!
- **`KathaReceipt` & `KathaAuditLog`:**
  - Add optional `registeredCustomerId?: string` (for customer-scoped read queries alongside strict `firestore.rules` checks).

### 6.2 New Collections
1. **`kathaAdjustments`** (Separate Returns, Reversals & Balance Corrections — **never** mutates original `kathaPurchases` or `kathaPayments`):
   - `adjustmentId`, `recordId`, `kathaNumber`, `shopId`, `kathaCustomerId`, `registeredCustomerId?`, `adjustmentType` (`"item_return" | "correction_credit" | "correction_debit"`), `reason`, `referencePurchaseId?`, `amount`, `amountPaise`, `previousBalance`, `newBalance`, `dateIst`, `createdBy`, `createdByRole`, `createdAt`.
   - Rules: Append-only (`allow update, delete: if false`), created by owning Shopkeeper/Admin only inside transaction, readable by owning Shopkeeper, Admin, or verified-linked Customer (`registeredCustomerId == request.auth.uid`).
2. **`kathaClaimRequests`** (Walk-in account claim workflow):
   - `claimId`, `shopId`, `shopName`, `recordId`, `kathaNumber`, `kathaCustomerId`, `customerUid`, `customerName`, `customerEmailMasked`, `verifiedPhone`, `otpVerifiedProvider` (`"firebase_phone_auth"`), `status` (`"pending_shop_approval" | "approved" | "rejected"`), `reviewedBy?`, `reviewedByRole?`, `decisionNote?`, `createdAt`, `updatedAt`.
   - Rules: Customer can `get`/`list` own claims (`customerUid == request.auth.uid`); Shopkeeper can `get`/`list`/`update` own shop claims (`shopId == request.auth.uid`); Admin full read/review; `create` validates `customerUid == request.auth.uid` and `status == 'pending_shop_approval'`.

### 6.3 Customer-Side Firestore Rules Safety (`firestore.rules`)
- Customer `get`/`list` on `kathaRecords`:
  ```rules
  (isCustomerOrSignedIn && resource.data.registeredCustomerId == request.auth.uid && resource.data.linkStatus in ['linked_registered', 'claimed_verified'])
  ```
- Customer `get`/`list` on `kathaPurchases`, `kathaPayments`, `kathaReceipts`, `kathaAdjustments`, `kathaAuditLogs`:
  - Enforce **both** `resource.data.registeredCustomerId == request.auth.uid` **and** `get(/databases/$(database)/documents/kathaRecords/$(resource.data.recordId)).data.linkStatus in ['linked_registered', 'claimed_verified']` (ensuring zero IDOR across customers or walk-in records!).
  - Wait: remember in `Shopkeeper` / `Admin` when approving a Scenario 3 claim, the approval transaction updates `registeredCustomerId` on `kathaRecords` AND backfills `registeredCustomerId` onto that record's existing `kathaPurchases`, `kathaPayments`, `kathaReceipts`, `kathaAdjustments`, `kathaAuditLogs` so Firestore `list` queries (`where("recordId", "==", rId).where("registeredCustomerId", "==", uid)`) always satisfy rules cleanly!

---

## 7. CUSTOMER PORTAL UI & NAVIGATION DESIGN (PHASES 3–6)

### 7.1 Routing & Navigation Integration (Zero Disruption)
- **`src/components/customer/CustomerDashboard.tsx`:**
  - Add `<Route path="/katha" element={<CustomerKathaPage />} />`
  - Add `<Route path="/katha/:recordId" element={<CustomerKathaDetailPage />} />`
- **`src/components/Navbar.tsx` (`drawerLinks` for `role === "customer"`):**
  - Add `{ label: "My Digital Katha", to: "/customer/katha", icon: BookOpenCheck }` (right below `Memberships`).
  - Also add a clean shortcut card on `/customer/profile` (or optional badge) without altering Storefront/Browse, Cart, Checkout, or Orders.

### 7.2 Main Customer Page: `/customer/katha` (`CustomerKathaPage.tsx`)
- **Header:** `"MY DIGITAL KATHA"` + subtitle explaining shop-wise physical credit tracking & in-shop cash payment policy.
- **Top Summary Cards (4 KPIs, responsive grid):**
  1. **Active Shops with Katha**
  2. **Total Credit Taken (`₹`)**
  3. **Total Cash Paid (`₹`)**
  4. **Total Remaining Balance (`₹`)**
- **Controls:** Search by shop name / Katha #, status filter pills (`All`, `Open`, `Partially Paid`, `Overdue`, `Fully Paid`, `Closed`), plus optional **"Claim Walk-In Katha (OTP)"** drawer button.
- **Digital Katha Ledger Cards:**
  - Shop Logo, Shop Name, Shop Village/Location
  - Customer Name, Katha ID (`KTH-...`), Masked Mobile (`••••••3210`)
  - Creation Date, First & Latest Purchase Date (IST), Total Purchase Entries count
  - Highlighted Financial Grid: **Total Credit** · **Total Paid** · **Remaining Balance**
  - Due Date + Last Payment Date (IST)
  - Clear Status Badge (`OPEN`, `PARTIALLY PAID`, `OVERDUE`, `FULLY PAID`, `CLOSED`)
  - Physical Cash Reminder strip + **"VIEW FULL KATHA"** button -> `/customer/katha/:recordId`
- **Empty State:** Exact copy:
  - Title: `"NO KATHA RECORDS FOUND"`
  - Subtitle: `"Your shop credit records will appear here when a participating Village Mart shop creates a Katha linked to your account."`

### 7.3 Detail Page: `/customer/katha/:recordId` (`CustomerKathaDetailPage.tsx`)
- **Sticky/Top Physical Cash Payment Notice Banner:** Explains all payments must be made physically in cash at the shop counter (Zero online pay / UPI / wallet / link buttons).
- **5 Organized Sections:**
  1. **Katha Summary Overview:** Shop header + contact/location, Katha #, Status badge, Balance breakdown, Due Date, Notes/Closure Certificate download if settled/closed.
  2. **Complete Chronological Purchase History:** Each visit separated cleanly with Bill Ref #, IST timestamp, line items (product thumbnail if available, name, qty, unit, unit price, line total), notes, visit subtotal, running balance before/after.
  3. **Complete Payment History (Cash Receipts):** Receipt #, IST date & time, method (`Cash at Shop`), Previous Balance -> New Balance, Received By (`Shop Owner`), + **"View / Print / Download Receipt"** button.
  4. **Returns & Adjustments (Separate Section):** Displays `kathaAdjustments` transparently with reason, reference purchase, amount delta, IST date, and actor — never hiding or altering original purchase entries.
  5. **Complete Activity Timeline (IST):** Chronological log (`kathaAuditLogs`) of creation, linking/claim verification, every purchase visit, every cash receipt, adjustments, and closure.

### 7.4 Customer Notifications (`sendNotification`)
- Reuse existing `sendNotification` (`notifications` collection, `firestore.rules:927-939` already permits signed-in Shopkeepers to create notifications for a customer UID).
- Trigger on:
  1. Katha created & linked (`linked_registered`) or Walk-in claim approved (`claimed_verified`)
  2. New credit purchase added
  3. Physical cash payment recorded (`Cash Receipt #...`)
  4. Katha fully settled / closed
- **Privacy-Safe Lock-Screen Wording:** Messages identify shop name + event type (e.g., *"A new credit entry was recorded in your Digital Katha at [Shop Name]. Open My Digital Katha to review."*) without leaking sensitive full customer phone numbers or itemized groceries in push notification banners.

---

## 8. EXACT FILES TO CREATE / MODIFY UPON APPROVAL

### New Files
1. `src/components/customer/CustomerKathaPage.tsx` — Customer `"My Digital Katha"` portal list, KPIs, filter/search, OTP claim modal, empty state.
2. `src/components/customer/CustomerKathaDetailPage.tsx` — Detailed chronological ledger, purchases, cash receipts, returns/adjustments, activity timeline.

### Existing Files to Update (Strictly Scoped to Katha & Customer Katha Route)
1. `firebase-blueprint.json` — Add new fields to `KathaRecord`/`KathaPurchase`/`KathaPayment`/`KathaReceipt`/`KathaAuditLog` + add `KathaAdjustment` & `KathaClaimRequest` schemas.
2. `firestore.rules` —
   - Enforce `mode == 'cash'` on new `kathaPayments` creations; disable `kathaPaymentLinks` creation.
   - Add verified-linked customer read rules (`registeredCustomerId == request.auth.uid && linkStatus in ['linked_registered', 'claimed_verified']`).
   - Add `kathaAdjustments` & `kathaClaimRequests` validation + rules.
3. `src/server/kathaRoutes.ts` —
   - Fix `customerLookupKeys` phone hash (`ph_${sha256("phone:" + digits10).slice(0, 40)}`).
   - Return `410` on online/payment-link endpoints.
   - Add `/api/katha/shopkeeper/prepare-adjustment` (returns/adjustments), `/api/katha/customer/claim-request` (requires verified Firebase Auth `phone_number` claim from OTP), and `/api/katha/claims/review` (Shop Owner / Admin claim approval).
4. `src/lib/kathaService.ts` —
   - Update types & transactions to carry `registeredCustomerId` (when linked), `linkStatus`, `shopLocation`, `shopLogoUrl`, plus `addKathaAdjustmentTransaction`, `approveOrRejectKathaClaimTransaction`, and customer notifications on create/purchase/cash/close/claim.
   - Remove active online/payment-link helpers & update WhatsApp text to cash-only reminder.
5. `src/components/shopkeeper/ShopkeeperKathaPanel.tsx` —
   - Upgrade customer lookup UI (`"EXISTING VILLAGE MART CUSTOMER"` vs `"WALK-IN CUSTOMER — NO VILLAGE MART ACCOUNT FOUND"`).
   - Remove online payment & payment-link modals/buttons (Cash-Only Katha).
   - Add **"Returns / Adjustments"** modal & **"Pending Claim Requests"** review section.
6. `src/components/admin/AdminKathaPanel.tsx` —
   - Add inspection/review visibility for customer link status, `kathaAdjustments`, and `kathaClaimRequests` (read-only historical view for legacy online payments if any).
7. `src/components/katha/KathaPaymentLinkPage.tsx` & `src/App.tsx` —
   - Replace active online proof form with a clear *"Physical Shop Cash Payment Only"* notice (or decommission cleanly) so no online Katha payment can be submitted.
8. `src/components/Navbar.tsx` & `src/components/customer/CustomerDashboard.tsx` —
   - Add `"My Digital Katha"` link & `/customer/katha` + `/customer/katha/:recordId` routes.

---

## 9. RISK ASSESSMENT & TESTING PLAN

| Risk | Mitigation |
| :--- | :--- |
| **Auto-linking leak for walk-in customers** | Never auto-query or link by plain phone alone; require `linkStatus` check in both UI & `firestore.rules` + OTP + Shopkeeper/Admin approval (`kathaClaimRequests`). |
| **OTP Provider Not Enabled in Firebase Console** | Check `phone_number` claim on Firebase ID token server-side; surface clear actionable setup instruction if Firebase Phone Auth isn't enabled in Console yet (never silently bypass OTP). |
| **Cross-customer / Cross-shop IDOR** | All customer Firestore queries filter `registeredCustomerId == user.uid` AND `firestore.rules` verifies parent `kathaRecords` `linkStatus` & `registeredCustomerId`. |
| **Silent mutation of ledger history** | `kathaPurchases`, `kathaPayments`, `kathaAdjustments`, `kathaReceipts`, `kathaAuditLogs` have `allow update, delete: if false`. Returns use separate `kathaAdjustments` docs. |
| **Accidental breakage of online store payments** | Zero edits to `orders`, `payments`, `smartPaymentService.ts`, `Checkout`, `SmartWalletPage`, `CustomerMembershipsPage`, or `ShopMembershipPanel`. |

### Verification Checklist (Post-Implementation)
1. **TypeScript & Build:** `compile_applet` + `lint_applet` (`tsc --noEmit`) + `DeployRules` (`firestore.rules`).
2. **Scenario 1 Test:** Lookup existing customer mobile -> displays `"EXISTING VILLAGE MART CUSTOMER"` -> create Katha -> appears immediately in Customer's `My Digital Katha` + notification received.
3. **Scenario 2 Test:** Lookup unregistered mobile -> displays `"WALK-IN CUSTOMER — NO VILLAGE MART ACCOUNT FOUND"` -> create Katha -> completely invisible to any customer account.
4. **Scenario 3 Test:** Newly registered customer with matching phone cannot view walk-in record until completing OTP + Shop Owner/Admin approving claim -> once approved, full prior purchase/payment/receipt history appears with claim audit log.
5. **Cash-Only & Isolation Test:** Verify zero `Pay Now` / online payment / wallet / link options exist anywhere in Katha (Shopkeeper & Customer), while normal e-commerce online checkout, wallet, and memberships work unchanged.

---

**STOPPED AT PHASE 2 REPORT AS INSTRUCTED. No files, rules, or database records have been modified.**  
Please review this audit report and reply **"Approved"** (or specify any adjustments) to proceed with implementation.
