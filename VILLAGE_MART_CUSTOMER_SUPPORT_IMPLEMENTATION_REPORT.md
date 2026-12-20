# Village Mart — Customer Support Center Implementation Report

## 1. Architecture & Non-Disruptive Integration Summary
The Customer Support Center has been integrated directly into Village Mart's existing stack without altering existing themes, colors, layouts, database records, business logic, or unrelated modules:
- **Frontend**: React 19 + Vite + TypeScript + Tailwind CSS v4 (reusing `#f7f6f2`, `#151412`, `orange-600`, `stone-200`, `Fraunces` display font, and rounded card tokens).
- **Backend**: Express + TypeScript (`src/server/supportRoutes.ts`, mounted in `server.ts` directly after `registerKathaRoutes`).
- **Database & Auth**: Firebase Auth + Cloud Firestore Enterprise Edition (`ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`).
- **Pre-edit Backups**: Saved under `/backups/pre-customer-support/`.

## 2. Files Added & Minimally Modified
### New Files
- `/src/server/supportRoutes.ts` — Authenticated server routes for deterministic category suggestions, ticket validation/preparation, order ownership verification, magic-byte attachment checks, and reply validation.
- `/src/lib/supportService.ts` — Shared TypeScript types, 14 real Village Mart categories, 6 statuses, 4 priorities, EN/TE translation dictionary, 10 built-in Village Mart FAQ articles, client-side image compression, duplicate detection, and Firestore batch mutations with audit logging and notifications.
- `/src/components/support/SupportShared.tsx` — Shared category icon renderer, safe attachment gallery, and image lightbox previewer.
- `/src/components/support/CustomerSupportCenter.tsx` — Customer Support Home, Create Ticket flow, Confirmation screen, Live 6-Stage Tracking, Conversation thread, Reopen, Rating, FAQ Help Center, EN/TE switcher, and soft-hide confirmation modal.
- `/src/components/support/AdminSupportPanel.tsx` — Admin Support Operations console with 8 live KPI cards, filtered/sortable queue (including hidden-by-customer toggle & badge), reply templates, private Admin-only internal notes, immutable audit history, FAQ manager (with default seeder), and support settings.

### Minimal Additive Edits to Existing Files
- `/server.ts` — Imported and mounted `registerSupportRoutes`.
- `/firestore.rules` — Appended 7 new support collections with zero edits to any existing collection rules.
- `/firebase-blueprint.json` — Documented the 7 new support collections.
- `/src/components/customer/CustomerDashboard.tsx` — Added `<Route path="/support" element={<CustomerSupportCenter />} />`.
- `/src/components/admin/AdminDashboard.tsx` — Added `Customer Support` nav link and `<Route path="/support" element={<AdminSupportPanel />} />`.
- `/src/components/Navbar.tsx` — Added `Customer Support` drawer links for `customer` (`/customer/support`) and `admin` (`/admin/support`).

## 3. Firestore Collections & Schema
1. `supportTickets/{ticketId}` — Unique `ticketNumber` (`VM-SUP-YYMMDD-XXXX`), `customerId`, category, priority, status, subject, description, optional verified order/product/shop link, validated attachments (max 3), `statusHistory`, `latestAdminReply`, `hiddenByCustomer`, `isEscalated`, `reopenReason`, `rating`, `ratingFeedback`.
2. `supportMessages/{messageId}` — Immutable chronological customer/admin replies and attachments.
3. `supportInternalNotes/{noteId}` — Strictly Admin-only private investigation notes.
4. `supportActivityLogs/{logId}` — Immutable audit trail covering creation, replies, status/priority/escalation updates, ratings, reopens, and customer soft-hide events.
5. `supportFaqs/{faqId}` — Admin-managed EN/TE Help Center articles with helpful/not-helpful vote counts.
6. `supportTemplates/{templateId}` — Admin-only saved reply templates.
7. `supportSettings/{settingId}` — Configurable optional response-target notice (`responseTargetText` / `responseTargetTextTe`), `enableCustomerReopen`, and `allowReopenWindowDays`.

