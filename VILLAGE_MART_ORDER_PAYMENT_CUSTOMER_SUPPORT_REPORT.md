# Village Mart – Customer Order & Payment Instant Support Implementation Report

## 1. Project Analysis
Village Mart is a React + Vite + Express + Firebase (Firestore & Auth) application with three dashboards sharing a common `PaymentHistory` component and a unified Customer Support Center (`CustomerSupportCenter`, `AdminSupportPanel`, `ShopkeeperSupportPanel`):
- **Customer Order Cards**: Rendered inside `src/components/customer/CustomerDashboard.tsx` (`Orders` view, dark header band).
- **Customer Payment Cards**: Rendered inside `src/components/PaymentHistory.tsx` when `scope="customer"` (the same component renders with `scope="admin"` and `scope="shopkeeper"`).
- **Existing Support Backend**: `src/server/supportRoutes.ts`, mounted via `registerSupportRoutes` in `server.ts`.
- **Existing Support Service & Rules**: `src/lib/supportService.ts`, `firestore.rules`, and `firebase-blueprint.json`.

No unrelated pages, themes, checkout flows, Digital Katha modules, Membership workflows, or database records were modified.

## 2. Exact Files Modified
1. `src/lib/supportService.ts` — Added `isOrderEligibleForSupport`, `isPaymentEligibleForSupport`, `SupportContextType`, `SupportOrderSnapshot`, `SupportPaymentSnapshot`, `fetchSupportContextApi`, extended `prepareSupportTicketApi` and `createSupportTicket` with server-verified snapshots, and added reopen notifications.
2. `src/server/supportRoutes.ts` — Added `isOrderEligibleForSupport`, `isPaymentEligibleForSupport`, `buildOrderSnapshot`, `buildPaymentSnapshot`, `resolveAuthoritativeContext`, new `POST /api/support/context-preview` endpoint, and backend eligibility revalidation inside `POST /api/support/prepare-ticket`.
3. `firestore.rules` — Extended `isValidSupportTicket` with optional validated fields (`supportContextType`, `paymentId`, `paymentRef`, `paymentAmount`, `orderSnapshot`, `paymentSnapshot`) while preserving strict customer / assigned-shop-owner / admin access rules and `allow delete: if false`.
4. `firebase-blueprint.json` — Synchronized `supportTickets` collection description with the new optional snapshot fields.
5. `src/components/customer/CustomerDashboard.tsx` — Added icon-only `<Headphones />` link inside the dark header band of eligible Customer Order Cards.
6. `src/components/PaymentHistory.tsx` — Added icon-only `<Headphones />` link inside the dark header band of eligible Customer Payment Cards strictly when `effectiveScope === "customer"`.
7. `src/components/support/SupportShared.tsx` — Added reusable read-only `SupportLinkedContextCards` component with role-aware masking (`viewerRole: "customer" | "shopkeeper" | "admin"`).
8. `src/components/support/CustomerSupportCenter.tsx` — Wired `?orderId=` and `?paymentId=` deep links into the existing Create Ticket form, auto-fetches authoritative backend context, displays compact read-only Order/Payment summary, locks linked fields, preselects category, blocks ineligible submissions, and displays linked summaries on ticket details.
9. `src/components/support/AdminSupportPanel.tsx` — Displays server-attached Order and Payment summaries (including UTR/reference and Shop ID) inside the ticket detail workspace.
10. `src/components/support/ShopkeeperSupportPanel.tsx` — Displays shop-scoped Order details and safe payment status summary (`viewerRole="shopkeeper"`), keeping private Admin notes and raw UTR/instrument references hidden from shop owners.

## 3. Customer-Side Help Icon Locations & UI Compliance
- **Order Cards (`CustomerDashboard.tsx`)**: Small `<Headphones size={17} />` icon inside `<Link to="/customer/support?orderId=...">` aligned beside Order Total in the dark header band. No button border, no fill, no pill, no visible text label; accessible `aria-label` and `title` tooltip provided.
- **Payment Cards (`PaymentHistory.tsx`)**: Small `<Headphones size={17} />` icon inside `<Link to="/customer/support?paymentId=...">` aligned beside Amount in the dark header band. Rendered **only** when `effectiveScope === "customer"` — never shown in Admin Panel or Shop Owner Panel.

