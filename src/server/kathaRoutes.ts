import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";

export interface KathaRouteDeps {
  createRateLimiter: (bucketName: string, maxRequests: number, windowMs: number) => any;
  verifyFirebaseBearerToken: (
    req: Request
  ) => Promise<{ uid: string; email: string; idToken: string; phoneNumber?: string } | null>;
  fetchFirestoreDocument: (
    collectionPath: string,
    docId: string,
    idToken: string
  ) => Promise<Record<string, any> | null>;
  isVerifiedAdmin: (authUser: { uid: string; email: string; idToken: string }) => Promise<boolean>;
  signVerificationToken: (payload: Record<string, unknown>) => string;
  signingSecret: string;
  roundRupees: (val: number) => number;
  normalizeUtr: (raw: string) => string;
  isValidPlausibleUtr: (raw: string, hint?: string) => boolean;
  makeUtrClaimDocId: (utr: string) => string;
  makeHashClaimDocId: (sha256Hex: string) => string;
}

function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function isValidFirestoreId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

interface LoadedFirebaseConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

let cachedFirebaseConfig: LoadedFirebaseConfig | null = null;
function getFirebaseConfig(): LoadedFirebaseConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
  const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  cachedFirebaseConfig = {
    projectId: String(parsed.projectId || ""),
    firestoreDatabaseId: String(parsed.firestoreDatabaseId || ""),
  };
  return cachedFirebaseConfig;
}

function toFirestoreRestValue(val: any): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { doubleValue: 0 };
    if (Number.isInteger(val) && Number.isSafeInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreRestValue(item)) } };
  }
  if (typeof val === "object") {
    return { mapValue: { fields: toFirestoreRestFields(val as Record<string, any>) } };
  }
  return { stringValue: String(val) };
}

function toFirestoreRestFields(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    out[k] = toFirestoreRestValue(v);
  }
  return out;
}

async function fetchRawFirestoreRestDoc(
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<{ status: number; updateTime?: string; rawFields?: Record<string, any>; error?: string }> {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(collectionPath) || !isValidFirestoreId(docId)) {
    return { status: 400, error: "Invalid document reference." };
  }
  const cfg = getFirebaseConfig();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/${encodeURIComponent(
    collectionPath
  )}/${encodeURIComponent(docId)}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return { status: resp.status, error: String(json?.error?.message || resp.statusText || "") };
  }
  return {
    status: resp.status,
    updateTime: typeof json?.updateTime === "string" ? json.updateTime : undefined,
    rawFields: json?.fields && typeof json.fields === "object" ? json.fields : {},
  };
}

function inspectRawKathaRecordFields(rawFields: Record<string, any>, recordId: string): string[] {
  const issues: string[] = [];
  const valType = (v: any) => (v && typeof v === "object" ? Object.keys(v)[0] || "empty" : "missing");
  const asStr = (k: string): string | null =>
    rawFields[k] && typeof rawFields[k].stringValue === "string" ? rawFields[k].stringValue : null;
  const asNum = (k: string): number | null => {
    const f = rawFields[k];
    if (!f || typeof f !== "object") return null;
    if ("integerValue" in f) return Number(f.integerValue);
    if ("doubleValue" in f) return Number(f.doubleValue);
    return null;
  };
  const checkOptStr = (k: string, maxLen: number) => {
    const f = rawFields[k];
    if (!f || "nullValue" in f) return;
    const s = asStr(k);
    if (s === null || s.length > maxLen) issues.push(`rec.${k}:${valType(f)}`);
  };
  const checkOptNum = (k: string, nonNeg: boolean) => {
    const f = rawFields[k];
    if (!f || "nullValue" in f) return;
    const n = asNum(k);
    if (n === null || !Number.isFinite(n) || (nonNeg && n < 0)) issues.push(`rec.${k}:${valType(f)}`);
  };

  if (asStr("recordId") !== recordId || !isValidFirestoreId(String(asStr("recordId") || ""))) {
    issues.push(`rec.recordId:${valType(rawFields.recordId)}`);
  }
  const kn = asStr("kathaNumber");
  if (kn === null || kn.length < 6 || kn.length > 64) issues.push(`rec.kathaNumber:${valType(rawFields.kathaNumber)}`);
  if (!isValidFirestoreId(String(asStr("shopId") || ""))) issues.push(`rec.shopId:${valType(rawFields.shopId)}`);
  if (!isValidFirestoreId(String(asStr("kathaCustomerId") || ""))) {
    issues.push(`rec.kathaCustomerId:${valType(rawFields.kathaCustomerId)}`);
  }
  const phone = asStr("normalizedPhone");
  if (phone === null || phone.length !== 10) issues.push(`rec.normalizedPhone:${valType(rawFields.normalizedPhone)}`);
  const statusVal = asStr("status");
  if (statusVal === null || !["open", "partial", "overdue"].includes(statusVal)) {
    issues.push(`rec.status:${valType(rawFields.status)}(${String(statusVal || "")})`);
  }
  for (const reqNum of [
    "totalCreditAmount",
    "totalCreditPaise",
    "totalPaidAmount",
    "totalPaidPaise",
    "remainingBalance",
    "remainingBalancePaise",
  ]) {
    const n = asNum(reqNum);
    if (n === null || !Number.isFinite(n) || n < 0) issues.push(`rec.${reqNum}:${valType(rawFields[reqNum])}`);
  }
  for (const [k, maxLen] of [
    ["shopName", 140],
    ["shopLocation", 300],
    ["shopLogoUrl", 150000],
    ["customerName", 120],
    ["nickname", 80],
    ["alternatePhone", 16],
    ["address", 300],
    ["registeredCustomerId", 128],
    ["linkApprovedBy", 128],
    ["dueDate", 20],
    ["firstPurchaseDateIst", 20],
    ["lastPurchaseDateIst", 20],
    ["lastPurchaseSummary", 260],
    ["lastPaymentDateIst", 20],
    ["closedBy", 128],
    ["closureNote", 300],
    ["notes", 500],
    ["suspiciousReason", 400],
    ["createdBy", 128],
  ] as const) {
    checkOptStr(k, maxLen);
  }
  for (const k of [
    "cashPaidAmount",
    "cashPaidPaise",
    "onlineVerifiedAmount",
    "onlineVerifiedPaise",
    "itemsCount",
    "purchasesCount",
    "paymentsCount",
    "adjustmentsCount",
  ]) {
    checkOptNum(k, true);
  }
  checkOptNum("totalAdjustmentAmount", false);
  checkOptNum("totalAdjustmentPaise", false);
  checkOptNum("linkedAtMs", false);
  checkOptNum("dueAtMs", false);
  const cl = rawFields.creditLimit;
  if (cl && !("nullValue" in cl)) {
    const n = asNum("creditLimit");
    if (n === null || !Number.isFinite(n) || n < 0 || n > 5000000) issues.push(`rec.creditLimit:${valType(cl)}`);
  }
  const ls = rawFields.linkStatus;
  if (ls && !("nullValue" in ls)) {
    const s = asStr("linkStatus");
    if (!s || !["linked_registered", "walkin", "claimed_verified"].includes(s)) {
      issues.push(`rec.linkStatus:${valType(ls)}(${String(s || "")})`);
    }
  }
  const susp = rawFields.isSuspicious;
  if (susp && !("nullValue" in susp) && !("booleanValue" in susp)) {
    issues.push(`rec.isSuspicious:${valType(susp)}`);
  }
  return issues;
}

function inspectRawKathaCustomerFields(
  rawFields: Record<string, any>,
  expectedCustomerId: string,
  expectedShopId: string,
  expectedPhone: string,
  prefix: string = "cust"
): string[] {
  const issues: string[] = [];
  const valType = (v: any) => (v && typeof v === "object" ? Object.keys(v)[0] || "empty" : "missing");
  const asStr = (k: string): string | null =>
    rawFields[k] && typeof rawFields[k].stringValue === "string" ? rawFields[k].stringValue : null;
  const asNum = (k: string): number | null => {
    const f = rawFields[k];
    if (!f || typeof f !== "object") return null;
    if ("integerValue" in f) return Number(f.integerValue);
    if ("doubleValue" in f) return Number(f.doubleValue);
    return null;
  };
  const checkOptStr = (k: string, maxLen: number) => {
    const f = rawFields[k];
    if (!f || "nullValue" in f) return;
    const s = asStr(k);
    if (s === null) issues.push(`${prefix}.${k}:${valType(f)}`);
    else if (s.length > maxLen) issues.push(`${prefix}.${k}:len${s.length}>${maxLen}`);
  };

  const cid = asStr("kathaCustomerId");
  if (cid !== expectedCustomerId || !isValidFirestoreId(String(cid || ""))) {
    issues.push(`${prefix}.kathaCustomerId:${cid === expectedCustomerId ? valType(rawFields.kathaCustomerId) : "mismatch"}`);
  }
  const sid = asStr("shopId");
  if (sid !== expectedShopId || !isValidFirestoreId(String(sid || ""))) {
    issues.push(`${prefix}.shopId:${sid === expectedShopId ? valType(rawFields.shopId) : "mismatch"}`);
  }
  const phone = asStr("normalizedPhone");
  if (phone === null || phone.length !== 10 || phone !== expectedPhone) {
    issues.push(`${prefix}.normalizedPhone:${phone === null ? valType(rawFields.normalizedPhone) : phone.length !== 10 ? `len${phone.length}` : "mismatch"}`);
  }
  for (const [k, maxLen] of [
    ["shopName", 140],
    ["alternatePhone", 16],
    ["customerName", 120],
    ["nickname", 80],
    ["address", 300],
    ["registeredCustomerId", 128],
    ["activeKathaRecordId", 128],
  ] as const) {
    checkOptStr(k, maxLen);
  }
  const trc = rawFields.totalRecordsCount;
  if (trc && !("nullValue" in trc)) {
    const n = asNum("totalRecordsCount");
    if (n === null || !Number.isFinite(n) || n < 0) issues.push(`${prefix}.totalRecordsCount:${valType(trc)}`);
  }
  return issues;
}

function inspectKathaOpenLockFields(
  rawFields: Record<string, any>,
  expectedLockId: string,
  expectedShopId: string,
  expectedCustomerId: string,
  expectedRecordId: string
): string[] {
  const issues: string[] = [];
  const asStr = (k: string): string | null =>
    rawFields[k] && typeof rawFields[k].stringValue === "string" ? rawFields[k].stringValue : null;
  if (!isValidFirestoreId(expectedLockId)) issues.push("lock.id:invalid");
  if (asStr("lockId") !== expectedLockId) issues.push("lock.lockId:mismatch");
  if (asStr("shopId") !== expectedShopId || !isValidFirestoreId(expectedShopId)) issues.push("lock.shopId:mismatch");
  if (asStr("kathaCustomerId") !== expectedCustomerId || !isValidFirestoreId(expectedCustomerId)) {
    issues.push("lock.kathaCustomerId:mismatch");
  }
  if (asStr("recordId") !== expectedRecordId || !isValidFirestoreId(expectedRecordId)) {
    issues.push("lock.recordId:mismatch");
  }
  if (expectedLockId !== `${expectedShopId}_${expectedCustomerId}`) issues.push("lock.formula:mismatch");
  const kn = asStr("kathaNumber");
  if (rawFields.kathaNumber && (kn === null || kn.length > 64)) issues.push("lock.kathaNumber:invalid");
  return issues;
}

