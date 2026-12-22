import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebasePublicConfig {
  projectId: string;
  firestoreDatabaseId: string;
  messagingSenderId: string;
}

const configPath = path.resolve(__dirname, "..", "..", "firebase-applet-config.json");
const publicConfig: FirebasePublicConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));

interface ServiceAccountCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface PushDeviceRecord {
  deviceId: string;
  userId: string;
  role: "customer" | "shopkeeper" | "admin";
  shopId?: string;
  shopOwnerId?: string;
  token: string;
  tokenHash: string;
  platform: string;
  userAgent: string;
  isActive: boolean;
  permissionStatus: string;
  lastRegisteredAt: string;
  updatedAt: string;
}

export interface PushPayloadSpec {
  eventId: string;
  eventType:
    | "order_created"
    | "order_status_changed"
    | "payment_verified"
    | "payment_rejected"
    | "payment_pending"
    | "wallet_refund_completed"
    | "wallet_credited"
    | "referral_reward_credited"
    | "support_reply"
    | "support_status_changed"
    | "shop_support_ticket_created"
    | "shop_support_reply"
    | "shop_support_reopened"
    | "shop_support_assigned"
    | "shop_low_stock"
    | "shop_out_of_stock"
    | "shop_approval_changed"
    | "admin_new_order"
    | "admin_payment_pending"
    | "admin_suspicious_payment"
    | "admin_new_user"
    | "admin_shop_approval_request"
    | "admin_support_ticket"
    | "admin_support_escalated"
    | "admin_support_reply"
    | "admin_support_reopened";
  orderId: string;
  shopId: string;
  recipientUserId: string;
  recipientRole: "shopkeeper" | "customer" | "admin";
  title: string;
  body: string;
  url: string;
  icon?: string;
}

export interface PushDispatchResult {
  eventId: string;
  status:
    | "sent"
    | "partial"
    | "duplicate_skipped"
    | "skipped_no_devices"
    | "skipped_missing_credentials"
    | "failed";
  targetedDevices: number;
  deliveredCount: number;
  failedCount: number;
  deactivatedCount: number;
  errorCode?: string;
}

// Hot in-memory device registry (userId -> Map<deviceId, PushDeviceRecord>)
const deviceRegistryByUser = new Map<string, Map<string, PushDeviceRecord>>();
// Reverse lookup tokenHash -> { userId, deviceId } so shared devices never leak across accounts
const deviceOwnerByTokenHash = new Map<string, { userId: string; deviceId: string }>();
// In-memory idempotency guard (eventId -> timestamp)
const processedEventIds = new Map<string, number>();

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function sanitizePlainText(raw: unknown, maxLen: number): string {
  return String(raw || "")
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizePushUrl(rawUrl: unknown): string {
  const s = String(rawUrl || "").trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.length > 300) {
    return "/";
  }
  return s;
}

export function hashFcmToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function isValidFcmTokenFormat(token: unknown): token is string {
  if (typeof token !== "string") return false;
  const trimmed = token.trim();
  if (trimmed.length < 40 || trimmed.length > 512) return false;
  // FCM registration tokens are URL-safe printable ASCII (alphanumeric, :, -, _, .)
  return /^[A-Za-z0-9:._-]+$/.test(trimmed);
}

export function makePushDeviceId(userId: string, tokenHash: string): string {
  const safeUid = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) || "usr";
  const safeHash = tokenHash.replace(/[^a-f0-9]/gi, "").slice(0, 28);
  return `dev_${safeUid}_${safeHash}`;
}

export function makePushEventId(parts: string[]): string {
  const joined = parts
    .map((p) => String(p || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40))
    .filter(Boolean)
    .join("_");
  return `evt_${joined}`.slice(0, 120);
}

function loadServiceAccountCredentials(): ServiceAccountCredentials | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (rawJson) {
    try {
      const decoded = rawJson.startsWith("{")
        ? rawJson
        : Buffer.from(rawJson, "base64").toString("utf8");
      const parsed = JSON.parse(decoded) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id || publicConfig.projectId,
          clientEmail: parsed.client_email.trim(),
          privateKey: parsed.private_key.replace(/\\n/g, "\n"),
        };
      }
    } catch {
      return null;
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").trim();
  if (clientEmail && privateKey) {
    return {
      projectId: publicConfig.projectId,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, "\n"),
    };
  }
  return null;
}

export function getPushServerReadiness() {
  const creds = loadServiceAccountCredentials();
  return {
    serverConfigured: Boolean(creds),
    projectId: publicConfig.projectId,
    messagingSenderId: publicConfig.messagingSenderId,
    databaseId: publicConfig.firestoreDatabaseId,
  };
}

async function getGoogleOAuthAccessToken(
  creds: ServiceAccountCredentials
): Promise<string | null> {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessToken.expiresAtMs - 300_000 > now) {
    return cachedAccessToken.token;
  }

  try {
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
    const claimSet = Buffer.from(
      JSON.stringify({
        iss: creds.clientEmail,
        scope:
          "https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore",
        aud: "https://oauth2.googleapis.com/token",
        iat,
        exp,
      })
    ).toString("base64url");

    const signingInput = `${header}.${claimSet}`;
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(signingInput);
    signer.end();
    const signature = signer.sign(creds.privateKey, "base64url");
    const assertion = `${signingInput}.${signature}`;

    const resp = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      return null;
    }
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    const expiresInSec = Number(json.expires_in || 3600);
    cachedAccessToken = {
      token: json.access_token,
      expiresAtMs: now + expiresInSec * 1000,
    };
    return json.access_token;
  } catch {
    return null;
  }
}