## 4. Security & Permission Controls
- **No Permanent Ticket Deletion**: `allow delete: if false` on `supportTickets`, `supportMessages`, `supportInternalNotes`, `supportActivityLogs`, and `supportSettings`.
- **Strict Customer Ownership**: Customers can only read/create their own tickets and messages; linked `orderId` values are verified server-side against `orders/{orderId}.customerId === authUser.uid` (blocking cross-account linking).
- **Soft-Hide Only for Resolved/Closed Tickets**: Both UI and Firestore security rules enforce that customers can set `hiddenByCustomer: true` only when ticket `status` is `resolved` or `closed`, while writing an immutable `supportActivityLogs` entry. Admins retain full visibility with a `"Hidden by customer"` badge.
- **Private Admin Notes**: `supportInternalNotes` are restricted to active Admins on both `get`/`list` and `create`.
- **Upload Safety**: Server verifies MIME type, base64 structure, decoded byte limits (`<= 260 KB` each, `<= 520 KB` total, max 3 files), and actual binary magic bytes (`JPG`, `PNG`, `WebP`, `PDF`). Client compresses images before upload and validates data URLs before rendering or downloading.
- **Safe UI & Notifications**: Zero `window.alert`, `window.open`, `window.confirm`, or `dangerouslySetInnerHTML` in support modules. Support notifications use existing `sendNotification(..., type: "system")`.

## 5. Features Delivered — Customer Panel (`/customer/support`)
- EN / TE local language toggle inside Support Center.
- 14 real Village Mart categories (Orders, Payments, Products, Delivery, Cancellation, Refunds, Wallet, Digital Katha, Account & Login, Shop & Seller, Offers & Combos, Referrals & Rewards, Membership Card, Other).
- Rule-based automatic category suggestion chip (zero AI auto-closing or guessing).
- Duplicate open-ticket warning banner when matching order/category or overlapping subject terms.
- Linked order dropdown scoped strictly to the customer's own orders, plus order-item product dropdown or free text.
- Auto-populated contact details (name, email, editable phone).
- Unique Ticket ID confirmation screen with copy button.
- Live 6-stage progress timeline (`Submitted → Under Review → In Progress → Waiting for Customer → Resolved → Closed`) with stage timestamps.
- Two-way conversation thread with attachments, image lightbox zoom, and safe PDF download.
- Reopen ticket with reason (honoring Admin-configured toggle & reopen window days).
- 1–5 star satisfaction rating with optional feedback after resolution.
- Searchable, categorized FAQ / Help Center with helpful/not-helpful voting (10 accurate built-in default articles until Admin adds/seeds custom FAQs).
- Soft-hide (`Remove`) button displayed strictly on `resolved`/`closed` tickets with confirmation modal.

## 6. Features Delivered — Admin Panel (`/admin/support`)
- 8 live KPI summary cards: Total, New, Open, In Progress, Waiting, Resolved, Closed, Urgent.
- Multi-filter ticket queue: search (Ticket ID, customer, subject, order), status, category, priority, date range (`All / 24h / 7d / 30d`), sort (`Latest Activity / Newest / Oldest`), and `"Include tickets hidden by customer"` toggle.
- Status, priority, and Escalate controls plus quick buttons (`Request Info`, `Mark Resolved`, `Close Ticket`, `Reopen`).
- Saved reply templates picker inside the reply composer with attachment support and optional status transition on send.
- Dedicated `Private Notes` (Admin-only) and `Audit History` tabs per ticket.
- Full FAQ manager (create, edit, publish/hide, delete, EN/TE fields, plus one-click `"Seed 10 Default FAQs"` button).
- Full Reply Template manager (create, edit, delete).
- Support Settings panel (`responseTargetText`, `responseTargetTextTe`, `enableCustomerReopen`, `allowReopenWindowDays`) — no hardcoded response-time promises are shown unless configured by Admin.

