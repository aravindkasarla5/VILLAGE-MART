import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db, OperationType, sendNotification } from "./firebase";
import { escapeHtml } from "./paymentUtils";
import { roundRupees } from "./referralWalletService";

export type KathaStatus = "open" | "partial" | "overdue" | "settled" | "closed";
export type KathaLinkStatus = "linked_registered" | "walkin" | "claimed_verified";
export type KathaPaymentMode = "cash" | "online_qr" | "online_link" | "online_manual";
export type KathaVerificationStatus = "verified" | "pending_verification" | "rejected";
export type KathaAdjustmentType = "item_return" | "correction_credit" | "correction_debit";
export type KathaClaimStatus = "pending_shop_approval" | "approved" | "rejected";

export interface KathaCustomerDoc {
  id: string;
  kathaCustomerId: string;
  shopId: string;
  shopName?: string;
  normalizedPhone: string;
  alternatePhone?: string;
  customerName?: string;
  nickname?: string;
  address?: string;
  registeredCustomerId?: string;
  activeKathaRecordId?: string | null;
  totalRecordsCount?: number;
  createdAt?: any;
  updatedAt?: any;
}

export interface KathaRecordDoc {
  id: string;
  recordId: string;
  kathaNumber: string;
  shopId: string;
  shopName?: string;
  shopLocation?: string;
  shopLogoUrl?: string;
  kathaCustomerId: string;
  customerName?: string;
  nickname?: string;
  normalizedPhone: string;
  alternatePhone?: string;
  address?: string;
  registeredCustomerId?: string;
  linkStatus?: KathaLinkStatus;
  linkedAtMs?: number | null;
  linkApprovedBy?: string;
  status: KathaStatus;
  creditLimit?: number | null;
  dueDate?: string;
  dueAtMs?: number | null;
  totalCreditAmount: number;
  totalCreditPaise: number;
  totalPaidAmount: number;
  totalPaidPaise: number;
  cashPaidAmount?: number;
  cashPaidPaise?: number;
  onlineVerifiedAmount?: number;
  onlineVerifiedPaise?: number;
  remainingBalance: number;
  remainingBalancePaise: number;
  itemsCount?: number;
  purchasesCount?: number;
  paymentsCount?: number;
  adjustmentsCount?: number;
  totalAdjustmentAmount?: number;
  totalAdjustmentPaise?: number;
  firstPurchaseDateIst?: string;
  lastPurchaseDateIst?: string;
  lastPurchaseSummary?: string;
  lastPaymentDateIst?: string;
  closedBy?: string;
  closureNote?: string;
  notes?: string;
  isSuspicious?: boolean;
  suspiciousReason?: string;
  createdBy?: string;
  createdAt?: any;
  updatedAt?: any;
  closedAt?: any;
}

export interface KathaPurchaseItem {
  itemType: "product" | "custom";
  productId?: string;
  productName: string;
  productImageUrl?: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
  lineTotalPaise: number;
}

export interface KathaPurchaseDoc {
  id: string;
  purchaseId: string;
  recordId: string;
  kathaNumber?: string;
  shopId: string;
  kathaCustomerId: string;
  registeredCustomerId?: string;
  billReference?: string;
  billNote?: string;
  dateIst: string;
  items: KathaPurchaseItem[];
  subtotalAmount: number;
  subtotalPaise: number;
  previousBalance?: number;
  newBalance?: number;
  createdBy?: string;
  createdAt?: any;
}

export interface KathaPaymentDoc {
  id: string;
  paymentId: string;
  recordId: string;
  kathaNumber?: string;
  shopId: string;
  shopName?: string;
  kathaCustomerId: string;
  registeredCustomerId?: string;
  customerName?: string;
  normalizedPhone?: string;
  mode: KathaPaymentMode;
  amount: number;
  amountPaise: number;
  balanceBefore?: number;
  balanceAfter?: number;
  dateIst: string;
  verificationStatus: KathaVerificationStatus;
  receiptNumber?: string;
  utrNumber?: string;
  screenshotHash?: string;
  screenshotPreview?: string;
  ocrAmountMatchStatus?: string;
  paymentLinkId?: string;
  submittedByUid?: string;
  cashConfirmed?: boolean;
  rejectionReason?: string;
  collectedBy?: string;
  verifiedBy?: string;
  notes?: string;
  isSuspicious?: boolean;
  suspiciousReason?: string;
  createdAt?: any;
  updatedAt?: any;
  verifiedAt?: any;
}

export interface KathaPaymentLinkDoc {
  id: string;
  linkId: string;
  shopId: string;
  shopName?: string;
  recordId: string;
  kathaNumber: string;
  kathaCustomerId: string;
  expectedAmount: number;
  expectedAmountPaise: number;
  last4PhoneHint: string;
  payerMaskedHint?: string;
  tokenHash: string;
  status: "active" | "proof_submitted" | "used" | "expired" | "revoked";
  expiresAtMs: number;
  submittedPaymentId?: string;
  submittedByUid?: string;
  createdBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface KathaReceiptDoc {
  id: string;
  receiptId: string;
  receiptNumber: string;
  receiptType: "cash_payment" | "online_payment" | "katha_closure";
  shopId: string;
  shopName?: string;
  recordId: string;
  kathaNumber: string;
  paymentId?: string;
  kathaCustomerId: string;
  registeredCustomerId?: string;
  customerName?: string;
  customerPhone?: string;
  amount: number;
  balanceBefore?: number;
  balanceAfter?: number;
  issuedAtIst?: string;
  collectionDate?: string;
  receivedByName?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: any;
}

export interface KathaWhatsappLogDoc {
  id: string;
  logId: string;
  shopId: string;
  recordId: string;
  kathaNumber?: string;
  kathaCustomerId: string;
  recipientPhoneMasked?: string;
  statementType: "summary" | "reminder" | "payment_link" | "closure";
  balanceSnapshot?: number;
  action: "previewed" | "opened_whatsapp";
  actorUid: string;
  dateIst?: string;
  createdAt?: any;
}

export interface KathaAuditLogDoc {
  id: string;
  logId: string;
  shopId: string;
  recordId?: string;
  kathaNumber?: string;
  registeredCustomerId?: string;
  actorUid: string;
  actorRole: string;
  action: string;
  summary: string;
  amountDelta?: number;
  metadata?: string;
  dateIst?: string;
  createdAt?: any;
}

export interface KathaAdjustmentDoc {
  id: string;
  adjustmentId: string;
  recordId: string;
  kathaNumber?: string;
  shopId: string;
  kathaCustomerId: string;
  registeredCustomerId?: string;
  adjustmentType: KathaAdjustmentType;
  reason: string;
  referencePurchaseId?: string;
  amount: number;
  amountPaise: number;
  previousBalance?: number;
  newBalance?: number;
  dateIst: string;
  createdBy?: string;
  createdByRole?: string;
  createdAt?: any;
}

export interface KathaClaimRequestDoc {
  id: string;
  claimId: string;
  shopId: string;
  shopName?: string;
  recordId: string;
  kathaNumber: string;
  kathaCustomerId: string;
  customerUid: string;
  customerName?: string;
  customerEmailMasked?: string;
  verifiedPhone: string;
  otpVerifiedProvider?: string;
  status: KathaClaimStatus;
  reviewedBy?: string;
  reviewedByRole?: string;
  decisionNote?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface KathaSummaryStats {
  totalCustomers: number;
  totalOutstandingAmount: number;
  totalCreditAmount: number;
  totalAmountCollected: number;
  activeRecords: number;
  overdueRecords: number;
  closedRecords: number;
  todaysCreditPurchases: number;
  todaysCashCollections: number;
  todaysVerifiedOnlineCollections: number;
}

export function getClientIstDateString(dateMs: number = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(dateMs));
}

export function formatIstTimestamp(ts: any): string {
  if (!ts) return "Just now";
  const date = ts?.seconds
    ? new Date(ts.seconds * 1000)
    : typeof ts === "number"
    ? new Date(ts)
    : new Date(ts);
  if (Number.isNaN(date.getTime())) return "Just now";
  return (
    date.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " IST"
  );
}

export function isRecordEffectivelyOverdue(rec: KathaRecordDoc, nowMs: number = Date.now()): boolean {
  if (rec.status === "closed") return false;
  if (Number(rec.remainingBalancePaise ?? Math.round((rec.remainingBalance || 0) * 100)) <= 0) {
    return false;
  }
  if (rec.status === "overdue") return true;
  if (typeof rec.dueAtMs === "number" && rec.dueAtMs > 0 && rec.dueAtMs < nowMs) return true;
  return false;
}

export function computeKathaSummaryMetrics(params: {
  customers: KathaCustomerDoc[];
  records: KathaRecordDoc[];
  purchases: KathaPurchaseDoc[];
  payments: KathaPaymentDoc[];
  nowMs?: number;
}): KathaSummaryStats {
  const nowMs = params.nowMs ?? Date.now();
  const todayIst = getClientIstDateString(nowMs);

  const uniqueCustomerKeys = new Set<string>();
  params.customers.forEach((c) => uniqueCustomerKeys.add(c.kathaCustomerId || c.id));
  params.records.forEach((r) => uniqueCustomerKeys.add(r.kathaCustomerId));

  let totalOutstandingPaise = 0;
  let totalCreditPaise = 0;
  let totalPaidPaise = 0;
  let activeRecords = 0;
  let overdueRecords = 0;
  let closedRecords = 0;

  params.records.forEach((r) => {
    const creditP = Number(r.totalCreditPaise ?? Math.round((r.totalCreditAmount || 0) * 100));
    const paidP = Number(r.totalPaidPaise ?? Math.round((r.totalPaidAmount || 0) * 100));
    const remP = Number(r.remainingBalancePaise ?? Math.round((r.remainingBalance || 0) * 100));

    totalCreditPaise += creditP;
    totalPaidPaise += paidP;

    if (r.status === "closed") {
      closedRecords += 1;
    } else {
      activeRecords += 1;
      totalOutstandingPaise += remP;
      if (isRecordEffectivelyOverdue(r, nowMs)) {
        overdueRecords += 1;
      }
    }
  });

  let todaysCreditPaise = 0;
  params.purchases.forEach((p) => {
    if (p.dateIst === todayIst) {
      todaysCreditPaise += Number(p.subtotalPaise ?? Math.round((p.subtotalAmount || 0) * 100));
    }
  });

  let todaysCashPaise = 0;
  let todaysOnlinePaise = 0;
  params.payments.forEach((pay) => {
    if (pay.dateIst === todayIst && pay.verificationStatus === "verified") {
      const amtP = Number(pay.amountPaise ?? Math.round((pay.amount || 0) * 100));
      if (pay.mode === "cash") {
        todaysCashPaise += amtP;
      } else {
        todaysOnlinePaise += amtP;
      }
    }
  });

  return {
    totalCustomers: uniqueCustomerKeys.size,
    totalOutstandingAmount: Math.round(totalOutstandingPaise) / 100,
    totalCreditAmount: Math.round(totalCreditPaise) / 100,
    totalAmountCollected: Math.round(totalPaidPaise) / 100,
    activeRecords,
    overdueRecords,
    closedRecords,
    todaysCreditPurchases: Math.round(todaysCreditPaise) / 100,
    todaysCashCollections: Math.round(todaysCashPaise) / 100,
    todaysVerifiedOnlineCollections: Math.round(todaysOnlinePaise) / 100,
  };
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in to continue.");
  }
  const token = await currentUser.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
    "X-Requested-With": "XMLHttpRequest",
  };
}

