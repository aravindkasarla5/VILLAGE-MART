# VillageMart — Shop Open/Closed Management & Product Card Availability Implementation Report

**Date**: 2026-12-15  
**Application Stack Preserved**: React 19 + Vite 6 + TypeScript + Tailwind CSS v4 + Express (`server.ts`, port 3000) + Firebase Authentication & Cloud Firestore (`ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`)  
**Preservation Guarantee**: 100% of the existing VillageMart website design, theme, colors, fonts, product card structure, navigation, dashboards, payments, wallet, referrals, combos, inventory, notifications, and database records were preserved without rebuild or redesign.

---

## 1. Pre-Change Architecture Summary
- **Frontend**: Role-based React SPA (`CustomerDashboard.tsx`, `ShopkeeperDashboard.tsx`, `AdminDashboard.tsx`, `ComboCard.tsx`, `ComboDetailsModal.tsx`, `ComboOffersPage.tsx`).
- **Backend**: Express API server (`server.ts`) enforcing Bearer Firebase ID token verification, role validation, CSRF origin checks, rate limiting, security headers, and authoritative server-side order/cart pricing (`computeAuthoritativeShopTotal`).
- **Database**: Cloud Firestore with `shops/{shopId}` (which already stored `isOpen: boolean` and `ownerUid`), `products`, `combos`, `orders`, `payments`, `wallets`, `referrals`, `notifications`, and `auditLogs`.
- **Existing Behavior**: Individual shops had a simple `isOpen` flag, but closing a shop did not centrally badge every product card/combo card, hid combos from closed shops instead of showing `CLOSED`, lacked optional reopening metadata, did not enforce closed-shop blocking across all backend checkout/payment routes, and lacked independent multi-shop cart/checkout splitting and Admin read-only monitoring.

## 2. Backup Confirmation
- **Backup Location**: `/backups/pre-shop-open-closed/`
- **Verified File Count**: **56 files** copied prior to any code or schema modification (`src/`, `server.ts`, `firebase-blueprint.json`, `firestore.rules`, `package.json`, `index.html`).

## 3. Database / Schema Changes Made
Reused the existing centralized `shops/{shopId}` document (no individual product or combo documents are modified when toggling a shop OPEN/CLOSED):
- **Reused Field**: `isOpen: boolean` (missing `isOpen` defaults to `OPEN` for 100% backward compatibility with existing shops).
- **Backward-Compatible Optional Fields Added to `Shop` (`firebase-blueprint.json` & `firestore.rules`)**:
  - `closedReason?: string` (optional short reason, max 160 chars)
  - `closedMessage?: string` (optional custom customer notice, max 300 chars)
  - `expectedReopenAt?: string` (optional ISO timestamp; never invented when omitted)
  - `statusUpdatedAt?: string` (authoritative ISO timestamp recorded on every status change)
- **Live Security Rules Deployment**: Updated `/firestore.rules` (`isValidShop`) and deployed live to Firestore via `DeployRules` RPC (succeeded). Existing ownership checks (`isShopkeeper() && resource.data.ownerUid == request.auth.uid && request.resource.data.ownerUid == resource.data.ownerUid && request.resource.data.isApproved == resource.data.isApproved`) remain strictly enforced.
- **Audit Trail**: Every OPEN/CLOSED status change writes an immutable `auditLogs` record (`shop_closed` / `shop_reopened`) with actor UID, role, timestamp, reason, and metadata.

## 4. Files Modified and Created
### Created
- `src/lib/shopAvailabilityService.ts` — Shared shop availability utilities (`isShopClosed`, `formatShopTimestamp`, `getShopAvailabilitySummary`, `evaluateProductAvailability`), `updateShopAvailabilityStatus`, and `checkShopAvailabilityApi`.
- `VILLAGE_MART_SHOP_OPEN_CLOSED_IMPLEMENTATION_REPORT.md` — This implementation & verification report.