export function registerDeviceInMemory(input: {
  userId: string;
  role: "customer" | "shopkeeper" | "admin";
  shopId?: string;
  shopOwnerId?: string;
  token: string;
  platform?: string;
  userAgent?: string;
  permissionStatus?: string;
}): PushDeviceRecord {
  const cleanToken = input.token.trim();
  const tokenHash = hashFcmToken(cleanToken);
  const deviceId = makePushDeviceId(input.userId, tokenHash);
  const nowIso = new Date().toISOString();

  // If this physical device token was previously registered under a different account, disassociate it
  const prevOwner = deviceOwnerByTokenHash.get(tokenHash);
  if (prevOwner && prevOwner.userId !== input.userId) {
    const prevMap = deviceRegistryByUser.get(prevOwner.userId);
    if (prevMap) {
      prevMap.delete(prevOwner.deviceId);
      if (prevMap.size === 0) {
        deviceRegistryByUser.delete(prevOwner.userId);
      }
    }
  }

  const record: PushDeviceRecord = {
    deviceId,
    userId: input.userId,
    role: input.role,
    shopId: input.shopId,
    shopOwnerId: input.shopOwnerId,
    token: cleanToken,
    tokenHash,
    platform: sanitizePlainText(input.platform || "web", 40) || "web",
    userAgent: sanitizePlainText(input.userAgent || "", 220),
    isActive: true,
    permissionStatus: sanitizePlainText(input.permissionStatus || "granted", 24) || "granted",
    lastRegisteredAt: nowIso,
    updatedAt: nowIso,
  };

  let userDevices = deviceRegistryByUser.get(input.userId);
  if (!userDevices) {
    userDevices = new Map<string, PushDeviceRecord>();
    deviceRegistryByUser.set(input.userId, userDevices);
  }
  userDevices.set(deviceId, record);
  deviceOwnerByTokenHash.set(tokenHash, { userId: input.userId, deviceId });

  return record;
}

export function unregisterDeviceInMemory(
  userId: string,
  options: { token?: string; deviceId?: string }
): { removed: boolean; deviceId: string } {
  const userDevices = deviceRegistryByUser.get(userId);
  let targetDeviceId = (options.deviceId || "").trim();
  let targetTokenHash = "";

  if (!targetDeviceId && options.token && isValidFcmTokenFormat(options.token)) {
    targetTokenHash = hashFcmToken(options.token.trim());
    targetDeviceId = makePushDeviceId(userId, targetTokenHash);
  }

  let removed = false;
  if (userDevices && targetDeviceId && userDevices.has(targetDeviceId)) {
    const existing = userDevices.get(targetDeviceId);
    if (existing) {
      targetTokenHash = existing.tokenHash;
    }
    userDevices.delete(targetDeviceId);
    removed = true;
    if (userDevices.size === 0) {
      deviceRegistryByUser.delete(userId);
    }
  }

  if (targetTokenHash) {
    const owner = deviceOwnerByTokenHash.get(targetTokenHash);
    if (owner && owner.userId === userId) {
      deviceOwnerByTokenHash.delete(targetTokenHash);
    }
  }

  return { removed, deviceId: targetDeviceId };
}

function parseFirestoreFieldVal(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  return undefined;
}

async function queryFirestoreActiveDevices(
  recipientUserId: string,
  accessToken: string,
  projectId: string
): Promise<PushDeviceRecord[]> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(publicConfig.firestoreDatabaseId)}/documents:runQuery`;

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "pushDevices" }],
          where: {
            compositeFilter: {
              op: "AND",
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: "userId" },
                    op: "EQUAL",
                    value: { stringValue: recipientUserId },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: "isActive" },
                    op: "EQUAL",
                    value: { booleanValue: true },
                  },
                },
              ],
            },
          },
          limit: 25,
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{ document?: { name?: string; fields?: Record<string, any> } }>;
    const results: PushDeviceRecord[] = [];
    for (const row of rows) {
      const fields = row.document?.fields;
      const docName = row.document?.name || "";
      if (!fields) continue;
      const token = String(parseFirestoreFieldVal(fields.token) || "").trim();
      if (!isValidFcmTokenFormat(token)) continue;
      const docId = docName.split("/").pop() || makePushDeviceId(recipientUserId, hashFcmToken(token));
      const tokenHash = String(parseFirestoreFieldVal(fields.tokenHash) || hashFcmToken(token));
      results.push({
        deviceId: docId,
        userId: recipientUserId,
        role: (parseFirestoreFieldVal(fields.role) || "customer") as PushDeviceRecord["role"],
        shopId: parseFirestoreFieldVal(fields.shopId) || undefined,
        shopOwnerId: parseFirestoreFieldVal(fields.shopOwnerId) || undefined,
        token,
        tokenHash,
        platform: String(parseFirestoreFieldVal(fields.platform) || "web"),
        userAgent: String(parseFirestoreFieldVal(fields.userAgent) || ""),
        isActive: true,
        permissionStatus: String(parseFirestoreFieldVal(fields.permissionStatus) || "granted"),
        lastRegisteredAt: String(parseFirestoreFieldVal(fields.lastRegisteredAt) || ""),
        updatedAt: String(parseFirestoreFieldVal(fields.updatedAt) || ""),
      });
    }
    return results;
  } catch {
    return [];
  }
}

function parseFirestoreAnyValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(parseFirestoreAnyValue)
      : [];
  }
  if ("mapValue" in val) {
    const out: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreAnyValue(v);
    }
    return out;
  }
  return undefined;
}

/**
 * Server-only Firestore document read using service account credentials.
 * Strictly used for verifying server-side push alerts where clients lack list/get access
 * (e.g., paymentAlerts created by customers).
 */
export async function fetchFirestoreDocumentAsServer(
  collectionPath: string,
  docId: string
): Promise<Record<string, any> | null> {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(collectionPath) || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) {
    return null;
  }
  const creds = loadServiceAccountCredentials();
  if (!creds) return null;
  const accessToken = await getGoogleOAuthAccessToken(creds);
  if (!accessToken) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/databases/${encodeURIComponent(
    publicConfig.firestoreDatabaseId
  )}/documents/${encodeURIComponent(collectionPath)}/${encodeURIComponent(docId)}`;

  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, any> };
    if (!json.fields) return null;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      out[k] = parseFirestoreAnyValue(v);
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Server-only aggregate count of active registered customer accounts using Firestore
 * runAggregationQuery (COUNT). Reads zero PII (no names, emails, phones, or UIDs).
 * Returns null if service account credentials are not configured in this environment.
 */
