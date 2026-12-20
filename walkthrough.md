# Security Summary

**Reviewed Files:** `server.ts`, `src/server/kathaRoutes.ts`, `src/server/membershipRoutes.ts`, `src/server/fcmService.ts`, `src/server/supportRoutes.ts`, `firestore.rules`, `src/lib/firebase.ts`, `src/lib/kathaService.ts`, `src/components/PushNotificationBridge.tsx`, `public/firebase-messaging-sw.js`, `package.json`, `vite.config.ts`, `index.html`, `.env.example`, `.gitignore`.

## Issues Resolved

| Risk Area | File(s) Updated | Summary of Fix | Status |
| --- | --- | --- | --- |
| Internal Database Probe & Schema Leak | `src/server/kathaRoutes.ts` | Removed the extra Firestore `PATCH` probe and raw internal field/role metadata from `commit-cash` error responses and logs; now returns a safe generic error message. | Fixed |
| Unverified Email on Bootstrap Admin Check | `server.ts` | Extracted `emailVerified` during Firebase ID token verification and required `emailVerified === true` for bootstrap admin email checks across `isVerifiedAdmin` and `/api/push/register-device`. | Fixed |
| Spoofable Rate-Limit Client IP & Unbounded Caches | `server.ts`, `src/server/kathaRoutes.ts`, `src/server/supportRoutes.ts` | Switched rate-limit client identification to Express-resolved `req.ip` (`trust proxy = 1`), enforced strict `idempotencyKey` format validation, and capped in-memory rate-limit, failed-attempt, and idempotency maps at 5,000 entries with TTL eviction. | Fixed |
| Missing Outbound Timeouts & Collection Path Validation | `server.ts`, `src/server/kathaRoutes.ts`, `src/server/membershipRoutes.ts`, `src/server/fcmService.ts` | Validated Firestore `collectionPath` names against an allowlist pattern (`^[a-zA-Z0-9_-]{1,64}$`), URL-encoded path segments, and added 10-second `AbortSignal.timeout` guards to all outbound HTTP requests. | Fixed |
| Blocked Account Checks, Error Echo & Shop/QR Binding | `server.ts`, `src/server/membershipRoutes.ts` | Added `isBlocked` enforcement on payment, referral, combo, membership, and push registration routes; replaced raw OCR exception echo with a safe fixed fallback; verified `cardId` format and `shopId`/`customerId` match on membership QR checks; validated `shopId` inputs; fixed a redundant branch in `/api/push/register-device`; returned `400` on malformed JSON bodies. | Fixed |
| Security Headers & API Caching | `server.ts` | Added `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Cache-Control: no-store` and `Pragma: no-cache` on `/api/*`, and removed bare `ws:` from production CSP `connect-src` while keeping iframe embedding compatible. | Fixed |
| Account PII in Client Logs & Error Strings | `src/lib/firebase.ts`, `src/lib/kathaService.ts` | Stripped user IDs, emails, email verification flags, auth provider metadata, and internal diagnostic dumps from client `console.error` calls and thrown error messages. | Fixed |
| Deep-Link & Notification Icon Path Hardening | `src/components/PushNotificationBridge.tsx`, `public/firebase-messaging-sw.js` | Tightened relative URL validation to reject backslashes and ASCII control characters, and restricted background notification icons to safe local `/` paths. | Fixed |
| Database Access Control Tightenings | `firestore.rules` | Prevented users without an existing `role` field from setting a privileged role on profile update, blocked customers from marking their own orders as `refunded`, and bounded FAQ helpful/not-helpful vote updates to at most `+1` per write (deployed live). | Fixed |
| Vulnerable Direct Dependencies | `package.json`, `bun.lock` | Upgraded `vite`, `express`, `react-router-dom`, `firebase`, and `@google/genai`, reducing reported dependency advisories from 58 down to 38 (remaining items are nested transitive sub-dependencies). | Fixed |

## Safeguards Verified