function inspectKathaPurchaseFields(
  rawFields: Record<string, any>,
  expectedPurchaseId: string,
  expectedRecordId: string,
  expectedShopId: string,
  expectedCustomerId: string
): string[] {
  const issues: string[] = [];
  const asStr = (k: string): string | null =>
    rawFields[k] && typeof rawFields[k].stringValue === "string" ? rawFields[k].stringValue : null;
  const asNum = (k: string): number | null => {
    const f = rawFields[k];
    if (!f || typeof f !== "object") return null;
    if ("integerValue" in f) return Number(f.integerValue);
    if ("doubleValue" in f) return Number(f.doubleValue);
    return null;
  };
  if (asStr("purchaseId") !== expectedPurchaseId || !isValidFirestoreId(expectedPurchaseId)) {
    issues.push("pur.purchaseId:invalid");
  }
  if (asStr("recordId") !== expectedRecordId || !isValidFirestoreId(expectedRecordId)) {
    issues.push("pur.recordId:invalid");
  }
  if (asStr("shopId") !== expectedShopId || !isValidFirestoreId(expectedShopId)) {
    issues.push("pur.shopId:invalid");
  }
  if (asStr("kathaCustomerId") !== expectedCustomerId || !isValidFirestoreId(expectedCustomerId)) {
    issues.push("pur.kathaCustomerId:invalid");
  }
  const dateIst = asStr("dateIst");
  if (dateIst === null || dateIst.length > 20) issues.push("pur.dateIst:invalid");
  const itemsVal = rawFields.items?.arrayValue?.values;
  if (!Array.isArray(itemsVal) || itemsVal.length < 1 || itemsVal.length > 50 || !itemsVal[0]?.mapValue) {
    issues.push("pur.items:invalid");
  }
  const sub = asNum("subtotalAmount");
  const subP = asNum("subtotalPaise");
  if (sub === null || !Number.isFinite(sub) || sub <= 0) issues.push("pur.subtotalAmount:invalid");
  if (subP === null || !Number.isFinite(subP) || subP <= 0) issues.push("pur.subtotalPaise:invalid");
  for (const [k, maxLen] of [
    ["kathaNumber", 64],
    ["registeredCustomerId", 128],
    ["billReference", 80],
    ["billNote", 400],
    ["createdBy", 128],
  ] as const) {
    const f = rawFields[k];
    if (!f || "nullValue" in f) continue;
    const s = asStr(k);
    if (s === null || s.length > maxLen) issues.push(`pur.${k}:invalid`);
  }
  return issues;
}

function inspectKathaAuditLogFields(
  rawFields: Record<string, any>,
  expectedLogId: string,
  expectedShopId: string,
  expectedActorUid: string
): string[] {
  const issues: string[] = [];
  const asStr = (k: string): string | null =>
    rawFields[k] && typeof rawFields[k].stringValue === "string" ? rawFields[k].stringValue : null;
  if (asStr("logId") !== expectedLogId || !isValidFirestoreId(expectedLogId)) issues.push("log.logId:invalid");
  if (asStr("shopId") !== expectedShopId || !isValidFirestoreId(expectedShopId)) issues.push("log.shopId:invalid");
  if (asStr("actorUid") !== expectedActorUid || !isValidFirestoreId(expectedActorUid)) {
    issues.push("log.actorUid:mismatch");
  }
  for (const [k, maxLen] of [
    ["actorRole", 40],
    ["action", 80],
    ["summary", 400],
    ["recordId", 128],
    ["kathaNumber", 64],
    ["registeredCustomerId", 128],
    ["metadata", 1000],
    ["dateIst", 20],
  ] as const) {
    const f = rawFields[k];
    if (!f || "nullValue" in f) continue;
    const s = asStr(k);
    if (s === null || s.length > maxLen) issues.push(`log.${k}:invalid`);
  }
  return issues;
}

export function getIstDateString(dateMs: number = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(dateMs));
}

export function getIstDateTimeLabel(dateMs: number = Date.now()): string {
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(dateMs));
  return `${formatted} IST`;
}

function getIstCompactYymmdd(dateMs: number = Date.now()): string {
  return getIstDateString(dateMs).replace(/-/g, "").slice(2);
}

export function normalizeIndianMobile(raw: string): { ok: boolean; normalized: string } {
  const digits = String(raw || "").replace(/\D/g, "");
  let phone10 = digits;
  if (digits.length === 12 && digits.startsWith("91")) {
    phone10 = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    phone10 = digits.slice(1);
  }
  const ok = /^[6-9]\d{9}$/.test(phone10);
  return { ok, normalized: phone10 };
}

function toPaise(val: number): number {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n * 100));
}

function paiseToRupees(paise: number): number {
  return Math.round(Math.max(0, paise)) / 100;
}

function parseDueDateIstEndMs(dueDateStr?: string): number | null {
  const clean = String(dueDateStr || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const ms = Date.parse(`${clean}T23:59:59+05:30`);
  return Number.isFinite(ms) ? ms : null;
}

function computeNextKathaStatus(params: {
  remainingBalancePaise: number;
  totalPaidPaise: number;
  dueAtMs: number | null;
  nowMs?: number;
}): "open" | "partial" | "overdue" | "settled" {
  const nowMs = params.nowMs ?? Date.now();
  if (params.remainingBalancePaise <= 0) return "settled";
  if (params.dueAtMs && params.dueAtMs < nowMs) return "overdue";
  if (params.totalPaidPaise > 0) return "partial";
  return "open";
}

function makeKathaNumber(shopId: string, dateIst: string): string {
  const shopCode = (shopId.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 4) || "SHOP").padEnd(
    4,
    "X"
  );
  const yymmdd = dateIst.replace(/-/g, "").slice(2);
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `KTH-${shopCode}-${yymmdd}-${rand}`;
}

function maskEmail(email: string): string {
  const clean = String(email || "").trim();
  const idx = clean.indexOf("@");
  if (idx <= 1) return clean ? `***${clean.slice(Math.max(0, idx))}` : "";
  return `${clean[0]}***${clean.slice(idx)}`;
}