export async function countActiveRegisteredCustomersAsServer(): Promise<number | null> {
  const creds = loadServiceAccountCredentials();
  if (!creds) return null;
  const accessToken = await getGoogleOAuthAccessToken(creds);
  if (!accessToken) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/databases/${encodeURIComponent(
    publicConfig.firestoreDatabaseId
  )}/documents:runAggregationQuery`;

  const runCount = async (structuredQuery: Record<string, any>): Promise<number | null> => {
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          structuredAggregationQuery: {
            aggregations: [{ alias: "cnt", count: {} }],
            structuredQuery,
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) return null;
      const rows = (await resp.json()) as Array<{
        result?: { aggregateFields?: { cnt?: { integerValue?: string } } };
      }>;
      const raw = rows?.[0]?.result?.aggregateFields?.cnt?.integerValue;
      const parsed = raw !== undefined ? Number(raw) : NaN;
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
    } catch {
      return null;
    }
  };

  const [totalCustomers, blockedCustomers] = await Promise.all([
    runCount({
      from: [{ collectionId: "users" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "role" },
          op: "EQUAL",
          value: { stringValue: "customer" },
        },
      },
    }),
    runCount({
      from: [{ collectionId: "users" }],
      where: {
        compositeFilter: {
          op: "AND",
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: "role" },
                op: "EQUAL",
                value: { stringValue: "customer" },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: "isBlocked" },
                op: "EQUAL",
                value: { booleanValue: true },
              },
            },
          ],
        },
      },
    }),
  ]);

  if (totalCustomers === null || blockedCustomers === null) return null;
  return Math.max(0, totalCustomers - blockedCustomers);
}

async function queryActiveAdminUserIds(
  accessToken: string,
  projectId: string
): Promise<string[]> {
  const uidSet = new Set<string>();

  // Include active admin devices from hot in-memory registry
  for (const [uid, devMap] of deviceRegistryByUser.entries()) {
    for (const dev of devMap.values()) {
      if (dev.isActive && dev.role === "admin") {
        uidSet.add(uid);
        break;
      }
    }
  }

  // Include active admin devices persisted in Firestore
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(publicConfig.firestoreDatabaseId)}/documents:runQuery`;

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "pushDevices" }],
          where: {
            compositeFilter: {
              op: "AND",
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: "role" },
                    op: "EQUAL",
                    value: { stringValue: "admin" },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: "isActive" },
                    op: "EQUAL",
                    value: { booleanValue: true },
                  },
                },
              ],
            },
          },
          limit: 50,
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (resp.ok) {
      const rows = (await resp.json()) as Array<{ document?: { fields?: Record<string, any> } }>;
      for (const row of rows) {
        const uid = String(parseFirestoreFieldVal(row.document?.fields?.userId) || "").trim();
        if (uid) uidSet.add(uid);
      }
    }
  } catch {
    // Fall back to in-memory admin list
  }

  return Array.from(uidSet);
}

/**
 * Fans out a push notification to every Platform Admin account with an active push device,
 * excluding any user IDs already notified (e.g., when the Admin is also the shop owner).
 */
export async function dispatchPushToAdmins(params: {
  excludeUserIds?: string[];
  buildPayload: (adminUserId: string) => PushPayloadSpec;
}): Promise<PushDispatchResult[]> {
  const creds = loadServiceAccountCredentials();
  if (!creds) return [];
  const accessToken = await getGoogleOAuthAccessToken(creds);
  if (!accessToken) return [];

  const excluded = new Set((params.excludeUserIds || []).filter(Boolean));
  const adminUids = (await queryActiveAdminUserIds(accessToken, creds.projectId)).filter(
    (uid) => !excluded.has(uid)
  );
  if (adminUids.length === 0) return [];

  return Promise.all(
    adminUids.map((adminUid) => dispatchPushNotification(params.buildPayload(adminUid)))
  );
}

async function deactivateDeviceInFirestore(
  deviceId: string,
  reason: string,
  accessToken: string,
  projectId: string
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(deviceId)) return;
  const nowIso = new Date().toISOString();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    publicConfig.firestoreDatabaseId
  )}/documents/pushDevices/${encodeURIComponent(
    deviceId
  )}?updateMask.fieldPaths=isActive&updateMask.fieldPaths=lastError&updateMask.fieldPaths=updatedAt`;

  try {
    await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          isActive: { booleanValue: false },
          lastError: { stringValue: sanitizePlainText(reason, 180) },
          updatedAt: { stringValue: nowIso },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Non-fatal cleanup
  }
}

/**
 * Ensures shared phones/browsers never leak push alerts to a previous account even if
 * the previous user did not click Logout before another user signed in.
 */
export async function deactivateOtherUsersWithTokenHashInFirestore(
  tokenHash: string,
  newUserId: string
): Promise<void> {
  if (!/^[a-f0-9]{32,128}$/i.test(tokenHash) || !newUserId) return;
  const creds = loadServiceAccountCredentials();
  if (!creds) return;
  const accessToken = await getGoogleOAuthAccessToken(creds);
  if (!accessToken) return;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/databases/${encodeURIComponent(publicConfig.firestoreDatabaseId)}/documents:runQuery`;

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "pushDevices" }],
          where: {
            compositeFilter: {
              op: "AND",
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: "tokenHash" },
                    op: "EQUAL",
                    value: { stringValue: tokenHash },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: "isActive" },
                    op: "EQUAL",
                    value: { booleanValue: true },
                  },
                },
              ],
            },
          },
          limit: 20,
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!resp.ok) return;
    const rows = (await resp.json()) as Array<{
      document?: { name?: string; fields?: Record<string, any> };
    }>;

    const cleanupTasks: Promise<void>[] = [];
    for (const row of rows) {
      const fields = row.document?.fields;
      const docName = row.document?.name || "";
      if (!fields || !docName) continue;
      const docUserId = String(parseFirestoreFieldVal(fields.userId) || "").trim();
      const docId = docName.split("/").pop() || "";
      if (docId && docUserId && docUserId !== newUserId) {
        unregisterDeviceInMemory(docUserId, { deviceId: docId });
        cleanupTasks.push(
          deactivateDeviceInFirestore(docId, "REASSIGNED_TO_NEW_ACCOUNT", accessToken, creds.projectId)
        );
      }
    }
    if (cleanupTasks.length > 0) {
      await Promise.allSettled(cleanupTasks);
    }
  } catch {
    // Non-fatal background cleanup
  }
}

async function checkFirestoreEventExists(
  eventId: string,
  accessToken: string,
  projectId: string
): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(eventId)) return false;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    publicConfig.firestoreDatabaseId
  )}/documents/pushEvents/${encodeURIComponent(eventId)}`;

  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    return resp.status === 200;
  } catch {
    return false;
  }
}

async function recordPushEventAudit(
  spec: PushPayloadSpec,
  result: PushDispatchResult,
  accessToken: string,
  projectId: string
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(spec.eventId)) return;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    publicConfig.firestoreDatabaseId
  )}/documents/pushEvents/${encodeURIComponent(spec.eventId)}`;

  try {
    await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          eventId: { stringValue: spec.eventId },
          eventType: { stringValue: spec.eventType },
          orderId: { stringValue: spec.orderId },
          shopId: { stringValue: spec.shopId },
          recipientUserId: { stringValue: spec.recipientUserId },
          recipientRole: { stringValue: spec.recipientRole },
          status: { stringValue: result.status },
          targetedDevices: { integerValue: String(result.targetedDevices) },
          deliveredCount: { integerValue: String(result.deliveredCount) },
          failedCount: { integerValue: String(result.failedCount) },
          errorCode: { stringValue: result.errorCode || "" },
          createdAt: { stringValue: new Date().toISOString() },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Audit write is best-effort and must never fail an order
  }
}

