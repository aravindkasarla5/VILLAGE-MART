# Village Cart — Shop-Specific Paid Digital Membership Card System Implementation Report

## 1. Executive Summary
The **Shop-Specific Paid Digital Membership Card System** has been integrated additively into the existing **VillageMart ("Village Cart")** multi-shop platform (`React 19 + Vite + TypeScript + Express + Firebase Auth + Cloud Firestore`) without altering existing UI themes, fonts, layouts, headers, footers, product flows, combo offers, Smart Wallet mechanics, or order workflows.

- **Build Verification (`npm run build` / `compile_applet`)**: Passed with 0 errors.
- **TypeScript Verification (`npm run lint` / `tsc --noEmit`)**: Passed with 0 errors.
- **Firestore Security Rules Deployment (`fax.DeployRules`)**: Deployed cleanly.
- **Automated 30-Case Security, Shop Isolation & Workflow Suite**: **30 / 30 Passed**.

---

## 2. Core Business & Security Enforcement Summary
1. **Strictly Paid-Only Memberships (`₹1` – `₹50,000`)**:
   - Enforced across backend APIs (`POST /api/memberships/shopkeeper/settings`), Firestore security rules (`data.price >= 1`, `data.pricePaidSnapshot >= 1`), and Shop Owner UI. Free (`₹0` or negative) memberships are impossible.
   - Each Shop Owner independently prices and configures their own shop's plan. Changing future pricing never retroactively modifies existing cards (`pricePaidSnapshot`, `validityDaysSnapshot`, `termsSnapshot`).
   - Disabling new applications preserves existing active valid cards until expiry.
2. **Fixed 2% Discount Lock & Exact Paise Math**:
   - Hardcoded `FIXED_MEMBERSHIP_DISCOUNT_PERCENT = 2` (`SERVER_FIXED_MEMBERSHIP_DISCOUNT_PERCENT = 2`) and Firestore rule enforcement (`data.discountPercent == 2`).
   - Shop Owners cannot alter the 2% percentage.
   - Calculated deterministically at exact paise precision (`Math.round(eligiblePaise * 2 / 100)`), applied cleanly after combo discounts and before Smart Wallet balance deductions.
   - Immutable per-order audit snapshots written to `membershipDiscountSnapshots/{orderId}` alongside order snapshot metadata.
3. **Strict Shop-Specific Isolation**:
   - Cards belong strictly to one `shopId` (`cardId = ${shopId}_${customerId}`).
   - A membership card issued by Shop A discounts ONLY eligible items belonging to Shop A; items from Shop B or Shop C inside the same multi-shop cart receive `₹0` membership discount.
   - Membership payments use ONLY that target shop's configured `supportedPaymentMethods` and Shop UPI QR / UPI ID (`shopMembershipSettings/{shopId}` / `shops/{shopId}`), with zero cross-shop QR or payee fallback.
4. **Pre-Activation Security & Offline Cash Assignment**:
   - Applications remain blocked from receiving cards, QR verification signatures, or checkout 2% discounts while in `submitted`, `payment_pending`, `payment_submitted`, `verification_pending`, `under_review`, or `rejected` states.
   - **ASSIGN MEMBERSHIP MANUALLY** allows verified Shop Owners to look up registered customers using privacy-preserving hashed `customerLookupKeys` (`allow list: if false` in Firestore rules), confirm physical cash payment (`cashConfirmed === true`), and issue instant digital cards with `CASH-MEM-...` receipts and HMAC-SHA256 QR verification signatures.
5. **Payment Method Integration Honesty Note**:
   - **Shop UPI QR (`shop_qr`)**: Validates real uploaded payment screenshots via `/api/payment/analyze-screenshot` (`purpose: "membership"`) + `/api/memberships/validate-qr-payment` and enforces global UTR & SHA-256 screenshot deduplication via `paymentClaims` (`claimScope: "membership"`).
   - **Online Payment (`online`)**: Generates a server-authenticated reference verification token (`verify-online-payment`) scoped strictly to that shop's authoritative price because VillageMart does not have a live third-party split-payout PG webhook connected (matching the existing `OnlinePaymentModal` architecture). Shop Owner approval remains required before card activation.

---

## 3. Architecture & Modified/Created Files