export function registerKathaRoutes(app: Express, deps: KathaRouteDeps) {
  const {
    createRateLimiter,
    verifyFirebaseBearerToken,
    fetchFirestoreDocument,
    isVerifiedAdmin,
    signVerificationToken,
    roundRupees,
  } = deps;

  async function requireVerifiedShopkeeperOrAdmin(
    req: Request,
    res: Response,
    requestedShopId?: string
  ): Promise<{
    authUser: { uid: string; email: string; idToken: string; phoneNumber?: string };
    shopId: string;
    isAdmin: boolean;
    callerProfile: Record<string, any> | null;
  } | null> {
    const authUser = await verifyFirebaseBearerToken(req);
    if (!authUser) {
      res.status(401).json({ error: "Authentication required." });
      return null;
    }

    const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
    if (callerProfile?.isBlocked === true) {
      res.status(403).json({
        code: "ACCOUNT_BLOCKED",
        error: "Your account is currently suspended.",
      });
      return null;
    }

    const admin = await isVerifiedAdmin(authUser);
    const cleanShopId = String(requestedShopId || authUser.uid).trim();
    if (!isValidFirestoreId(cleanShopId)) {
      res.status(400).json({ error: "Valid shopId is required." });
      return null;
    }

    if (!admin) {
      if (callerProfile?.role !== "shopkeeper" || cleanShopId !== authUser.uid) {
        res.status(403).json({
          code: "KATHA_ACCESS_DENIED",
          error: "Only the owning Shopkeeper can access this shop's Digital Katha records.",
        });
        return null;
      }
    }

    return { authUser, shopId: cleanShopId, isAdmin: admin, callerProfile };
  }

  // POST /api/katha/shopkeeper/lookup-customer
  // Identifies customer cleanly by normalized 10-digit Indian mobile within THIS shop only,
  // checks deterministic kathaOpenLocks sentinel, and safely checks registered customerLookupKeys.
  app.post(
    "/api/katha/shopkeeper/lookup-customer",
    createRateLimiter("katha-lookup-customer", 35, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const mobileRes = normalizeIndianMobile(req.body?.mobile || "");
        if (!mobileRes.ok) {
          res.status(400).json({
            code: "INVALID_MOBILE",
            error: "Enter a valid 10-digit Indian mobile number starting with 6–9.",
          });
          return;
        }

        const kathaCustomerId = `kc_${ctx.shopId}_${mobileRes.normalized}`.slice(0, 128);
        const lockId = `${ctx.shopId}_${kathaCustomerId}`.slice(0, 128);
        const phoneHashKey = `ph_${sha256Hex(`phone:${mobileRes.normalized}`).slice(0, 40)}`;

        const [existingKathaCustomer, openLockDoc, lookupKeyDoc] = await Promise.all([
          fetchFirestoreDocument("kathaCustomers", kathaCustomerId, ctx.authUser.idToken),
          fetchFirestoreDocument("kathaOpenLocks", lockId, ctx.authUser.idToken),
          fetchFirestoreDocument("customerLookupKeys", phoneHashKey, ctx.authUser.idToken),
        ]);

        let openRecord: Record<string, any> | null = null;
        if (openLockDoc?.recordId) {
          openRecord = await fetchFirestoreDocument(
            "kathaRecords",
            String(openLockDoc.recordId),
            ctx.authUser.idToken
          );
        }

        res.json({
          ok: true,
          normalizedPhone: mobileRes.normalized,
          kathaCustomerId,
          lockId,
          existingKathaCustomer: existingKathaCustomer
            ? {
                kathaCustomerId,
                customerName: existingKathaCustomer.customerName || "",
                nickname: existingKathaCustomer.nickname || "",
                alternatePhone: existingKathaCustomer.alternatePhone || "",
                address: existingKathaCustomer.address || "",
                registeredCustomerId: existingKathaCustomer.registeredCustomerId || "",
                totalRecordsCount: Number(existingKathaCustomer.totalRecordsCount || 0),
              }
            : null,
          hasOpenRecord: Boolean(openLockDoc && openRecord && openRecord.status !== "closed"),
          openRecord:
            openLockDoc && openRecord && openRecord.status !== "closed"
              ? {
                  recordId: String(openRecord.recordId || openLockDoc.recordId),
                  kathaNumber: String(openRecord.kathaNumber || ""),
                  status: String(openRecord.status || "open"),
                  remainingBalance: roundRupees(Number(openRecord.remainingBalance || 0)),
                  totalCreditAmount: roundRupees(Number(openRecord.totalCreditAmount || 0)),
                  totalPaidAmount: roundRupees(Number(openRecord.totalPaidAmount || 0)),
                  dueDate: String(openRecord.dueDate || ""),
                }
              : null,
          registeredMatch: lookupKeyDoc?.customerId
            ? {
                uid: String(lookupKeyDoc.customerId),
                displayName: String(lookupKeyDoc.displayName || "VillageMart Customer"),
                maskedHint: String(lookupKeyDoc.maskedHint || ""),
              }
            : null,
        });
      } catch {
        res.status(500).json({ error: "Unable to look up Katha customer right now." });
      }
    }
  );

  type ValidatedItemsSuccess = {
    ok: true;
    items: Array<{
      itemType: "product" | "custom";
      productId: string;
      productName: string;
      productImageUrl: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      lineTotal: number;
      lineTotalPaise: number;
    }>;
    subtotalPaise: number;
    subtotalAmount: number;
    summary: string;
  };
  type ValidatedItemsFailure = { ok: false; error: string };

  // Validate & compute line items authoritatively in integer paise
  async function validateAndPriceItems(
    rawItems: any[],
    shopId: string,
    idToken: string
  ): Promise<ValidatedItemsSuccess | ValidatedItemsFailure> {
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 50) {
      return { ok: false, error: "Provide between 1 and 50 purchase items." };
    }

    const validatedItems: Array<{
      itemType: "product" | "custom";
      productId: string;
      productName: string;
      productImageUrl: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      lineTotal: number;
      lineTotalPaise: number;
    }> = [];

    let subtotalPaise = 0;

    for (const item of rawItems) {
      const itemType: "product" | "custom" = item?.itemType === "product" ? "product" : "custom";
      const quantity = Number(item?.quantity || 0);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
        return { ok: false, error: "Every item must have a valid quantity greater than 0." };
      }

      let productId = String(item?.productId || "").trim().slice(0, 128);
      let productName = String(item?.productName || "").trim().slice(0, 120);
      let productImageUrl = "";
      let unit = String(item?.unit || "pcs").trim().slice(0, 24) || "pcs";
      let unitPrice = roundRupees(Number(item?.unitPrice || 0));

      if (itemType === "product" && productId && isValidFirestoreId(productId)) {
        const productDoc = await fetchFirestoreDocument("products", productId, idToken);
        if (!productDoc || String(productDoc.shopId || "") !== shopId) {
          return { ok: false, error: "Selected shop product does not belong to your shop." };
        }
        productName = productName || String(productDoc.name || "Shop Product").slice(0, 120);
        productImageUrl =
          typeof productDoc.imageUrl === "string" ? productDoc.imageUrl.slice(0, 500) : "";
        unit = unit || String(productDoc.unit || "pcs").slice(0, 24);
        if (!(unitPrice > 0)) {
          unitPrice = roundRupees(Number(productDoc.price || 0));
        }
      } else {
        productId = "";
      }

      if (!productName || productName.length < 1) {
        return { ok: false, error: "Every purchase item needs a name." };
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0.5 || unitPrice > 500000) {
        return { ok: false, error: `Invalid unit price for "${productName}".` };
      }

      const unitPricePaise = toPaise(unitPrice);
      const lineTotalPaise = Math.round(quantity * unitPricePaise);
      if (lineTotalPaise <= 0 || lineTotalPaise > 500000000) {
        return { ok: false, error: `Line total out of allowed bounds for "${productName}".` };
      }

      subtotalPaise += lineTotalPaise;
      validatedItems.push({
        itemType,
        productId,
        productName,
        productImageUrl,
        quantity: Math.round(quantity * 1000) / 1000,
        unit,
        unitPrice: paiseToRupees(unitPricePaise),
        lineTotal: paiseToRupees(lineTotalPaise),
        lineTotalPaise,
      });
    }

    const summary = validatedItems
      .slice(0, 3)
      .map((i) => `${i.quantity}${i.unit ? ` ${i.unit}` : ""} ${i.productName}`)
      .join(", ")
      .concat(validatedItems.length > 3 ? ` +${validatedItems.length - 3} more` : "")
      .slice(0, 240);

    return {
      ok: true,
      items: validatedItems,
      subtotalPaise,
      subtotalAmount: paiseToRupees(subtotalPaise),
      summary,
    };
  }

  // POST /api/katha/shopkeeper/create-record
  // Enforces 1 OPEN record per (shopId, customer), normalizes mobile, calculates optional initial bill.
  app.post(
    "/api/katha/shopkeeper/create-record",
    createRateLimiter("katha-create-record", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const {
          mobile,
          alternatePhone,
          customerName,
          nickname,
          address,
          registeredCustomerId,
          dueDate,
          creditLimit,
          notes,
          initialItems,
          billReference,
          billNote,
        } = req.body || {};

        const mobileRes = normalizeIndianMobile(mobile || "");
        if (!mobileRes.ok) {
          res.status(400).json({
            code: "INVALID_MOBILE",
            error: "A valid 10-digit mobile number is required to open a Katha record.",
          });
          return;
        }

        let cleanAltPhone = "";
        if (alternatePhone && String(alternatePhone).trim()) {
          const altRes = normalizeIndianMobile(String(alternatePhone));
          if (!altRes.ok) {
            res.status(400).json({ error: "Alternate phone must be a valid 10-digit mobile number." });
            return;
          }
          cleanAltPhone = altRes.normalized;
        }

        const kathaCustomerId = `kc_${ctx.shopId}_${mobileRes.normalized}`.slice(0, 128);
        const lockId = `${ctx.shopId}_${kathaCustomerId}`.slice(0, 128);

        // Enforce strict 1 OPEN record per customer per shop
        const existingLock = await fetchFirestoreDocument(
          "kathaOpenLocks",
          lockId,
          ctx.authUser.idToken
        );
        if (existingLock) {
          res.status(409).json({
            code: "DUPLICATE_OPEN_KATHA",
            error: `This customer already has an OPEN Katha record (${existingLock.kathaNumber || existingLock.recordId}) in your shop. Add purchases or close it first.`,
            existingRecordId: existingLock.recordId,
          });
          return;
        }

        const existingCust = await fetchFirestoreDocument(
          "kathaCustomers",
          kathaCustomerId,
          ctx.authUser.idToken
        );

        const shopDoc = await fetchFirestoreDocument("shops", ctx.shopId, ctx.authUser.idToken);
        const shopName = String(shopDoc?.name || "Village Shop").slice(0, 140);
        const shopLocation = String(shopDoc?.address || "").trim().slice(0, 200);
        const shopLogoUrl = String(shopDoc?.imageUrl || shopDoc?.logoUrl || "").trim().slice(0, 500);

        let parsedPurchase: ValidatedItemsSuccess | null = null;
        if (Array.isArray(initialItems) && initialItems.length > 0) {
          const check = await validateAndPriceItems(
            initialItems,
            ctx.shopId,
            ctx.authUser.idToken
          );
          if (!check.ok) {
            res.status(400).json({ error: (check as ValidatedItemsFailure).error });
            return;
          }
          parsedPurchase = check as ValidatedItemsSuccess;
        }

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const randHex = crypto.randomBytes(4).toString("hex").toLowerCase();
        const recordId = `krec_${nowMs.toString(36)}_${randHex}`;
        const kathaNumber = makeKathaNumber(ctx.shopId, dateIst);

        const subtotalPaise = parsedPurchase ? parsedPurchase.subtotalPaise : 0;
        const subtotalAmount = parsedPurchase ? parsedPurchase.subtotalAmount : 0;
        const dueAtMs = parseDueDateIstEndMs(dueDate);
        const cleanDueDate = dueAtMs ? String(dueDate).trim() : "";

        const resolvedLimit =
          creditLimit !== undefined && creditLimit !== null && Number(creditLimit) > 0
            ? roundRupees(Math.min(5000000, Number(creditLimit)))
            : null;

        if (resolvedLimit !== null && subtotalAmount > resolvedLimit) {
          res.status(400).json({
            code: "CREDIT_LIMIT_EXCEEDED",
            error: `Initial bill ₹${subtotalAmount} exceeds configured credit limit ₹${resolvedLimit}.`,
          });
          return;
        }

        const finalName =
          String(customerName || "").trim().slice(0, 120) ||
          String(existingCust?.customerName || "").trim().slice(0, 120) ||
          `Customer (${mobileRes.normalized.slice(-4)})`;
        const finalNickname =
          String(nickname || "").trim().slice(0, 80) ||
          String(existingCust?.nickname || "").trim().slice(0, 80);
        const finalAddress =
          String(address || "").trim().slice(0, 300) ||
          String(existingCust?.address || "").trim().slice(0, 300);
        const existingRegUid = String(existingCust?.registeredCustomerId || "").trim();
        let resolvedRegUid =
          (registeredCustomerId && isValidFirestoreId(String(registeredCustomerId))
            ? String(registeredCustomerId)
            : "") ||
          (existingRegUid && isValidFirestoreId(existingRegUid) ? existingRegUid : "");
        if (!resolvedRegUid) {
          const phoneHashKey = `ph_${sha256Hex(`phone:${mobileRes.normalized}`).slice(0, 40)}`;
          const lookupKeyDoc = await fetchFirestoreDocument(
            "customerLookupKeys",
            phoneHashKey,
            ctx.authUser.idToken
          );
          if (lookupKeyDoc?.customerId && isValidFirestoreId(String(lookupKeyDoc.customerId))) {
            resolvedRegUid = String(lookupKeyDoc.customerId);
          }
        }
        const finalRegUid = resolvedRegUid;

        const status = computeNextKathaStatus({
          remainingBalancePaise: subtotalPaise,
          totalPaidPaise: 0,
          dueAtMs,
          nowMs,
        });

        const purchaseId = parsedPurchase ? `kpur_${nowMs.toString(36)}_${randHex}` : "";

        const verificationToken = signVerificationToken({
          op: "create_katha",
          shopId: ctx.shopId,
          recordId,
          kathaNumber,
          kathaCustomerId,
          subtotalPaise,
          iat: nowMs,
        });

        const linkStatus = finalRegUid ? "linked_registered" : "walkin";
        res.json({
          ok: true,
          recordId,
          kathaNumber,
          lockId,
          kathaCustomerId,
          shopId: ctx.shopId,
          shopName,
          shopLocation,
          shopLogoUrl,
          normalizedPhone: mobileRes.normalized,
          alternatePhone: (cleanAltPhone || String(existingCust?.alternatePhone || "")).trim().slice(0, 16),
          customerName: finalName,
          nickname: finalNickname,
          address: finalAddress,
          registeredCustomerId: finalRegUid,
          linkStatus,
          linkedAtMs: finalRegUid ? nowMs : null,
          creditLimit: resolvedLimit,
          dueDate: cleanDueDate,
          dueAtMs,
          notes: String(notes || "").trim().slice(0, 500),
          status: status === "settled" ? "open" : status,
          dateIst,
          totalCreditAmount: subtotalAmount,
          totalCreditPaise: subtotalPaise,
          remainingBalance: subtotalAmount,
          remainingBalancePaise: subtotalPaise,
          initialPurchase: parsedPurchase
            ? {
                purchaseId,
                dateIst,
                billReference: String(billReference || "").trim().slice(0, 80),
                billNote: String(billNote || "").trim().slice(0, 400),
                items: parsedPurchase.items,
                subtotalAmount,
                subtotalPaise,
                summary: parsedPurchase.summary,
              }
            : null,
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not prepare Katha record." });
      }
    }
  );

  // POST /api/katha/shopkeeper/commit-create-record
  // Executes the atomic multi-document Create Katha Record commit via Firestore REST v1 using
  // the CALLER's own Firebase ID token (zero Admin SDK, 100% governed by firestore.rules).
  app.post(
    "/api/katha/shopkeeper/commit-create-record",
    createRateLimiter("katha-commit-create-record", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const {
          recordId,
          kathaNumber,
          lockId,
          kathaCustomerId,
          logId,
          mobile,
          alternatePhone,
          customerName,
          nickname,
          address,
          registeredCustomerId,
          dueDate,
          creditLimit,
          notes,
          initialItems,
          purchaseId,
          billReference,
          billNote,
        } = req.body || {};

        const cleanRecordId = String(recordId || "").trim();
        const cleanKathaNumber = String(kathaNumber || "").trim().slice(0, 64);
        const cleanLogId = String(logId || "").trim();
        if (
          !isValidFirestoreId(cleanRecordId) ||
          !isValidFirestoreId(cleanLogId) ||
          cleanKathaNumber.length < 6
        ) {
          res.status(400).json({ error: "Invalid Katha record identifiers." });
          return;
        }

        const mobileRes = normalizeIndianMobile(mobile || "");
        if (!mobileRes.ok) {
          res.status(400).json({
            code: "INVALID_MOBILE",
            error: "A valid 10-digit mobile number is required to open a Katha record.",
          });
          return;
        }

        let cleanAltPhone = "";
        if (alternatePhone && String(alternatePhone).trim()) {
          const altRes = normalizeIndianMobile(String(alternatePhone));
          if (!altRes.ok) {
            res.status(400).json({ error: "Alternate phone must be a valid 10-digit mobile number." });
            return;
          }
          cleanAltPhone = altRes.normalized;
        }

        const expectedCustomerId = `kc_${ctx.shopId}_${mobileRes.normalized}`.slice(0, 128);
        const expectedLockId = `${ctx.shopId}_${expectedCustomerId}`.slice(0, 128);
        if (
          (kathaCustomerId && String(kathaCustomerId) !== expectedCustomerId) ||
          (lockId && String(lockId) !== expectedLockId)
        ) {
          res.status(400).json({ error: "Katha customer/lock identifier mismatch." });
          return;
        }

        const [rawLock, existingLock, rawCust, existingCust, shopDoc] = await Promise.all([
          fetchRawFirestoreRestDoc("kathaOpenLocks", expectedLockId, ctx.authUser.idToken),
          fetchFirestoreDocument("kathaOpenLocks", expectedLockId, ctx.authUser.idToken),
          fetchRawFirestoreRestDoc("kathaCustomers", expectedCustomerId, ctx.authUser.idToken),
          fetchFirestoreDocument("kathaCustomers", expectedCustomerId, ctx.authUser.idToken),
          fetchFirestoreDocument("shops", ctx.shopId, ctx.authUser.idToken),
        ]);
        if (rawLock.status === 403) {
          res.status(403).json({
            code: "LOCK_READ_DENIED",
            error: "Unable to verify open Katha lock for this shop owner account.",
            diag: { stage: "read_lock", status: rawLock.status, uidMatch: ctx.shopId === ctx.authUser.uid, isAdmin: ctx.isAdmin },
          });
          return;
        }
        if (rawCust.status === 403) {
          res.status(403).json({
            code: "CUSTOMER_READ_DENIED",
            error: "Unable to verify existing Katha customer record for this shop owner account.",
            diag: { stage: "read_customer", status: rawCust.status, uidMatch: ctx.shopId === ctx.authUser.uid, isAdmin: ctx.isAdmin },
          });
          return;
        }
        if (existingLock) {
          res.status(409).json({
            code: "DUPLICATE_OPEN_KATHA",
            error: `This customer already has an OPEN Katha record (${existingLock.kathaNumber || existingLock.recordId}) in your shop.`,
            existingRecordId: existingLock.recordId,
          });
          return;
        }

        let parsedPurchase: ValidatedItemsSuccess | null = null;
        if (Array.isArray(initialItems) && initialItems.length > 0) {
          const check = await validateAndPriceItems(
            initialItems,
            ctx.shopId,
            ctx.authUser.idToken
          );
          if (!check.ok) {
            res.status(400).json({ error: (check as ValidatedItemsFailure).error });
            return;
          }
          parsedPurchase = check as ValidatedItemsSuccess;
        }

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const subtotalPaise = parsedPurchase ? parsedPurchase.subtotalPaise : 0;
        const subtotalAmount = parsedPurchase ? parsedPurchase.subtotalAmount : 0;
        const dueAtMs = parseDueDateIstEndMs(dueDate);
        const cleanDueDate = dueAtMs ? String(dueDate).trim() : "";
        const resolvedLimit =
          creditLimit !== undefined && creditLimit !== null && Number(creditLimit) > 0
            ? roundRupees(Math.min(5000000, Number(creditLimit)))
            : null;
        if (resolvedLimit !== null && subtotalAmount > resolvedLimit) {
          res.status(400).json({
            code: "CREDIT_LIMIT_EXCEEDED",
            error: `Initial bill ₹${subtotalAmount} exceeds configured credit limit ₹${resolvedLimit}.`,
          });
          return;
        }

        const shopName = String(shopDoc?.name || "Village Shop").slice(0, 140);
        const shopLocation = String(shopDoc?.address || "").trim().slice(0, 200);
        const shopLogoUrl = String(shopDoc?.imageUrl || shopDoc?.logoUrl || "").trim().slice(0, 500);
        const finalName =
          String(customerName || "").trim().slice(0, 120) ||
          String(existingCust?.customerName || "").trim().slice(0, 120) ||
          `Customer (${mobileRes.normalized.slice(-4)})`;
        const finalNickname =
          String(nickname || "").trim().slice(0, 80) ||
          String(existingCust?.nickname || "").trim().slice(0, 80);
        const finalAddress =
          String(address || "").trim().slice(0, 300) ||
          String(existingCust?.address || "").trim().slice(0, 300);
        const existingRegUid = String(existingCust?.registeredCustomerId || "").trim();
        const finalRegUid =
          (registeredCustomerId && isValidFirestoreId(String(registeredCustomerId))
            ? String(registeredCustomerId)
            : "") ||
          (existingRegUid && isValidFirestoreId(existingRegUid) ? existingRegUid : "");
        const finalAltPhone = (
          cleanAltPhone || String(existingCust?.alternatePhone || "")
        )
          .trim()
          .slice(0, 16);
        const rawPrevCount = existingCust ? Number(existingCust.totalRecordsCount) : 0;
        const prevCount =
          Number.isFinite(rawPrevCount) && rawPrevCount >= 0 ? Math.floor(rawPrevCount) : 0;
        const rawStatus = computeNextKathaStatus({
          remainingBalancePaise: subtotalPaise,
          totalPaidPaise: 0,
          dueAtMs,
          nowMs,
        });
        const status = rawStatus === "settled" ? "open" : rawStatus;
        const linkStatus = finalRegUid ? "linked_registered" : "walkin";
        const cleanPurchaseId =
          parsedPurchase && purchaseId && isValidFirestoreId(String(purchaseId))
            ? String(purchaseId)
            : parsedPurchase
            ? `kpur_${nowMs.toString(36)}_${crypto.randomBytes(4).toString("hex").toLowerCase()}`
            : "";

        const cfg = getFirebaseConfig();
        const docPrefix = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;

        const writes: any[] = [];
        const writeLabels: string[] = [];
        if (existingCust && rawCust.updateTime) {
          const custPatch = {
            alternatePhone: finalAltPhone,
            customerName: finalName,
            nickname: finalNickname,
            address: finalAddress,
            registeredCustomerId: finalRegUid,
            activeKathaRecordId: cleanRecordId,
            totalRecordsCount: prevCount + 1,
          };
          writes.push({
            update: {
              name: `${docPrefix}/kathaCustomers/${expectedCustomerId}`,
              fields: toFirestoreRestFields(custPatch),
            },
            updateMask: { fieldPaths: Object.keys(custPatch) },
            updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
            currentDocument: { updateTime: rawCust.updateTime },
          });
          writeLabels.push("cust");
        } else {
          const custDoc = {
            kathaCustomerId: expectedCustomerId,
            shopId: ctx.shopId,
            shopName,
            normalizedPhone: mobileRes.normalized,
            alternatePhone: cleanAltPhone,
            customerName: finalName,
            nickname: finalNickname,
            address: finalAddress,
            registeredCustomerId: finalRegUid,
            activeKathaRecordId: cleanRecordId,
            totalRecordsCount: prevCount + 1,
          };
          writes.push({
            update: {
              name: `${docPrefix}/kathaCustomers/${expectedCustomerId}`,
              fields: toFirestoreRestFields(custDoc),
            },
            updateTransforms: [
              { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
              { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
            ],
            currentDocument: { exists: false },
          });
          writeLabels.push("cust");
        }

        writes.push({
          update: {
            name: `${docPrefix}/kathaOpenLocks/${expectedLockId}`,
            fields: toFirestoreRestFields({
              lockId: expectedLockId,
              shopId: ctx.shopId,
              kathaCustomerId: expectedCustomerId,
              recordId: cleanRecordId,
              kathaNumber: cleanKathaNumber,
            }),
          },
          updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
          currentDocument: { exists: false },
        });
        writeLabels.push("lock");

        writes.push({
          update: {
            name: `${docPrefix}/kathaRecords/${cleanRecordId}`,
            fields: toFirestoreRestFields({
              recordId: cleanRecordId,
              kathaNumber: cleanKathaNumber,
              shopId: ctx.shopId,
              shopName,
              shopLocation,
              shopLogoUrl,
              kathaCustomerId: expectedCustomerId,
              customerName: finalName,
              nickname: finalNickname,
              normalizedPhone: mobileRes.normalized,
              alternatePhone: finalAltPhone,
              address: finalAddress,
              registeredCustomerId: finalRegUid,
              linkStatus,
              linkedAtMs: finalRegUid ? nowMs : undefined,
              status,
              creditLimit: resolvedLimit ?? undefined,
              dueDate: cleanDueDate,
              dueAtMs: dueAtMs ?? undefined,
              totalCreditAmount: subtotalAmount,
              totalCreditPaise: subtotalPaise,
              totalPaidAmount: 0,
              totalPaidPaise: 0,
              cashPaidAmount: 0,
              cashPaidPaise: 0,
              onlineVerifiedAmount: 0,
              onlineVerifiedPaise: 0,
              remainingBalance: subtotalAmount,
              remainingBalancePaise: subtotalPaise,
              itemsCount: parsedPurchase ? parsedPurchase.items.length : 0,
              purchasesCount: parsedPurchase ? 1 : 0,
              paymentsCount: 0,
              adjustmentsCount: 0,
              totalAdjustmentAmount: 0,
              totalAdjustmentPaise: 0,
              firstPurchaseDateIst: parsedPurchase ? dateIst : "",
              lastPurchaseDateIst: parsedPurchase ? dateIst : "",
              lastPurchaseSummary: parsedPurchase ? parsedPurchase.summary : "",
              lastPaymentDateIst: "",
              notes: String(notes || "").trim().slice(0, 500),
              isSuspicious: false,
              createdBy: ctx.authUser.uid,
            }),
          },
          updateTransforms: [
            { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
            { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
          ],
          currentDocument: { exists: false },
        });
        writeLabels.push("rec");

        if (parsedPurchase && cleanPurchaseId) {
          writes.push({
            update: {
              name: `${docPrefix}/kathaPurchases/${cleanPurchaseId}`,
              fields: toFirestoreRestFields({
                purchaseId: cleanPurchaseId,
                recordId: cleanRecordId,
                kathaNumber: cleanKathaNumber,
                shopId: ctx.shopId,
                kathaCustomerId: expectedCustomerId,
                registeredCustomerId: finalRegUid,
                billReference: String(billReference || "").trim().slice(0, 80),
                billNote: String(billNote || "").trim().slice(0, 400),
                dateIst,
                items: parsedPurchase.items,
                subtotalAmount,
                subtotalPaise,
                previousBalance: 0,
                newBalance: subtotalAmount,
                createdBy: ctx.authUser.uid,
              }),
            },
            updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
            currentDocument: { exists: false },
          });
          writeLabels.push("pur");
        }

        writes.push({
          update: {
            name: `${docPrefix}/kathaAuditLogs/${cleanLogId}`,
            fields: toFirestoreRestFields({
              logId: cleanLogId,
              shopId: ctx.shopId,
              recordId: cleanRecordId,
              kathaNumber: cleanKathaNumber,
              registeredCustomerId: finalRegUid,
              actorUid: ctx.authUser.uid,
              actorRole: ctx.isAdmin ? "admin" : "shopkeeper",
              action: "katha_created",
              summary: `Opened Katha ${cleanKathaNumber} for ${finalName || mobileRes.normalized}${
                parsedPurchase ? ` with initial bill ₹${subtotalAmount}` : ""
              }`.slice(0, 400),
              amountDelta: subtotalAmount,
              metadata: JSON.stringify({ kathaCustomerId: expectedCustomerId }).slice(0, 1000),
              dateIst,
            }),
          },
          updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
          currentDocument: { exists: false },
        });
        writeLabels.push("log");

        const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          cfg.projectId
        )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:commit`;
        const commitResp = await fetch(commitUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ctx.authUser.idToken}`,
          },
          body: JSON.stringify({ writes }),
          signal: AbortSignal.timeout(10_000),
        });
        const commitJson = await commitResp.json().catch(() => ({}));
        if (!commitResp.ok) {
          const fsCode = String(commitJson?.error?.status || "UNKNOWN");
          const fsMsg = String(commitJson?.error?.message || "").slice(0, 220);

          const custIssues: string[] = [];
          const writeIssues: string[] = [];
          if (fsCode === "PERMISSION_DENIED") {
            const custWriteIdx = writeLabels.indexOf("cust");
            const lockWriteIdx = writeLabels.indexOf("lock");
            const recWriteIdx = writeLabels.indexOf("rec");
            const purWriteIdx = writeLabels.indexOf("pur");
            const logWriteIdx = writeLabels.indexOf("log");
            if (existingCust && rawCust.rawFields && custWriteIdx >= 0) {
              custIssues.push(
                ...inspectRawKathaCustomerFields(
                  rawCust.rawFields,
                  expectedCustomerId,
                  ctx.shopId,
                  mobileRes.normalized,
                  "oldCust"
                )
              );
              const mergedCustFields: Record<string, any> = {
                ...rawCust.rawFields,
                ...(writes[custWriteIdx]?.update?.fields || {}),
              };
              custIssues.push(
                ...inspectRawKathaCustomerFields(
                  mergedCustFields,
                  expectedCustomerId,
                  ctx.shopId,
                  mobileRes.normalized,
                  "newCust"
                )
              );
            } else if (custWriteIdx >= 0) {
              custIssues.push(
                ...inspectRawKathaCustomerFields(
                  writes[custWriteIdx]?.update?.fields || {},
                  expectedCustomerId,
                  ctx.shopId,
                  mobileRes.normalized,
                  "newCust"
                )
              );
            }
            if (lockWriteIdx >= 0) {
              writeIssues.push(
                ...inspectKathaOpenLockFields(
                  writes[lockWriteIdx]?.update?.fields || {},
                  expectedLockId,
                  ctx.shopId,
                  expectedCustomerId,
                  cleanRecordId
                )
              );
            }
            if (recWriteIdx >= 0) {
              writeIssues.push(
                ...inspectRawKathaRecordFields(writes[recWriteIdx]?.update?.fields || {}, cleanRecordId)
              );
            }
            if (purWriteIdx >= 0 && cleanPurchaseId) {
              writeIssues.push(
                ...inspectKathaPurchaseFields(
                  writes[purWriteIdx]?.update?.fields || {},
                  cleanPurchaseId,
                  cleanRecordId,
                  ctx.shopId,
                  expectedCustomerId
                )
              );
            }
            if (logWriteIdx >= 0) {
              writeIssues.push(
                ...inspectKathaAuditLogFields(
                  writes[logWriteIdx]?.update?.fields || {},
                  cleanLogId,
                  ctx.shopId,
                  ctx.authUser.uid
                )
              );
            }
          }

          // Zero-mutation atomic per-write isolation probe: appends an impossible verify precondition
          // on kathaCustomers so no write can ever commit, exposing which exact write(s) rules deny.
          const probeResults: Record<string, string> = {};
          if (fsCode === "PERMISSION_DENIED" && rawCust.status === 200) {
            const impossibleVerify = {
              verify: `${docPrefix}/kathaCustomers/${expectedCustomerId}`,
              currentDocument: { updateTime: "2000-01-01T00:00:00Z" },
            };
            await Promise.all(
              writes.map(async (w, idx) => {
                const label = writeLabels[idx] || `w${idx}`;
                try {
                  const pResp = await fetch(commitUrl, {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${ctx.authUser.idToken}`,
                    },
                    body: JSON.stringify({ writes: [w, impossibleVerify] }),
                    signal: AbortSignal.timeout(8_000),
                  });
                  const pJson = await pResp.json().catch(() => ({}));
                  probeResults[label] = String(pJson?.error?.status || `HTTP_${pResp.status}`);
                } catch {
                  probeResults[label] = "PROBE_ERR";
                }
              })
            );
          }

          const deniedWrites = Object.entries(probeResults)
            .filter(([, status]) => status === "PERMISSION_DENIED")
            .map(([label]) => label);
          const allIssues = [...custIssues, ...writeIssues].slice(0, 6);

          const recWriteIdxForDbg = writeLabels.indexOf("rec");
          const recFieldsForDbg = recWriteIdxForDbg >= 0 ? writes[recWriteIdxForDbg]?.update?.fields || {} : {};
          const recNullKeys = Object.entries(recFieldsForDbg)
            .filter(([, v]: [string, any]) => v && typeof v === "object" && "nullValue" in v)
            .map(([k]) => k);
          const recDebug = {
            status: String(recFieldsForDbg.status?.stringValue || ""),
            linkStatus: String(recFieldsForDbg.linkStatus?.stringValue || ""),
            createdByMatch: String(recFieldsForDbg.createdBy?.stringValue || "") === ctx.authUser.uid,
            nullKeys: recNullKeys,
            shopNameLen: String(recFieldsForDbg.shopName?.stringValue || "").length,
            logoLen: String(recFieldsForDbg.shopLogoUrl?.stringValue || "").length,
            summaryLen: String(recFieldsForDbg.lastPurchaseSummary?.stringValue || "").length,
            altLen: String(recFieldsForDbg.alternatePhone?.stringValue || "").length,
            regLen: String(recFieldsForDbg.registeredCustomerId?.stringValue || "").length,
            keysCount: Object.keys(recFieldsForDbg).length,
          };

          const diag = {
            httpStatus: commitResp.status,
            fsCode,
            uidMatch: ctx.shopId === ctx.authUser.uid,
            role: String(ctx.callerProfile?.role || "missing"),
            blocked: ctx.callerProfile?.isBlocked === true,
            isAdmin: ctx.isAdmin,
            rawLockStatus: rawLock.status,
            rawCustStatus: rawCust.status,
            custMode: existingCust && rawCust.updateTime ? "update" : "create",
            writesCount: writes.length,
            hasInitialPurchase: Boolean(parsedPurchase && cleanPurchaseId),
            custKeys: rawCust.rawFields ? Object.keys(rawCust.rawFields).sort().slice(0, 20) : [],
            custIssues: custIssues.slice(0, 8),
            writeIssues: writeIssues.slice(0, 8),
            probeResults,
            deniedWrites,
            recDebug,
            fsMsg,
          };
          console.error("KATHA_CREATE_REST_COMMIT_DENIED", diag);

          if (commitResp.status === 409 || fsCode === "ALREADY_EXISTS") {
            res.status(409).json({
              code: "KATHA_ALREADY_EXISTS",
              error: "A Katha record or customer lock already exists for this mobile number. Please refresh and try again.",
              diag,
            });
            return;
          }
          if (fsCode === "FAILED_PRECONDITION") {
            res.status(409).json({
              code: "KATHA_PRECONDITION_FAILED",
              error: "Customer Katha state changed while saving. Please try again.",
              diag,
            });
            return;
          }
          if (commitResp.status === 400 || fsCode === "INVALID_ARGUMENT") {
            res.status(400).json({
              code: "KATHA_INVALID_PAYLOAD",
              error: `Could not save Katha record (${fsCode}): ${fsMsg || "Invalid record data."}`,
              diag,
            });
            return;
          }
          const extraDetailParts: string[] = [];
          if (deniedWrites.length > 0) extraDetailParts.push(`denied=${deniedWrites.join("+")}`);
          if (allIssues.length > 0) extraDetailParts.push(`bad=${allIssues.join(",")}`);
          if (deniedWrites.includes("rec") && allIssues.length === 0) {
            extraDetailParts.push(
              `recSt=${recDebug.status},cb=${recDebug.createdByMatch},n=${recNullKeys.join("/") || "0"}`
            );
          }
          const extraDetail = extraDetailParts.length > 0 ? `, ${extraDetailParts.join(", ")}` : "";
          res.status(commitResp.status === 403 ? 403 : 500).json({
            code: "FIRESTORE_COMMIT_DENIED",
            error: `Unable to create Katha record (${fsCode}, lock=${rawLock.status}, cust=${rawCust.status}, mode=${diag.custMode}, role=${diag.role}${extraDetail}).`,
            diag,
          });
          return;
        }

        res.json({
          ok: true,
          recordId: cleanRecordId,
          kathaNumber: cleanKathaNumber,
          kathaCustomerId: expectedCustomerId,
          registeredCustomerId: finalRegUid,
        });
      } catch {
        res.status(500).json({ error: "Could not commit Katha record." });
      }
    }
  );

  // POST /api/katha/shopkeeper/add-purchase
  // Multi-item server-verified credit purchase calculator + ledger update payload
  app.post(
    "/api/katha/shopkeeper/add-purchase",
    createRateLimiter("katha-add-purchase", 40, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { recordId, items, billReference, billNote } = req.body || {};
        const cleanRecordId = String(recordId || "").trim();
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "Cannot add credit purchases to a closed Katha record." });
          return;
        }

        const pricedRaw = await validateAndPriceItems(items, ctx.shopId, ctx.authUser.idToken);
        if (!pricedRaw.ok) {
          res.status(400).json({ error: (pricedRaw as ValidatedItemsFailure).error });
          return;
        }
        const priced = pricedRaw as ValidatedItemsSuccess;

        const prevCreditPaise = Number(
          recordDoc.totalCreditPaise ?? toPaise(Number(recordDoc.totalCreditAmount || 0))
        );
        const prevPaidPaise = Number(
          recordDoc.totalPaidPaise ?? toPaise(Number(recordDoc.totalPaidAmount || 0))
        );
        const prevRemainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );

        const newCreditPaise = prevCreditPaise + priced.subtotalPaise;
        const newRemainingPaise = Math.max(0, newCreditPaise - prevPaidPaise);
        const creditLimit =
          typeof recordDoc.creditLimit === "number" && recordDoc.creditLimit > 0
            ? recordDoc.creditLimit
            : null;
        if (creditLimit !== null && paiseToRupees(newRemainingPaise) > creditLimit) {
          res.status(400).json({
            code: "CREDIT_LIMIT_EXCEEDED",
            error: `Adding ₹${priced.subtotalAmount} raises balance to ₹${paiseToRupees(
              newRemainingPaise
            )}, exceeding credit limit ₹${creditLimit}.`,
          });
          return;
        }

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const randHex = crypto.randomBytes(4).toString("hex").toLowerCase();
        const purchaseId = `kpur_${nowMs.toString(36)}_${randHex}`;
        const nextStatus = computeNextKathaStatus({
          remainingBalancePaise: newRemainingPaise,
          totalPaidPaise: prevPaidPaise,
          dueAtMs: typeof recordDoc.dueAtMs === "number" ? recordDoc.dueAtMs : null,
          nowMs,
        });

        const verificationToken = signVerificationToken({
          op: "add_purchase",
          shopId: ctx.shopId,
          recordId: cleanRecordId,
          purchaseId,
          subtotalPaise: priced.subtotalPaise,
          newCreditPaise,
          newRemainingPaise,
          iat: nowMs,
        });

        res.json({
          ok: true,
          purchaseId,
          dateIst,
          items: priced.items,
          subtotalAmount: priced.subtotalAmount,
          subtotalPaise: priced.subtotalPaise,
          previousBalance: paiseToRupees(prevRemainingPaise),
          newBalance: paiseToRupees(newRemainingPaise),
          totalCreditAmount: paiseToRupees(newCreditPaise),
          totalCreditPaise: newCreditPaise,
          remainingBalance: paiseToRupees(newRemainingPaise),
          remainingBalancePaise: newRemainingPaise,
          nextStatus,
          lastPurchaseSummary: priced.summary,
          billReference: String(billReference || "").trim().slice(0, 80),
          billNote: String(billNote || "").trim().slice(0, 400),
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not calculate Katha purchase." });
      }
    }
  );

  const cashIdempotencyCache = new Map<string, { timestamp: number; recordId: string; amountPaise: number }>();

  // POST /api/katha/shopkeeper/record-cash
  // Mandatory cash confirmation + overpayment guard + duplicate submission guard + unique receipt generation
  app.post(
    "/api/katha/shopkeeper/record-cash",
    createRateLimiter("katha-record-cash", 35, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const {
          recordId,
          amount,
          cashConfirmed,
          notes,
          collectionDate,
          entryMethod,
          idempotencyKey,
          expectedRemainingBalance,
        } = req.body || {};
        const cleanRecordId = typeof recordId === "string" ? recordId.trim() : "";
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }
        if (cashConfirmed !== true) {
          res.status(400).json({
            code: "CASH_CONFIRMATION_REQUIRED",
            error: "Please confirm that you physically received this cash amount in hand.",
          });
          return;
        }

        // Reject malformed strings, >2 decimal places, NaN, Infinity, zero, or negative amounts
        if (typeof amount === "string") {
          const trimmedAmt = amount.trim();
          if (!trimmedAmt || !/^\d+(\.\d{1,2})?$/.test(trimmedAmt)) {
            res.status(400).json({
              code: "INVALID_AMOUNT_FORMAT",
              error: "Enter a valid positive cash amount with up to 2 decimal places.",
            });
            return;
          }
        } else if (typeof amount !== "number") {
          res.status(400).json({
            code: "INVALID_AMOUNT_FORMAT",
            error: "Cash payment amount must be a valid positive number.",
          });
          return;
        }

        const numericAmount = typeof amount === "number" ? amount : Number(String(amount).trim());
        if (
          !Number.isFinite(numericAmount) ||
          numericAmount <= 0 ||
          numericAmount > 5_000_000 ||
          Math.abs(Math.round(numericAmount * 100) - numericAmount * 100) > 1e-6
        ) {
          res.status(400).json({
            code: "INVALID_AMOUNT",
            error: "Cash payment amount must be greater than ₹0 and at most ₹50,00,000 (max 2 decimals).",
          });
          return;
        }
        const amountPaise = toPaise(numericAmount);
        if (amountPaise <= 0) {
          res.status(400).json({ error: "Cash payment amount must be greater than ₹0." });
          return;
        }

        const cleanNotes = typeof notes === "string" ? notes.trim().slice(0, 300) : "";
        const cleanEntryMethod = entryMethod === "denomination" ? "denomination" : "quick";
        const nowMs = Date.now();
        const todayIst = getIstDateString(nowMs);
        let cleanCollectionDate = todayIst;
        if (collectionDate !== undefined && collectionDate !== null && String(collectionDate).trim() !== "") {
          const rawDate = String(collectionDate).trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || Number.isNaN(Date.parse(`${rawDate}T00:00:00+05:30`))) {
            res.status(400).json({ error: "Collection date must be a valid YYYY-MM-DD date." });
            return;
          }
          if (rawDate > todayIst) {
            res.status(400).json({ error: "Collection date cannot be in the future." });
            return;
          }
          cleanCollectionDate = rawDate;
        }

        // Prevent duplicate submissions using a bounded sliding-window idempotency key
        for (const [k, v] of cashIdempotencyCache.entries()) {
          if (nowMs - v.timestamp > 90_000) {
            cashIdempotencyCache.delete(k);
          }
        }
        while (cashIdempotencyCache.size >= 5000) {
          const oldestKey = cashIdempotencyCache.keys().next().value;
          if (!oldestKey) break;
          cashIdempotencyCache.delete(oldestKey);
        }
        const cleanIdemKey =
          typeof idempotencyKey === "string" && /^[a-zA-Z0-9_-]{8,96}$/.test(idempotencyKey.trim())
            ? idempotencyKey.trim()
            : "";
        const idemCacheKey = cleanIdemKey ? `${ctx.authUser.uid}:${cleanRecordId}:${cleanIdemKey}` : "";
        if (idemCacheKey && cashIdempotencyCache.has(idemCacheKey)) {
          res.status(409).json({
            code: "DUPLICATE_SUBMISSION",
            error: "Duplicate cash payment submission blocked. Refresh or start a new entry if needed.",
          });
          return;
        }

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "Cannot record payment on an already closed Katha record." });
          return;
        }
        if (
          String(recordDoc.recordId || "") !== cleanRecordId ||
          !isValidFirestoreId(String(recordDoc.kathaCustomerId || "")) ||
          String(recordDoc.normalizedPhone || "").length !== 10 ||
          String(recordDoc.kathaNumber || "").length < 6
        ) {
          res.status(400).json({
            code: "INVALID_KATHA_RECORD_FIELDS",
            error: "Katha record metadata is incomplete and cannot accept a payment update.",
          });
          return;
        }

        const remainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );
        if (remainingPaise <= 0) {
          res.status(400).json({
            code: "NO_OUTSTANDING_BALANCE",
            error: "No Outstanding Balance. This Katha record already has ₹0 remaining balance.",
          });
          return;
        }
        if (expectedRemainingBalance !== undefined && expectedRemainingBalance !== null) {
          const expectedNum = Number(expectedRemainingBalance);
          if (!Number.isFinite(expectedNum) || toPaise(expectedNum) !== remainingPaise) {
            res.status(409).json({
              code: "BALANCE_CHANGED",
              error: "Outstanding balance changed on the server. Please refresh and verify the latest balance.",
            });
            return;
          }
        }
        if (amountPaise > remainingPaise) {
          res.status(400).json({
            code: "OVERPAYMENT_BLOCKED",
            error: `Payment ₹${paiseToRupees(amountPaise)} exceeds remaining balance ₹${paiseToRupees(
              remainingPaise
            )}.`,
          });
          return;
        }

        const shopDoc = await fetchFirestoreDocument("shops", ctx.shopId, ctx.authUser.idToken);
        const authoritativeShopName = String(
          recordDoc.shopName || shopDoc?.name || "VillageMart Shop"
        ).slice(0, 140);
        const receivedByName = String(
          ctx.callerProfile?.name || ctx.authUser.email?.split("@")[0] || "Shop Owner"
        ).slice(0, 120);

        const totalPaidPaise =
          Number(recordDoc.totalPaidPaise ?? toPaise(Number(recordDoc.totalPaidAmount || 0))) +
          amountPaise;
        const cashPaidPaise =
          Number(recordDoc.cashPaidPaise ?? toPaise(Number(recordDoc.cashPaidAmount || 0))) +
          amountPaise;
        const balanceAfterPaise = Math.max(0, remainingPaise - amountPaise);
        const nextStatus = computeNextKathaStatus({
          remainingBalancePaise: balanceAfterPaise,
          totalPaidPaise,
          dueAtMs: typeof recordDoc.dueAtMs === "number" ? recordDoc.dueAtMs : null,
        });

        const dateIst = todayIst;
        const yymmdd = getIstCompactYymmdd(nowMs);
        const randHex = crypto.randomBytes(3).toString("hex").toUpperCase();
        const paymentId = `kpay_cash_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const receiptId = `krcpt_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const receiptNumber = `CASH-KTH-${yymmdd}-${randHex}`;

        if (idemCacheKey) {
          while (cashIdempotencyCache.size >= 5000) {
            const oldestKey = cashIdempotencyCache.keys().next().value;
            if (!oldestKey) break;
            cashIdempotencyCache.delete(oldestKey);
          }
          cashIdempotencyCache.set(idemCacheKey, {
            timestamp: nowMs,
            recordId: cleanRecordId,
            amountPaise,
          });
        }

        const verificationToken = signVerificationToken({
          op: "record_cash",
          shopId: ctx.shopId,
          recordId: cleanRecordId,
          paymentId,
          amountPaise,
          balanceAfterPaise,
          receiptNumber,
          iat: nowMs,
        });

        res.json({
          ok: true,
          paymentId,
          receiptId,
          receiptNumber,
          dateIst,
          collectionDate: cleanCollectionDate,
          entryMethod: cleanEntryMethod,
          issuedAtIst: getIstDateTimeLabel(nowMs),
          shopName: authoritativeShopName,
          customerPhone: String(recordDoc.normalizedPhone || ""),
          receivedByName,
          receivedByEmail: ctx.authUser.email || "",
          amount: paiseToRupees(amountPaise),
          amountPaise,
          balanceBefore: paiseToRupees(remainingPaise),
          balanceAfter: paiseToRupees(balanceAfterPaise),
          balanceAfterPaise,
          totalPaidAmount: paiseToRupees(totalPaidPaise),
          totalPaidPaise,
          cashPaidAmount: paiseToRupees(cashPaidPaise),
          cashPaidPaise,
          nextStatus,
          notes: cleanNotes,
          verificationToken,
        });
      } catch {
        res.status(500).json({ error: "Could not process cash collection." });
      }
    }
  );

  // POST /api/katha/shopkeeper/commit-cash
  // Executes the exact 4-document atomic commit via Firestore REST v1 using the CALLER's own
  // Firebase ID token (zero Admin SDK, 100% governed by firestore.rules), with optimistic
  // updateTime concurrency on kathaRecords and exists:false preconditions on new docs.
  app.post(
    "/api/katha/shopkeeper/commit-cash",
    createRateLimiter("katha-commit-cash", 35, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const {
          recordId,
          paymentId,
          receiptId,
          logId,
          receiptNumber,
          dateIst,
          issuedAtIst,
          amount,
          cashConfirmed,
          notes,
          entryMethod,
          collectionDate,
          expectedRemainingBalance,
        } = req.body || {};

        const cleanRecordId = String(recordId || "").trim();
        const cleanPaymentId = String(paymentId || "").trim();
        const cleanReceiptId = String(receiptId || "").trim();
        const cleanLogId = String(logId || "").trim();
        if (
          !isValidFirestoreId(cleanRecordId) ||
          !isValidFirestoreId(cleanPaymentId) ||
          !isValidFirestoreId(cleanReceiptId) ||
          !isValidFirestoreId(cleanLogId)
        ) {
          res.status(400).json({ error: "Invalid cash payment document identifiers." });
          return;
        }
        if (cashConfirmed !== true) {
          res.status(400).json({
            code: "CASH_CONFIRMATION_REQUIRED",
            error: "Please confirm that you physically received this cash amount in hand.",
          });
          return;
        }

        const numericAmount = Number(amount);
        if (
          !Number.isFinite(numericAmount) ||
          numericAmount <= 0 ||
          numericAmount > 5_000_000 ||
          Math.abs(Math.round(numericAmount * 100) - numericAmount * 100) > 1e-6
        ) {
          res.status(400).json({ error: "Cash payment amount must be a valid positive number." });
          return;
        }
        const amountPaise = toPaise(numericAmount);

        const [rawRec, recordDoc, rawUser] = await Promise.all([
          fetchRawFirestoreRestDoc("kathaRecords", cleanRecordId, ctx.authUser.idToken),
          fetchFirestoreDocument("kathaRecords", cleanRecordId, ctx.authUser.idToken),
          fetchRawFirestoreRestDoc("users", ctx.authUser.uid, ctx.authUser.idToken),
        ]);
        if (!recordDoc || !rawRec.updateTime || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "Cannot record payment on an already closed Katha record." });
          return;
        }

        const remainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );
        if (expectedRemainingBalance !== undefined && expectedRemainingBalance !== null) {
          const expectedPaise = toPaise(Number(expectedRemainingBalance));
          if (!Number.isFinite(Number(expectedRemainingBalance)) || expectedPaise !== remainingPaise) {
            res.status(409).json({
              code: "BALANCE_CHANGED",
              error: "Outstanding balance changed on the server. Please refresh and try again.",
            });
            return;
          }
        }
        if (amountPaise > remainingPaise) {
          res.status(400).json({ error: "Payment amount exceeds live remaining balance." });
          return;
        }

        const balanceBefore = paiseToRupees(remainingPaise);
        const balanceAfterPaise = Math.max(0, remainingPaise - amountPaise);
        const balanceAfter = paiseToRupees(balanceAfterPaise);
        const totalPaidPaise =
          Number(recordDoc.totalPaidPaise ?? toPaise(Number(recordDoc.totalPaidAmount || 0))) + amountPaise;
        const cashPaidPaise =
          Number(recordDoc.cashPaidPaise ?? toPaise(Number(recordDoc.cashPaidAmount || 0))) + amountPaise;
        const nextStatus = computeNextKathaStatus({
          remainingBalancePaise: balanceAfterPaise,
          totalPaidPaise,
          dueAtMs: typeof recordDoc.dueAtMs === "number" ? recordDoc.dueAtMs : null,
        });
        const cleanDateIst = String(dateIst || getIstDateString()).slice(0, 20);
        const cleanReceiptNumber = String(receiptNumber || "").slice(0, 80);
        const cleanIssuedAtIst = String(issuedAtIst || getIstDateTimeLabel()).slice(0, 64);
        const cleanNotes = typeof notes === "string" ? notes.trim().slice(0, 300) : "";
        const liveKathaNumber = String(recordDoc.kathaNumber || "").trim().slice(0, 64);
        const liveShopName = String(recordDoc.shopName || "Village Shop").trim().slice(0, 140);
        const liveCustomerId = String(recordDoc.kathaCustomerId || "").trim().slice(0, 128);
        const liveCustomerName = String(recordDoc.customerName || "").trim().slice(0, 120);
        const livePhone = String(recordDoc.normalizedPhone || "").trim().slice(0, 16);
        const liveRegUid = String(recordDoc.registeredCustomerId || "").trim().slice(0, 128);
        const cleanAmount = paiseToRupees(amountPaise);
        const cleanPaymentsCount = Math.max(0, Number(recordDoc.paymentsCount || 0)) + 1;

        const cfg = getFirebaseConfig();
        const docPrefix = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;

        const payDoc = {
          paymentId: cleanPaymentId,
          recordId: cleanRecordId,
          kathaNumber: liveKathaNumber,
          shopId: ctx.shopId,
          shopName: liveShopName,
          kathaCustomerId: liveCustomerId,
          registeredCustomerId: liveRegUid,
          customerName: liveCustomerName,
          normalizedPhone: livePhone,
          mode: "cash",
          amount: cleanAmount,
          amountPaise,
          balanceBefore,
          balanceAfter,
          dateIst: cleanDateIst,
          verificationStatus: "verified",
          receiptNumber: cleanReceiptNumber,
          cashConfirmed: true,
          collectedBy: ctx.authUser.uid,
          verifiedBy: ctx.authUser.uid,
          notes: cleanNotes,
          isSuspicious: false,
        };

        const rcptDoc = {
          receiptId: cleanReceiptId,
          receiptNumber: cleanReceiptNumber,
          receiptType: "cash_payment",
          shopId: ctx.shopId,
          shopName: liveShopName,
          recordId: cleanRecordId,
          kathaNumber: liveKathaNumber,
          paymentId: cleanPaymentId,
          kathaCustomerId: liveCustomerId,
          registeredCustomerId: liveRegUid,
          customerName: (liveCustomerName || livePhone).slice(0, 120),
          amount: cleanAmount,
          balanceBefore,
          balanceAfter,
          issuedAtIst: cleanIssuedAtIst,
          createdBy: ctx.authUser.uid,
        };

        const recPatch = {
          status: nextStatus,
          totalPaidAmount: paiseToRupees(totalPaidPaise),
          totalPaidPaise,
          cashPaidAmount: paiseToRupees(cashPaidPaise),
          cashPaidPaise,
          remainingBalance: balanceAfter,
          remainingBalancePaise: balanceAfterPaise,
          paymentsCount: cleanPaymentsCount,
          lastPaymentDateIst: cleanDateIst,
        };

        const logDoc = {
          logId: cleanLogId,
          shopId: ctx.shopId,
          recordId: cleanRecordId,
          kathaNumber: liveKathaNumber,
          registeredCustomerId: liveRegUid,
          actorUid: ctx.authUser.uid,
          actorRole: ctx.isAdmin ? "admin" : "shopkeeper",
          action: "cash_payment_recorded",
          summary: `Collected cash ₹${cleanAmount} (${cleanReceiptNumber}); balance ₹${balanceBefore} → ₹${balanceAfter}`.slice(
            0,
            400
          ),
          amountDelta: -cleanAmount,
          metadata: JSON.stringify({
            paymentId: cleanPaymentId,
            receiptNumber: cleanReceiptNumber,
            entryMethod: entryMethod === "denomination" ? "denomination" : "quick",
            collectionDate: String(collectionDate || cleanDateIst),
          }).slice(0, 1000),
          dateIst: cleanDateIst,
        };

        const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          cfg.projectId
        )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:commit`;

        const commitBody = {
          writes: [
            {
              update: {
                name: `${docPrefix}/kathaPayments/${cleanPaymentId}`,
                fields: toFirestoreRestFields(payDoc),
              },
              updateTransforms: [
                { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
                { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
                { fieldPath: "verifiedAt", setToServerValue: "REQUEST_TIME" },
              ],
              currentDocument: { exists: false },
            },
            {
              update: {
                name: `${docPrefix}/kathaReceipts/${cleanReceiptId}`,
                fields: toFirestoreRestFields(rcptDoc),
              },
              updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
              currentDocument: { exists: false },
            },
            {
              update: {
                name: `${docPrefix}/kathaRecords/${cleanRecordId}`,
                fields: toFirestoreRestFields(recPatch),
              },
              updateMask: { fieldPaths: Object.keys(recPatch) },
              updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
              currentDocument: { updateTime: rawRec.updateTime },
            },
            {
              update: {
                name: `${docPrefix}/kathaAuditLogs/${cleanLogId}`,
                fields: toFirestoreRestFields(logDoc),
              },
              updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
              currentDocument: { exists: false },
            },
          ],
        };

        const commitResp = await fetch(commitUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ctx.authUser.idToken}`,
          },
          body: JSON.stringify(commitBody),
          signal: AbortSignal.timeout(10_000),
        });
        const commitJson = await commitResp.json().catch(() => ({}));

        if (!commitResp.ok) {
          console.error("KATHA_REST_COMMIT_DENIED", {
            status: commitResp.status,
            code: String(commitJson?.error?.status || "UNKNOWN"),
            uidMatch: ctx.shopId === ctx.authUser.uid,
            isAdmin: ctx.isAdmin,
          });
          res.status(commitResp.status === 403 ? 403 : 500).json({
            code: "FIRESTORE_COMMIT_DENIED",
            error: "Unable to save cash payment due to insufficient permissions or a concurrent update.",
          });
          return;
        }

        res.json({
          ok: true,
          paymentId: cleanPaymentId,
          receiptId: cleanReceiptId,
          receiptNumber: cleanReceiptNumber,
          balanceAfter,
          totalPaidAmount: paiseToRupees(totalPaidPaise),
          nextStatus,
          receipt: {
            id: cleanReceiptId,
            ...rcptDoc,
            customerPhone: livePhone,
            collectionDate: String(collectionDate || cleanDateIst),
            receivedByName: String(
              ctx.callerProfile?.name || ctx.authUser.email?.split("@")[0] || "Shop Owner"
            ).slice(0, 120),
            notes: cleanNotes,
          },
          liveRegUid,
        });
      } catch (err: any) {
        console.error("KATHA_REST_COMMIT_ERROR", String(err?.message || err));
        res.status(500).json({ error: "Could not commit cash payment." });
      }
    }
  );

  // Quarantined Online Payment Endpoints — Strictly Physical Shop Cash Only Policy
  const onlineDisabledHandler = (_req: Request, res: Response) => {
    res.status(410).json({
      code: "ONLINE_KATHA_DISABLED",
      error:
        "Online Katha payments and payment links are disabled. Please settle Katha balances strictly via physical cash at the shop.",
    });
  };
  app.post("/api/katha/shopkeeper/record-online", onlineDisabledHandler);
  app.post("/api/katha/shopkeeper/review-online-proof", onlineDisabledHandler);
  app.post("/api/katha/payment-links/create", onlineDisabledHandler);
  app.post("/api/katha/pay-link/unlock", onlineDisabledHandler);
  app.post("/api/katha/pay-link/prepare-proof", onlineDisabledHandler);

  // POST /api/katha/shopkeeper/close-record
  // Blocks closing if remainingBalancePaise > 0; prepares closure receipt & lock release
  app.post(
    "/api/katha/shopkeeper/close-record",
    createRateLimiter("katha-close-record", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { recordId, closureNote } = req.body || {};
        const cleanRecordId = String(recordId || "").trim();
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "This Katha record is already closed and archived." });
          return;
        }

        const remainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );
        if (remainingPaise > 0) {
          res.status(400).json({
            code: "BALANCE_NOT_ZERO",
            error: `Cannot close Katha while ₹${paiseToRupees(
              remainingPaise
            )} remains unpaid. Collect physical cash settlement first.`,
          });
          return;
        }

        const nowMs = Date.now();
        const yymmdd = getIstCompactYymmdd(nowMs);
        const randHex = crypto.randomBytes(3).toString("hex").toUpperCase();
        const receiptId = `kclose_${nowMs.toString(36)}_${randHex.toLowerCase()}`;
        const receiptNumber = `KTH-CLOSE-${yymmdd}-${randHex}`;
        const lockId = `${ctx.shopId}_${String(recordDoc.kathaCustomerId || "")}`.slice(0, 128);

        res.json({
          ok: true,
          recordId: cleanRecordId,
          lockId,
          receiptId,
          receiptNumber,
          dateIst: getIstDateString(nowMs),
          issuedAtIst: getIstDateTimeLabel(nowMs),
          closureNote: String(closureNote || "Full balance settled in cash and closed cleanly.")
            .trim()
            .slice(0, 300),
        });
      } catch {
        res.status(500).json({ error: "Could not prepare Katha closure." });
      }
    }
  );

  // POST /api/katha/shopkeeper/prepare-adjustment
  // Validates separate append-only item return or balance correction (never edits original rows)
  app.post(
    "/api/katha/shopkeeper/prepare-adjustment",
    createRateLimiter("katha-prepare-adjustment", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { recordId, adjustmentType, amount, reason, referencePurchaseId } = req.body || {};
        const cleanRecordId = String(recordId || "").trim();
        if (!isValidFirestoreId(cleanRecordId)) {
          res.status(400).json({ error: "Valid Katha recordId is required." });
          return;
        }
        if (
          adjustmentType !== "item_return" &&
          adjustmentType !== "correction_credit" &&
          adjustmentType !== "correction_debit"
        ) {
          res.status(400).json({ error: "Select a valid adjustment type." });
          return;
        }
        const cleanReason = String(reason || "").trim().slice(0, 400);
        if (cleanReason.length < 2) {
          res.status(400).json({ error: "Provide a clear reason for this ledger adjustment." });
          return;
        }
        const amountPaise = toPaise(Number(amount || 0));
        if (amountPaise <= 0 || amountPaise > 500000000) {
          res.status(400).json({ error: "Adjustment amount must be greater than ₹0." });
          return;
        }

        const recordDoc = await fetchFirestoreDocument(
          "kathaRecords",
          cleanRecordId,
          ctx.authUser.idToken
        );
        if (!recordDoc || String(recordDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Katha record not found in your shop." });
          return;
        }
        if (recordDoc.status === "closed") {
          res.status(400).json({ error: "Cannot adjust an already closed Katha record." });
          return;
        }

        const prevCreditPaise = Number(
          recordDoc.totalCreditPaise ?? toPaise(Number(recordDoc.totalCreditAmount || 0))
        );
        const prevPaidPaise = Number(
          recordDoc.totalPaidPaise ?? toPaise(Number(recordDoc.totalPaidAmount || 0))
        );
        const prevRemainingPaise = Number(
          recordDoc.remainingBalancePaise ?? toPaise(Number(recordDoc.remainingBalance || 0))
        );
        const prevAdjPaise = Number(
          recordDoc.totalAdjustmentPaise ?? toPaise(Number(recordDoc.totalAdjustmentAmount || 0))
        );

        const isReduction =
          adjustmentType === "item_return" || adjustmentType === "correction_credit";
        if (isReduction && amountPaise > prevRemainingPaise) {
          res.status(400).json({
            error: `Return/credit adjustment ₹${paiseToRupees(
              amountPaise
            )} cannot exceed remaining balance ₹${paiseToRupees(prevRemainingPaise)}.`,
          });
          return;
        }

        const newCreditPaise = isReduction
          ? Math.max(prevPaidPaise, prevCreditPaise - amountPaise)
          : prevCreditPaise + amountPaise;
        const newRemainingPaise = isReduction
          ? Math.max(0, prevRemainingPaise - amountPaise)
          : prevRemainingPaise + amountPaise;
        const signedAdjPaise = isReduction ? prevAdjPaise - amountPaise : prevAdjPaise + amountPaise;

        const creditLimit =
          typeof recordDoc.creditLimit === "number" && recordDoc.creditLimit > 0
            ? recordDoc.creditLimit
            : null;
        if (!isReduction && creditLimit !== null && paiseToRupees(newRemainingPaise) > creditLimit) {
          res.status(400).json({
            error: `Adjustment exceeds configured credit limit ₹${creditLimit}.`,
          });
          return;
        }

        const nowMs = Date.now();
        const dateIst = getIstDateString(nowMs);
        const randHex = crypto.randomBytes(3).toString("hex").toLowerCase();
        const adjustmentId = `kadj_${nowMs.toString(36)}_${randHex}`;
        const nextStatus = computeNextKathaStatus({
          remainingBalancePaise: newRemainingPaise,
          totalPaidPaise: prevPaidPaise,
          dueAtMs: typeof recordDoc.dueAtMs === "number" ? recordDoc.dueAtMs : null,
          nowMs,
        });

        res.json({
          ok: true,
          adjustmentId,
          adjustmentType,
          reason: cleanReason,
          referencePurchaseId:
            referencePurchaseId && isValidFirestoreId(String(referencePurchaseId))
              ? String(referencePurchaseId)
              : "",
          amount: paiseToRupees(amountPaise),
          amountPaise,
          previousBalance: paiseToRupees(prevRemainingPaise),
          newBalance: paiseToRupees(newRemainingPaise),
          totalCreditAmount: paiseToRupees(newCreditPaise),
          totalCreditPaise: newCreditPaise,
          remainingBalance: paiseToRupees(newRemainingPaise),
          remainingBalancePaise: newRemainingPaise,
          totalAdjustmentAmount: Math.round(signedAdjPaise) / 100,
          totalAdjustmentPaise: signedAdjPaise,
          nextStatus,
          dateIst,
          verificationToken: signVerificationToken({
            op: "katha_adjustment",
            shopId: ctx.shopId,
            recordId: cleanRecordId,
            adjustmentId,
            amountPaise,
            newRemainingPaise,
            iat: nowMs,
          }),
        });
      } catch {
        res.status(500).json({ error: "Could not calculate Katha adjustment." });
      }
    }
  );

  // POST /api/katha/customer/claim-request
  // Scenario 3: Walk-in customer verifies mobile via Firebase Phone Auth OTP, looks up ONLY their exact shop lock,
  // and prepares a kathaClaimRequests payload for explicit Shop Owner or Admin approval.
  app.post(
    "/api/katha/customer/claim-request",
    createRateLimiter("katha-customer-claim", 20, 60_000),
    async (req: Request, res: Response) => {
      const authUser = await verifyFirebaseBearerToken(req);
      if (!authUser) {
        res.status(401).json({ error: "Please sign in with your VillageMart account first." });
        return;
      }

      try {
        const cleanShopId = String(req.body?.shopId || "").trim();
        if (!isValidFirestoreId(cleanShopId)) {
          res.status(400).json({ error: "Please select a valid VillageMart shop." });
          return;
        }

        const callerProfile = await fetchFirestoreDocument("users", authUser.uid, authUser.idToken);
        const requestedRes = normalizeIndianMobile(String(req.body?.mobile || ""));
        const authPhoneRes = normalizeIndianMobile(authUser.phoneNumber || "");
        const profilePhoneRes = normalizeIndianMobile(String(callerProfile?.phone || ""));

        let phone10 = "";
        let otpVerifiedProvider: "firebase_phone" | "account_phone" = "firebase_phone";

        if (requestedRes.ok) {
          if (authPhoneRes.ok && authPhoneRes.normalized === requestedRes.normalized) {
            phone10 = requestedRes.normalized;
            otpVerifiedProvider = "firebase_phone";
          } else if (profilePhoneRes.ok && profilePhoneRes.normalized === requestedRes.normalized) {
            phone10 = requestedRes.normalized;
            otpVerifiedProvider = "account_phone";
          } else {
            res.status(403).json({
              code: "PHONE_MISMATCH_OR_UNVERIFIED",
              error:
                "Please enter the mobile number saved in your VillageMart Profile, or verify it via SMS OTP.",
            });
            return;
          }
        } else if (authPhoneRes.ok) {
          phone10 = authPhoneRes.normalized;
          otpVerifiedProvider = "firebase_phone";
        } else if (profilePhoneRes.ok) {
          phone10 = profilePhoneRes.normalized;
          otpVerifiedProvider = "account_phone";
        } else {
          res.status(403).json({
            code: "OTP_PHONE_REQUIRED",
            error:
              "Please save your mobile number in your VillageMart Profile or complete OTP mobile verification first.",
          });
          return;
        }

        const kathaCustomerId = `kc_${cleanShopId}_${phone10}`.slice(0, 128);
        const lockId = `${cleanShopId}_${kathaCustomerId}`.slice(0, 128);

        const [lockDoc, shopDoc] = await Promise.all([
          fetchFirestoreDocument("kathaOpenLocks", lockId, authUser.idToken),
          fetchFirestoreDocument("shops", cleanShopId, authUser.idToken),
        ]);

        if (!shopDoc) {
          res.status(404).json({ error: "Selected shop could not be found." });
          return;
        }
        if (!lockDoc || !lockDoc.recordId) {
          res.status(404).json({
            code: "NO_WALKIN_KATHA_FOUND",
            error: `No active walk-in Katha record found at ${
              shopDoc.name || "this shop"
            } for mobile +91 ${phone10}.`,
          });
          return;
        }

        // Check if this record is already linked to the signed-in customer
        const linkedRecord = await fetchFirestoreDocument(
          "kathaRecords",
          String(lockDoc.recordId),
          authUser.idToken
        );
        if (
          linkedRecord &&
          String(linkedRecord.registeredCustomerId || "") === authUser.uid &&
          linkedRecord.linkStatus !== "walkin"
        ) {
          res.status(409).json({
            code: "ALREADY_LINKED",
            error: `Katha ${lockDoc.kathaNumber || linkedRecord.kathaNumber} at ${
              shopDoc.name || "this shop"
            } is already linked to your account.`,
          });
          return;
        }

        const nowMs = Date.now();
        const claimId = `kclm_${cleanShopId}_${phone10}_${authUser.uid.slice(0, 8)}`.slice(0, 128);
        const existingClaim = await fetchFirestoreDocument(
          "kathaClaimRequests",
          claimId,
          authUser.idToken
        );
        if (existingClaim?.status === "pending_shop_approval") {
          res.status(409).json({
            code: "CLAIM_ALREADY_PENDING",
            error: "A verification request for this shop Katha is already awaiting shop approval.",
          });
          return;
        }
        if (existingClaim?.status === "approved") {
          res.status(409).json({
            code: "ALREADY_LINKED",
            error: "This shop Katha is already linked to your account.",
          });
          return;
        }

        res.json({
          ok: true,
          claimId,
          shopId: cleanShopId,
          shopName: String(shopDoc.name || "Village Shop").slice(0, 140),
          recordId: String(lockDoc.recordId),
          kathaNumber: String(lockDoc.kathaNumber || ""),
          kathaCustomerId: String(lockDoc.kathaCustomerId || kathaCustomerId),
          customerUid: authUser.uid,
          customerName: String(
            callerProfile?.name || authUser.email?.split("@")[0] || "Customer"
          ).slice(0, 120),
          customerEmailMasked: maskEmail(authUser.email),
          verifiedPhone: phone10,
          otpVerifiedProvider,
          dateIst: getIstDateString(nowMs),
          verificationToken: signVerificationToken({
            op: "katha_claim",
            claimId,
            shopId: cleanShopId,
            recordId: String(lockDoc.recordId),
            uid: authUser.uid,
            phone10,
            iat: nowMs,
          }),
        });
      } catch {
        res.status(500).json({ error: "Unable to prepare walk-in Katha claim request." });
      }
    }
  );

  // POST /api/katha/claims/review
  // Shopkeeper or Admin approves/rejects a Scenario 3 OTP-verified walk-in claim
  app.post(
    "/api/katha/claims/review",
    createRateLimiter("katha-claims-review", 25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = await requireVerifiedShopkeeperOrAdmin(req, res, req.body?.shopId);
      if (!ctx) return;

      try {
        const { claimId, decision, decisionNote } = req.body || {};
        const cleanClaimId = String(claimId || "").trim();
        if (!isValidFirestoreId(cleanClaimId)) {
          res.status(400).json({ error: "Valid claimId is required." });
          return;
        }
        if (decision !== "approve" && decision !== "reject") {
          res.status(400).json({ error: "Decision must be approve or reject." });
          return;
        }

        const claimDoc = await fetchFirestoreDocument(
          "kathaClaimRequests",
          cleanClaimId,
          ctx.authUser.idToken
        );
        if (!claimDoc || String(claimDoc.shopId || "") !== ctx.shopId) {
          res.status(404).json({ error: "Claim request not found for this shop." });
          return;
        }
        if (claimDoc.status !== "pending_shop_approval") {
          res.status(400).json({ error: "This claim request has already been reviewed." });
          return;
        }

        const cleanNote = String(decisionNote || "").trim().slice(0, 300);
        if (decision === "reject" && !cleanNote) {
          res.status(400).json({ error: "Please provide a brief reason for rejecting this claim." });
          return;
        }

        res.json({
          ok: true,
          claimId: cleanClaimId,
          decision,
          shopId: ctx.shopId,
          recordId: String(claimDoc.recordId || ""),
          kathaNumber: String(claimDoc.kathaNumber || ""),
          kathaCustomerId: String(claimDoc.kathaCustomerId || ""),
          customerUid: String(claimDoc.customerUid || ""),
          verifiedPhone: String(claimDoc.verifiedPhone || ""),
          reviewedByRole: ctx.isAdmin ? "admin" : "shopkeeper",
          decisionNote:
            cleanNote ||
            (decision === "approve"
              ? "Verified OTP phone and approved customer portal linking."
              : "Claim rejected."),
          linkedAtMs: Date.now(),
          dateIst: getIstDateString(),
        });
      } catch {
        res.status(500).json({ error: "Unable to process Katha claim decision." });
      }
    }
  );
}