function isPermanentFcmTokenError(httpStatus: number, fcmErrorCode: string, message: string): boolean {
  if (httpStatus === 404) return true;
  const codeUpper = fcmErrorCode.toUpperCase();
  if (codeUpper === "UNREGISTERED" || codeUpper === "NOT_FOUND") return true;
  if (
    codeUpper === "INVALID_ARGUMENT" &&
    /registration token|not a valid fcm/i.test(message)
  ) {
    return true;
  }
  return false;
}

function isRetryableFcmError(httpStatus: number, fcmErrorCode: string): boolean {
  if (httpStatus === 429 || httpStatus >= 500) return true;
  const codeUpper = fcmErrorCode.toUpperCase();
  return codeUpper === "UNAVAILABLE" || codeUpper === "INTERNAL" || codeUpper === "QUOTA_EXCEEDED";
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendSingleFcmHttpV1Message(
  token: string,
  spec: PushPayloadSpec,
  accessToken: string,
  projectId: string
): Promise<{ ok: boolean; permanentTokenError?: boolean; errorCode?: string }> {
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/messages:send`;

  // Data-only payload prevents browser/OS double notification banners while
  // firebase-messaging-sw.js renders a single native notification with tag=eventId.
  const bodyPayload = {
    message: {
      token,
      data: {
        title: sanitizePlainText(spec.title, 120),
        body: sanitizePlainText(spec.body, 280),
        url: sanitizePushUrl(spec.url),
        orderId: sanitizePlainText(spec.orderId, 128),
        eventId: sanitizePlainText(spec.eventId, 128),
        eventType: spec.eventType,
        icon: spec.icon || "/pwa-192x192.png",
      },
      android: {
        priority: "HIGH",
      },
      webpush: {
        headers: {
          Urgency: "high",
          TTL: "86400",
        },
        fcm_options: {
          link: sanitizePushUrl(spec.url),
        },
      },
    },
  };

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(10_000),
      });

      if (resp.ok) {
        return { ok: true };
      }

      const errJson = (await resp.json().catch(() => ({}))) as {
        error?: {
          status?: string;
          message?: string;
          details?: Array<{ errorCode?: string }>;
        };
      };
      const fcmDetailCode =
        errJson.error?.details?.find((d) => typeof d.errorCode === "string")?.errorCode ||
        errJson.error?.status ||
        `HTTP_${resp.status}`;
      const errMessage = errJson.error?.message || "";

      if (isPermanentFcmTokenError(resp.status, fcmDetailCode, errMessage)) {
        return { ok: false, permanentTokenError: true, errorCode: fcmDetailCode };
      }

      if (attempt < maxAttempts && isRetryableFcmError(resp.status, fcmDetailCode)) {
        await sleep(300 * Math.pow(2, attempt - 1));
        continue;
      }

      return { ok: false, permanentTokenError: false, errorCode: fcmDetailCode };
    } catch {
      if (attempt < maxAttempts) {
        await sleep(300 * Math.pow(2, attempt - 1));
        continue;
      }
      return { ok: false, permanentTokenError: false, errorCode: "NETWORK_ERROR" };
    }
  }

  return { ok: false, permanentTokenError: false, errorCode: "UNKNOWN_ERROR" };
}

function pruneProcessedEventsIfNeeded() {
  if (processedEventIds.size <= 5000) return;
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const [k, ts] of processedEventIds.entries()) {
    if (ts < cutoff) processedEventIds.delete(k);
  }
}

export async function dispatchPushNotification(
  spec: PushPayloadSpec
): Promise<PushDispatchResult> {
  // 1. In-memory idempotency guard
  if (processedEventIds.has(spec.eventId)) {
    return {
      eventId: spec.eventId,
      status: "duplicate_skipped",
      targetedDevices: 0,
      deliveredCount: 0,
      failedCount: 0,
      deactivatedCount: 0,
    };
  }

  // 2. Load Service Account credentials (never blocks/throws if not yet configured)
  const creds = loadServiceAccountCredentials();
  if (!creds) {
    return {
      eventId: spec.eventId,
      status: "skipped_missing_credentials",
      targetedDevices: deviceRegistryByUser.get(spec.recipientUserId)?.size || 0,
      deliveredCount: 0,
      failedCount: 0,
      deactivatedCount: 0,
      errorCode: "MISSING_FIREBASE_SERVICE_ACCOUNT",
    };
  }

  const accessToken = await getGoogleOAuthAccessToken(creds);
  if (!accessToken) {
    return {
      eventId: spec.eventId,
      status: "failed",
      targetedDevices: 0,
      deliveredCount: 0,
      failedCount: 0,
      deactivatedCount: 0,
      errorCode: "OAUTH_TOKEN_FAILED",
    };
  }

  // 3. Durable Firestore idempotency check
  const alreadyRecorded = await checkFirestoreEventExists(
    spec.eventId,
    accessToken,
    creds.projectId
  );
  if (alreadyRecorded) {
    processedEventIds.set(spec.eventId, Date.now());
    pruneProcessedEventsIfNeeded();
    return {
      eventId: spec.eventId,
      status: "duplicate_skipped",
      targetedDevices: 0,
      deliveredCount: 0,
      failedCount: 0,
      deactivatedCount: 0,
    };
  }

  // Reserve in-memory immediately to block concurrent duplicate requests
  processedEventIds.set(spec.eventId, Date.now());
  pruneProcessedEventsIfNeeded();

  // 4. Gather all active devices for this recipient (Firestore + hot memory, deduplicated by tokenHash)
  const firestoreDevices = await queryFirestoreActiveDevices(
    spec.recipientUserId,
    accessToken,
    creds.projectId
  );
  const memoryDevices = Array.from(
    deviceRegistryByUser.get(spec.recipientUserId)?.values() || []
  ).filter((d) => d.isActive);

  const uniqueByHash = new Map<string, PushDeviceRecord>();
  for (const dev of [...firestoreDevices, ...memoryDevices]) {
    if (dev.token && !uniqueByHash.has(dev.tokenHash)) {
      uniqueByHash.set(dev.tokenHash, dev);
    }
  }
  const targetDevices = Array.from(uniqueByHash.values());

  if (targetDevices.length === 0) {
    const noDevResult: PushDispatchResult = {
      eventId: spec.eventId,
      status: "skipped_no_devices",
      targetedDevices: 0,
      deliveredCount: 0,
      failedCount: 0,
      deactivatedCount: 0,
    };
    await recordPushEventAudit(spec, noDevResult, accessToken, creds.projectId);
    return noDevResult;
  }

  // 5. Fan out across all active devices concurrently
  let deliveredCount = 0;
  let failedCount = 0;
  let deactivatedCount = 0;
  let lastErrorCode = "";

  await Promise.all(
    targetDevices.map(async (device) => {
      const outcome = await sendSingleFcmHttpV1Message(
        device.token,
        spec,
        accessToken,
        creds.projectId
      );
      if (outcome.ok) {
        deliveredCount += 1;
      } else {
        failedCount += 1;
        lastErrorCode = outcome.errorCode || "FCM_SEND_FAILED";
        if (outcome.permanentTokenError) {
          deactivatedCount += 1;
          unregisterDeviceInMemory(spec.recipientUserId, { deviceId: device.deviceId });
          await deactivateDeviceInFirestore(
            device.deviceId,
            outcome.errorCode || "UNREGISTERED",
            accessToken,
            creds.projectId
          );
        }
      }
    })
  );

  const finalStatus: PushDispatchResult["status"] =
    deliveredCount > 0 && failedCount === 0
      ? "sent"
      : deliveredCount > 0 && failedCount > 0
      ? "partial"
      : "failed";

  const result: PushDispatchResult = {
    eventId: spec.eventId,
    status: finalStatus,
    targetedDevices: targetDevices.length,
    deliveredCount,
    failedCount,
    deactivatedCount,
    errorCode: finalStatus === "sent" ? undefined : lastErrorCode || undefined,
  };

  await recordPushEventAudit(spec, result, accessToken, creds.projectId);
  return result;
}

// ---------- Business Payload Builders (VillageMart Existing Statuses Only) ----------

function shortOrderTag(orderId: string): string {
  return orderId.slice(-6).toUpperCase();
}

export function buildNewOrderShopOwnerPayload(params: {
  orderId: string;
  shopId: string;
  shopOwnerId: string;
  customerName: string;
  itemCount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
}): PushPayloadSpec {
  const shortId = shortOrderTag(params.orderId);
  const cust = sanitizePlainText(params.customerName || "Customer", 48) || "Customer";
  const count = Math.max(1, Number(params.itemCount || 1));
  const amt = Number(params.totalAmount || 0).toFixed(0);
  const payLabel =
    params.paymentMethod === "cod"
      ? "COD"
      : params.paymentMethod === "wallet"
      ? "Wallet Paid"
      : params.paymentStatus === "verified"
      ? "UPI Verified"
      : "UPI Paid";

  return {
    eventId: makePushEventId(["order_created", params.orderId, "shopkeeper"]),
    eventType: "order_created",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.shopOwnerId,
    recipientRole: "shopkeeper",
    title: "Village Mart – New Order Received! 🛒",
    body: `Order #${shortId} • ${cust} • ${count} ${count === 1 ? "item" : "items"} • ₹${amt} (${payLabel}). Tap to view & accept.`,
    url: `/shopkeeper/orders?orderId=${encodeURIComponent(params.orderId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildNewOrderCustomerPayload(params: {
  orderId: string;
  shopId: string;
  customerId: string;
  shopName: string;
  totalAmount: number;
  paymentMethod?: string;
  paymentStatus?: string;
}): PushPayloadSpec {
  const shortId = shortOrderTag(params.orderId);
  const shop = sanitizePlainText(params.shopName || "Village Shop", 48) || "Village Shop";
  const amt = Number(params.totalAmount || 0).toFixed(0);
  const method = String(params.paymentMethod || "").toLowerCase();
  const payStatus = String(params.paymentStatus || "").toLowerCase();
  const isQrPending =
    method === "qr" && payStatus !== "verified" && payStatus !== "paid";

  return {
    eventId: makePushEventId(["order_created", params.orderId, "customer"]),
    eventType: isQrPending ? "payment_pending" : "order_created",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.customerId,
    recipientRole: "customer",
    title: isQrPending
      ? "Village Mart – Order Placed (Payment Pending)"
      : "Village Mart – Order Placed Successfully",
    body: isQrPending
      ? `Order #${shortId} with ${shop} for ₹${amt} is placed. Payment verification is pending.`
      : `Order #${shortId} with ${shop} for ₹${amt} has been placed.`,
    url: `/customer/orders?orderId=${encodeURIComponent(params.orderId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildOrderStatusCustomerPayload(params: {
  orderId: string;
  shopId: string;
  customerId: string;
  shopName: string;
  status: string;
}): PushPayloadSpec | null {
  const shortId = shortOrderTag(params.orderId);
  const shop = sanitizePlainText(params.shopName || "Village Shop", 48) || "Village Shop";
  const status = String(params.status || "").toLowerCase();

  let title = "";
  let body = "";

  if (status === "accepted") {
    title = "Village Mart – Order Accepted ✅";
    body = `Order #${shortId} has been accepted by ${shop} and is being prepared.`;
  } else if (status === "shipped") {
    title = "Village Mart – Out for Delivery 🚚";
    body = `Order #${shortId} from ${shop} is out for delivery!`;
  } else if (status === "delivered") {
    title = "Village Mart – Order Delivered 🎉";
    body = `Order #${shortId} from ${shop} has been delivered. Thank you for shopping!`;
  } else if (status === "rejected") {
    title = "Village Mart – Order Update";
    body = `Order #${shortId} could not be fulfilled by ${shop}. Tap for details.`;
  } else if (status === "cancelled") {
    title = "Village Mart – Order Cancelled";
    body = `Order #${shortId} with ${shop} was cancelled.`;
  } else {
    return null;
  }

  return {
    eventId: makePushEventId(["order_status", params.orderId, status, "customer"]),
    eventType: "order_status_changed",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.customerId,
    recipientRole: "customer",
    title,
    body,
    url: `/customer/orders?orderId=${encodeURIComponent(params.orderId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildCustomerCancelledShopOwnerPayload(params: {
  orderId: string;
  shopId: string;
  shopOwnerId: string;
  customerName: string;
  totalAmount: number;
}): PushPayloadSpec {
  const shortId = shortOrderTag(params.orderId);
  const cust = sanitizePlainText(params.customerName || "Customer", 48) || "Customer";
  const amt = Number(params.totalAmount || 0).toFixed(0);

  return {
    eventId: makePushEventId(["order_status", params.orderId, "cancelled", "shopkeeper"]),
    eventType: "order_status_changed",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.shopOwnerId,
    recipientRole: "shopkeeper",
    title: "Village Mart – Order Cancelled",
    body: `${cust} cancelled Order #${shortId} (₹${amt}).`,
    url: `/shopkeeper/orders?orderId=${encodeURIComponent(params.orderId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildPaymentStatusCustomerPayload(params: {
  orderId: string;
  shopId: string;
  customerId: string;
  shopName: string;
  approved: boolean;
}): PushPayloadSpec {
  const shortId = shortOrderTag(params.orderId);
  const shop = sanitizePlainText(params.shopName || "Village Shop", 48) || "Village Shop";

  return {
    eventId: makePushEventId([
      params.approved ? "payment_verified" : "payment_rejected",
      params.orderId,
      "customer",
    ]),
    eventType: params.approved ? "payment_verified" : "payment_rejected",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.customerId,
    recipientRole: "customer",
    title: params.approved
      ? "Village Mart – Payment Verified ✅"
      : "Village Mart – Payment Needs Attention",
    body: params.approved
      ? `Your payment for Order #${shortId} at ${shop} has been verified.`
      : `Payment verification for Order #${shortId} at ${shop} was rejected. Tap to review.`,
    url: `/customer/orders?orderId=${encodeURIComponent(params.orderId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildWalletRefundCustomerPayload(params: {
  orderId: string;
  shopId: string;
  customerId: string;
  amount: number;
}): PushPayloadSpec {
  const shortId = shortOrderTag(params.orderId);
  const amt = Math.max(0, Number(params.amount || 0)).toFixed(0);

  return {
    eventId: makePushEventId(["wallet_refund", params.orderId, "customer"]),
    eventType: "wallet_refund_completed",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.customerId,
    recipientRole: "customer",
    title: "Village Mart – Wallet Refund Completed",
    body: `₹${amt} for Order #${shortId} has been refunded to your Smart Wallet.`,
    url: "/customer/referrals",
    icon: "/pwa-192x192.png",
  };
}