### Modified
- `firebase-blueprint.json` — Added optional `closedReason`, `closedMessage`, `expectedReopenAt`, and `statusUpdatedAt` fields to `Shop`.
- `firestore.rules` — Added schema validation for the 4 optional `Shop` fields in `isValidShop(data)` and deployed live.
- `server.ts` — Added authoritative closed-shop blocking inside `computeAuthoritativeShopTotal` (covering checkout prep, online payment verification, QR OCR/submission validation, and combo cart revalidation), plus `POST /api/shopkeeper/shop-status` and `POST /api/shops/check-availability`.
- `src/lib/comboService.ts` — Extended `evaluateComboLive` with separate `shopClosed` metadata (without conflating with `paused`/`expired`/`out_of_stock`) and added atomic `tx.get(doc(db, "shops", params.shopId))` inside `createOrderWithAtomicCheckout`.
- `src/components/shopkeeper/ShopkeeperDashboard.tsx` — Added Shop Owner OPEN/CLOSED status control, last-updated indicator, one-click Reopen, and optional-fields Close Shop modal (zero mandatory fields; reminder that existing orders stay active).
- `src/components/customer/CustomerDashboard.tsx` — Integrated live `SHOP CLOSED` badges, `Shop Name – OPEN/CLOSED`, closed-shop banner, disabled Add-to-Cart with server check across Browse, Product Detail Modal, Saved Products, Cart, and independent Multi-Shop Checkout.
- `src/components/customer/ComboCard.tsx` — Added `CLOSED` badge, `Shop Name – OPEN/CLOSED`, `SHOP CLOSED` state label, and disabled `Shop Closed` button while preserving prices/discounts.
- `src/components/customer/ComboDetailsModal.tsx` — Added `SHOP CLOSED` badge, closed-shop banner (with optional message/reason/reopening time), and disabled `Shop Closed` CTA.
- `src/components/customer/ComboOffersPage.tsx` — Preserved visibility of active combos from closed shops with `CLOSED` badges, shop open/closed filter labels, and server availability validation before adding to cart.
- `src/components/admin/AdminDashboard.tsx` — Added read-only **Live Shop Availability Overview** inside `ShopApprovals` showing Shop Name, Shop Owner, Current Status (`OPEN`/`CLOSED`), Last Status Update, and Expected Reopening Time (without adding clutter or Admin override controls).

## 5. Shop Owner Open/Closed Control Architecture
- Authenticated Shop Owners toggle their own shop via the existing Shopkeeper Overview hero bar.
- **Close Shop Modal**: Zero required inputs. Optional fields: Expected Reopening Date/Time (`datetime-local`), Closing Reason, Custom Customer Message. Displays an explicit reassurance that already-placed orders remain completely active.
- **One-Click Reopen**: Immediately restores `isOpen: true`, clears temporary closing text, updates `statusUpdatedAt`, logs an immutable `auditLogs` entry, and notifies the shop owner.
- **Centralized Design**: Only `shops/{uid}` is updated; all customer views react instantaneously via shared `onSnapshot(collection(db, "shops"))` subscriptions.

## 6. Product Card CLOSED Display & Availability State Separation
- Product cards preserve their exact existing layout, image, title, unit, and price.
- `evaluateProductAvailability(product, shop)` strictly separates 4 states:
  1. `shop_closed` → `SHOP CLOSED` badge, `"Shop currently closed"`, disabled `"Shop Closed"` button.
  2. `product_unavailable` → `UNAVAILABLE` badge, `"Product unavailable"`, disabled `"Unavailable"` button.
  3. `out_of_stock` → `OUT OF STOCK` badge, `"Out of stock"`, disabled `"Out of Stock"` button.
  4. `available` → Normal `"Add"` button and quantity stepper.
- Reopening a shop restores in-stock active products immediately while preserving genuinely out-of-stock (`inventoryCount <= 0`) and inactive products.

## 7. Shop Name, Closed Shop View & Saved Products Integration
- Shop cards, selected shop headers, product cards, product detail modals, combo cards, and cart shop headers display `{Shop Name} – OPEN` or `{Shop Name} – CLOSED`.
- Browsing a closed shop renders:
  - Heading: **`THIS SHOP IS CURRENTLY CLOSED`**
  - Message: **`This shop is not accepting new orders right now. Please visit again later.`**
  - Optional configured custom message, reason, and expected reopening time (only shown when explicitly saved by the Shop Owner; never invented).

## 8. Combo Offers Integration
- Active combos belonging to closed shops remain visible on the Home combos strip and `/customer/combos` with a prominent `CLOSED` badge, preserved original/combo prices and savings, and a disabled `Shop Closed` button.
- `evaluateComboLive` keeps `shopClosed` completely separate from `effectiveStatus` (`active`, `paused`, `scheduled`, `expired`, `out_of_stock`).
- Reopening a shop automatically restores active in-stock combos without altering combo discount percentages, while paused, expired, or out-of-stock combos remain unavailable.

