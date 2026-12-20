# Village Mart — Firebase Cloud Messaging (FCM) Step-by-Step Implementation Report

**Date:** December 20, 2026  
**Firebase Project ID:** `gen-lang-client-0013713619` (Display Name: `Gemini Project`)  
**Messaging Sender ID:** `603665107215`  
**Firestore Database ID:** `ai-studio-1bb87313-8e78-4982-bdf3-44e08c224b45`  
**Web Push Delivery Protocol:** FCM HTTP v1 API (data-only payloads + root-scope Service Worker)  
**Secrets Handling:** All private credentials stay strictly in server-side AI Studio Secrets (`FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`); only the public Web Push VAPID key is passed to the client via `VITE_FIREBASE_VAPID_KEY`. No private keys or secrets appear in source files or this report.

---

## 1. Executive Summary

Real-time Firebase Cloud Messaging (FCM) push notifications were verified and extended across **Customer**, **Shop Owner**, and **Platform Admin** workflows in **Village Mart** over 13 sequential phases, with **zero unrequested changes** to UI design, colors, layouts, components, database records, or unrelated business flows.

All protected push endpoints require Firebase Auth Bearer verification, check blocked-account status, re-read Firestore records before dispatching, enforce role and multi-shop ownership isolation, deduplicate using deterministic `eventId` tags, retry temporary errors with bounded backoff, and deactivate stale or reassigned device tokens automatically.

---

## 2. Phase-by-Phase Completion Summary

| Phase | Scope | Status | Key Outcome |
| :--- | :--- | :--- | :--- |
| 1 | Existing Project Audit | Completed | Audited existing FCM HTTP v1 architecture, service worker, frontend bridge, bell UI, and routes. |
| 2 | Firebase Project Verification | Completed | Confirmed live project `gen-lang-client-0013713619` (`Gemini Project`, Sender ID `603665107215`) and FCM API (V1) enabled. Redirected away from unrelated empty project `villagemart-6c044`. |
| 3 | Web App & VAPID Configuration | Completed | Verified public Web Push VAPID key added in `Gemini Project` and wired into `VITE_FIREBASE_VAPID_KEY`. |
| 4 | Secure Backend Configuration | Completed | User applied AI Studio Secrets; verified live `/api/push/config-status` returns `"serverConfigured": true`. |
| 5 | Service Worker Configuration | Completed | Updated `public/firebase-messaging-sw.js` compat SDK to `12.19.0`; verified root scope `/` active in Chrome DevTools (`#346 activated and is stopped`). |
| 6 | Frontend FCM Integration | Completed | Verified click-only permission prompt, token registration/refresh, foreground dedupe, and live **Test Alert** (sound + device banner confirmed). |
| 7 | Customer Notifications | Completed | Added `POST /api/push/customer-event` and QR payment-pending copy on `order_created` covering wallet refunds, admin wallet credits, referral rewards, support replies, and support ticket status updates. |
| 8 | Shop Owner Notifications | Completed | Added `POST /api/push/shop-event` and `order_created` low/out-of-stock checks covering new shop tickets, customer replies, reopened/assigned tickets, stock alerts (1–5 / 0), and shop approval changes. |
| 9 | Admin Notifications | Completed | Added `dispatchPushToAdmins`, `fetchFirestoreDocumentAsServer`, and `POST /api/push/admin-event` covering cross-shop new orders, QR payment pending, suspicious payment alerts, new customer/shopkeeper signups, shop approval requests, and support ticket/escalation/reply/reopen alerts. |
| 10 | Notification Bell Integration | Completed | Updated `PushNotificationBridge.tsx` and `NotificationsView.tsx` routing for support, wallet/referral, stock, and admin alerts, plus shared `eventId` native tags to prevent duplicate OS banners. |
| 11 | Security & Reliability Review | Completed | Audited all 6 protected `/api/push/*` routes, confirmed zero secrets in client/public files, added `isBlocked` check to `/api/push/order-event`, and added `deactivateOtherUsersWithTokenHashInFirestore` for shared devices where a previous user did not click Logout. |
| 12 | Real Device Testing | Completed | Provided 10-point desktop & Android Chrome testing checklist covering closed-tab delivery, locked screen, cross-shop Admin alerts, deep links, unread sync, logout isolation, and duplicate checks. |
| 13 | Final Production Verification & Report | Completed | Executed final compilation, TypeScript lint, live endpoint readiness/auth checks, and generated this report. |