## 4. Actual Status Values & Icon Visibility Logic
### Order Statuses (`orders.status`)
| Status | Help Icon |
| --- | --- |
| `pending` | Visible |
| `accepted` | Visible |
| `confirmed` / `processing` | Visible |
| `shipped` (Out for Delivery) | Visible |
| `cancelled` | Visible |
| `rejected` | Visible |
| `delivered` | **Hidden** |

Logic: `String(status || "").trim().toLowerCase() !== "delivered"`.

### Payment Statuses (`payments.status`, `orders.paymentStatus`, `paymentVerificationStage`)
| Status / Stage | Help Icon |
| --- | --- |
| `pending` | Visible |
| `paid` with `pending_verification` | Visible |
| `failed` / `rejected` | Visible |
| `refunded` | Visible |
| `verified` (status or verification stage) | **Hidden** |

Logic: `normStatus !== "verified" && normStage !== "verified"`. Updates dynamically via the existing live `onSnapshot` listeners in both `CustomerDashboard` and `PaymentHistory`. Opening or reviewing a payment in Admin does **not** hide the icon; only successful backend verification updating status/stage to `"verified"` hides it.

## 5. Automatic Order & Payment Attachment
- Clicking the Help icon opens the existing Create Ticket screen (`/customer/support?orderId=...` or `?paymentId=...`) and calls `POST /api/support/context-preview`.
- **Order snapshot** attaches: Order ID, order date, order status, shop name & shop ID, items (name, quantity, price), total amount, payment method, payment status, delivery address/note. Preselects `order_cancellation` for cancelled orders and `order_issues` otherwise.
- **Payment snapshot** attaches: exact Payment ID (including legacy `ord-<orderId>` fallback cards), linked Order ID, payment date/time, method & channel, amount, live payment status, admin verification stage, safe UTR/transaction reference, and refund status if applicable. Preselects `payment_issues`.
- Eligibility is **revalidated on the backend** inside `POST /api/support/prepare-ticket` at submit time so an order delivered or payment verified mid-form returns HTTP `409` with a clear message and prevents submission under that context.

## 6. Role-Based Access & Shop Owner Restrictions
- **Customer**: Own tickets, own orders, own payments only.
- **Admin**: Full visibility across all tickets (including customer-hidden tickets), private internal notes, full order/payment snapshots, priority/status controls, and shop reassignment.
- **Shop Owner**: Strictly tickets routed to their own shop (`where("shopOwnerUid", "==", user.uid)`), read-only order/product details and non-sensitive payment status, reply and status updates on their own tickets. Cannot access other shops' tickets, Admin-only internal notes (`supportInternalNotes`), raw UTR/instrument references via the support summary card, or payment verification controls.

## 7. Verification & Testing Results
- **Unit & Route Tests** (`npx tsx`): All checks passed (`ALL_ORDER_PAYMENT_SUPPORT_TESTS_PASSED`), covering:
  - Order eligibility for `pending`, `accepted`, `confirmed`, `processing`, `shipped`, `out_for_delivery`, `cancelled`, `rejected` (visible) and `delivered` (hidden).
  - Payment eligibility for `pending`, `pending_verification`, `paid`, `failed`, `rejected`, `refunded` (visible) and `verified` (hidden).
  - `POST /api/support/context-preview` authoritative snapshots, legacy `ord-` payment fallback, `409` blocking for delivered orders and verified payments, and `403` cross-customer IDOR rejection.
  - `POST /api/support/prepare-ticket` server-side revalidation (`409` on delivered order / verified payment) and snapshot persistence.
  - `POST /api/support/validate-reply` RBAC (assigned shop owner allowed as `shopkeeper`, other shop owner blocked `403`, customer & admin allowed).
- **Build & Type Check**: `compile_applet` succeeded; `lint_applet` (`tsc --noEmit`) passed with zero errors.
- **Security & Rules Check**: `firestore.rules` brace/paren/bracket balance verified (`{ braces: 0, parens: 0, brackets: 0, unclosedStr: null }`), deployed via `deploy_firebase`, and security grep across support modules returned no unsafe DOM or modal APIs.
- **Live Server Check**: Dev server restarted and HTTP routes verified. Live logged-in browser testing across Customer, Shop Owner, and Admin accounts still requires signing in with those accounts.

## 8. Preservation Confirmation
All existing Village Mart pages, layouts, card dimensions, checkout/payment verification flows, Digital Katha, Membership, Wallet, Referral, and existing Firestore records remain intact and unchanged.