## 7. Backend API Endpoints
All routes require a verified Firebase Bearer token and reject blocked accounts:
- `POST /api/support/suggest-category` — Rate-limited (`45/min`) deterministic keyword category suggestion.
- `POST /api/support/prepare-ticket` — Rate-limited (`15/min`) validation, idempotency duplicate-submit guard, strict order ownership check, magic-byte attachment validation, and unique ID generation (`stkt_...` + `VM-SUP-YYMMDD-XXXX`).
- `POST /api/support/validate-reply` — Rate-limited (`30/min`) ticket existence check, owner/admin authorization, body length check, and attachment validation.

## 8. Verification Results
- **Firestore Rules Balance Check**: `{ braces: 0, parens: 0, brackets: 0, unclosedStr: null, lines: 2367 }`.
- **Firestore Rules Deployment**: `deploy_firebase` completed cleanly against the project rules compiler.
- **TypeScript & Build**: `tsc --noEmit` (`lint_applet`) passed with 0 errors; `vite build` (`compile_applet`) succeeded cleanly.
- **Unsafe API Scan**: Passed (no `window.alert`, `window.open`, `window.confirm`, `dangerouslySetInnerHTML`, or `innerHTML` assignments in new support modules).
- **Live HTTP Endpoint Checks (`http://localhost:3000`)**:
  - `GET /customer/support` → `200`
  - `GET /admin/support` → `200`
  - `POST /api/support/suggest-category` (unauthenticated) → `401`
  - `POST /api/support/prepare-ticket` (unauthenticated) → `401`
  - `POST /api/support/validate-reply` (unauthenticated) → `401`
- **Backend Route Unit Tests (`npx tsx`, 10/10 Passed)**:
  - Rejects short subject (`400`)
  - Rejects invalid category (`400`)
  - Rejects spoofed PNG magic-bytes (`400`)
  - Blocks cross-customer order IDOR (`403`)
  - Accepts valid own-order + valid PNG ticket prep (`200`, valid `stkt_` and `VM-SUP-YYMMDD-XXXX`)
  - Blocks rapid duplicate idempotency key (`409 DUPLICATE_TICKET_SUBMISSION`)
  - Blocks non-owner reply (`403`)
  - Allows owner reply (`200`)
  - Allows admin reply (`200`)
  - Deterministic category suggestion maps Digital Katha & Membership Card keywords accurately

## 9. Manual Browser Verification Checklist (Pending User Login)
Because customer and admin account passwords are not stored in this environment, please perform these live checks in your browser:
1. Sign in as a **Customer** → open menu → **Customer Support** → switch EN/TE → create a ticket with a linked order & screenshot → verify confirmation screen shows `VM-SUP-...`.
2. Sign in as **Admin** → open menu → **Customer Support** → verify KPI counts update, open the ticket, add a private internal note, send a reply using a template, and update status to `Waiting for Customer`.
3. Return as **Customer** → verify notification badge updates, open the ticket, confirm private note is NOT visible, reply back, then have Admin mark `Resolved`.
4. As **Customer** → verify you can submit a 1–5 star rating, reopen (within configured window) OR click **Remove** to hide the resolved ticket. Verify Remove does NOT appear on open tickets.
5. Return as **Admin** → enable `"Include tickets hidden by customer"` and confirm the ticket remains visible with the `"Hidden by customer"` badge and audit log entry.

## 10. Non-Disruption Note
Zero unrelated pages, checkout/payment flows, Digital Katha modules, Membership modules, Shopkeeper dashboards, or global styles were modified. Existing Firestore collections and records were untouched.

## 11. Known Operational Notes
- Attachments are safely compressed and validated as base64 payloads inside Firestore documents (`<= 260 KB` each, `<= 520 KB` total) to avoid needing external storage bucket provisioning while staying under Firestore's 1 MB document limit.
- Built-in default FAQs display automatically until Admin creates or seeds custom FAQs in `supportFaqs`. Helpful/not-helpful votes persist to Firestore for custom/seeded FAQs.
- Push notifications depend on server FCM environment configuration; in-app Firestore notifications (`sendNotification` with `type: "system"`) work immediately.

## 12. Status Summary
Implementation, security rules deployment, compilation, linting, server restart, HTTP auth checks, and 10/10 backend route unit tests are complete. Ready for live authenticated walkthrough in the browser.