async function postKathaApi<T = any>(path: string, body: Record<string, any>): Promise<T> {
  const headers = await getBearerHeaders();
  const resp = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err: any = new Error(data?.error || "Katha operation failed.");
    err.code = data?.code;
    err.existingRecordId = data?.existingRecordId;
    err.diag = data?.diag;
    throw err;
  }
  return data as T;
}

export function lookupKathaCustomerApi(params: { shopId: string; mobile: string }) {
  return postKathaApi<{
    ok: boolean;
    normalizedPhone: string;
    kathaCustomerId: string;
    lockId: string;
    existingKathaCustomer: any | null;
    hasOpenRecord: boolean;
    openRecord: any | null;
    registeredMatch: { uid: string; displayName: string; maskedHint: string } | null;
  }>("/api/katha/shopkeeper/lookup-customer", params);
}

export async function createKathaRecordTransaction(params: {
  shopId: string;
  actorUid: string;
  mobile: string;
  alternatePhone?: string;
  customerName?: string;
  nickname?: string;
  address?: string;
  registeredCustomerId?: string;
  dueDate?: string;
  creditLimit?: number | null;
  notes?: string;
  initialItems?: Array<{
    itemType: "product" | "custom";
    productId?: string;
    productName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
  }>;
  billReference?: string;
  billNote?: string;
}): Promise<{ recordId: string; kathaNumber: string; kathaCustomerId: string }> {
  const authUid = auth.currentUser?.uid;
  if (!authUid) {
    throw new Error("Please sign in to create a Katha record.");
  }
  const effectiveActorUid = authUid;
  const prep = await postKathaApi<any>("/api/katha/shopkeeper/create-record", {
    ...params,
    actorUid: effectiveActorUid,
  });

  const custRef = doc(db, "kathaCustomers", prep.kathaCustomerId);
  const lockRef = doc(db, "kathaOpenLocks", prep.lockId);
  const recordRef = doc(db, "kathaRecords", prep.recordId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  try {
    await runTransaction(db, async (tx) => {
      const [existingLock, existingCust] = await Promise.all([tx.get(lockRef), tx.get(custRef)]);
      if (existingLock.exists()) {
        throw new Error(
          `This customer already holds an OPEN Katha (${
            existingLock.data()?.kathaNumber || existingLock.data()?.recordId
          }) in your shop.`
        );
      }

      const prevCount = existingCust.exists() ? Number(existingCust.data()?.totalRecordsCount || 0) : 0;

      if (existingCust.exists()) {
        tx.update(custRef, {
          alternatePhone: prep.alternatePhone || "",
          customerName: prep.customerName || "",
          nickname: prep.nickname || "",
          address: prep.address || "",
          registeredCustomerId: prep.registeredCustomerId || "",
          activeKathaRecordId: prep.recordId,
          totalRecordsCount: prevCount + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(custRef, {
          kathaCustomerId: prep.kathaCustomerId,
          shopId: prep.shopId,
          shopName: prep.shopName,
          normalizedPhone: prep.normalizedPhone,
          alternatePhone: prep.alternatePhone || "",
          customerName: prep.customerName || "",
          nickname: prep.nickname || "",
          address: prep.address || "",
          registeredCustomerId: prep.registeredCustomerId || "",
          activeKathaRecordId: prep.recordId,
          totalRecordsCount: prevCount + 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(lockRef, {
        lockId: prep.lockId,
        shopId: prep.shopId,
        kathaCustomerId: prep.kathaCustomerId,
        recordId: prep.recordId,
        kathaNumber: prep.kathaNumber,
        createdAt: serverTimestamp(),
      });

      tx.set(recordRef, {
        recordId: prep.recordId,
        kathaNumber: prep.kathaNumber,
        shopId: prep.shopId,
        shopName: prep.shopName,
        shopLocation: prep.shopLocation || "",
        shopLogoUrl: prep.shopLogoUrl || "",
        kathaCustomerId: prep.kathaCustomerId,
        customerName: prep.customerName || "",
        nickname: prep.nickname || "",
        normalizedPhone: prep.normalizedPhone,
        alternatePhone: prep.alternatePhone || "",
        address: prep.address || "",
        registeredCustomerId: prep.registeredCustomerId || "",
        linkStatus: prep.linkStatus || (prep.registeredCustomerId ? "linked_registered" : "walkin"),
        ...(prep.linkedAtMs != null ? { linkedAtMs: prep.linkedAtMs } : {}),
        status: prep.status,
        ...(prep.creditLimit != null ? { creditLimit: prep.creditLimit } : {}),
        dueDate: prep.dueDate || "",
        ...(prep.dueAtMs != null ? { dueAtMs: prep.dueAtMs } : {}),
        totalCreditAmount: prep.totalCreditAmount,
        totalCreditPaise: prep.totalCreditPaise,
        totalPaidAmount: 0,
        totalPaidPaise: 0,
        cashPaidAmount: 0,
        cashPaidPaise: 0,
        onlineVerifiedAmount: 0,
        onlineVerifiedPaise: 0,
        remainingBalance: prep.remainingBalance,
        remainingBalancePaise: prep.remainingBalancePaise,
        itemsCount: prep.initialPurchase ? prep.initialPurchase.items.length : 0,
        purchasesCount: prep.initialPurchase ? 1 : 0,
        paymentsCount: 0,
        adjustmentsCount: 0,
        totalAdjustmentAmount: 0,
        totalAdjustmentPaise: 0,
        firstPurchaseDateIst: prep.initialPurchase ? prep.initialPurchase.dateIst : "",
        lastPurchaseDateIst: prep.initialPurchase ? prep.initialPurchase.dateIst : "",
        lastPurchaseSummary: prep.initialPurchase ? prep.initialPurchase.summary : "",
        lastPaymentDateIst: "",
        notes: prep.notes || "",
        isSuspicious: false,
        createdBy: effectiveActorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (prep.initialPurchase) {
        const purRef = doc(db, "kathaPurchases", prep.initialPurchase.purchaseId);
        tx.set(purRef, {
          purchaseId: prep.initialPurchase.purchaseId,
          recordId: prep.recordId,
          kathaNumber: prep.kathaNumber,
          shopId: prep.shopId,
          kathaCustomerId: prep.kathaCustomerId,
          registeredCustomerId: prep.registeredCustomerId || "",
          billReference: prep.initialPurchase.billReference || "",
          billNote: prep.initialPurchase.billNote || "",
          dateIst: prep.initialPurchase.dateIst,
          items: prep.initialPurchase.items,
          subtotalAmount: prep.initialPurchase.subtotalAmount,
          subtotalPaise: prep.initialPurchase.subtotalPaise,
          previousBalance: 0,
          newBalance: prep.initialPurchase.subtotalAmount,
          createdBy: effectiveActorUid,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(logRef, {
        logId,
        shopId: prep.shopId,
        recordId: prep.recordId,
        kathaNumber: prep.kathaNumber,
        registeredCustomerId: prep.registeredCustomerId || "",
        actorUid: effectiveActorUid,
        actorRole: "shopkeeper",
        action: "katha_created",
        summary: `Opened Katha ${prep.kathaNumber} for ${prep.customerName || prep.normalizedPhone}${
          prep.initialPurchase ? ` with initial bill ₹${prep.initialPurchase.subtotalAmount}` : ""
        }`.slice(0, 400),
        amountDelta: prep.totalCreditAmount,
        metadata: JSON.stringify({ kathaCustomerId: prep.kathaCustomerId }).slice(0, 1000),
        dateIst: prep.dateIst,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err: any) {
    const isPermErr =
      err?.code === "permission-denied" ||
      /Missing or insufficient permissions/i.test(String(err?.message || ""));
    if (!isPermErr) throw err;

    try {
      const restRes = await postKathaApi<any>("/api/katha/shopkeeper/commit-create-record", {
        shopId: prep.shopId,
        recordId: prep.recordId,
        kathaNumber: prep.kathaNumber,
        lockId: prep.lockId,
        kathaCustomerId: prep.kathaCustomerId,
        logId,
        mobile: params.mobile,
        alternatePhone: params.alternatePhone,
        customerName: params.customerName,
        nickname: params.nickname,
        address: params.address,
        registeredCustomerId: prep.registeredCustomerId || "",
        dueDate: params.dueDate,
        creditLimit: params.creditLimit,
        notes: params.notes,
        initialItems: params.initialItems,
        purchaseId: prep.initialPurchase?.purchaseId || "",
        billReference: params.billReference,
        billNote: params.billNote,
      });
      if (!restRes?.ok) {
        throw err;
      }
    } catch (fallbackErr: any) {
      console.error("KATHA_CREATE_FALLBACK_FAILED", {
        code: fallbackErr?.code || "",
        diag: fallbackErr?.diag || null,
        message: String(fallbackErr?.message || ""),
      });
      throw fallbackErr;
    }
  }

  if (prep.registeredCustomerId) {
    void sendNotification({
      userId: prep.registeredCustomerId,
      title: "Digital Katha Opened",
      message: `${prep.shopName || "VillageMart Shop"} opened Digital Katha ${prep.kathaNumber}${
        prep.initialPurchase ? ` with initial purchase ₹${prep.initialPurchase.subtotalAmount}` : ""
      }. Pay physically in cash at the shop.`,
      type: "shop",
      orderId: prep.recordId,
    }).catch(() => {});
  }

  return {
    recordId: prep.recordId,
    kathaNumber: prep.kathaNumber,
    kathaCustomerId: prep.kathaCustomerId,
  };
}

export async function addKathaPurchaseTransaction(params: {
  shopId: string;
  actorUid: string;
  record: KathaRecordDoc;
  items: Array<{
    itemType: "product" | "custom";
    productId?: string;
    productName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
  }>;
  billReference?: string;
  billNote?: string;
}): Promise<{ purchaseId: string; subtotalAmount: number; newBalance: number }> {
  const prep = await postKathaApi<any>("/api/katha/shopkeeper/add-purchase", {
    shopId: params.shopId,
    recordId: params.record.recordId,
    items: params.items,
    billReference: params.billReference,
    billNote: params.billNote,
  });

  const recRef = doc(db, "kathaRecords", params.record.recordId);
  const purRef = doc(db, "kathaPurchases", prep.purchaseId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  let liveRegUid = params.record.registeredCustomerId || "";
  await runTransaction(db, async (tx) => {
    const recSnap = await tx.get(recRef);
    if (!recSnap.exists()) throw new Error("Katha record no longer exists.");
    const live = recSnap.data() as KathaRecordDoc;
    if (live.status === "closed") throw new Error("Cannot add purchases to a closed record.");
    liveRegUid = live.registeredCustomerId || liveRegUid;

    tx.set(purRef, {
      purchaseId: prep.purchaseId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      shopId: params.shopId,
      kathaCustomerId: params.record.kathaCustomerId,
      registeredCustomerId: liveRegUid,
      billReference: prep.billReference || "",
      billNote: prep.billNote || "",
      dateIst: prep.dateIst,
      items: prep.items,
      subtotalAmount: prep.subtotalAmount,
      subtotalPaise: prep.subtotalPaise,
      previousBalance: prep.previousBalance,
      newBalance: prep.newBalance,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
    });

    tx.update(recRef, {
      status: prep.nextStatus,
      totalCreditAmount: prep.totalCreditAmount,
      totalCreditPaise: prep.totalCreditPaise,
      remainingBalance: prep.remainingBalance,
      remainingBalancePaise: prep.remainingBalancePaise,
      itemsCount: Number(live.itemsCount || 0) + prep.items.length,
      purchasesCount: Number(live.purchasesCount || 0) + 1,
      firstPurchaseDateIst: live.firstPurchaseDateIst || prep.dateIst,
      lastPurchaseDateIst: prep.dateIst,
      lastPurchaseSummary: prep.lastPurchaseSummary,
      updatedAt: serverTimestamp(),
    });

    tx.set(logRef, {
      logId,
      shopId: params.shopId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      registeredCustomerId: liveRegUid,
      actorUid: params.actorUid,
      actorRole: "shopkeeper",
      action: "purchase_added",
      summary: `Added credit purchase ₹${prep.subtotalAmount} (${prep.lastPurchaseSummary}) to ${params.record.kathaNumber}`.slice(
        0,
        400
      ),
      amountDelta: prep.subtotalAmount,
      metadata: JSON.stringify({ purchaseId: prep.purchaseId }).slice(0, 1000),
      dateIst: prep.dateIst,
      createdAt: serverTimestamp(),
    });
  });

  if (liveRegUid) {
    void sendNotification({
      userId: liveRegUid,
      title: "Credit Purchase Added to Katha",
      message: `${params.record.shopName || "VillageMart Shop"} added ₹${prep.subtotalAmount} (${prep.lastPurchaseSummary}) to Katha ${params.record.kathaNumber}. Balance due: ₹${prep.newBalance}.`,
      type: "shop",
      orderId: params.record.recordId,
    }).catch(() => {});
  }

  return {
    purchaseId: prep.purchaseId,
    subtotalAmount: prep.subtotalAmount,
    newBalance: prep.newBalance,
  };
}

export async function recordKathaCashPaymentTransaction(params: {
  shopId: string;
  actorUid: string;
  record: KathaRecordDoc;
  amount: number;
  cashConfirmed: boolean;
  notes?: string;
  collectionDate?: string;
  entryMethod?: "quick" | "denomination";
  idempotencyKey?: string;
  receivedByName?: string;
}): Promise<{
  paymentId: string;
  receiptId: string;
  receiptNumber: string;
  balanceAfter: number;
  totalPaidAmount: number;
  nextStatus: KathaStatus;
  receipt: KathaReceiptDoc;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    throw new Error("Session expired. Please log in again.");
  }
  const targetRecordId = String(params.record.recordId || (params.record as any).id || "").trim();
  const prep = await postKathaApi<any>("/api/katha/shopkeeper/record-cash", {
    shopId: params.shopId,
    recordId: targetRecordId,
    amount: params.amount,
    cashConfirmed: params.cashConfirmed,
    notes: params.notes,
    collectionDate: params.collectionDate,
    entryMethod: params.entryMethod,
    idempotencyKey: params.idempotencyKey,
    expectedRemainingBalance: Number(params.record.remainingBalance ?? 0),
  });

  const recRef = doc(db, "kathaRecords", targetRecordId);
  const payRef = doc(db, "kathaPayments", prep.paymentId);
  const rcptRef = doc(db, "kathaReceipts", prep.receiptId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  const authUid = currentUser.uid;
  let liveRegUid = String(params.record.registeredCustomerId || "").trim().slice(0, 128);
  let receiptSnapshot: KathaReceiptDoc | null = null;
  let lastPayDiag: Record<string, any> | null = null;
  let lastRcptDiag: Record<string, any> | null = null;
  let lastLogDiag: Record<string, any> | null = null;
  let lastRecUpdateKeys: string[] = [];
  try {
    await runTransaction(db, async (tx) => {
      const recSnap = await tx.get(recRef);
      if (!recSnap.exists()) throw new Error("Katha record not found.");
      const live = recSnap.data() as KathaRecordDoc;
      if (String(live.shopId || "") !== params.shopId) {
        throw new Error("You can only record cash payments for your own shop's Katha.");
      }
      if (live.status === "closed") throw new Error("Record is already closed.");
      const liveRemainingPaise = Number(
        live.remainingBalancePaise ?? Math.round(Number(live.remainingBalance || 0) * 100)
      );
      const expectedBeforePaise = Math.round(Number(prep.balanceBefore ?? 0) * 100);
      if (liveRemainingPaise !== expectedBeforePaise) {
        throw new Error("Katha balance changed concurrently. Please refresh and try again.");
      }
      if (Number(prep.amountPaise) > liveRemainingPaise) {
        throw new Error("Payment amount exceeds live remaining balance.");
      }

      liveRegUid = String(live.registeredCustomerId || liveRegUid || "").trim().slice(0, 128);
      const liveKathaNumber = String(live.kathaNumber || params.record.kathaNumber || "").trim().slice(0, 64);
      const liveShopName = String(live.shopName || params.record.shopName || "Village Shop").trim().slice(0, 140);
      const liveCustomerId = String(live.kathaCustomerId || params.record.kathaCustomerId || "").trim().slice(0, 128);
      const liveCustomerName = String(live.customerName || params.record.customerName || "").trim().slice(0, 120);
      const livePhone = String(live.normalizedPhone || params.record.normalizedPhone || "").trim().slice(0, 16);
      const cleanDateIst = String(prep.dateIst || getClientIstDateString()).slice(0, 20);
      const cleanReceiptNumber = String(prep.receiptNumber || "").slice(0, 80);
      const cleanNotes = String(prep.notes || "").slice(0, 300);
      const cleanAmount = Number(prep.amount || 0);
      const cleanAmountPaise = Number(prep.amountPaise || 0);
      const cleanBalanceBefore = Math.max(0, Number(prep.balanceBefore ?? 0));
      const cleanBalanceAfter = Math.max(0, Number(prep.balanceAfter ?? 0));
      const cleanBalanceAfterPaise = Math.max(0, Number(prep.balanceAfterPaise ?? 0));
      const cleanTotalPaid = Math.max(0, Number(prep.totalPaidAmount ?? 0));
      const cleanTotalPaidPaise = Math.max(0, Number(prep.totalPaidPaise ?? 0));
      const cleanCashPaid = Math.max(0, Number(prep.cashPaidAmount ?? 0));
      const cleanCashPaidPaise = Math.max(0, Number(prep.cashPaidPaise ?? 0));

      const payPayload = {
        paymentId: String(prep.paymentId),
        recordId: targetRecordId,
        kathaNumber: liveKathaNumber,
        shopId: params.shopId,
        shopName: liveShopName,
        kathaCustomerId: liveCustomerId,
        registeredCustomerId: liveRegUid,
        customerName: liveCustomerName,
        normalizedPhone: livePhone,
        mode: "cash" as const,
        amount: cleanAmount,
        amountPaise: cleanAmountPaise,
        balanceBefore: cleanBalanceBefore,
        balanceAfter: cleanBalanceAfter,
        dateIst: cleanDateIst,
        verificationStatus: "verified" as const,
        receiptNumber: cleanReceiptNumber,
        cashConfirmed: true,
        collectedBy: authUid,
        verifiedBy: authUid,
        notes: cleanNotes,
        isSuspicious: false,
      };
      lastPayDiag = payPayload;

      tx.set(payRef, {
        ...payPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        verifiedAt: serverTimestamp(),
      });

      const receiptPayload = {
        receiptId: String(prep.receiptId),
        receiptNumber: cleanReceiptNumber,
        receiptType: "cash_payment" as const,
        shopId: params.shopId,
        shopName: liveShopName,
        recordId: targetRecordId,
        kathaNumber: liveKathaNumber,
        paymentId: String(prep.paymentId),
        kathaCustomerId: liveCustomerId,
        registeredCustomerId: liveRegUid,
        customerName: (liveCustomerName || livePhone).slice(0, 120),
        amount: cleanAmount,
        balanceBefore: cleanBalanceBefore,
        balanceAfter: cleanBalanceAfter,
        issuedAtIst: String(prep.issuedAtIst || "").slice(0, 64),
        createdBy: authUid,
      };
      lastRcptDiag = receiptPayload;

      tx.set(rcptRef, {
        ...receiptPayload,
        createdAt: serverTimestamp(),
      });

      receiptSnapshot = {
        id: String(prep.receiptId),
        ...receiptPayload,
        customerPhone: String(prep.customerPhone || livePhone),
        collectionDate: String(prep.collectionDate || cleanDateIst),
        receivedByName: String(
          prep.receivedByName || params.receivedByName || currentUser.email || "Shop Owner"
        ),
        notes: cleanNotes,
      };

      const recUpdate = {
        status: prep.nextStatus,
        totalPaidAmount: cleanTotalPaid,
        totalPaidPaise: cleanTotalPaidPaise,
        cashPaidAmount: cleanCashPaid,
        cashPaidPaise: cleanCashPaidPaise,
        remainingBalance: cleanBalanceAfter,
        remainingBalancePaise: cleanBalanceAfterPaise,
        paymentsCount: Math.max(0, Number(live.paymentsCount || 0)) + 1,
        lastPaymentDateIst: cleanDateIst,
        updatedAt: serverTimestamp(),
      };
      lastRecUpdateKeys = Object.keys(recUpdate);
      tx.update(recRef, recUpdate);

      const logPayload = {
        logId,
        shopId: params.shopId,
        recordId: targetRecordId,
        kathaNumber: liveKathaNumber,
        registeredCustomerId: liveRegUid,
        actorUid: authUid,
        actorRole: "shopkeeper",
        action: "cash_payment_recorded",
        summary: `Collected cash ₹${cleanAmount} (${cleanReceiptNumber}); balance ₹${cleanBalanceBefore} → ₹${cleanBalanceAfter}`.slice(
          0,
          400
        ),
        amountDelta: -cleanAmount,
        metadata: JSON.stringify({
          paymentId: prep.paymentId,
          receiptNumber: cleanReceiptNumber,
          entryMethod: prep.entryMethod || params.entryMethod || "quick",
          collectionDate: prep.collectionDate || cleanDateIst,
        }).slice(0, 1000),
        dateIst: cleanDateIst,
      };
      lastLogDiag = logPayload;

      tx.set(logRef, {
        ...logPayload,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err: any) {
    const isPermErr =
      err?.code === "permission-denied" ||
      /Missing or insufficient permissions/i.test(String(err?.message || ""));
    if (isPermErr) {
      let userDiag = "unknown";
      let recDiag = "unknown";
      let payloadDiag = "unknown";
      const isValidIdStr = (v: any) =>
        typeof v === "string" && v.length > 0 && v.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(v);
      const isValidStr = (v: any, max: number) => typeof v === "string" && v.length <= max;
      const isFinNum = (v: any) => typeof v === "number" && Number.isFinite(v);
      try {
        const [uSnap, rSnap] = await Promise.all([
          authUid ? getDoc(doc(db, "users", authUid)) : Promise.resolve(null),
          getDoc(recRef),
        ]);
        userDiag = uSnap?.exists()
          ? `role=${String(uSnap.data()?.role || "")},blocked=${String(uSnap.data()?.isBlocked)}`
          : "missing";
        if (rSnap.exists()) {
          const rd = rSnap.data() || {};
          const badFields: string[] = [];
          const checkOptStr = (key: string, maxLen: number) => {
            if (rd[key] != null && !isValidStr(rd[key], maxLen)) {
              badFields.push(`${key}(${typeof rd[key]}:${String(rd[key]).length})`);
            }
          };
          const checkOptNumNonNeg = (key: string) => {
            if (rd[key] != null && (!isFinNum(rd[key]) || rd[key] < 0)) {
              badFields.push(`${key}(${String(rd[key])})`);
            }
          };
          if (!isValidIdStr(rd.recordId) || rd.recordId !== targetRecordId) badFields.push("recordId");
          if (!isValidIdStr(rd.shopId)) badFields.push("shopId");
          if (!isValidStr(rd.kathaNumber, 64) || String(rd.kathaNumber).length < 6) badFields.push("kathaNumber");
          if (!isValidIdStr(rd.kathaCustomerId)) badFields.push("kathaCustomerId");
          if (!isValidStr(rd.normalizedPhone, 16) || String(rd.normalizedPhone).length !== 10) badFields.push("normalizedPhone");
          if (!isFinNum(rd.totalCreditAmount) || rd.totalCreditAmount < 0 || !isFinNum(rd.totalCreditPaise) || rd.totalCreditPaise < 0) badFields.push("totalCredit");
          if (!isFinNum(rd.totalPaidAmount) || rd.totalPaidAmount < 0 || !isFinNum(rd.totalPaidPaise) || rd.totalPaidPaise < 0) badFields.push("totalPaid");
          if (!isFinNum(rd.remainingBalance) || rd.remainingBalance < 0 || !isFinNum(rd.remainingBalancePaise) || rd.remainingBalancePaise < 0) badFields.push("remainingBalance");
          checkOptStr("shopName", 140);
          checkOptStr("shopLocation", 300);
          checkOptStr("shopLogoUrl", 150000);
          checkOptStr("customerName", 120);
          checkOptStr("nickname", 80);
          checkOptStr("alternatePhone", 16);
          checkOptStr("address", 300);
          checkOptStr("registeredCustomerId", 128);
          checkOptStr("linkApprovedBy", 128);
          checkOptStr("dueDate", 20);
          checkOptStr("firstPurchaseDateIst", 20);
          checkOptStr("lastPurchaseDateIst", 20);
          checkOptStr("lastPurchaseSummary", 260);
          checkOptStr("lastPaymentDateIst", 20);
          checkOptStr("closedBy", 128);
          checkOptStr("closureNote", 300);
          checkOptStr("notes", 500);
          checkOptStr("suspiciousReason", 400);
          checkOptStr("createdBy", 128);
          checkOptNumNonNeg("cashPaidAmount");
          checkOptNumNonNeg("cashPaidPaise");
          checkOptNumNonNeg("onlineVerifiedAmount");
          checkOptNumNonNeg("onlineVerifiedPaise");
          checkOptNumNonNeg("itemsCount");
          checkOptNumNonNeg("purchasesCount");
          checkOptNumNonNeg("paymentsCount");
          checkOptNumNonNeg("adjustmentsCount");
          if (rd.totalAdjustmentAmount != null && !isFinNum(rd.totalAdjustmentAmount)) badFields.push("totalAdjustmentAmount");
          if (rd.totalAdjustmentPaise != null && !isFinNum(rd.totalAdjustmentPaise)) badFields.push("totalAdjustmentPaise");
          if (rd.isSuspicious != null && typeof rd.isSuspicious !== "boolean") badFields.push("isSuspicious");
          if (rd.linkStatus != null && !["linked_registered", "walkin", "claimed_verified"].includes(String(rd.linkStatus))) badFields.push(`linkStatus=${String(rd.linkStatus)}`);
          if (rd.linkedAtMs != null && !isFinNum(rd.linkedAtMs)) badFields.push("linkedAtMs");
          if (rd.dueAtMs != null && !isFinNum(rd.dueAtMs)) badFields.push("dueAtMs");
          if (rd.creditLimit != null && (!isFinNum(rd.creditLimit) || rd.creditLimit < 0 || rd.creditLimit > 5000000)) badFields.push("creditLimit");
          if (!["open", "partial", "overdue", "settled"].includes(String(prep.nextStatus))) badFields.push(`nextStatus=${String(prep.nextStatus)}`);
          recDiag = `shopMatch=${String(rd.shopId || "") === authUid},paramShopMatch=${params.shopId === authUid},status=${String(rd.status || "")},updKeys=${lastRecUpdateKeys.length},bad=[${badFields.join(",")}]`;
        } else {
          recDiag = "missing";
        }
        const payBad: string[] = [];
        if (lastPayDiag) {
          if (!isValidIdStr(lastPayDiag.paymentId)) payBad.push("paymentId");
          if (!isValidIdStr(lastPayDiag.recordId)) payBad.push("recordId");
          if (!isValidIdStr(lastPayDiag.shopId)) payBad.push("shopId");
          if (!isValidIdStr(lastPayDiag.kathaCustomerId)) payBad.push("kathaCustomerId");
          if (!isFinNum(lastPayDiag.amount) || lastPayDiag.amount <= 0 || lastPayDiag.amount > 5000000) payBad.push("amount");
          if (!isFinNum(lastPayDiag.amountPaise) || lastPayDiag.amountPaise <= 0) payBad.push("amountPaise");
          if (!isFinNum(lastPayDiag.balanceBefore) || lastPayDiag.balanceBefore < 0) payBad.push("balanceBefore");
          if (!isFinNum(lastPayDiag.balanceAfter) || lastPayDiag.balanceAfter < 0) payBad.push("balanceAfter");
          if (!isValidStr(lastPayDiag.dateIst, 20)) payBad.push("dateIst");
          if (!isValidStr(lastPayDiag.receiptNumber, 80)) payBad.push("receiptNumber");
          if (!isValidStr(lastPayDiag.kathaNumber, 64)) payBad.push("kathaNumber");
          if (!isValidStr(lastPayDiag.shopName, 140)) payBad.push("shopName");
          if (!isValidStr(lastPayDiag.registeredCustomerId, 128)) payBad.push("registeredCustomerId");
          if (!isValidStr(lastPayDiag.customerName, 120)) payBad.push("customerName");
          if (!isValidStr(lastPayDiag.normalizedPhone, 16)) payBad.push("normalizedPhone");
          if (!isValidStr(lastPayDiag.collectedBy, 128)) payBad.push("collectedBy");
          if (!isValidStr(lastPayDiag.verifiedBy, 128)) payBad.push("verifiedBy");
          if (!isValidStr(lastPayDiag.notes, 300)) payBad.push("notes");
        }
        const rcptBad: string[] = [];
        if (lastRcptDiag) {
          if (!isValidIdStr(lastRcptDiag.receiptId)) rcptBad.push("receiptId");
          if (!isValidStr(lastRcptDiag.receiptNumber, 80)) rcptBad.push("receiptNumber");
          if (!isValidIdStr(lastRcptDiag.shopId)) rcptBad.push("shopId");
          if (!isValidIdStr(lastRcptDiag.recordId)) rcptBad.push("recordId");
          if (!isValidStr(lastRcptDiag.kathaNumber, 64)) rcptBad.push("kathaNumber");
          if (!isValidIdStr(lastRcptDiag.kathaCustomerId)) rcptBad.push("kathaCustomerId");
          if (!isFinNum(lastRcptDiag.amount) || lastRcptDiag.amount < 0) rcptBad.push("amount");
          if (!isValidStr(lastRcptDiag.shopName, 140)) rcptBad.push("shopName");
          if (!isValidStr(lastRcptDiag.paymentId, 128)) rcptBad.push("paymentId");
          if (!isValidStr(lastRcptDiag.registeredCustomerId, 128)) rcptBad.push("registeredCustomerId");
          if (!isValidStr(lastRcptDiag.customerName, 120)) rcptBad.push("customerName");
          if (!isFinNum(lastRcptDiag.balanceBefore) || lastRcptDiag.balanceBefore < 0) rcptBad.push("balanceBefore");
          if (!isFinNum(lastRcptDiag.balanceAfter) || lastRcptDiag.balanceAfter < 0) rcptBad.push("balanceAfter");
          if (!isValidStr(lastRcptDiag.issuedAtIst, 64)) rcptBad.push("issuedAtIst");
          if (!isValidStr(lastRcptDiag.createdBy, 128)) rcptBad.push("createdBy");
        }
        const logBad: string[] = [];
        if (lastLogDiag) {
          if (!isValidIdStr(lastLogDiag.logId)) logBad.push("logId");
          if (!isValidIdStr(lastLogDiag.shopId)) logBad.push("shopId");
          if (!isValidIdStr(lastLogDiag.actorUid) || lastLogDiag.actorUid !== authUid) logBad.push("actorUid");
          if (!isValidStr(lastLogDiag.actorRole, 40)) logBad.push("actorRole");
          if (!isValidStr(lastLogDiag.action, 80)) logBad.push("action");
          if (!isValidStr(lastLogDiag.summary, 400)) logBad.push("summary");
          if (!isValidStr(lastLogDiag.recordId, 128)) logBad.push("recordId");
          if (!isValidStr(lastLogDiag.kathaNumber, 64)) logBad.push("kathaNumber");
          if (!isValidStr(lastLogDiag.registeredCustomerId, 128)) logBad.push("registeredCustomerId");
          if (!isFinNum(lastLogDiag.amountDelta)) logBad.push("amountDelta");
          if (!isValidStr(lastLogDiag.metadata, 1000)) logBad.push("metadata");
          if (!isValidStr(lastLogDiag.dateIst, 20)) logBad.push("dateIst");
        }
        payloadDiag = `payBad=[${payBad.join(",")}],rcptBad=[${rcptBad.join(",")}],logBad=[${logBad.join(",")}]`;
      } catch {
        // Keep base diagnostic values
      }
      try {
        const restRes = await postKathaApi<any>("/api/katha/shopkeeper/commit-cash", {
          shopId: params.shopId,
          recordId: targetRecordId,
          paymentId: String(prep.paymentId),
          receiptId: String(prep.receiptId),
          logId,
          receiptNumber: String(prep.receiptNumber || ""),
          dateIst: String(prep.dateIst || getClientIstDateString()),
          issuedAtIst: String(prep.issuedAtIst || ""),
          amount: Number(prep.amount || params.amount),
          cashConfirmed: params.cashConfirmed,
          notes: String(prep.notes || params.notes || ""),
          entryMethod: prep.entryMethod || params.entryMethod || "quick",
          collectionDate: String(prep.collectionDate || params.collectionDate || prep.dateIst || ""),
          expectedRemainingBalance: Number(prep.balanceBefore ?? params.record.remainingBalance ?? 0),
        });
        if (restRes?.ok) {
          liveRegUid = String(restRes.liveRegUid || liveRegUid || "").trim().slice(0, 128);
          if (liveRegUid) {
            void sendNotification({
              userId: liveRegUid,
              title: "Cash Payment Recorded in Katha",
              message: `${params.record.shopName || "VillageMart Shop"} recorded your physical cash payment of ₹${prep.amount} (Receipt ${restRes.receiptNumber || prep.receiptNumber}). Remaining balance: ₹${restRes.balanceAfter ?? prep.balanceAfter}.`,
              type: "payment",
              orderId: params.record.recordId,
            }).catch(() => {});
          }
          return {
            paymentId: String(restRes.paymentId || prep.paymentId),
            receiptId: String(restRes.receiptId || prep.receiptId),
            receiptNumber: String(restRes.receiptNumber || prep.receiptNumber),
            balanceAfter: Number(restRes.balanceAfter ?? prep.balanceAfter),
            totalPaidAmount: Number(restRes.totalPaidAmount ?? prep.totalPaidAmount),
            nextStatus: (restRes.nextStatus || prep.nextStatus) as KathaStatus,
            receipt: restRes.receipt as KathaReceiptDoc,
          };
        }
      } catch (restErr: any) {
        console.error(
          "Katha payment save failed:",
          OperationType.WRITE,
          restErr?.message || err?.message || "Permission denied"
        );
        throw new Error(
          restErr?.message || "Unable to save cash payment. Please refresh and try again."
        );
      }
      console.error(
        "Katha payment save failed:",
        OperationType.WRITE,
        err?.message || "Permission denied"
      );
      throw new Error(err?.message || "Unable to save cash payment. Please refresh and try again.");
    }
    throw err;
  }

  if (liveRegUid) {
    void sendNotification({
      userId: liveRegUid,
      title: "Cash Payment Recorded in Katha",
      message: `${params.record.shopName || "VillageMart Shop"} recorded your physical cash payment of ₹${prep.amount} (Receipt ${prep.receiptNumber}). Remaining balance: ₹${prep.balanceAfter}.`,
      type: "payment",
      orderId: params.record.recordId,
    }).catch(() => {});
  }

  return {
    paymentId: prep.paymentId,
    receiptId: prep.receiptId,
    receiptNumber: prep.receiptNumber,
    balanceAfter: prep.balanceAfter,
    totalPaidAmount: prep.totalPaidAmount,
    nextStatus: prep.nextStatus,
    receipt: receiptSnapshot || {
      id: String(prep.receiptId),
      receiptId: String(prep.receiptId),
      receiptNumber: String(prep.receiptNumber),
      receiptType: "cash_payment",
      shopId: params.shopId,
      shopName: String(prep.shopName || params.record.shopName || "VillageMart Shop"),
      recordId: targetRecordId,
      kathaNumber: String(params.record.kathaNumber || ""),
      paymentId: String(prep.paymentId),
      kathaCustomerId: String(params.record.kathaCustomerId || ""),
      registeredCustomerId: liveRegUid,
      customerName: String(params.record.customerName || params.record.normalizedPhone || "Customer"),
      customerPhone: String(prep.customerPhone || params.record.normalizedPhone || ""),
      amount: Number(prep.amount || 0),
      balanceBefore: Number(prep.balanceBefore ?? 0),
      balanceAfter: Number(prep.balanceAfter ?? 0),
      issuedAtIst: String(prep.issuedAtIst || ""),
      collectionDate: String(prep.collectionDate || prep.dateIst || ""),
      receivedByName: String(prep.receivedByName || params.receivedByName || "Shop Owner"),
      notes: String(prep.notes || ""),
      createdBy: authUid,
    },
  };
}

export async function recordKathaOnlinePaymentTransaction(params: {
  shopId: string;
  actorUid: string;
  record: KathaRecordDoc;
  amount: number;
  utrNumber: string;
  screenshotHash?: string;
  screenshotPreview?: string;
  ocrAmountMatchStatus?: string;
  mode?: "online_qr" | "online_manual";
  notes?: string;
}): Promise<{ paymentId: string; receiptNumber: string; balanceAfter: number }> {
  const prep = await postKathaApi<any>("/api/katha/shopkeeper/record-online", {
    shopId: params.shopId,
    recordId: params.record.recordId,
    amount: params.amount,
    utrNumber: params.utrNumber,
    screenshotHash: params.screenshotHash,
    ocrAmountMatchStatus: params.ocrAmountMatchStatus,
    mode: params.mode || "online_qr",
    notes: params.notes,
  });

  const recRef = doc(db, "kathaRecords", params.record.recordId);
  const payRef = doc(db, "kathaPayments", prep.paymentId);
  const rcptRef = doc(db, "kathaReceipts", prep.receiptId);
  const utrClaimRef = doc(db, "paymentClaims", prep.utrClaimId);
  const hashClaimRef = prep.hashClaimId ? doc(db, "paymentClaims", prep.hashClaimId) : null;
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  await runTransaction(db, async (tx) => {
    const [recSnap, utrSnap, hashSnap] = await Promise.all([
      tx.get(recRef),
      tx.get(utrClaimRef),
      hashClaimRef ? tx.get(hashClaimRef) : Promise.resolve(null),
    ]);
    if (!recSnap.exists()) throw new Error("Katha record not found.");
    if (utrSnap.exists()) throw new Error("Duplicate UTR detected. This reference has already been used.");
    if (hashSnap && hashSnap.exists()) {
      throw new Error("Duplicate screenshot detected. Upload a fresh payment proof.");
    }
    const live = recSnap.data() as KathaRecordDoc;
    if (live.status === "closed") throw new Error("Katha record is already closed.");

    tx.set(utrClaimRef, {
      claimType: "utr",
      value: prep.normalizedUtr.slice(0, 120),
      orderId: params.record.recordId,
      shopId: params.shopId,
      customerId: params.record.registeredCustomerId || params.record.kathaCustomerId,
      amount: prep.amount,
      claimScope: "katha",
      createdAt: serverTimestamp(),
    });

    if (hashClaimRef && params.screenshotHash) {
      tx.set(hashClaimRef, {
        claimType: "screenshot_hash",
        value: params.screenshotHash.slice(0, 64),
        orderId: params.record.recordId,
        shopId: params.shopId,
        customerId: params.record.registeredCustomerId || params.record.kathaCustomerId,
        amount: prep.amount,
        claimScope: "katha",
        createdAt: serverTimestamp(),
      });
    }

    tx.set(payRef, {
      paymentId: prep.paymentId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      shopId: params.shopId,
      shopName: params.record.shopName || "Village Shop",
      kathaCustomerId: params.record.kathaCustomerId,
      customerName: params.record.customerName || "",
      normalizedPhone: params.record.normalizedPhone,
      mode: prep.mode,
      amount: prep.amount,
      amountPaise: prep.amountPaise,
      balanceBefore: prep.balanceBefore,
      balanceAfter: prep.balanceAfter,
      dateIst: prep.dateIst,
      verificationStatus: "verified",
      receiptNumber: prep.receiptNumber,
      utrNumber: prep.normalizedUtr,
      screenshotHash: (params.screenshotHash || "").slice(0, 64),
      screenshotPreview: (params.screenshotPreview || "").slice(0, 150000),
      ocrAmountMatchStatus: prep.ocrAmountMatchStatus,
      collectedBy: params.actorUid,
      verifiedBy: params.actorUid,
      notes: prep.notes || "",
      isSuspicious: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      verifiedAt: serverTimestamp(),
    });

    tx.set(rcptRef, {
      receiptId: prep.receiptId,
      receiptNumber: prep.receiptNumber,
      receiptType: "online_payment",
      shopId: params.shopId,
      shopName: params.record.shopName || "Village Shop",
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      paymentId: prep.paymentId,
      kathaCustomerId: params.record.kathaCustomerId,
      customerName: params.record.customerName || params.record.normalizedPhone,
      amount: prep.amount,
      balanceBefore: prep.balanceBefore,
      balanceAfter: prep.balanceAfter,
      issuedAtIst: prep.issuedAtIst,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
    });

    tx.update(recRef, {
      status: prep.nextStatus,
      totalPaidAmount: prep.totalPaidAmount,
      totalPaidPaise: prep.totalPaidPaise,
      onlineVerifiedAmount: prep.onlineVerifiedAmount,
      onlineVerifiedPaise: prep.onlineVerifiedPaise,
      remainingBalance: prep.balanceAfter,
      remainingBalancePaise: prep.balanceAfterPaise,
      paymentsCount: Number(live.paymentsCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });

    tx.set(logRef, {
      logId,
      shopId: params.shopId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      actorUid: params.actorUid,
      actorRole: "shopkeeper",
      action: "online_payment_verified",
      summary: `Verified online UPI ₹${prep.amount} (UTR ${prep.normalizedUtr}, ${prep.receiptNumber}); balance ₹${prep.balanceBefore} → ₹${prep.balanceAfter}`.slice(
        0,
        400
      ),
      amountDelta: -prep.amount,
      metadata: JSON.stringify({ paymentId: prep.paymentId, utr: prep.normalizedUtr }).slice(0, 1000),
      dateIst: prep.dateIst,
      createdAt: serverTimestamp(),
    });
  });

  return {
    paymentId: prep.paymentId,
    receiptNumber: prep.receiptNumber,
    balanceAfter: prep.balanceAfter,
  };
}

export async function reviewKathaOnlineProofTransaction(params: {
  shopId: string;
  actorUid: string;
  payment: KathaPaymentDoc;
  decision: "approve" | "reject";
  rejectionReason?: string;
}): Promise<{ status: "verified" | "rejected"; receiptNumber?: string }> {
  const prep = await postKathaApi<any>("/api/katha/shopkeeper/review-online-proof", {
    shopId: params.shopId,
    paymentId: params.payment.paymentId,
    decision: params.decision,
    rejectionReason: params.rejectionReason,
  });

  const payRef = doc(db, "kathaPayments", params.payment.paymentId);
  const recRef = doc(db, "kathaRecords", params.payment.recordId);
  const linkRef = params.payment.paymentLinkId
    ? doc(db, "kathaPaymentLinks", params.payment.paymentLinkId)
    : null;
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  if (prep.decision === "reject") {
    await runTransaction(db, async (tx) => {
      tx.update(payRef, {
        verificationStatus: "rejected",
        rejectionReason: prep.rejectionReason,
        verifiedBy: params.actorUid,
        verifiedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (linkRef) {
        tx.update(linkRef, { status: "revoked", updatedAt: serverTimestamp() });
      }
      tx.set(logRef, {
        logId,
        shopId: params.shopId,
        recordId: params.payment.recordId,
        kathaNumber: params.payment.kathaNumber || "",
        actorUid: params.actorUid,
        actorRole: "shopkeeper",
        action: "online_payment_rejected",
        summary: `Rejected online proof ₹${params.payment.amount} (${params.payment.utrNumber || "No UTR"}): ${prep.rejectionReason}`.slice(
          0,
          400
        ),
        amountDelta: 0,
        metadata: JSON.stringify({ paymentId: params.payment.paymentId }).slice(0, 1000),
        dateIst: prep.dateIst,
        createdAt: serverTimestamp(),
      });
    });
    return { status: "rejected" };
  }

  const rcptRef = doc(db, "kathaReceipts", prep.receiptId);
  await runTransaction(db, async (tx) => {
    const recSnap = await tx.get(recRef);
    if (!recSnap.exists()) throw new Error("Katha record not found.");
    const live = recSnap.data() as KathaRecordDoc;

    tx.update(payRef, {
      verificationStatus: "verified",
      balanceBefore: prep.balanceBefore,
      balanceAfter: prep.balanceAfter,
      receiptNumber: prep.receiptNumber,
      verifiedBy: params.actorUid,
      verifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(rcptRef, {
      receiptId: prep.receiptId,
      receiptNumber: prep.receiptNumber,
      receiptType: "online_payment",
      shopId: params.shopId,
      shopName: params.payment.shopName || live.shopName || "Village Shop",
      recordId: params.payment.recordId,
      kathaNumber: params.payment.kathaNumber || live.kathaNumber,
      paymentId: params.payment.paymentId,
      kathaCustomerId: params.payment.kathaCustomerId,
      customerName: params.payment.customerName || live.customerName || live.normalizedPhone,
      amount: params.payment.amount,
      balanceBefore: prep.balanceBefore,
      balanceAfter: prep.balanceAfter,
      issuedAtIst: prep.issuedAtIst,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
    });

    tx.update(recRef, {
      status: prep.nextStatus,
      totalPaidAmount: prep.totalPaidAmount,
      totalPaidPaise: prep.totalPaidPaise,
      onlineVerifiedAmount: prep.onlineVerifiedAmount,
      onlineVerifiedPaise: prep.onlineVerifiedPaise,
      remainingBalance: prep.balanceAfter,
      remainingBalancePaise: prep.balanceAfterPaise,
      paymentsCount: Number(live.paymentsCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });

    if (linkRef) {
      tx.update(linkRef, { status: "used", updatedAt: serverTimestamp() });
    }

    tx.set(logRef, {
      logId,
      shopId: params.shopId,
      recordId: params.payment.recordId,
      kathaNumber: params.payment.kathaNumber || live.kathaNumber,
      actorUid: params.actorUid,
      actorRole: "shopkeeper",
      action: "online_payment_verified",
      summary: `Approved link proof ₹${params.payment.amount} (${prep.receiptNumber}); balance ₹${prep.balanceBefore} → ₹${prep.balanceAfter}`.slice(
        0,
        400
      ),
      amountDelta: -params.payment.amount,
      metadata: JSON.stringify({ paymentId: params.payment.paymentId }).slice(0, 1000),
      dateIst: prep.dateIst,
      createdAt: serverTimestamp(),
    });
  });

  return { status: "verified", receiptNumber: prep.receiptNumber };
}

export async function closeKathaRecordTransaction(params: {
  shopId: string;
  actorUid: string;
  record: KathaRecordDoc;
  closureNote?: string;
}): Promise<{ receiptNumber: string }> {
  const prep = await postKathaApi<any>("/api/katha/shopkeeper/close-record", {
    shopId: params.shopId,
    recordId: params.record.recordId,
    closureNote: params.closureNote,
  });

  const recRef = doc(db, "kathaRecords", params.record.recordId);
  const custRef = doc(db, "kathaCustomers", params.record.kathaCustomerId);
  const lockRef = doc(db, "kathaOpenLocks", prep.lockId);
  const rcptRef = doc(db, "kathaReceipts", prep.receiptId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  let liveRegUid = params.record.registeredCustomerId || "";
  await runTransaction(db, async (tx) => {
    const recSnap = await tx.get(recRef);
    if (!recSnap.exists()) throw new Error("Katha record not found.");
    const live = recSnap.data() as KathaRecordDoc;
    if (Number(live.remainingBalancePaise || 0) > 0 || Number(live.remainingBalance || 0) > 0) {
      throw new Error("Cannot close record with unpaid remaining balance.");
    }
    liveRegUid = live.registeredCustomerId || liveRegUid;

    tx.update(recRef, {
      status: "closed",
      closedBy: params.actorUid,
      closureNote: prep.closureNote,
      closedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.delete(lockRef);

    tx.update(custRef, {
      activeKathaRecordId: null,
      updatedAt: serverTimestamp(),
    });

    tx.set(rcptRef, {
      receiptId: prep.receiptId,
      receiptNumber: prep.receiptNumber,
      receiptType: "katha_closure",
      shopId: params.shopId,
      shopName: params.record.shopName || "Village Shop",
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      kathaCustomerId: params.record.kathaCustomerId,
      registeredCustomerId: liveRegUid,
      customerName: params.record.customerName || params.record.normalizedPhone,
      amount: params.record.totalCreditAmount,
      balanceBefore: 0,
      balanceAfter: 0,
      issuedAtIst: prep.issuedAtIst,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
    });

    tx.set(logRef, {
      logId,
      shopId: params.shopId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      registeredCustomerId: liveRegUid,
      actorUid: params.actorUid,
      actorRole: "shopkeeper",
      action: "katha_closed",
      summary: `Closed & archived Katha ${params.record.kathaNumber} (₹${params.record.totalCreditAmount} fully settled; ${prep.receiptNumber})`.slice(
        0,
        400
      ),
      amountDelta: 0,
      metadata: JSON.stringify({ closureReceipt: prep.receiptNumber }).slice(0, 1000),
      dateIst: prep.dateIst,
      createdAt: serverTimestamp(),
    });
  });

  if (liveRegUid) {
    void sendNotification({
      userId: liveRegUid,
      title: "Digital Katha Settled & Closed",
      message: `Your Katha ${params.record.kathaNumber} at ${params.record.shopName || "VillageMart Shop"} is settled (₹0 balance) and closed. Settlement receipt ${prep.receiptNumber} is ready.`,
      type: "shop",
      orderId: params.record.recordId,
    }).catch(() => {});
  }

  return { receiptNumber: prep.receiptNumber };
}

export async function addKathaAdjustmentTransaction(params: {
  shopId: string;
  actorUid: string;
  record: KathaRecordDoc;
  adjustmentType: KathaAdjustmentType;
  amount: number;
  reason: string;
  referencePurchaseId?: string;
}): Promise<{ adjustmentId: string; newBalance: number }> {
  const prep = await postKathaApi<any>("/api/katha/shopkeeper/prepare-adjustment", {
    shopId: params.shopId,
    recordId: params.record.recordId,
    adjustmentType: params.adjustmentType,
    amount: params.amount,
    reason: params.reason,
    referencePurchaseId: params.referencePurchaseId,
  });

  const recRef = doc(db, "kathaRecords", params.record.recordId);
  const adjRef = doc(db, "kathaAdjustments", prep.adjustmentId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  let liveRegUid = params.record.registeredCustomerId || "";
  await runTransaction(db, async (tx) => {
    const recSnap = await tx.get(recRef);
    if (!recSnap.exists()) throw new Error("Katha record not found.");
    const live = recSnap.data() as KathaRecordDoc;
    if (live.status === "closed") throw new Error("Cannot adjust a closed Katha record.");
    liveRegUid = live.registeredCustomerId || liveRegUid;

    tx.set(adjRef, {
      adjustmentId: prep.adjustmentId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      shopId: params.shopId,
      kathaCustomerId: params.record.kathaCustomerId,
      registeredCustomerId: liveRegUid,
      adjustmentType: prep.adjustmentType,
      reason: prep.reason,
      referencePurchaseId: prep.referencePurchaseId || "",
      amount: prep.amount,
      amountPaise: prep.amountPaise,
      previousBalance: prep.previousBalance,
      newBalance: prep.newBalance,
      dateIst: prep.dateIst,
      createdBy: params.actorUid,
      createdByRole: "shopkeeper",
      createdAt: serverTimestamp(),
    });

    tx.update(recRef, {
      status: prep.nextStatus,
      totalCreditAmount: prep.totalCreditAmount,
      totalCreditPaise: prep.totalCreditPaise,
      remainingBalance: prep.remainingBalance,
      remainingBalancePaise: prep.remainingBalancePaise,
      adjustmentsCount: Number(live.adjustmentsCount || 0) + 1,
      totalAdjustmentAmount: prep.totalAdjustmentAmount,
      totalAdjustmentPaise: prep.totalAdjustmentPaise,
      updatedAt: serverTimestamp(),
    });

    const adjSign = prep.adjustmentType === "correction_debit" ? 1 : -1;
    tx.set(logRef, {
      logId,
      shopId: params.shopId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      registeredCustomerId: liveRegUid,
      actorUid: params.actorUid,
      actorRole: "shopkeeper",
      action: `adjustment_${prep.adjustmentType}`,
      summary: `${prep.adjustmentType.replace("_", " ")} ₹${prep.amount} (${prep.reason}); balance ₹${prep.previousBalance} → ₹${prep.newBalance}`.slice(
        0,
        400
      ),
      amountDelta: adjSign * prep.amount,
      metadata: JSON.stringify({ adjustmentId: prep.adjustmentId }).slice(0, 1000),
      dateIst: prep.dateIst,
      createdAt: serverTimestamp(),
    });
  });

  if (liveRegUid) {
    void sendNotification({
      userId: liveRegUid,
      title: "Katha Adjustment Recorded",
      message: `${params.record.shopName || "VillageMart Shop"} recorded a ₹${prep.amount} ledger adjustment (${prep.reason}) on Katha ${params.record.kathaNumber}. Balance: ₹${prep.newBalance}.`,
      type: "shop",
      orderId: params.record.recordId,
    }).catch(() => {});
  }

  return {
    adjustmentId: prep.adjustmentId,
    newBalance: prep.newBalance,
  };
}

export async function submitCustomerKathaClaimTransaction(params: {
  shopId: string;
  mobile?: string;
}): Promise<{ claimId: string; kathaNumber: string; shopName: string }> {
  const prep = await postKathaApi<any>("/api/katha/customer/claim-request", {
    shopId: params.shopId,
    mobile: params.mobile,
  });

  await setDoc(doc(db, "kathaClaimRequests", prep.claimId), {
    claimId: prep.claimId,
    shopId: prep.shopId,
    shopName: prep.shopName,
    recordId: prep.recordId,
    kathaNumber: prep.kathaNumber,
    kathaCustomerId: prep.kathaCustomerId,
    customerUid: prep.customerUid,
    customerName: prep.customerName || "",
    customerEmailMasked: prep.customerEmailMasked || "",
    verifiedPhone: prep.verifiedPhone,
    otpVerifiedProvider: prep.otpVerifiedProvider || "firebase_phone",
    status: "pending_shop_approval",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  void sendNotification({
    userId: prep.shopId,
    title: "Customer Katha Link Request",
    message: `${prep.customerName || "A verified customer"} (+91 ${prep.verifiedPhone}) requested to link walk-in Katha ${prep.kathaNumber} to their customer portal.`,
    type: "shop",
    orderId: prep.recordId,
  }).catch(() => {});

  return {
    claimId: prep.claimId,
    kathaNumber: prep.kathaNumber,
    shopName: prep.shopName,
  };
}

export async function reviewKathaClaimTransaction(params: {
  shopId: string;
  actorUid: string;
  claim: KathaClaimRequestDoc;
  decision: "approve" | "reject";
  decisionNote?: string;
}): Promise<{ status: "approved" | "rejected" }> {
  const prep = await postKathaApi<any>("/api/katha/claims/review", {
    shopId: params.shopId,
    claimId: params.claim.claimId,
    decision: params.decision,
    decisionNote: params.decisionNote,
  });

  const claimRef = doc(db, "kathaClaimRequests", prep.claimId);
  const recRef = doc(db, "kathaRecords", prep.recordId);
  const custRef = doc(db, "kathaCustomers", prep.kathaCustomerId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  await runTransaction(db, async (tx) => {
    const claimSnap = await tx.get(claimRef);
    if (!claimSnap.exists() || claimSnap.data()?.status !== "pending_shop_approval") {
      throw new Error("Claim request is no longer pending approval.");
    }

    if (prep.decision === "reject") {
      tx.update(claimRef, {
        status: "rejected",
        reviewedBy: params.actorUid,
        reviewedByRole: prep.reviewedByRole,
        decisionNote: prep.decisionNote,
        updatedAt: serverTimestamp(),
      });
      tx.set(logRef, {
        logId,
        shopId: prep.shopId,
        recordId: prep.recordId,
        kathaNumber: prep.kathaNumber,
        actorUid: params.actorUid,
        actorRole: prep.reviewedByRole,
        action: "katha_claim_rejected",
        summary: `Rejected walk-in Katha link claim for ${prep.kathaNumber}: ${prep.decisionNote}`.slice(
          0,
          400
        ),
        amountDelta: 0,
        dateIst: prep.dateIst,
        createdAt: serverTimestamp(),
      });
      return;
    }

    tx.update(claimRef, {
      status: "approved",
      reviewedBy: params.actorUid,
      reviewedByRole: prep.reviewedByRole,
      decisionNote: prep.decisionNote,
      updatedAt: serverTimestamp(),
    });

    tx.update(recRef, {
      registeredCustomerId: prep.customerUid,
      linkStatus: "claimed_verified",
      linkedAtMs: prep.linkedAtMs,
      linkApprovedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });

    tx.update(custRef, {
      registeredCustomerId: prep.customerUid,
      updatedAt: serverTimestamp(),
    });

    tx.set(logRef, {
      logId,
      shopId: prep.shopId,
      recordId: prep.recordId,
      kathaNumber: prep.kathaNumber,
      registeredCustomerId: prep.customerUid,
      actorUid: params.actorUid,
      actorRole: prep.reviewedByRole,
      action: "katha_claim_approved",
      summary: `Approved OTP-verified customer link for ${prep.kathaNumber} (+91 ${prep.verifiedPhone})`.slice(
        0,
        400
      ),
      amountDelta: 0,
      dateIst: prep.dateIst,
      createdAt: serverTimestamp(),
    });
  });

  if (prep.decision === "approve") {
    // Backfill registeredCustomerId onto pre-claim purchases/payments/receipts/auditLogs
    void (async () => {
      try {
        const [purSnap, paySnap, rcptSnap, logSnap] = await Promise.all([
          getDocs(query(collection(db, "kathaPurchases"), where("shopId", "==", prep.shopId), limit(500))),
          getDocs(query(collection(db, "kathaPayments"), where("shopId", "==", prep.shopId), limit(500))),
          getDocs(query(collection(db, "kathaReceipts"), where("shopId", "==", prep.shopId), limit(300))),
          getDocs(query(collection(db, "kathaAuditLogs"), where("shopId", "==", prep.shopId), limit(300))),
        ]);
        await backfillLinkedKathaChildDocs({
          record: {
            recordId: prep.recordId,
            registeredCustomerId: prep.customerUid,
          } as KathaRecordDoc,
          purchases: purSnap.docs.map((d) => ({ id: d.id, ...d.data() } as KathaPurchaseDoc)),
          payments: paySnap.docs.map((d) => ({ id: d.id, ...d.data() } as KathaPaymentDoc)),
          receipts: rcptSnap.docs.map((d) => ({ id: d.id, ...d.data() } as KathaReceiptDoc)),
          auditLogs: logSnap.docs.map((d) => ({ id: d.id, ...d.data() } as KathaAuditLogDoc)),
        });
      } catch {
        // Silent best-effort backfill
      }
    })();

    void sendNotification({
      userId: prep.customerUid,
      title: "Walk-In Katha Linked to Your Account",
      message: `${params.claim.shopName || "VillageMart Shop"} approved your request to link Katha ${prep.kathaNumber}. View your full ledger in My Digital Katha.`,
      type: "shop",
      orderId: prep.recordId,
    }).catch(() => {});
    return { status: "approved" };
  }

  void sendNotification({
    userId: prep.customerUid,
    title: "Katha Link Request Update",
    message: `${params.claim.shopName || "VillageMart Shop"} declined your link request for ${prep.kathaNumber}: ${prep.decisionNote}`,
    type: "shop",
    orderId: prep.recordId,
  }).catch(() => {});
  return { status: "rejected" };
}

export async function backfillLinkedKathaChildDocs(params: {
  record: KathaRecordDoc;
  purchases: KathaPurchaseDoc[];
  payments: KathaPaymentDoc[];
  receipts: KathaReceiptDoc[];
  auditLogs: KathaAuditLogDoc[];
}): Promise<number> {
  const regUid = String(params.record.registeredCustomerId || "").trim();
  if (!regUid) return 0;

  const updates: Array<Promise<void>> = [];
  for (const p of params.purchases) {
    if (p.recordId === params.record.recordId && !p.registeredCustomerId) {
      updates.push(
        updateDoc(doc(db, "kathaPurchases", p.purchaseId), { registeredCustomerId: regUid }).catch(() => {})
      );
    }
  }
  for (const pay of params.payments) {
    if (pay.recordId === params.record.recordId && !pay.registeredCustomerId) {
      updates.push(
        updateDoc(doc(db, "kathaPayments", pay.paymentId), { registeredCustomerId: regUid }).catch(() => {})
      );
    }
  }
  for (const rcpt of params.receipts) {
    if (rcpt.recordId === params.record.recordId && !rcpt.registeredCustomerId) {
      updates.push(
        updateDoc(doc(db, "kathaReceipts", rcpt.receiptId), { registeredCustomerId: regUid }).catch(() => {})
      );
    }
  }
  for (const log of params.auditLogs) {
    if (log.recordId === params.record.recordId && !log.registeredCustomerId) {
      updates.push(
        updateDoc(doc(db, "kathaAuditLogs", log.logId), { registeredCustomerId: regUid }).catch(() => {})
      );
    }
  }
  if (updates.length > 0) {
    await Promise.all(updates);
  }
  return updates.length;
}

export async function createKathaPaymentLinkTransaction(params: {
  shopId: string;
  actorUid: string;
  recordId: string;
  requestedAmount: number;
  expiresInHours?: number;
}): Promise<{ linkId: string; fullPayUrl: string; expectedAmount: number; expiresAtMs: number }> {
  const prep = await postKathaApi<any>("/api/katha/payment-links/create", params);
  const linkRef = doc(db, "kathaPaymentLinks", prep.linkId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  await setDoc(linkRef, {
    linkId: prep.linkId,
    shopId: prep.shopId,
    shopName: prep.shopName,
    recordId: prep.recordId,
    kathaNumber: prep.kathaNumber,
    kathaCustomerId: prep.kathaCustomerId,
    expectedAmount: prep.expectedAmount,
    expectedAmountPaise: prep.expectedAmountPaise,
    last4PhoneHint: prep.last4PhoneHint,
    payerMaskedHint: prep.payerMaskedHint,
    tokenHash: prep.tokenHash,
    status: "active",
    expiresAtMs: prep.expiresAtMs,
    createdBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await setDoc(doc(db, "kathaAuditLogs", logId), {
    logId,
    shopId: prep.shopId,
    recordId: prep.recordId,
    kathaNumber: prep.kathaNumber,
    actorUid: params.actorUid,
    actorRole: "shopkeeper",
    action: "payment_link_created",
    summary: `Generated signed Shop UPI payment link for ₹${prep.expectedAmount} on ${prep.kathaNumber}`.slice(
      0,
      400
    ),
    amountDelta: 0,
    metadata: JSON.stringify({ linkId: prep.linkId }).slice(0, 1000),
    dateIst: prep.dateIst,
    createdAt: serverTimestamp(),
  });

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return {
    linkId: prep.linkId,
    fullPayUrl: `${origin}${prep.relativePayPath}`,
    expectedAmount: prep.expectedAmount,
    expiresAtMs: prep.expiresAtMs,
  };
}

export async function revokeKathaPaymentLink(link: KathaPaymentLinkDoc): Promise<void> {
  await updateDoc(doc(db, "kathaPaymentLinks", link.linkId), {
    status: "revoked",
    updatedAt: serverTimestamp(),
  });
}

export async function logKathaWhatsappAction(params: {
  shopId: string;
  actorUid: string;
  record: KathaRecordDoc;
  statementType: "summary" | "reminder" | "payment_link" | "closure";
  action: "previewed" | "opened_whatsapp";
}): Promise<void> {
  const logId = `kwa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const auditId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const phone = params.record.normalizedPhone || "";
  const masked = phone ? `••••••${phone.slice(-4)}` : "";
  const dateIst = getClientIstDateString();

  await setDoc(doc(db, "kathaWhatsappLogs", logId), {
    logId,
    shopId: params.shopId,
    recordId: params.record.recordId,
    kathaNumber: params.record.kathaNumber,
    kathaCustomerId: params.record.kathaCustomerId,
    recipientPhoneMasked: masked,
    statementType: params.statementType,
    balanceSnapshot: roundRupees(params.record.remainingBalance || 0),
    action: params.action,
    actorUid: params.actorUid,
    dateIst,
    createdAt: serverTimestamp(),
  });

  if (params.action === "opened_whatsapp") {
    await setDoc(doc(db, "kathaAuditLogs", auditId), {
      logId: auditId,
      shopId: params.shopId,
      recordId: params.record.recordId,
      kathaNumber: params.record.kathaNumber,
      actorUid: params.actorUid,
      actorRole: "shopkeeper",
      action: "whatsapp_opened",
      summary: `Opened official WhatsApp statement composer (${params.statementType}) for ${params.record.kathaNumber} (Due ₹${params.record.remainingBalance})`.slice(
        0,
        400
      ),
      amountDelta: 0,
      dateIst,
      createdAt: serverTimestamp(),
    });
  }
}

export function buildKathaWhatsappStatementText(params: {
  record: KathaRecordDoc;
  shopName: string;
  shopUpiId?: string;
  paymentLinkUrl?: string;
}): string {
  const { record, shopName } = params;
  const custLabel = record.customerName || "Valued Customer";
  const lines = [
    `*${shopName}* — Digital Katha Statement`,
    `Customer: ${custLabel}`,
    `Katha Ref: ${record.kathaNumber}`,
    `Date: ${getClientIstDateString()} (IST)`,
    "",
    record.lastPurchaseSummary
      ? `Last Purchase (${record.lastPurchaseDateIst || "Recent"}): ${record.lastPurchaseSummary}`
      : null,
    `Total Credit: ₹${roundRupees(record.totalCreditAmount).toLocaleString("en-IN")}`,
    `Total Paid: ₹${roundRupees(record.totalPaidAmount).toLocaleString("en-IN")}`,
    `*Remaining Due: ₹${roundRupees(record.remainingBalance).toLocaleString("en-IN")}*`,
    record.dueDate ? `Due Date: ${record.dueDate}` : null,
    record.status === "closed"
      ? "Status: FULLY SETTLED & CLOSED"
      : record.remainingBalance > 0
      ? "\nPayment Mode: Please pay in physical cash directly at the shop counter."
      : null,
    "",
    "Thank you for shopping with us!",
  ];
  return lines.filter((l) => l !== null).join("\n");
}

export async function analyzeKathaUpiScreenshotApi(params: {
  imageDataUrl: string;
  shopId: string;
  expectedAmount: number;
  kathaPaymentLinkId?: string;
}) {
  const headers = await getBearerHeaders();
  const resp = await fetch("/api/payment/analyze-screenshot", {
    method: "POST",
    headers,
    body: JSON.stringify({
      ...params,
      purpose: "katha",
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || "Could not analyze payment screenshot.");
  }
  return data;
}

export function unlockKathaPayLinkApi(params: {
  linkId: string;
  sig: string;
  last4Phone: string;
}) {
  return postKathaApi<{
    ok: boolean;
    unlocked: boolean;
    linkId: string;
    shopId: string;
    shopName: string;
    shopUpiId: string;
    shopUpiQrUrl: string;
    recordId: string;
    kathaNumber: string;
    kathaCustomerId: string;
    payerMaskedHint: string;
    payableAmount: number;
    payableAmountPaise: number;
    expiresAtMs: number;
  }>("/api/katha/pay-link/unlock", params);
}

export async function submitKathaPayLinkProofTransaction(params: {
  linkId: string;
  sig: string;
  last4Phone: string;
  shopId: string;
  shopName: string;
  recordId: string;
  kathaNumber: string;
  kathaCustomerId: string;
  utrNumber: string;
  screenshotHash: string;
  screenshotPreview: string;
  extractedAmount: number | null;
  transactionStatus: string;
  amountMatchStatus: string;
  isPaymentScreenshot: boolean;
  uid: string;
}): Promise<{ paymentId: string }> {
  const prep = await postKathaApi<any>("/api/katha/pay-link/prepare-proof", {
    linkId: params.linkId,
    sig: params.sig,
    last4Phone: params.last4Phone,
    utrNumber: params.utrNumber,
    screenshotHash: params.screenshotHash,
    extractedAmount: params.extractedAmount,
    transactionStatus: params.transactionStatus,
    amountMatchStatus: params.amountMatchStatus,
    isPaymentScreenshot: params.isPaymentScreenshot,
  });

  const payRef = doc(db, "kathaPayments", prep.paymentId);
  const linkRef = doc(db, "kathaPaymentLinks", params.linkId);
  const utrClaimRef = doc(db, "paymentClaims", prep.utrClaimId);
  const hashClaimRef = doc(db, "paymentClaims", prep.hashClaimId);
  const logId = `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const logRef = doc(db, "kathaAuditLogs", logId);

  await runTransaction(db, async (tx) => {
    const [linkSnap, utrSnap, hashSnap] = await Promise.all([
      tx.get(linkRef),
      tx.get(utrClaimRef),
      tx.get(hashClaimRef),
    ]);
    if (!linkSnap.exists() || linkSnap.data()?.status !== "active") {
      throw new Error("This payment link is no longer active.");
    }
    if (utrSnap.exists() || hashSnap.exists()) {
      throw new Error("This UTR or payment screenshot has already been claimed.");
    }

    tx.set(utrClaimRef, {
      claimType: "utr",
      value: prep.normalizedUtr.slice(0, 120),
      orderId: params.recordId,
      shopId: params.shopId,
      customerId: params.uid,
      amount: prep.expectedAmount,
      claimScope: "katha",
      createdAt: serverTimestamp(),
    });

    tx.set(hashClaimRef, {
      claimType: "screenshot_hash",
      value: params.screenshotHash.slice(0, 64),
      orderId: params.recordId,
      shopId: params.shopId,
      customerId: params.uid,
      amount: prep.expectedAmount,
      claimScope: "katha",
      createdAt: serverTimestamp(),
    });

    tx.set(payRef, {
      paymentId: prep.paymentId,
      recordId: params.recordId,
      kathaNumber: params.kathaNumber,
      shopId: params.shopId,
      shopName: params.shopName,
      kathaCustomerId: params.kathaCustomerId,
      mode: "online_link",
      amount: prep.expectedAmount,
      amountPaise: prep.expectedAmountPaise,
      dateIst: prep.dateIst,
      verificationStatus: "pending_verification",
      utrNumber: prep.normalizedUtr,
      screenshotHash: params.screenshotHash.slice(0, 64),
      screenshotPreview: params.screenshotPreview.slice(0, 150000),
      ocrAmountMatchStatus: prep.ocrAmountMatchStatus,
      paymentLinkId: params.linkId,
      submittedByUid: params.uid,
      notes: "Submitted via tokenized Shop UPI payment link",
      isSuspicious: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.update(linkRef, {
      status: "proof_submitted",
      submittedPaymentId: prep.paymentId,
      submittedByUid: params.uid,
      updatedAt: serverTimestamp(),
    });

    tx.set(logRef, {
      logId,
      shopId: params.shopId,
      recordId: params.recordId,
      kathaNumber: params.kathaNumber,
      actorUid: params.uid,
      actorRole: "customer",
      action: "online_proof_submitted",
      summary: `Customer submitted UPI proof ₹${prep.expectedAmount} (UTR ${prep.normalizedUtr}) via payment link for review`.slice(
        0,
        400
      ),
      amountDelta: 0,
      dateIst: prep.dateIst,
      createdAt: serverTimestamp(),
    });
  });

  await sendNotification({
    userId: params.shopId,
    title: "Katha Online Payment Proof Received",
    message: `₹${prep.expectedAmount} UPI proof (UTR ${prep.normalizedUtr}) submitted for ${params.kathaNumber}. Please verify in Digital Katha.`,
    type: "payment",
    orderId: params.recordId,
  });

  return { paymentId: prep.paymentId };
}

export function buildKathaReceiptHtml(receipt: KathaReceiptDoc): string {
  const titleLabel =
    receipt.receiptType === "katha_closure"
      ? "Katha Settlement & Closure Certificate"
      : receipt.receiptType === "cash_payment"
      ? "Official Shop Cash Payment Receipt"
      : "Historical Verified Online Receipt";

  const paymentMethodLabel =
    receipt.receiptType === "cash_payment"
      ? "CASH"
      : receipt.receiptType === "katha_closure"
      ? "SETTLEMENT"
      : "ONLINE";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.receiptNumber)} — ${escapeHtml(receipt.shopName || "VillageMart")}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:640px;margin:24px auto;color:#151412;padding:20px;background:#f7f6f2">
  <div style="background:#ffffff;border:1px solid #e7e5e4;border-radius:18px;padding:28px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #e7e5e4;padding-bottom:16px">
      <div>
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.12em;color:#047857;font-weight:700">${escapeHtml(titleLabel)}</div>
        <h1 style="margin:6px 0 0;font-size:22px">${escapeHtml(receipt.shopName || "VillageMart Shop")}</h1>
        <p style="margin:4px 0 0;color:#78716c;font-size:13px">${escapeHtml(receipt.issuedAtIst || formatIstTimestamp(receipt.createdAt))}</p>
      </div>
      <div style="text-align:right">
        <div style="font-size:11px;color:#78716c">Receipt #</div>
        <div style="font-family:monospace;font-weight:700;font-size:13px">${escapeHtml(receipt.receiptNumber)}</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0;font-size:13px">
      <div><strong>Katha ID:</strong><br/><code>${escapeHtml(receipt.kathaNumber)}</code></div>
      <div><strong>Customer Name:</strong><br/>${escapeHtml(receipt.customerName || "Katha Customer")}</div>
      ${receipt.customerPhone ? `<div><strong>Customer Mobile:</strong><br/>+91 ${escapeHtml(receipt.customerPhone)}</div>` : ""}
      <div><strong>Payment Method:</strong><br/>${escapeHtml(paymentMethodLabel)}</div>
      <div><strong>Previous Outstanding Balance:</strong><br/>₹${escapeHtml(roundRupees(receipt.balanceBefore || 0).toLocaleString("en-IN"))}</div>
      <div><strong>Remaining Outstanding Balance:</strong><br/>₹${escapeHtml(roundRupees(receipt.balanceAfter || 0).toLocaleString("en-IN"))}</div>
      ${receipt.receivedByName ? `<div><strong>Received by Shop Owner:</strong><br/>${escapeHtml(receipt.receivedByName)}</div>` : ""}
      <div><strong>Status:</strong><br/>Verified &amp; Issued</div>
    </div>
    ${
      receipt.notes
        ? `<div style="margin:12px 0;padding:10px 12px;border-radius:10px;background:#faf9f6;border:1px solid #e7e5e4;font-size:12px;color:#44403c"><strong>Notes:</strong> ${escapeHtml(receipt.notes)}</div>`
        : ""
    }
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;padding-top:16px;border-top:2px solid #151412">
      <span style="font-size:14px;font-weight:600">${receipt.receiptType === "katha_closure" ? "Total Credit Settled" : "Amount Received"}</span>
      <span style="font-size:24px;font-weight:700">₹${escapeHtml(roundRupees(receipt.amount).toLocaleString("en-IN"))}</span>
    </div>
    <p style="margin-top:18px;font-size:11px;color:#78716c">Issued via VillageMart Digital Katha Ledger (IST).</p>
  </div>
</body>
</html>`;
}

export function printKathaReceiptHtml(receipt: KathaReceiptDoc): void {
  const html = buildKathaReceiptHtml(receipt);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1500);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  };
  iframe.srcdoc = html;
}

export function downloadKathaReceiptHtml(receipt: KathaReceiptDoc): void {
  const html = buildKathaReceiptHtml(receipt);
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${receipt.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, "")}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportKathaLedgerCsv(records: KathaRecordDoc[], scopeLabel = "Shop"): void {
  const headers = [
    "Katha Number",
    "Shop",
    "Customer Name",
    "Nickname",
    "Mobile",
    "Status",
    "Total Credit (INR)",
    "Total Paid (INR)",
    "Cash Paid (INR)",
    "Online Verified (INR)",
    "Remaining Due (INR)",
    "Due Date",
    "Last Purchase (IST)",
  ];

  const escapeCsv = (val: unknown) => {
    let s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    return `"${s.replace(/"/g, '""')}"`;
  };

  const rows = records.map((r) => [
    r.kathaNumber,
    r.shopName || "",
    r.customerName || "",
    r.nickname || "",
    r.normalizedPhone,
    r.status.toUpperCase(),
    roundRupees(r.totalCreditAmount),
    roundRupees(r.totalPaidAmount),
    roundRupees(r.cashPaidAmount || 0),
    roundRupees(r.onlineVerifiedAmount || 0),
    roundRupees(r.remainingBalance),
    r.dueDate || "-",
    r.lastPurchaseDateIst || "-",
  ]);

  const csv = [headers.map(escapeCsv).join(","), ...rows.map((r) => r.map(escapeCsv).join(","))].join(
    "\n"
  );
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `VillageMart-Digital-Katha-${scopeLabel}-${getClientIstDateString()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