---

## 3. Complete Push Notification Matrix

### Customer Events
| Event | Delivery | Deep Link |
| :--- | :--- | :--- |
| Order placed | In-App Bell + FCM Push | `/customer/orders?orderId=...` |
| Order placed — QR payment verification pending | In-App Bell + FCM Push (single combined alert) | `/customer/orders?orderId=...` |
| Order accepted / processing | In-App Bell + FCM Push | `/customer/orders?orderId=...` |
| Order out for delivery / shipped | In-App Bell + FCM Push | `/customer/orders?orderId=...` |
| Order delivered | In-App Bell + FCM Push | `/customer/orders?orderId=...` |
| Order cancelled / rejected | In-App Bell + FCM Push | `/customer/orders?orderId=...` |
| Payment verified / rejected | In-App Bell + FCM Push | `/customer/orders?orderId=...` |
| Wallet refund completed | In-App Bell + FCM Push | `/customer/referrals` |
| Smart Wallet credited (Admin) | In-App Bell + FCM Push | `/customer/referrals` |
| Referral reward / welcome bonus credited | In-App Bell + FCM Push | `/customer/referrals` |
| Support reply (Admin or Shop Owner) | In-App Bell + FCM Push | `/customer/support?ticketId=...` |
| Support ticket status changed | In-App Bell + FCM Push | `/customer/support?ticketId=...` |

*(Not present as separate features in current Village Mart: separate processing/shipped statuses, separate refund-requested/approved statuses, shop broadcast announcements/offers.)*

### Shop Owner Events (Multi-Shop Isolated)
| Event | Delivery | Deep Link |
| :--- | :--- | :--- |
| New order received | In-App Bell + FCM Push | `/shopkeeper/orders?orderId=...` |
| Order cancelled by customer | In-App Bell + FCM Push | `/shopkeeper/orders?orderId=...` |
| New support ticket sent to shop | In-App Bell + FCM Push | `/shopkeeper/support?ticketId=...` |
| Customer reply on shop ticket | In-App Bell + FCM Push | `/shopkeeper/support?ticketId=...` |
| Customer reopened shop ticket | In-App Bell + FCM Push | `/shopkeeper/support?ticketId=...` |
| Admin assigned ticket to shop | In-App Bell + FCM Push | `/shopkeeper/support?ticketId=...` |
| Low stock alert (1–5 left after order) | FCM Push | `/shopkeeper/products` |
| Out of stock alert (0 left after order) | FCM Push | `/shopkeeper/products` |
| Shop approved / approval paused | In-App Bell + FCM Push | `/shopkeeper` |

*(Not present in current Village Mart: product approval/rejection workflow.)*

### Platform Admin Events (Cross-Shop, Deduplicated)
| Event | Delivery | Deep Link |
| :--- | :--- | :--- |
| New order across any shop (skips duplicate if Admin owns that shop) | FCM Push | `/admin/analytics` |
| QR payment verification pending (combined with Admin order alert) | FCM Push | `/admin/payments` |
| Suspicious / flagged payment alert (sanitized; no UTR/screenshots) | FCM Push | `/admin/payments` |
| New customer registered | FCM Push | `/admin` |
| New shopkeeper / shop approval request | FCM Push | `/admin/shops` |
| New or high/urgent priority support ticket | FCM Push | `/admin/support?ticketId=...` |
| Ticket escalated (notifies other admins) | FCM Push | `/admin/support?ticketId=...` |
| Customer reply on admin ticket | FCM Push | `/admin/support?ticketId=...` |
| Customer reopened admin ticket | FCM Push | `/admin/support?ticketId=...` |