export function buildWalletCreditedCustomerPayload(params: {
  transactionId: string;
  customerId: string;
  amount: number;
}): PushPayloadSpec {
  const amt = Math.max(0, Number(params.amount || 0)).toFixed(0);

  return {
    eventId: makePushEventId(["wallet_credit", params.transactionId, "customer"]),
    eventType: "wallet_credited",
    orderId: "",
    shopId: "",
    recipientUserId: params.customerId,
    recipientRole: "customer",
    title: "Village Mart – Smart Wallet Credited",
    body: `₹${amt} has been added to your Smart Wallet. Tap to view your balance.`,
    url: "/customer/referrals",
    icon: "/pwa-192x192.png",
  };
}

export function buildReferralRewardCustomerPayload(params: {
  referralId: string;
  orderId: string;
  shopId: string;
  shopName: string;
  recipientUserId: string;
  rewardRole: "referrer" | "new_customer";
  amount: number;
}): PushPayloadSpec {
  const shop = sanitizePlainText(params.shopName || "Village Shop", 48) || "Village Shop";
  const amt = Math.max(0, Number(params.amount || 0)).toFixed(0);
  const isReferrer = params.rewardRole === "referrer";

  return {
    eventId: makePushEventId(["referral_reward", params.referralId, params.rewardRole]),
    eventType: "referral_reward_credited",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.recipientUserId,
    recipientRole: "customer",
    title: isReferrer
      ? "Village Mart – Referral Reward Credited"
      : "Village Mart – Welcome Bonus Credited",
    body: isReferrer
      ? `₹${amt} referral reward credited to your Smart Wallet after delivery at ${shop}.`
      : `₹${amt} welcome referral bonus credited to your Smart Wallet after your order at ${shop}.`,
    url: "/customer/referrals",
    icon: "/pwa-192x192.png",
  };
}