| Area | Verification Status | Notes |
| --- | --- | --- |
| Authentication & Role Enforcement | Verified | Server routes verify Firebase ID tokens via Identity Toolkit, derive roles from Firestore `users/{uid}`, reject unauthenticated calls with `401`, and require verified email for bootstrap admin privileges. |
| Ownership & Cross-Shop Isolation | Verified | Orders, payment claims, combos, referral settings, membership reviews, QR verification, and push triggers verify resource ownership against `authUser.uid` or admin role. |
| Input Validation & Safe Rendering | Verified | Strict Firestore ID/path regexes, image magic-byte checks, safe base64 attachment allowlist, `rel="noopener noreferrer"` on external links, and no unsafe HTML injection sinks found. |
| CSRF & Origin Protection | Verified | State-changing `/api/*` requests reject mismatched cross-origin `Origin`/`Referer` headers with `403`, and `/api/security/csrf-token` issues HMAC-signed tokens. |
| Security Headers & Error Handling | Verified | Verified live headers on `/` and `/api/payment/health`; `X-Powered-By` is disabled, malformed JSON returns `400`, and no stack traces leak in responses. |
| Secrets & Repository Hygiene | Verified | `.gitignore` excludes `.env*` files while keeping `.env.example`, and no private keys or API secrets are hardcoded in application source. |
| Needs Follow-Up | Review Recommended | Before broad public launch: configure a persistent `PAYMENT_SIGNING_SECRET`, `GEMINI_API_KEY`, and FCM service account credentials in server secrets; review remaining nested transitive dependency updates; and consider moving cross-user notification creation and server-authoritative order writes behind backend endpoints. |

## PoC Verification

### 1. Internal Diagnostic Probe Removal (`src/server/kathaRoutes.ts`)
- **Scenario:** A cash payment commit fails with a Firestore `403` error.
- **Verification:** In `commit-cash`, the handler no longer issues a follow-up `PATCH` probe against `kathaRecords/{id}` and no longer returns `diag` (raw field types, key lists, or user role metadata). Both the server log and JSON response omit internal schema details and return `"Unable to save cash payment due to insufficient permissions or a concurrent update."`.

### 2. Verified Email Requirement on Bootstrap Admin (`server.ts`)
- **Scenario:** An attacker registers or presents a token matching the bootstrap admin email address with `emailVerified: false`.
- **Verification:** `verifyFirebaseBearerToken` sets `emailVerified: user.emailVerified === true`. Both `isVerifiedAdmin` and `/api/push/register-device` require `authUser.emailVerified && authUser.email.toLowerCase() === SUPER_ADMIN_EMAIL`, preventing unverified tokens from receiving admin privileges while preserving access for verified admins and Firestore `role === "admin"` records.

### 3. Live Server Header, Auth, Origin & Malformed JSON Checks
- **Unauthenticated Access:** `POST /api/payment/analyze-screenshot`, `POST /api/payment/verify-online`, and `POST /api/katha/shopkeeper/commit-cash` without a Bearer token are verified to return HTTP `401`.
- **Cross-Origin Rejection:** `POST /api/payment/verify-online` with `Origin: https://evil.example` is verified to return HTTP `403` (`CSRF_ORIGIN_REJECTED`).
- **Malformed JSON Handling:** `POST /api/payment/verify-online` with invalid JSON body returns HTTP `400` (`Invalid JSON request body.`).
- **Security Headers:** `GET /` and `GET /api/payment/health` confirm `X-Content-Type-Options: nosniff`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Referrer-Policy: strict-origin-when-cross-origin`, no `X-Powered-By`, and `Cache-Control: no-store, no-cache, must-revalidate, private` on `/api/*`.

### 4. Client Error Hygiene & URL Sanitization
- **PII Scrubbing:** `handleFirestoreError` (`src/lib/firebase.ts`) and cash-save error handling (`src/lib/kathaService.ts`) log only the operation type, safe path/status, and concise message without user IDs, emails, or provider metadata.
- **Navigation Safety:** `PushNotificationBridge.tsx` and `public/firebase-messaging-sw.js` reject `//`, `\`, and ASCII control characters in notification redirect targets and restrict notification icons to safe local `/` paths.

### 5. Firestore Rules Tightenings (Deployed)
- **Role Escalation Guard:** `users/{userId}` update now compares `request.resource.data.role` against `resource.data.get('role', 'customer')` so an owner cannot inject a privileged role when `role` is absent.
- **Order Payment Guard:** Customers updating their own `orders/{orderId}` cannot transition `paymentStatus` to `'refunded'` (in addition to `'verified'`).
- **FAQ Vote Bound:** Non-admin updates to `supportFaqs/{faqId}` may only adjust `helpfulCount` or `notHelpfulCount` upward by at most `1` per write.
- **Deployment:** Successfully deployed to Firestore with zero syntax or rule errors.