---

## 4. Files Modified During FCM Integration

1. `/public/firebase-messaging-sw.js` — Updated Firebase compat SDK from `12.13.0` to `12.19.0`.
2. `/src/server/fcmService.ts` — Extended event types, added Phase 7–9 payload builders, server-only Firestore reader, active Admin device fan-out, and shared-device Firestore token cleanup helper.
3. `/server.ts` — Enhanced `/api/push/order-event` (QR pending copy, low/out-of-stock check, cross-shop Admin fan-out, `isBlocked` guard), added `/api/push/customer-event`, `/api/push/shop-event`, `/api/push/admin-event`, and wired shared-device cleanup in `/api/push/register-device`.
4. `/src/lib/pushNotificationService.ts` — Added fire-and-forget `triggerCustomerPushEvent`, `triggerShopPushEvent`, and `triggerAdminPushEvent`.
5. `/src/lib/referralWalletService.ts` — Wired push triggers for referral rewards, wallet refunds, and admin wallet credits.
6. `/src/lib/supportService.ts` — Wired push triggers for Customer, Shop Owner, and Admin support ticket events.
7. `/src/lib/smartPaymentService.ts` — Wired sanitized suspicious payment alerts for Platform Admins.
8. `/src/components/admin/AdminDashboard.tsx` — Wired shop approval/pause push alert to shop owners.
9. `/src/components/auth/Signup.tsx` — Wired new customer and shopkeeper/approval-request push alerts to Platform Admins.
10. `/src/components/PushNotificationBridge.tsx` — Updated live banner routing, FCM event-type mapping, and shared `eventId` OS notification tag deduplication.
11. `/src/components/NotificationsView.tsx` — Updated click routing in notification history for support, wallet/referral, and stock alerts.

No `firestore.rules` changes were required; all collections remain locked to their existing hardened rules.

---

## 5. Final Verification Results

- **Production Build (`compile_applet`):** Passed
- **TypeScript Check (`tsc --noEmit` / `lint_applet`):** Passed (0 errors)
- **Secret Scan (`src/`, `public/`, `index.html`, `vite.config.ts`):** Clean (no private keys or service account JSON in client/public files)
- **Live Push Endpoint Checks (`http://127.0.0.1:3000`):**
  - `GET /api/push/config-status` → `{"ok":true,"serverConfigured":true,"projectId":"gen-lang-client-0013713619","messagingSenderId":"603665107215"}`
  - `GET /firebase-messaging-sw.js` → `200`
  - `GET /manifest.webmanifest` → `200`
  - `POST /api/push/register-device` (no auth) → `401`
  - `POST /api/push/unregister-device` (no auth) → `401`
  - `POST /api/push/order-event` (no auth) → `401`
  - `POST /api/push/customer-event` (no auth) → `401`
  - `POST /api/push/shop-event` (no auth) → `401`
  - `POST /api/push/admin-event` (no auth) → `401`

---

## 6. Recommended User Housekeeping & Production Notes

1. Delete any downloaded Firebase service account `.json` key file from your computer's Downloads folder (it is already safely stored in AI Studio Secrets).
2. Remove the unused `villagemart_vpid_key` secret in AI Studio Secrets whenever convenient (harmless if left).
3. On **Android Chrome**, installing Village Mart via **Add to Home Screen** gives the most reliable background/locked-screen alerts.
4. On **Windows Chrome**, closed-*tab* alerts arrive immediately; if closing the entire Chrome window, enable *Continue running background apps* in Chrome Settings → System for instant alerts while Chrome is closed.
5. Make sure to publish/deploy your latest version so the shared production URL (`ais-pre-...`) reflects the new routes and updated service worker.
6. Periodically review `firestore.rules` and your Firebase Console project usage/quotas as Village Mart grows.