const SUPPORT_STATUS_LABELS: Record<string, string> = {
  submitted: "Submitted",
  under_review: "Under Review",
  in_progress: "In Progress",
  waiting_for_customer: "Waiting for Your Reply",
  resolved: "Resolved",
  closed: "Closed",
};

export function buildSupportReplyCustomerPayload(params: {
  ticketId: string;
  ticketNumber: string;
  messageId: string;
  orderId: string;
  shopId: string;
  customerId: string;
  senderRole: "admin" | "shopkeeper";
  ticketStatus: string;
  previewText: string;
}): PushPayloadSpec {
  const ticketTag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const status = String(params.ticketStatus || "").toLowerCase();
  const isShopkeeper = params.senderRole === "shopkeeper";
  const snippet = sanitizePlainText(params.previewText || "", 120);

  const title =
    status === "waiting_for_customer"
      ? `Action Needed: Ticket ${ticketTag}`
      : isShopkeeper
      ? `Shop Owner Reply: Ticket ${ticketTag}`
      : `Support Reply: Ticket ${ticketTag}`;

  const body = snippet || "You have a new reply on your support ticket. Tap to view.";

  return {
    eventId: makePushEventId(["support_reply", params.ticketId, params.messageId, "customer"]),
    eventType: "support_reply",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.customerId,
    recipientRole: "customer",
    title,
    body,
    url: `/customer/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildSupportStatusCustomerPayload(params: {
  ticketId: string;
  ticketNumber: string;
  orderId: string;
  shopId: string;
  customerId: string;
  status: string;
  activityKey: string;
}): PushPayloadSpec {
  const ticketTag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const statusKey = String(params.status || "under_review").toLowerCase();
  const statusLabel = SUPPORT_STATUS_LABELS[statusKey] || "Updated";

  return {
    eventId: makePushEventId([
      "support_status",
      params.ticketId,
      statusKey,
      params.activityKey,
      "customer",
    ]),
    eventType: "support_status_changed",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.customerId,
    recipientRole: "customer",
    title: `Village Mart – Ticket ${ticketTag}: ${statusLabel}`,
    body: `Your support ticket ${ticketTag} status is now ${statusLabel}. Tap for details.`,
    url: `/customer/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildShopTicketCreatedPayload(params: {
  ticketId: string;
  ticketNumber: string;
  orderId: string;
  shopId: string;
  shopOwnerUid: string;
  customerName: string;
  subject: string;
}): PushPayloadSpec {
  const ticketTag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const cust = sanitizePlainText(params.customerName || "Customer", 48) || "Customer";
  const subj = sanitizePlainText(params.subject || "Support request", 100) || "Support request";

  return {
    eventId: makePushEventId(["shop_ticket_new", params.ticketId, params.shopOwnerUid]),
    eventType: "shop_support_ticket_created",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.shopOwnerUid,
    recipientRole: "shopkeeper",
    title: `Village Mart – New Ticket ${ticketTag}`,
    body: `${cust}: ${subj}`,
    url: `/shopkeeper/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildShopTicketCustomerReplyPayload(params: {
  ticketId: string;
  ticketNumber: string;
  messageId: string;
  orderId: string;
  shopId: string;
  shopOwnerUid: string;
  customerName: string;
  previewText: string;
}): PushPayloadSpec {
  const ticketTag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const cust = sanitizePlainText(params.customerName || "Customer", 48) || "Customer";
  const snippet = sanitizePlainText(params.previewText || "", 110);

  return {
    eventId: makePushEventId([
      "shop_ticket_reply",
      params.ticketId,
      params.messageId,
      params.shopOwnerUid,
    ]),
    eventType: "shop_support_reply",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.shopOwnerUid,
    recipientRole: "shopkeeper",
    title: `Customer Reply: Ticket ${ticketTag}`,
    body: snippet ? `${cust}: ${snippet}` : `${cust} sent a new reply on ticket ${ticketTag}.`,
    url: `/shopkeeper/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildShopTicketReopenedPayload(params: {
  ticketId: string;
  ticketNumber: string;
  orderId: string;
  shopId: string;
  shopOwnerUid: string;
  customerName: string;
  activityKey: string;
}): PushPayloadSpec {
  const ticketTag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const cust = sanitizePlainText(params.customerName || "Customer", 48) || "Customer";

  return {
    eventId: makePushEventId([
      "shop_ticket_reopen",
      params.ticketId,
      params.activityKey,
      params.shopOwnerUid,
    ]),
    eventType: "shop_support_reopened",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.shopOwnerUid,
    recipientRole: "shopkeeper",
    title: `Ticket Reopened: ${ticketTag}`,
    body: `${cust} reopened ticket ${ticketTag}. Tap to review & respond.`,
    url: `/shopkeeper/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildShopTicketAssignedPayload(params: {
  ticketId: string;
  ticketNumber: string;
  orderId: string;
  shopId: string;
  shopOwnerUid: string;
  subject: string;
  activityKey: string;
}): PushPayloadSpec {
  const ticketTag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const subj = sanitizePlainText(params.subject || "Customer ticket", 100) || "Customer ticket";

  return {
    eventId: makePushEventId([
      "shop_ticket_assign",
      params.ticketId,
      params.activityKey,
      params.shopOwnerUid,
    ]),
    eventType: "shop_support_assigned",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.shopOwnerUid,
    recipientRole: "shopkeeper",
    title: `Assigned Support Ticket: ${ticketTag}`,
    body: `Admin routed "${subj}" to your shop for follow-up.`,
    url: `/shopkeeper/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildShopLowStockPayload(params: {
  orderId: string;
  shopId: string;
  shopOwnerUid: string;
  productId: string;
  productName: string;
  remainingCount: number;
}): PushPayloadSpec {
  const prod = sanitizePlainText(params.productName || "Product", 64) || "Product";
  const count = Math.max(0, Math.floor(Number(params.remainingCount || 0)));
  const isOut = count <= 0;

  return {
    eventId: makePushEventId([
      isOut ? "shop_oos" : "shop_low_stock",
      params.orderId,
      params.productId,
    ]),
    eventType: isOut ? "shop_out_of_stock" : "shop_low_stock",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.shopOwnerUid,
    recipientRole: "shopkeeper",
    title: isOut
      ? `Village Mart – Out of Stock: ${prod}`
      : `Village Mart – Low Stock Alert: ${prod}`,
    body: isOut
      ? `${prod} is now out of stock (0 left). Tap to update inventory.`
      : `Only ${count} left in stock for ${prod}. Tap to restock.`,
    url: "/shopkeeper/products",
    icon: "/pwa-192x192.png",
  };
}

export function buildShopApprovalChangedPayload(params: {
  shopId: string;
  shopOwnerUid: string;
  shopName: string;
  isApproved: boolean;
  bucketKey: string;
}): PushPayloadSpec {
  const shop = sanitizePlainText(params.shopName || "Your shop", 60) || "Your shop";

  return {
    eventId: makePushEventId([
      "shop_approval",
      params.shopId,
      params.isApproved ? "approved" : "paused",
      params.bucketKey,
    ]),
    eventType: "shop_approval_changed",
    orderId: "",
    shopId: params.shopId,
    recipientUserId: params.shopOwnerUid,
    recipientRole: "shopkeeper",
    title: params.isApproved
      ? "Village Mart – Shop Approved ✅"
      : "Village Mart – Shop Approval Paused",
    body: params.isApproved
      ? `${shop} is now verified and live for village customers.`
      : `${shop} was paused by an administrator. Open dashboard for details.`,
    url: "/shopkeeper",
    icon: "/pwa-192x192.png",
  };
}

export function buildAdminNewOrderPayload(params: {
  adminUserId: string;
  orderId: string;
  shopId: string;
  shopName: string;
  customerName: string;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
}): PushPayloadSpec {
  const shortId = shortOrderTag(params.orderId);
  const shop = sanitizePlainText(params.shopName || "Village Shop", 40) || "Village Shop";
  const cust = sanitizePlainText(params.customerName || "Customer", 40) || "Customer";
  const amt = Number(params.totalAmount || 0).toFixed(0);
  const isQrPending =
    String(params.paymentMethod || "").toLowerCase() === "qr" &&
    String(params.paymentStatus || "").toLowerCase() !== "verified" &&
    String(params.paymentStatus || "").toLowerCase() !== "paid";

  return {
    eventId: makePushEventId([
      isQrPending ? "admin_pay_pending" : "admin_order_new",
      params.orderId,
      params.adminUserId,
    ]),
    eventType: isQrPending ? "admin_payment_pending" : "admin_new_order",
    orderId: params.orderId,
    shopId: params.shopId,
    recipientUserId: params.adminUserId,
    recipientRole: "admin",
    title: isQrPending
      ? `Admin Alert – Payment Pending (#${shortId})`
      : `Admin Alert – New Order (#${shortId})`,
    body: isQrPending
      ? `${shop} • ${cust} • ₹${amt} (QR payment awaiting verification).`
      : `${shop} • ${cust} • ₹${amt} placed across Village Mart.`,
    url: isQrPending ? "/admin/payments" : "/admin/analytics",
    icon: "/pwa-192x192.png",
  };
}

export function buildAdminSuspiciousPaymentPayload(params: {
  adminUserId: string;
  alertId: string;
  orderId: string;
  shopId: string;
  shopName: string;
  orderAmount: number;
  severity: string;
}): PushPayloadSpec {
  const shop = sanitizePlainText(params.shopName || "Village Shop", 44) || "Village Shop";
  const amt = Number(params.orderAmount || 0).toFixed(0);
  const sev = sanitizePlainText(params.severity || "high", 16).toUpperCase();

  return {
    eventId: makePushEventId(["admin_susp_pay", params.alertId, params.adminUserId]),
    eventType: "admin_suspicious_payment",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.adminUserId,
    recipientRole: "admin",
    title: `Admin Alert – Suspicious Payment (${sev})`,
    body: `${shop} • ₹${amt} flagged for manual review. Open Payments to inspect.`,
    url: "/admin/payments",
    icon: "/pwa-192x192.png",
  };
}

export function buildAdminNewUserPayload(params: {
  adminUserId: string;
  newUserId: string;
  userName: string;
  userRole: "customer" | "shopkeeper";
  shopName?: string;
}): PushPayloadSpec {
  const name = sanitizePlainText(params.userName || "New member", 48) || "New member";
  const isShop = params.userRole === "shopkeeper";
  const shop = sanitizePlainText(params.shopName || `${name}'s Shop`, 48) || "New Shop";

  return {
    eventId: makePushEventId([
      isShop ? "admin_shop_req" : "admin_new_user",
      params.newUserId,
      params.adminUserId,
    ]),
    eventType: isShop ? "admin_shop_approval_request" : "admin_new_user",
    orderId: "",
    shopId: isShop ? params.newUserId : "",
    recipientUserId: params.adminUserId,
    recipientRole: "admin",
    title: isShop
      ? "Admin Alert – New Shop Approval Request"
      : "Admin Alert – New Customer Registered",
    body: isShop
      ? `${shop} (${name}) is waiting for your approval to go live.`
      : `${name} joined Village Mart as a new customer.`,
    url: isShop ? "/admin/shops" : "/admin",
    icon: "/pwa-192x192.png",
  };
}

export function buildAdminSupportTicketPayload(params: {
  adminUserId: string;
  ticketId: string;
  ticketNumber: string;
  orderId: string;
  shopId: string;
  customerName: string;
  priority: string;
  subject: string;
}): PushPayloadSpec {
  const tag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const cust = sanitizePlainText(params.customerName || "Customer", 40) || "Customer";
  const prio = String(params.priority || "normal").toLowerCase();
  const isHigh = prio === "high" || prio === "urgent";
  const subj = sanitizePlainText(params.subject || "Support request", 90) || "Support request";

  return {
    eventId: makePushEventId(["admin_ticket_new", params.ticketId, params.adminUserId]),
    eventType: "admin_support_ticket",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.adminUserId,
    recipientRole: "admin",
    title: isHigh
      ? `Admin Alert – Priority Ticket ${tag}`
      : `Admin Alert – New Ticket ${tag}`,
    body: `${cust}: ${subj}`,
    url: `/admin/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildAdminSupportEscalatedPayload(params: {
  adminUserId: string;
  ticketId: string;
  ticketNumber: string;
  orderId: string;
  shopId: string;
  subject: string;
  activityKey: string;
}): PushPayloadSpec {
  const tag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const subj = sanitizePlainText(params.subject || "Customer ticket", 90) || "Customer ticket";

  return {
    eventId: makePushEventId([
      "admin_ticket_esc",
      params.ticketId,
      params.activityKey,
      params.adminUserId,
    ]),
    eventType: "admin_support_escalated",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.adminUserId,
    recipientRole: "admin",
    title: `Admin Alert – Escalated Ticket ${tag}`,
    body: `"${subj}" was escalated for urgent admin attention.`,
    url: `/admin/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildAdminSupportReplyPayload(params: {
  adminUserId: string;
  ticketId: string;
  ticketNumber: string;
  messageId: string;
  orderId: string;
  shopId: string;
  customerName: string;
  previewText: string;
}): PushPayloadSpec {
  const tag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const cust = sanitizePlainText(params.customerName || "Customer", 40) || "Customer";
  const snippet = sanitizePlainText(params.previewText || "", 100);

  return {
    eventId: makePushEventId([
      "admin_ticket_reply",
      params.ticketId,
      params.messageId,
      params.adminUserId,
    ]),
    eventType: "admin_support_reply",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.adminUserId,
    recipientRole: "admin",
    title: `Admin Alert – Reply on Ticket ${tag}`,
    body: snippet ? `${cust}: ${snippet}` : `${cust} replied on ticket ${tag}.`,
    url: `/admin/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function buildAdminSupportReopenedPayload(params: {
  adminUserId: string;
  ticketId: string;
  ticketNumber: string;
  orderId: string;
  shopId: string;
  customerName: string;
  activityKey: string;
}): PushPayloadSpec {
  const tag = sanitizePlainText(params.ticketNumber || "Ticket", 32) || "Ticket";
  const cust = sanitizePlainText(params.customerName || "Customer", 40) || "Customer";

  return {
    eventId: makePushEventId([
      "admin_ticket_reopen",
      params.ticketId,
      params.activityKey,
      params.adminUserId,
    ]),
    eventType: "admin_support_reopened",
    orderId: params.orderId || "",
    shopId: params.shopId || "",
    recipientUserId: params.adminUserId,
    recipientRole: "admin",
    title: `Admin Alert – Ticket Reopened ${tag}`,
    body: `${cust} reopened ticket ${tag}. Tap to review.`,
    url: `/admin/support?ticketId=${encodeURIComponent(params.ticketId)}`,
    icon: "/pwa-192x192.png",
  };
}

export function getRegisteredDeviceCountForTesting(userId: string): number {
  return deviceRegistryByUser.get(userId)?.size || 0;
}

export function clearPushMemoryForTesting(): void {
  deviceRegistryByUser.clear();
  deviceOwnerByTokenHash.clear();
  processedEventIds.clear();
}