## 9. Cart & Independent Multi-Shop Checkout Protection
- **Cart (`Cart()`)**: Closed-shop items are NEVER silently deleted. Closed shop groups display a `SHOP CLOSED` badge and notice banner, disable `+` quantity increase (while keeping `-` and Remove functional), and separate Open Shop totals from Saved (Closed Shop) totals.
  - All shops closed → `"Shop Closed — Checkout Disabled"` button disabled.
  - Mixed OPEN + CLOSED shops → `"Checkout Open Shops Only"` proceeds solely with OPEN shop items.
- **Checkout (`Checkout()`)**:
  - Subscribes live to `shops` and calls `POST /api/shops/check-availability` on mount.
  - Excludes closed-shop items into a clear amber notice banner while letting open shops checkout independently.
  - Blocks checkout completely if no open-shop items remain.
  - Revalidates `POST /api/shops/check-availability` immediately before opening the Online Payment modal or submitting an order.
  - After open-shop order placement succeeds, ONLY the ordered open-shop items are removed from cart storage; closed-shop items remain safely preserved in the basket.

## 10. Server-Side & Atomic Checkout Revalidation Checkpoints
Shop availability is authoritatively enforced on the backend at all 5 checkpoints:
1. **Add product to cart** (`POST /api/shops/check-availability` in `adjustCartItem` & `adjustSavedCartItem`).
2. **Add combo to cart** (`POST /api/shops/check-availability` in `handleAddComboToCart` & `ComboOffersPage`).
3. **Opening Checkout** (`POST /api/shops/check-availability` on `Checkout()` mount).
4. **Immediately before initiating payment** (`POST /api/shops/check-availability` inside `handleCheckoutAction` + `computeAuthoritativeShopTotal` inside `/api/wallet/prepare-checkout`, `/api/payment/verify-online`, `/api/payment/analyze-screenshot`, `/api/payment/validate-submission`).
5. **Atomically inside order creation** (`tx.get(doc(db, "shops", params.shopId))` inside `createOrderWithAtomicCheckout` Firestore transaction — throws `SHOP_CLOSED` if the shop closed milliseconds earlier).

## 11. Existing Orders & Delivery Workflows Preserved
- Closing a shop affects **only new order placement**.
- Existing `orders` documents (`pending`, `accepted`, `preparing`, `out_for_delivery`, `delivered`), order tracking, delivery updates, payment verification, wallet ledger, and referral rewards remain 100% untouched.

## 12. Admin Monitoring Integration
- Added a read-only **Live Shop Availability Overview** section inside Admin `Shop Approvals` (`/admin/shops`) displaying:
  - Open vs. Closed live counts.
  - Shop Name, Shop Owner (name + email/phone), Current Status (`OPEN`/`CLOSED`), Last Status Update timestamp, and Expected Reopening Time (only when configured).
- No Admin open/closed override toggle was added, preserving Shop Owner independence.

## 13. Security Hardening Summary
- **Authentication & Role Checks**: `POST /api/shopkeeper/shop-status` verifies Firebase ID token (`verifyFirebaseIdToken`) and confirms `users/{uid}.role === "shopkeeper"`.
- **IDOR Prevention**: Backend strictly requires `requestedShopId === authUser.uid` AND `shopDoc.ownerUid === authUser.uid`; Firestore rules independently enforce `resource.data.ownerUid == request.auth.uid`.
- **CSRF Protection**: State-changing endpoints reject cross-origin requests (`403 CSRF_ORIGIN_REJECTED`).
- **Rate Limiting**: `30 req/min` on `/api/shopkeeper/shop-status` and `60 req/min` on `/api/shops/check-availability`.
- **XSS Prevention**: Server strips HTML angle brackets and control characters from optional reason/message fields; React renders all strings safely (static scan confirmed `ZERO_UNSAFE_DOM_SINKS`).
- **Audit Logging**: Immutable `auditLogs` entries written on every shop open/close action.

## 14. Automated Verification & Test Matrix (20 Test Cases)