### New Files Created
- `/src/lib/membershipService.ts`: Domain types, 10 `MEMBERSHIP_COLOR_THEMES`, fixed `2%` paise calculator, `syncCustomerLookupKeys` SHA-256 non-PII lookup index sync, API clients, and HTML5 Canvas high-resolution PNG digital card exporter.
- `/src/server/membershipRoutes.ts`: Authenticated, rate-limited Express APIs (`/api/memberships/palette-availability`, `/shopkeeper/settings`, `/validate-qr-payment`, `/verify-online-payment`, `/shopkeeper/review-decision`, `/shopkeeper/find-customer`, `/shopkeeper/manual-assign`, `/calculate-cart-discounts`, `/verify-qr`).
- `/src/components/membership/DigitalMembershipCard.tsx`: Interactive front/back digital card UI with shop color theme, `2% OFF` & Active/Expired badges, QR verification payload, copy card number, PNG export, savings history modal trigger, and conditional renewal button.
- `/src/components/membership/ShopMembershipPromotionBanner.tsx`: Targeted shop banner showing Shop Name, Logo, Fee, 2% OFF, Validity, strict shop-only disclaimer, `"APPLY NOW"` CTA, or active card / live pending status.
- `/src/components/membership/MembershipApplicationModal.tsx`: Shop-isolated payment & terms application workflow supporting Shop UPI QR + screenshot OCR verification, Online Reference mode, and Offline Cash instructions.
- `/src/components/customer/CustomerMembershipsPage.tsx`: Customer **My Memberships** dashboard with multi-shop cards grid, live status timeline, QR authenticity verifier, 2% order savings ledger, and renewal flow.
- `/src/components/shopkeeper/ShopkeeperMembershipsPanel.tsx`: Shop Owner dashboard with KPI metrics, Applications review queue, Active/Expired/Offline Cash members table + QR verifier, **ASSIGN MEMBERSHIP MANUALLY** cash counter, and Membership Settings (including 10-theme unique shop palette selector).
- `/src/components/admin/AdminMembershipsPanel.tsx`: Platform-wide read-only Admin monitor for shop plans, revenue, cards, applications, and audit logs.

### Minimally Extended Existing Files (Pre-Change Backup Saved at `/backups/pre-membership-system/`)
- `/firebase-blueprint.json` & `/firestore.rules`: Added 7 collections (`shopMembershipSettings`, `membershipApplications`, `membershipPayments`, `membershipCards`, `membershipDiscountSnapshots`, `membershipAuditLogs`, `customerLookupKeys`) and optional backward-compatible snapshot fields on `shops`, `orders`, and `paymentClaims`.
- `/server.ts`: Mounted `registerMembershipRoutes`; updated `computeAuthoritativeShopTotal` to apply verified active 2% shop membership discount after combos; added `purpose: "membership"` handling in `/api/payment/analyze-screenshot`; propagated membership snapshots into `/api/wallet/prepare-checkout`.
- `/src/lib/smartPaymentService.ts`, `/src/lib/referralWalletService.ts`, `/src/lib/comboService.ts`: Propagated optional `purpose`, per-shop membership split fields, and atomic `membershipCards` + `membershipDiscountSnapshots` Firestore transaction updates during checkout.
- `/src/components/customer/CustomerDashboard.tsx`: Added `syncCustomerLookupKeys` on customer load, `/customer/memberships` route, `ShopMembershipPromotionBanner` inside selected shop view, live 2% shop-isolated discount calculation & display in `Cart` and `Checkout`, `membershipSnapshot` persistence on order placement, and savings label on discounted order cards.
- `/src/components/Navbar.tsx`, `/src/components/shopkeeper/ShopkeeperDashboard.tsx`, `/src/components/admin/AdminDashboard.tsx`: Added single `"Memberships"` navigation link and route per role without changing existing headers, footers, or component layouts.

---

## 4. Automated Verification Results (30 / 30 Passed)
1. Fixed discount percentage locked at `2%` (`FIXED_MEMBERSHIP_DISCOUNT_PERCENT === 2`).
2. Active Shop A membership card applies exact `2%` discount on Shop A (`₹500 -> -₹10 -> ₹490`).
3. Odd-rupee paise rounding precision verified (`₹123.45 -> -₹2.47 -> ₹120.98`).
4. Cross-shop isolation verified (`Shop A` card yields `₹0` discount on `Shop B`).
5. Multi-shop basket applies `2%` strictly to `Shop A` while charging full price on `Shop B`.
6. Expired card rejected cleanly for discount and reports `expired`.
7. Suspended card rejected cleanly for discount and reports `suspended`.
8. Deterministic card ID (`shopId_customerId`) blocks duplicate active card creation.
9. Null/absent membership yields zero discount safely.
10. All 10 shop card color themes have distinct primary hex values.
11–19. All 9 `/api/memberships/*` endpoints reject unauthenticated callers with HTTP `401`.
20–22. Existing `/api/wallet/prepare-checkout`, `/api/payment/analyze-screenshot`, and `/api/payment/validate-submission` reject unauthenticated callers with HTTP `401`.
23–26. Firestore rules enforce paid-only pricing (`>= 1`), locked `2%`, blocked listing on `customerLookupKeys`, immutable `membershipDiscountSnapshots`, and `paymentClaims` deduplication scope.
27–28. Backend APIs enforce Shop Owner IDOR checks (`cleanShopId === authUser.uid`), `cashConfirmed === true`, HMAC `timingSafeEqual` QR validation, and authoritative server-side `2%` cart calculation.
29–30. Full pre-membership code backup verified in `/backups/pre-membership-system/` alongside all pre-existing customer/shopkeeper/admin routes.

---

## 5. Rollback Instructions
Full pre-membership copies of every modified source, config, and security rule file are preserved untouched under `/backups/pre-membership-system/`. Restoring those files and removing the additive membership routes cleanly reverts the system if ever needed.