| # | Test Case | Status | Verification Evidence |
|---|---|---|---|
| 1 | Build & TypeScript compilation (`compile_applet` + `tsc --noEmit`) | **PASS** | `npm run build` succeeded; `tsc --noEmit` exited with 0 errors. |
| 2 | Backward compatibility (shops missing `isOpen` default to `OPEN`) | **PASS** | Verified via `npx tsx` unit test (`isShopClosed({ id: "s1" }) === false`). |
| 3 | Shop Owner close without optional fields (never invents reopening time) | **PASS** | Verified via `npx tsx` (`expectedReopenLabel === ""` when not configured). |
| 4 | Shop Owner close with explicit reopening time & custom message | **PASS** | Verified via `npx tsx` (formats ISO timestamp when closed; clears when reopened). |
| 5 | Separate state: `SHOP CLOSED` on in-stock product | **PASS** | Verified via `npx tsx` (`state === "shop_closed"`, `badgeText === "SHOP CLOSED"`, `purchasable === false`). |
| 6 | Separate state: `OUT OF STOCK` preserved after shop reopens | **PASS** | Verified via `npx tsx` (`oosProd` shows `shop_closed` while closed, restores `out_of_stock` on reopen). |
| 7 | Separate state: `PRODUCT UNAVAILABLE` (inactive product) | **PASS** | Verified via `npx tsx` (`state === "product_unavailable"`, `badgeText === "UNAVAILABLE"`). |
| 8 | Combo card in closed shop keeps pricing/discount visible & blocks purchase | **PASS** | Verified via `npx tsx` (`shopClosed === true`, `effectiveStatus === "active"`, `purchasable === false`, `finalPrice === 180`). |
| 9 | Reopening shop automatically restores eligible active combos | **PASS** | Verified via `npx tsx` (`purchasable === true` on reopen, pricing unchanged). |
| 10 | Reopening shop keeps paused & out-of-stock combos unavailable | **PASS** | Verified via `npx tsx` (`paused` stays `paused`, `out_of_stock` stays `out_of_stock`). |
| 11 | Multi-shop cart splitting (Shop A OPEN, Shop B CLOSED) & preservation after checkout | **PASS** | Verified via `npx tsx` (only Shop A ordered; Shop B remains intact in cart). |
| 12 | Unauthenticated `POST /api/shopkeeper/shop-status` rejected | **PASS** | Live `curl` returned HTTP `401`. |
| 13 | Forged JWT `POST /api/shopkeeper/shop-status` rejected | **PASS** | Live `curl` returned HTTP `401`. |
| 14 | Cross-origin CSRF `POST /api/shopkeeper/shop-status` rejected | **PASS** | Live `curl` with `Origin: https://evil.example` returned HTTP `403 CSRF_ORIGIN_REJECTED`. |
| 15 | Unauthenticated & forged JWT `POST /api/shops/check-availability` rejected | **PASS** | Live `curl` returned HTTP `401` for both cases. |
| 16 | Security headers & existing payment/combo/wallet endpoints intact | **PASS** | Live `curl` verified `200` on `/api/payment/health` with `X-Content-Type-Options`, `Referrer-Policy`, `CSP`, and `401` on protected wallet/combo endpoints. |
| 17 | All existing frontend SPA routes load cleanly | **PASS** | Live `curl` returned HTTP `200` for `/`, `/customer/combos`, `/customer/saved`, `/customer/cart`, `/customer/checkout`, `/shopkeeper`, `/shopkeeper/combos`, `/admin`. |
| 18 | Static XSS / unsafe DOM sink audit & backup integrity | **PASS** | `ZERO_UNSAFE_DOM_SINKS` across all availability files; 56 backup files confirmed in `/backups/pre-shop-open-closed/`. |
| 19 | Live multi-account browser session (Shopkeeper toggle → Customer real-time UI → Checkout race) | **NOT TESTED** | Requires interactive authenticated Firebase sessions across two live accounts in a browser. |
| 20 | Live Firestore order placement with Shop A open & Shop B closed in real browser | **NOT TESTED** | Requires live authenticated Customer + Shopkeeper accounts with seeded Firestore shop/product docs. |

## 15. Known Limitations & Operational Notes
- Interactive multi-user browser tests (#19, #20) require signed-in Firebase Customer, Shopkeeper, and Admin accounts and are marked `NOT TESTED` honestly.
- If a customer is completely offline when clicking Add to Cart, the client still blocks closed shops using the live Firestore `shops` snapshot, and any subsequent order submission is strictly revalidated by both Express (`/api/wallet/prepare-checkout`, `/api/payment/*`) and the atomic Firestore `runTransaction` check.

## 16. Rollback Path
All 56 pre-change files are preserved untouched in `/backups/pre-shop-open-closed/`. Restoring those files and redeploying `firestore.rules` reverts the application cleanly without affecting any existing Firestore shop, product, combo, or order documents.
