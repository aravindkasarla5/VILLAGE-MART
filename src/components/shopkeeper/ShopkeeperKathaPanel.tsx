import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import {
  AlertTriangle,
  Archive,
  Ban,
  Banknote,
  BookOpenCheck,
  Calculator,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Coins,
  Download,
  ExternalLink,
  Eye,
  IndianRupee,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Minus,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { cn } from "../../lib/utils";
import { roundRupees } from "../../lib/referralWalletService";
import {
  KathaAdjustmentDoc,
  KathaAdjustmentType,
  KathaAuditLogDoc,
  KathaClaimRequestDoc,
  KathaCustomerDoc,
  KathaPaymentDoc,
  KathaPurchaseDoc,
  KathaReceiptDoc,
  KathaRecordDoc,
  KathaWhatsappLogDoc,
  addKathaAdjustmentTransaction,
  addKathaPurchaseTransaction,
  backfillLinkedKathaChildDocs,
  buildKathaWhatsappStatementText,
  closeKathaRecordTransaction,
  computeKathaSummaryMetrics,
  createKathaRecordTransaction,
  downloadKathaReceiptHtml,
  exportKathaLedgerCsv,
  formatIstTimestamp,
  getClientIstDateString,
  isRecordEffectivelyOverdue,
  logKathaWhatsappAction,
  lookupKathaCustomerApi,
  printKathaReceiptHtml,
  recordKathaCashPaymentTransaction,
  reviewKathaClaimTransaction,
} from "../../lib/kathaService";

type KathaTab = "active" | "claims" | "customers" | "closed" | "audit";

interface ItemDraftRow {
  itemType: "product" | "custom";
  productId?: string;
  productName: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

const emptyItemRow = (): ItemDraftRow => ({
  itemType: "custom",
  productId: "",
  productName: "",
  quantity: "1",
  unit: "pcs",
  unitPrice: "",
});

function getLinkLabel(rec: KathaRecordDoc): { text: string; linked: boolean } {
  if (rec.linkStatus === "claimed_verified") {
    return { text: "OTP Claimed Account", linked: true };
  }
  if (rec.linkStatus === "linked_registered" || (rec.registeredCustomerId && rec.linkStatus !== "walkin")) {
    return { text: "Linked Account", linked: true };
  }
  return { text: "Walk-In Only", linked: false };
}

const INDIAN_CASH_DENOMINATIONS = [
  { value: 500, label: "₹500", kind: "Note" },
  { value: 200, label: "₹200", kind: "Note" },
  { value: 100, label: "₹100", kind: "Note" },
  { value: 50, label: "₹50", kind: "Note" },
  { value: 20, label: "₹20", kind: "Note" },
  { value: 10, label: "₹10", kind: "Note" },
  { value: 5, label: "₹5", kind: "Coin" },
  { value: 2, label: "₹2", kind: "Coin" },
  { value: 1, label: "₹1", kind: "Coin" },
] as const;

const createEmptyDenominations = (): Record<number, string> => ({
  500: "",
  200: "",
  100: "",
  50: "",
  20: "",
  10: "",
  5: "",
  2: "",
  1: "",
});

export default function ShopkeeperKathaPanel() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<KathaTab>("active");
  const [shopDoc, setShopDoc] = useState<any | null>(null);
  const [shopProducts, setShopProducts] = useState<any[]>([]);
  const [customers, setCustomers] = useState<KathaCustomerDoc[]>([]);
  const [records, setRecords] = useState<KathaRecordDoc[]>([]);
  const [purchases, setPurchases] = useState<KathaPurchaseDoc[]>([]);
  const [payments, setPayments] = useState<KathaPaymentDoc[]>([]);
  const [adjustments, setAdjustments] = useState<KathaAdjustmentDoc[]>([]);
  const [claims, setClaims] = useState<KathaClaimRequestDoc[]>([]);
  const [receipts, setReceipts] = useState<KathaReceiptDoc[]>([]);
  const [whatsappLogs, setWhatsappLogs] = useState<KathaWhatsappLogDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<KathaAuditLogDoc[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "partial" | "overdue" | "settled">("all");
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"purchases" | "payments" | "adjustments" | "receipts">("purchases");

  // Create Katha Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createMobile, setCreateMobile] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupResult, setLookupResult] = useState<{
    normalizedPhone: string;
    existingKathaCustomer: any | null;
    hasOpenRecord: boolean;
    openRecord: any | null;
    registeredMatch: { uid: string; displayName: string; maskedHint: string } | null;
  } | null>(null);
  const [createName, setCreateName] = useState("");
  const [createNickname, setCreateNickname] = useState("");
  const [createAltPhone, setCreateAltPhone] = useState("");
  const [createAddress, setCreateAddress] = useState("");
  const [createCreditLimit, setCreateCreditLimit] = useState("");
  const [createDueDate, setCreateDueDate] = useState("");
  const [createNotes, setCreateNotes] = useState("");
  const [includeInitialPurchase, setIncludeInitialPurchase] = useState(false);
  const [initialItems, setInitialItems] = useState<ItemDraftRow[]>([emptyItemRow()]);
  const [initialBillRef, setInitialBillRef] = useState("");
  const [initialBillNote, setInitialBillNote] = useState("");
  const [creatingRecord, setCreatingRecord] = useState(false);

  // Add Purchase Modal
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchaseItems, setPurchaseItems] = useState<ItemDraftRow[]>([emptyItemRow()]);
  const [purchaseBillRef, setPurchaseBillRef] = useState("");
  const [purchaseBillNote, setPurchaseBillNote] = useState("");
  const [savingPurchase, setSavingPurchase] = useState(false);

  // Receive Cash Modal (Upgraded Quick Amount Entry + Cash Denomination Calculator + Receipt View)
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [cashEntryMethod, setCashEntryMethod] = useState<"quick" | "denomination">("quick");
  const [cashAmount, setCashAmount] = useState("");
  const [cashDenominations, setCashDenominations] = useState<Record<number, string>>(
    createEmptyDenominations
  );
  const [cashCollectionDate, setCashCollectionDate] = useState(() => getClientIstDateString());
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [cashNotes, setCashNotes] = useState("");
  const [savingCash, setSavingCash] = useState(false);
  const [cashError, setCashError] = useState<string | null>(null);
  const [cashSuccessReceipt, setCashSuccessReceipt] = useState<KathaReceiptDoc | null>(null);
  const [showReceiptPreview, setShowReceiptPreview] = useState(true);
  const cashSubmitLockRef = useRef(false);
  const cashAmountInputRef = useRef<HTMLInputElement | null>(null);

  // Add Adjustment / Return Modal
  const [adjustmentModalOpen, setAdjustmentModalOpen] = useState(false);
  const [adjustmentType, setAdjustmentType] = useState<KathaAdjustmentType>("item_return");
  const [adjustmentAmount, setAdjustmentAmount] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [adjustmentPurchaseId, setAdjustmentPurchaseId] = useState("");
  const [savingAdjustment, setSavingAdjustment] = useState(false);

  // Mandatory WhatsApp Preview Modal
  const [waPreviewRecord, setWaPreviewRecord] = useState<KathaRecordDoc | null>(null);
  const [waStatementType, setWaStatementType] = useState<"summary" | "reminder" | "closure">("summary");
  const [waMessageText, setWaMessageText] = useState("");

  // Close Katha Modal
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closureNote, setClosureNote] = useState("");
  const [closingRecord, setClosingRecord] = useState(false);

  // Claim Review Modal
  const [reviewClaim, setReviewClaim] = useState<KathaClaimRequestDoc | null>(null);
  const [claimDecisionNote, setClaimDecisionNote] = useState("");
  const [claimReviewBusy, setClaimReviewBusy] = useState(false);

  const backfilledRecordsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user?.uid) return;
    const shopId = user.uid;

    const uShop = onSnapshot(doc(db, "shops", shopId), (snap) => {
      setShopDoc(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    });
    const uProd = onSnapshot(
      query(collection(db, "products"), where("shopId", "==", shopId), limit(150)),
      (snap) => setShopProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    const uCust = onSnapshot(
      query(collection(db, "kathaCustomers"), where("shopId", "==", shopId), limit(300)),
      (snap) => setCustomers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as KathaCustomerDoc))),
      () => setCustomers([])
    );
    const uRec = onSnapshot(
      query(collection(db, "kathaRecords"), where("shopId", "==", shopId), limit(300)),
      (snap) =>
        setRecords(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaRecordDoc))
            .sort((a: any, b: any) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0))
        ),
      () => setRecords([])
    );
    const uPur = onSnapshot(
      query(collection(db, "kathaPurchases"), where("shopId", "==", shopId), limit(500)),
      (snap) =>
        setPurchases(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaPurchaseDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setPurchases([])
    );
    const uPay = onSnapshot(
      query(collection(db, "kathaPayments"), where("shopId", "==", shopId), limit(500)),
      (snap) =>
        setPayments(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaPaymentDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setPayments([])
    );
    const uAdj = onSnapshot(
      query(collection(db, "kathaAdjustments"), where("shopId", "==", shopId), limit(300)),
      (snap) =>
        setAdjustments(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaAdjustmentDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setAdjustments([])
    );
    const uClaims = onSnapshot(
      query(collection(db, "kathaClaimRequests"), where("shopId", "==", shopId), limit(100)),
      (snap) =>
        setClaims(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaClaimRequestDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setClaims([])
    );
    const uRcpt = onSnapshot(
      query(collection(db, "kathaReceipts"), where("shopId", "==", shopId), limit(300)),
      (snap) =>
        setReceipts(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaReceiptDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setReceipts([])
    );
    const uWa = onSnapshot(
      query(collection(db, "kathaWhatsappLogs"), where("shopId", "==", shopId), limit(200)),
      (snap) =>
        setWhatsappLogs(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaWhatsappLogDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setWhatsappLogs([])
    );
    const uAudit = onSnapshot(
      query(collection(db, "kathaAuditLogs"), where("shopId", "==", shopId), limit(250)),
      (snap) =>
        setAuditLogs(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as KathaAuditLogDoc))
            .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
        ),
      () => setAuditLogs([])
    );

    return () => {
      uShop();
      uProd();
      uCust();
      uRec();
      uPur();
      uPay();
      uAdj();
      uClaims();
      uRcpt();
      uWa();
      uAudit();
    };
  }, [user?.uid]);

  // One-time silent backfill so older linked Katha records (like KTH-WKSG-261218-D209)
  // have registeredCustomerId populated on their child purchases/payments/receipts/auditLogs.
  useEffect(() => {
    for (const rec of records) {
      if (!rec.registeredCustomerId || rec.linkStatus === "walkin") continue;
      if (backfilledRecordsRef.current.has(rec.recordId)) continue;

      const needsBackfill =
        purchases.some((p) => p.recordId === rec.recordId && !p.registeredCustomerId) ||
        payments.some((p) => p.recordId === rec.recordId && !p.registeredCustomerId) ||
        receipts.some((r) => r.recordId === rec.recordId && !r.registeredCustomerId) ||
        auditLogs.some((l) => l.recordId === rec.recordId && !l.registeredCustomerId);

      if (needsBackfill) {
        backfilledRecordsRef.current.add(rec.recordId);
        void backfillLinkedKathaChildDocs({
          record: rec,
          purchases,
          payments,
          receipts,
          auditLogs,
        }).catch(() => {});
      }
    }
  }, [records, purchases, payments, receipts, auditLogs]);

  const metrics = useMemo(
    () =>
      computeKathaSummaryMetrics({
        customers,
        records,
        purchases,
        payments,
      }),
    [customers, records, purchases, payments]
  );

  const linkedAccountCount = useMemo(
    () => records.filter((r) => r.registeredCustomerId && r.linkStatus !== "walkin").length,
    [records]
  );

  const pendingClaims = useMemo(
    () => claims.filter((c) => c.status === "pending_shop_approval"),
    [claims]
  );

  const selectedRecord = useMemo(
    () => records.find((r) => r.recordId === selectedRecordId) || null,
    [records, selectedRecordId]
  );

  const recordPurchases = useMemo(
    () => (selectedRecord ? purchases.filter((p) => p.recordId === selectedRecord.recordId) : []),
    [purchases, selectedRecord]
  );
  const recordPayments = useMemo(
    () => (selectedRecord ? payments.filter((p) => p.recordId === selectedRecord.recordId) : []),
    [payments, selectedRecord]
  );
  const recordAdjustments = useMemo(
    () => (selectedRecord ? adjustments.filter((a) => a.recordId === selectedRecord.recordId) : []),
    [adjustments, selectedRecord]
  );
  const recordReceipts = useMemo(
    () => (selectedRecord ? receipts.filter((r) => r.recordId === selectedRecord.recordId) : []),
    [receipts, selectedRecord]
  );

  const filteredActiveRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (r.status === "closed") return false;
      const effOverdue = isRecordEffectivelyOverdue(r);
      if (statusFilter === "overdue" && !effOverdue) return false;
      if (statusFilter === "open" && r.status !== "open") return false;
      if (statusFilter === "partial" && r.status !== "partial") return false;
      if (statusFilter === "settled" && r.status !== "settled") return false;
      if (!q) return true;
      return (
        r.kathaNumber.toLowerCase().includes(q) ||
        (r.customerName || "").toLowerCase().includes(q) ||
        (r.nickname || "").toLowerCase().includes(q) ||
        r.normalizedPhone.includes(q)
      );
    });
  }, [records, searchQuery, statusFilter]);

  const filteredClosedRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (r.status !== "closed") return false;
      if (!q) return true;
      return (
        r.kathaNumber.toLowerCase().includes(q) ||
        (r.customerName || "").toLowerCase().includes(q) ||
        (r.nickname || "").toLowerCase().includes(q) ||
        r.normalizedPhone.includes(q)
      );
    });
  }, [records, searchQuery]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (!q) return true;
      return (
        (c.customerName || "").toLowerCase().includes(q) ||
        (c.nickname || "").toLowerCase().includes(q) ||
        c.normalizedPhone.includes(q)
      );
    });
  }, [customers, searchQuery]);

  const openCreateModal = () => {
    setCreateMobile("");
    setLookupResult(null);
    setCreateName("");
    setCreateNickname("");
    setCreateAltPhone("");
    setCreateAddress("");
    setCreateCreditLimit("");
    setCreateDueDate("");
    setCreateNotes("");
    setIncludeInitialPurchase(false);
    setInitialItems([emptyItemRow()]);
    setInitialBillRef("");
    setInitialBillNote("");
    setCreateOpen(true);
  };

  const runMobileLookup = async (rawMobile: string, silentIfInvalid = false) => {
    if (!user?.uid) return;
    const digits = rawMobile.replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      if (!silentIfInvalid) {
        showToast("Enter a valid 10-digit Indian mobile number (starts with 6–9).", "error");
      }
      return;
    }
    setLookupBusy(true);
    try {
      const res = await lookupKathaCustomerApi({ shopId: user.uid, mobile: digits });
      setLookupResult(res);
      if (res.existingKathaCustomer) {
        if (res.existingKathaCustomer.customerName) {
          setCreateName((prev) => prev || res.existingKathaCustomer.customerName || "");
        } else if (res.registeredMatch?.displayName) {
          setCreateName((prev) => prev || res.registeredMatch!.displayName || "");
        }
        setCreateNickname((prev) => prev || res.existingKathaCustomer.nickname || "");
        setCreateAltPhone((prev) => prev || res.existingKathaCustomer.alternatePhone || "");
        setCreateAddress((prev) => prev || res.existingKathaCustomer.address || "");
      } else if (res.registeredMatch?.displayName) {
        setCreateName((prev) => prev || res.registeredMatch!.displayName || "");
      }

      if (!silentIfInvalid) {
        if (res.hasOpenRecord) {
          showToast("Customer already has an OPEN Katha record in your shop.", "info");
        } else if (res.registeredMatch) {
          showToast(`Matched VillageMart customer: ${res.registeredMatch.displayName}`);
        } else if (res.existingKathaCustomer) {
          showToast(`Found returning shop customer: ${res.existingKathaCustomer.customerName}`);
        } else {
          showToast("Walk-in customer — no VillageMart account found for this number.", "info");
        }
      }
    } catch (err: any) {
      if (!silentIfInvalid) {
        showToast(err?.message || "Customer lookup failed.", "error");
      }
    } finally {
      setLookupBusy(false);
    }
  };

  const handleLookupMobile = () => runMobileLookup(createMobile, false);

  useEffect(() => {
    if (!createOpen || !user?.uid) return;
    const digits = createMobile.replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) return;
    if (lookupResult?.normalizedPhone === digits) return;
    const timer = setTimeout(() => {
      runMobileLookup(digits, true);
    }, 350);
    return () => clearTimeout(timer);
  }, [createOpen, createMobile, user?.uid, lookupResult?.normalizedPhone]);

  const parseDraftItems = (rows: ItemDraftRow[]) => {
    return rows
      .map((r) => ({
        itemType: r.itemType,
        productId: r.productId || "",
        productName: r.productName.trim(),
        quantity: Number(r.quantity),
        unit: r.unit.trim() || "pcs",
        unitPrice: Number(r.unitPrice),
      }))
      .filter((r) => r.productName && r.quantity > 0 && r.unitPrice > 0);
  };

  const initialDraftSubtotal = useMemo(
    () =>
      parseDraftItems(initialItems).reduce(
        (sum, it) => sum + Math.round(it.quantity * it.unitPrice * 100) / 100,
        0
      ),
    [initialItems]
  );

  const purchaseDraftSubtotal = useMemo(
    () =>
      parseDraftItems(purchaseItems).reduce(
        (sum, it) => sum + Math.round(it.quantity * it.unitPrice * 100) / 100,
        0
      ),
    [purchaseItems]
  );

  const handleSelectCatalogProduct = (
    setter: React.Dispatch<React.SetStateAction<ItemDraftRow[]>>,
    idx: number,
    productId: string
  ) => {
    const prod = shopProducts.find((p) => p.id === productId);
    setter((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (!prod) return { ...row, itemType: "custom", productId: "" };
        return {
          ...row,
          itemType: "product",
          productId: prod.id,
          productName: prod.name || "",
          unit: prod.unit || "1 unit",
          unitPrice: String(prod.price ?? ""),
        };
      })
    );
  };

  const handleCreateKathaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (lookupResult?.hasOpenRecord) {
      showToast("This customer already has an OPEN Katha record in your shop.", "error");
      return;
    }

    const parsedItems = includeInitialPurchase ? parseDraftItems(initialItems) : [];
    if (includeInitialPurchase && parsedItems.length === 0) {
      showToast("Add at least one valid item or turn off initial credit purchase.", "error");
      return;
    }

    setCreatingRecord(true);
    try {
      const created = await createKathaRecordTransaction({
        shopId: user.uid,
        actorUid: user.uid,
        mobile: createMobile,
        alternatePhone: createAltPhone,
        customerName: createName,
        nickname: createNickname,
        address: createAddress,
        registeredCustomerId: lookupResult?.registeredMatch?.uid || "",
        dueDate: createDueDate,
        creditLimit: createCreditLimit ? Number(createCreditLimit) : null,
        notes: createNotes,
        initialItems: parsedItems,
        billReference: initialBillRef,
        billNote: initialBillNote,
      });
      showToast(`Created Katha ${created.kathaNumber}`);
      setCreateOpen(false);
      setSelectedRecordId(created.recordId);
    } catch (err: any) {
      if (err?.existingRecordId) {
        setSelectedRecordId(err.existingRecordId);
        setCreateOpen(false);
      }
      showToast(err?.message || "Could not create Katha record.", "error");
    } finally {
      setCreatingRecord(false);
    }
  };

  const handleAddPurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !selectedRecord) return;
    const valid = parseDraftItems(purchaseItems);
    if (valid.length === 0) {
      showToast("Enter at least one valid item with quantity and price > 0.", "error");
      return;
    }
    setSavingPurchase(true);
    try {
      const res = await addKathaPurchaseTransaction({
        shopId: user.uid,
        actorUid: user.uid,
        record: selectedRecord,
        items: valid,
        billReference: purchaseBillRef,
        billNote: purchaseBillNote,
      });
      showToast(`Added ₹${res.subtotalAmount.toLocaleString("en-IN")} purchase to ledger.`);
      setPurchaseModalOpen(false);
      setPurchaseItems([emptyItemRow()]);
      setPurchaseBillRef("");
      setPurchaseBillNote("");
    } catch (err: any) {
      showToast(err?.message || "Could not add credit purchase.", "error");
    } finally {
      setSavingPurchase(false);
    }
  };

  const denominationComputed = useMemo(() => {
    let totalCounted = 0;
    let totalPieces = 0;
    let hasInvalid = false;
    let invalidMessage = "";

    const rows = INDIAN_CASH_DENOMINATIONS.map((denom) => {
      const raw = String(cashDenominations[denom.value] ?? "").trim();
      if (!raw) {
        return { ...denom, raw, qty: 0, subtotal: 0, isInvalid: false };
      }
      if (!/^\d+$/.test(raw)) {
        hasInvalid = true;
        invalidMessage = `Enter a whole non-negative quantity for ${denom.label} ${denom.kind.toLowerCase()}s.`;
        return { ...denom, raw, qty: 0, subtotal: 0, isInvalid: true };
      }
      const qty = Number(raw);
      if (!Number.isSafeInteger(qty) || qty < 0 || qty > 10000) {
        hasInvalid = true;
        invalidMessage = `Quantity for ${denom.label} must be between 0 and 10,000.`;
        return { ...denom, raw, qty: 0, subtotal: 0, isInvalid: true };
      }
      const subtotal = denom.value * qty;
      totalCounted += subtotal;
      totalPieces += qty;
      return { ...denom, raw, qty, subtotal, isInvalid: false };
    });

    return {
      rows,
      totalCounted: roundRupees(totalCounted),
      totalPieces,
      hasInvalid,
      invalidMessage,
    };
  }, [cashDenominations]);

  const cashFormEvaluation = useMemo(() => {
    const outstanding = selectedRecord
      ? roundRupees(Math.max(0, Number(selectedRecord.remainingBalance || 0)))
      : 0;
    const prevPaid = selectedRecord
      ? roundRupees(Math.max(0, Number(selectedRecord.totalPaidAmount || 0)))
      : 0;
    const trimmed = cashAmount.trim();
    const outstandingPaise = Math.round(outstanding * 100);
    const halfAmount = roundRupees(outstanding / 2);

    let parsedAmount = 0;
    let amountError: string | null = null;

    if (outstandingPaise <= 0) {
      amountError = "No Outstanding Balance. This Katha account has ₹0 remaining due.";
    } else if (!trimmed) {
      amountError = null; // Empty prompt state until submit
    } else if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      amountError = "Enter a valid positive rupee amount (maximum 2 decimal places).";
    } else {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n <= 0) {
        amountError = "Cash amount must be greater than ₹0.";
      } else if (Math.round(n * 100) > outstandingPaise) {
        amountError = `Amount ₹${n.toLocaleString("en-IN")} cannot exceed outstanding balance ₹${outstanding.toLocaleString("en-IN")}.`;
        parsedAmount = roundRupees(n);
      } else {
        parsedAmount = roundRupees(n);
      }
    }

    const validEffectiveAmount =
      !amountError && trimmed !== "" && parsedAmount > 0 ? parsedAmount : 0;
    const newTotalPaid = roundRupees(prevPaid + validEffectiveAmount);
    const remainingAfter = roundRupees(Math.max(0, outstanding - validEffectiveAmount));

    const todayIst = getClientIstDateString();
    let dateError: string | null = null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cashCollectionDate)) {
      dateError = "Select a valid collection date.";
    } else if (cashCollectionDate > todayIst) {
      dateError = "Collection date cannot be in the future.";
    }

    const denomError =
      cashEntryMethod === "denomination" && denominationComputed.hasInvalid
        ? denominationComputed.invalidMessage
        : null;

    const suggestionsSet = new Set<number>();
    for (const candidate of [
      50,
      100,
      200,
      500,
      1000,
      2000,
      roundRupees(outstanding * 0.25),
      roundRupees(outstanding * 0.75),
    ]) {
      const rounded = Math.round(candidate);
      if (
        rounded > 0 &&
        rounded < outstanding &&
        rounded !== halfAmount &&
        Math.round(rounded * 100) < outstandingPaise
      ) {
        suggestionsSet.add(rounded);
      }
    }
    const quickSuggestions = Array.from(suggestionsSet)
      .sort((a, b) => a - b)
      .slice(0, 4);

    const statusPreview =
      outstandingPaise <= 0
        ? "No Outstanding Balance"
        : validEffectiveAmount <= 0
        ? "Awaiting Amount"
        : remainingAfter === 0
        ? "Full Settlement (CASH)"
        : "Partial Cash Collection";

    const canSubmit =
      outstandingPaise > 0 &&
      trimmed !== "" &&
      validEffectiveAmount > 0 &&
      !amountError &&
      !denomError &&
      !dateError &&
      cashConfirmed &&
      !savingCash;

    return {
      outstanding,
      prevPaid,
      halfAmount,
      parsedAmount,
      validEffectiveAmount,
      newTotalPaid,
      remainingAfter,
      quickSuggestions,
      amountError,
      denomError,
      dateError,
      statusPreview,
      canSubmit,
      todayIst,
    };
  }, [
    selectedRecord,
    cashAmount,
    cashCollectionDate,
    cashEntryMethod,
    denominationComputed,
    cashConfirmed,
    savingCash,
  ]);

  const handleDenominationQtyChange = (denomValue: number, nextRaw: string) => {
    const updatedMap = { ...cashDenominations, [denomValue]: nextRaw };
    setCashDenominations(updatedMap);
    setCashError(null);

    let sum = 0;
    let validAll = true;
    for (const d of INDIAN_CASH_DENOMINATIONS) {
      const r = String(updatedMap[d.value] ?? "").trim();
      if (!r) continue;
      if (!/^\d+$/.test(r)) {
        validAll = false;
        continue;
      }
      const q = Number(r);
      if (!Number.isSafeInteger(q) || q < 0 || q > 10000) {
        validAll = false;
        continue;
      }
      sum += d.value * q;
    }
    if (validAll) {
      setCashAmount(sum > 0 ? String(roundRupees(sum)) : "");
    }
  };

  const handleDenominationStep = (denomValue: number, delta: number) => {
    const raw = String(cashDenominations[denomValue] ?? "").trim();
    const current = /^\d+$/.test(raw) ? Number(raw) : 0;
    const next = Math.max(0, Math.min(10000, current + delta));
    handleDenominationQtyChange(denomValue, next === 0 ? "" : String(next));
  };

  const openReceiveCashModal = (record: KathaRecordDoc) => {
    const rem = roundRupees(Math.max(0, Number(record.remainingBalance || 0)));
    setCashEntryMethod("quick");
    setCashAmount(rem > 0 ? String(rem) : "");
    setCashDenominations(createEmptyDenominations());
    setCashCollectionDate(getClientIstDateString());
    setCashConfirmed(false);
    setCashNotes("");
    setCashError(null);
    setCashSuccessReceipt(null);
    setShowReceiptPreview(true);
    cashSubmitLockRef.current = false;
    setCashModalOpen(true);
  };

  const closeReceiveCashModal = () => {
    if (savingCash) return;
    setCashModalOpen(false);
    setCashError(null);
    setCashSuccessReceipt(null);
  };

  const handleCashSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !selectedRecord) return;
    if (cashSubmitLockRef.current || savingCash) return;

    setCashError(null);

    if (cashFormEvaluation.outstanding <= 0) {
      const msg = "No Outstanding Balance. This Katha account is already settled.";
      setCashError(msg);
      showToast(msg, "error");
      return;
    }
    if (cashFormEvaluation.denomError) {
      setCashError(cashFormEvaluation.denomError);
      showToast(cashFormEvaluation.denomError, "error");
      return;
    }
    if (cashFormEvaluation.dateError) {
      setCashError(cashFormEvaluation.dateError);
      showToast(cashFormEvaluation.dateError, "error");
      return;
    }
    if (!cashAmount.trim()) {
      const msg = "Enter the cash amount received or count denominations before submitting.";
      setCashError(msg);
      showToast(msg, "error");
      return;
    }
    if (cashFormEvaluation.amountError || cashFormEvaluation.validEffectiveAmount <= 0) {
      const msg = cashFormEvaluation.amountError || "Enter a valid positive cash amount.";
      setCashError(msg);
      showToast(msg, "error");
      return;
    }
    if (!cashConfirmed) {
      const msg = "Please confirm that you have physically received this cash amount from the customer in hand.";
      setCashError(msg);
      showToast(msg, "error");
      return;
    }

    cashSubmitLockRef.current = true;
    setSavingCash(true);
    const idempotencyKey = `cash_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const receivedByName =
      profile?.name || shopDoc?.name || user.displayName || user.email || "Shop Owner";

    try {
      const res = await recordKathaCashPaymentTransaction({
        shopId: user.uid,
        actorUid: user.uid,
        record: selectedRecord,
        amount: cashFormEvaluation.validEffectiveAmount,
        cashConfirmed: true,
        notes: cashNotes.trim(),
        collectionDate: cashCollectionDate,
        entryMethod: cashEntryMethod,
        idempotencyKey,
        receivedByName,
      });
      setCashSuccessReceipt(res.receipt);
      setShowReceiptPreview(true);
      setCashConfirmed(false);
      setCashError(null);
      showToast(`Cash payment recorded! Receipt ${res.receiptNumber}`);
    } catch (err: any) {
      const rawMsg = err?.message || "Could not record cash payment.";
      setCashError(rawMsg);
      showToast(rawMsg, "error");
    } finally {
      cashSubmitLockRef.current = false;
      setSavingCash(false);
    }
  };

  const handleAdjustmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !selectedRecord) return;
    const amt = Number(adjustmentAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast("Enter a valid adjustment amount greater than ₹0.", "error");
      return;
    }
    if (adjustmentReason.trim().length < 3) {
      showToast("Enter a clear reason for this ledger adjustment.", "error");
      return;
    }
    setSavingAdjustment(true);
    try {
      const res = await addKathaAdjustmentTransaction({
        shopId: user.uid,
        actorUid: user.uid,
        record: selectedRecord,
        adjustmentType,
        amount: amt,
        reason: adjustmentReason.trim(),
        referencePurchaseId: adjustmentPurchaseId || undefined,
      });
      showToast(`Adjustment saved. Updated balance: ₹${res.newBalance.toLocaleString("en-IN")}`);
      setAdjustmentModalOpen(false);
      setAdjustmentAmount("");
      setAdjustmentReason("");
      setAdjustmentPurchaseId("");
      setDetailTab("adjustments");
    } catch (err: any) {
      showToast(err?.message || "Could not record ledger adjustment.", "error");
    } finally {
      setSavingAdjustment(false);
    }
  };

  const openWhatsappPreview = async (
    record: KathaRecordDoc,
    type: "summary" | "reminder" | "closure" = "summary"
  ) => {
    if (!user?.uid) return;
    const text = buildKathaWhatsappStatementText({
      record,
      shopName: shopDoc?.name || record.shopName || "VillageMart Shop",
    });
    setWaStatementType(type);
    setWaMessageText(text);
    setWaPreviewRecord(record);
    try {
      await logKathaWhatsappAction({
        shopId: user.uid,
        actorUid: user.uid,
        record,
        statementType: type,
        action: "previewed",
      });
    } catch {
      // Non-blocking audit log
    }
  };

  const handleCloseKathaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !selectedRecord) return;
    setClosingRecord(true);
    try {
      const res = await closeKathaRecordTransaction({
        shopId: user.uid,
        actorUid: user.uid,
        record: selectedRecord,
        closureNote,
      });
      showToast(`Katha closed & archived (${res.receiptNumber})`);
      setCloseModalOpen(false);
      setClosureNote("");
    } catch (err: any) {
      showToast(err?.message || "Cannot close Katha record yet.", "error");
    } finally {
      setClosingRecord(false);
    }
  };

  const handleReviewClaim = async (decision: "approve" | "reject") => {
    if (!user?.uid || !reviewClaim) return;
    if (decision === "reject" && !claimDecisionNote.trim()) {
      showToast("Provide a short reason when rejecting a link request.", "error");
      return;
    }
    setClaimReviewBusy(true);
    try {
      const res = await reviewKathaClaimTransaction({
        shopId: user.uid,
        actorUid: user.uid,
        claim: reviewClaim,
        decision,
        decisionNote: claimDecisionNote.trim(),
      });
      showToast(
        res.status === "approved"
          ? `Approved! ${reviewClaim.kathaNumber} is now visible on customer's My Digital Katha portal.`
          : "Walk-in Katha link claim rejected.",
        res.status === "approved" ? "success" : "info"
      );
      setReviewClaim(null);
      setClaimDecisionNote("");
    } catch (err: any) {
      showToast(err?.message || "Could not review claim request.", "error");
    } finally {
      setClaimReviewBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Obsidian Canopy Command Header */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white p-6 sm:p-8 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.68)]">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-25"
          style={{
            background: "radial-gradient(circle, rgba(245,158,11,0.55) 0%, rgba(21,20,18,0) 70%)",
          }}
        />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stone-400">
              <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                <BookOpenCheck size={14} />
                <span>In-Store Credit Ledger</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>IST ({getClientIstDateString()})</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-300 font-semibold">Physical Cash Counter</span>
            </div>
            <h1
              className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Digital Katha Management
            </h1>
            <p className="text-xs sm:text-sm text-stone-300/90 leading-relaxed">
              Manage customer credit ledgers, itemized bills, physical cash counter settlements,
              append-only adjustments, and linked customer passbooks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                exportKathaLedgerCsv(records, (shopDoc?.name || "Shop").replace(/\s+/g, "-"))
              }
              disabled={records.length === 0}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-stone-100 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download size={15} />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-[#151412] text-xs sm:text-sm font-bold transition-colors cursor-pointer shadow-sm whitespace-nowrap shrink-0"
            >
              <Plus size={16} strokeWidth={2.5} />
              <span>New Katha Record</span>
            </button>
          </div>
        </div>
      </section>

      {/* Cash-Only Counter Policy Notice */}
      <section className="rounded-2xl bg-[#fffaf4] border border-amber-200/90 px-4 sm:px-5 py-3.5 flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
          <Banknote size={18} />
        </div>
        <div className="text-xs sm:text-sm text-stone-700 leading-relaxed">
          <p className="font-bold text-stone-900">Physical Shop Cash Settlements Only</p>
          <p className="text-xs text-stone-600 mt-0.5">
            Online Katha payments are disabled. All Katha repayments are collected physically in
            cash at your counter, issued an instant receipt, and synced live to linked customers&apos;
            My Digital Katha passbook.
          </p>
        </div>
      </section>

      {/* 10 Live Summary KPI Cards */}
      <section aria-label="Digital Katha summary metrics" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <KathaKpiCard
          label="Total Katha Customers"
          value={String(metrics.totalCustomers)}
          icon={Users}
          tone="dark"
        />
        <KathaKpiCard
          label="Total Outstanding"
          value={`₹${metrics.totalOutstandingAmount.toLocaleString("en-IN")}`}
          icon={Wallet}
          tone={metrics.totalOutstandingAmount > 0 ? "orange" : "emerald"}
        />
        <KathaKpiCard
          label="Total Credit Issued"
          value={`₹${metrics.totalCreditAmount.toLocaleString("en-IN")}`}
          icon={ShoppingBag}
          tone="neutral"
        />
        <KathaKpiCard
          label="Total Collected"
          value={`₹${metrics.totalAmountCollected.toLocaleString("en-IN")}`}
          icon={CheckCircle2}
          tone="emerald"
        />
        <KathaKpiCard
          label="Active Records"
          value={String(metrics.activeRecords)}
          icon={BookOpenCheck}
          tone="dark"
        />
        <KathaKpiCard
          label="Overdue Records"
          value={String(metrics.overdueRecords)}
          icon={AlertTriangle}
          tone={metrics.overdueRecords > 0 ? "danger" : "neutral"}
        />
        <KathaKpiCard
          label="Closed Records"
          value={String(metrics.closedRecords)}
          icon={Archive}
          tone="neutral"
        />
        <KathaKpiCard
          label="Today Credit Purchases"
          value={`₹${metrics.todaysCreditPurchases.toLocaleString("en-IN")}`}
          icon={CalendarClock}
          tone="orange"
        />
        <KathaKpiCard
          label="Today Cash Collections"
          value={`₹${metrics.todaysCashCollections.toLocaleString("en-IN")}`}
          icon={IndianRupee}
          tone="emerald"
        />
        <KathaKpiCard
          label="Linked Accounts"
          value={String(linkedAccountCount)}
          icon={UserCheck}
          tone="emerald"
        />
      </section>

      {/* Workspace Tabs + Search */}
      <div className="bg-white rounded-[24px] border border-stone-200/90 p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "active", label: `Active Ledgers (${metrics.activeRecords})` },
              {
                id: "claims",
                label: "Walk-In Link Claims",
                badge: pendingClaims.length,
              },
              { id: "customers", label: `Customers (${customers.length})` },
              { id: "closed", label: `Closed & Archived (${metrics.closedRecords})` },
              { id: "audit", label: "Receipts & Audit Log" },
            ] as Array<{ id: KathaTab; label: string; badge?: number }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0",
                  active
                    ? "bg-[#151412] text-white"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200 hover:text-stone-900"
                )}
              >
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span className="px-1.5 py-0.5 rounded-md bg-orange-600 text-white text-[10px] font-bold tabular-nums">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {(activeTab === "active" || activeTab === "closed" || activeTab === "customers") && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by Katha #, customer name, nickname, or 10-digit mobile..."
                className="w-full pl-9 pr-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 focus:border-stone-900 focus:bg-white outline-none text-xs sm:text-sm"
              />
            </div>
            {activeTab === "active" && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-3.5 py-2.5 bg-[#f7f6f2] rounded-xl border border-stone-200 text-xs sm:text-sm font-semibold outline-none"
              >
                <option value="all">All Active Statuses</option>
                <option value="open">Open</option>
                <option value="partial">Partially Paid</option>
                <option value="overdue">Overdue Only</option>
                <option value="settled">Settled (Ready to Close)</option>
              </select>
            )}
          </div>
        )}
      </div>

      {/* TAB: ACTIVE & OVERDUE LEDGERS */}
      {activeTab === "active" && (
        <section className="space-y-3">
          {filteredActiveRecords.length === 0 ? (
            <div className="bg-white rounded-[26px] border border-stone-200 p-12 text-center space-y-3">
              <BookOpenCheck size={32} className="mx-auto text-stone-300" />
              <p
                className="text-lg font-semibold text-stone-900"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                {records.length === 0
                  ? "No Digital Katha records yet"
                  : "No matching active Katha records"}
              </p>
              <p className="text-xs sm:text-sm text-stone-500 max-w-md mx-auto">
                Open a Digital Katha ledger for registered VillageMart shoppers or walk-in customers
                with itemized bills and instant counter cash receipts.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] text-white text-xs sm:text-sm font-semibold hover:bg-orange-600 transition-colors cursor-pointer"
              >
                <Plus size={15} />
                <span>Create First Katha</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredActiveRecords.map((rec) => {
                const effOverdue = isRecordEffectivelyOverdue(rec);
                const linkMeta = getLinkLabel(rec);
                const totalCredit = roundRupees(rec.totalCreditAmount || 0);
                const totalPaid = roundRupees(rec.totalPaidAmount || 0);
                const remaining = roundRupees(rec.remainingBalance || 0);
                const progressPct =
                  totalCredit > 0 ? Math.min(100, Math.round((totalPaid / totalCredit) * 100)) : 0;

                return (
                  <article
                    key={rec.recordId}
                    className="bg-white rounded-[26px] border border-stone-200/90 hover:border-stone-300 transition-colors p-5 sm:p-6 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-4">
                      {/* Identity & Hero Due */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={cn(
                              "w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-base shrink-0",
                              linkMeta.linked
                                ? "bg-[#151412] text-amber-300"
                                : "bg-stone-100 text-stone-700"
                            )}
                          >
                            {(rec.customerName || "C").slice(0, 1).toUpperCase()}
                          </div>

                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500 font-medium">
                              <span className="font-mono font-semibold text-stone-700">
                                {rec.kathaNumber}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 font-semibold",
                                  linkMeta.linked ? "text-emerald-700" : "text-stone-500"
                                )}
                              >
                                {linkMeta.linked && <ShieldCheck size={12} />}
                                {linkMeta.text}
                              </span>
                            </p>

                            <h3
                              className="text-lg sm:text-xl font-bold text-stone-950 truncate mt-1"
                              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                            >
                              {rec.customerName || "Walk-in Customer"}
                              {rec.nickname ? (
                                <span className="text-xs font-sans font-medium text-stone-500 ml-1.5">
                                  ({rec.nickname})
                                </span>
                              ) : null}
                            </h3>

                            <p className="text-xs text-stone-500 font-mono mt-0.5 tabular-nums">
                              +91 {rec.normalizedPhone}
                              {rec.dueDate ? ` · Due ${rec.dueDate}` : ""}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <KathaStatusLabel status={rec.status} overdue={effOverdue} />
                          <p
                            className={cn(
                              "text-2xl font-bold tabular-nums leading-none mt-1.5",
                              remaining > 0
                                ? effOverdue
                                  ? "text-red-600"
                                  : "text-orange-600"
                                : "text-emerald-700"
                            )}
                            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                          >
                            ₹{remaining.toLocaleString("en-IN")}
                          </p>
                          <p className="text-[11px] text-stone-400 mt-1">Remaining Due</p>
                        </div>
                      </div>

                      {/* Subtle Repayment Progress Strip */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-stone-500 tabular-nums">
                          <span className="font-semibold text-stone-700">{progressPct}% settled</span>
                          <span>
                            {rec.creditLimit
                              ? `Limit ₹${roundRupees(rec.creditLimit).toLocaleString("en-IN")}`
                              : rec.lastPurchaseDateIst
                              ? `Last bill ${rec.lastPurchaseDateIst}`
                              : "Ready for entries"}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-stone-100 overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              remaining <= 0 ? "bg-emerald-600" : "bg-[#151412]"
                            )}
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>

                      {/* Hairline 4-Metric Ledger Summary */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-stone-100 text-xs">
                        <div>
                          <span className="text-stone-400 block text-[11px]">Total Credit</span>
                          <span className="font-bold text-stone-900 tabular-nums">
                            ₹{totalCredit.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div>
                          <span className="text-stone-400 block text-[11px]">Cash Paid</span>
                          <span className="font-bold text-emerald-700 tabular-nums">
                            ₹{totalPaid.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div>
                          <span className="text-stone-400 block text-[11px]">Adjustments</span>
                          <span className="font-semibold text-stone-800 tabular-nums">
                            {rec.adjustmentsCount || 0}
                            {rec.totalAdjustmentAmount
                              ? ` (₹${roundRupees(Math.abs(rec.totalAdjustmentAmount)).toLocaleString("en-IN")})`
                              : ""}
                          </span>
                        </div>
                        <div>
                          <span className="text-stone-400 block text-[11px]">Bills / Pays</span>
                          <span className="font-semibold text-stone-800 tabular-nums">
                            {rec.purchasesCount || 0} / {rec.paymentsCount || 0}
                          </span>
                        </div>
                      </div>

                      {rec.lastPurchaseSummary && (
                        <p className="text-xs text-stone-600 truncate pt-1">
                          <span className="text-stone-400">Latest bill:</span>{" "}
                          <span className="font-medium text-stone-800">{rec.lastPurchaseSummary}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-stone-100">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRecordId(rec.recordId);
                          setDetailTab("purchases");
                        }}
                        className="flex-1 min-w-[130px] min-h-[40px] py-2 px-3 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Eye size={14} />
                        <span>Open Ledger</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openWhatsappPreview(rec, "reminder")}
                        className="min-h-[40px] py-2 px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <MessageSquare size={14} />
                        <span>WhatsApp</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: WALK-IN LINK CLAIMS */}
      {activeTab === "claims" && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
          <div className="px-6 py-4 bg-[#faf9f6] border-b border-stone-100">
            <h2
              className="text-lg font-semibold text-stone-900"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              OTP-Verified Walk-In Katha Claims ({claims.length})
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Registered customers who verified their mobile number with SMS OTP to link a walk-in
              Katha to their portal.
            </p>
          </div>
          {claims.length === 0 ? (
            <div className="p-12 text-center space-y-2 text-sm text-stone-500">
              <KeyRound size={26} className="mx-auto text-stone-300" />
              <p className="font-semibold text-stone-800">No walk-in link claims submitted yet</p>
              <p className="text-xs text-stone-500">
                When a walk-in customer registers later and requests access via OTP, it appears here for your approval.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {claims.map((claim) => (
                <div
                  key={claim.claimId}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-stone-900">{claim.kathaNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={cn(
                          "font-semibold",
                          claim.status === "approved"
                            ? "text-emerald-700"
                            : claim.status === "rejected"
                            ? "text-red-700"
                            : "text-amber-700"
                        )}
                      >
                        {claim.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-stone-900">
                      {claim.customerName || "Registered Customer"} ·{" "}
                      <span className="font-mono text-stone-700">+91 {claim.verifiedPhone}</span>
                    </p>
                    <p className="text-xs text-stone-500">
                      Submitted {formatIstTimestamp(claim.createdAt)}
                      {claim.customerEmailMasked ? ` · ${claim.customerEmailMasked}` : ""}
                    </p>
                    {claim.decisionNote && (
                      <p className="text-xs text-stone-600 mt-0.5">Note: {claim.decisionNote}</p>
                    )}
                  </div>

                  {claim.status === "pending_shop_approval" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setClaimDecisionNote("");
                        setReviewClaim(claim);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1.5"
                    >
                      <UserCheck size={14} />
                      <span>Review &amp; Decide</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedRecordId(claim.recordId)}
                      className="px-3.5 py-2 rounded-xl border border-stone-200 hover:border-stone-900 text-xs font-semibold text-stone-800 cursor-pointer shrink-0"
                    >
                      Open Katha
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB: CUSTOMERS DIRECTORY */}
      {activeTab === "customers" && (
        <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
          <div className="px-6 py-4 bg-[#faf9f6] border-b border-stone-100">
            <h2
              className="text-lg font-semibold text-stone-900"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Shop Katha Customers ({filteredCustomers.length})
            </h2>
          </div>
          {filteredCustomers.length === 0 ? (
            <p className="p-10 text-center text-sm text-stone-500">No Katha customers found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-stone-50 text-stone-500 border-b border-stone-100">
                  <tr>
                    <th className="py-3 px-5">Customer</th>
                    <th className="py-3 px-4">Mobile</th>
                    <th className="py-3 px-4">Account Link</th>
                    <th className="py-3 px-4">Address</th>
                    <th className="py-3 px-4">Total Records</th>
                    <th className="py-3 px-5 text-right">Active Katha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredCustomers.map((c) => (
                    <tr key={c.kathaCustomerId} className="hover:bg-stone-50/60">
                      <td className="py-3.5 px-5 font-semibold text-stone-900">
                        {c.customerName || "Customer"}
                        {c.nickname ? (
                          <span className="text-xs text-stone-500 ml-1">({c.nickname})</span>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-stone-700 tabular-nums">
                        +91 {c.normalizedPhone}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {c.registeredCustomerId ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <ShieldCheck size={13} /> Linked
                          </span>
                        ) : (
                          <span className="text-stone-500">Walk-in</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-stone-500 max-w-[220px] truncate">
                        {c.address || "—"}
                      </td>
                      <td className="py-3.5 px-4 tabular-nums font-medium">{c.totalRecordsCount || 1}</td>
                      <td className="py-3.5 px-5 text-right">
                        {c.activeKathaRecordId ? (
                          <button
                            type="button"
                            onClick={() => setSelectedRecordId(c.activeKathaRecordId || null)}
                            className="px-3 py-1.5 rounded-lg bg-[#151412] text-white text-xs font-semibold hover:bg-orange-600 cursor-pointer"
                          >
                            Open Ledger
                          </button>
                        ) : (
                          <span className="text-xs text-stone-400">No open record</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB: CLOSED & ARCHIVED */}
      {activeTab === "closed" && (
        <section className="space-y-3">
          {filteredClosedRecords.length === 0 ? (
            <div className="bg-white rounded-[26px] border border-stone-200/90 p-10 text-center text-sm text-stone-500">
              No closed Katha records yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredClosedRecords.map((rec) => {
                const linkMeta = getLinkLabel(rec);
                return (
                  <article
                    key={rec.recordId}
                    className="bg-white rounded-[24px] border border-stone-200/90 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-stone-500 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-stone-700">{rec.kathaNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-stone-700">
                            <Lock size={11} /> Closed &amp; Settled
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{linkMeta.text}</span>
                        </p>
                        <h3
                          className="text-lg font-bold text-stone-950 truncate mt-1"
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          {rec.customerName || rec.normalizedPhone}
                        </h3>
                        <p className="text-xs text-stone-500 font-mono mt-0.5 tabular-nums">
                          +91 {rec.normalizedPhone} · Closed {formatIstTimestamp(rec.closedAt)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[11px] text-stone-400">Settled Credit</p>
                        <p
                          className="text-xl font-bold text-stone-950 tabular-nums mt-0.5"
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          ₹{roundRupees(rec.totalCreditAmount).toLocaleString("en-IN")}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-stone-100 text-xs">
                      <span className="text-stone-500 truncate">
                        {rec.closureNote || "Balance settled in full"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedRecordId(rec.recordId)}
                        className="px-3.5 py-2 rounded-xl border border-stone-200 hover:border-stone-900 font-semibold text-stone-800 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        View Archive
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: RECEIPTS & AUDIT LOG */}
      {activeTab === "audit" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
            <div className="px-5 py-4 bg-[#faf9f6] border-b border-stone-100">
              <h2
                className="text-lg font-semibold text-stone-900"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Issued Receipts ({receipts.length})
              </h2>
            </div>
            <div className="divide-y divide-stone-100 max-h-[480px] overflow-y-auto">
              {receipts.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-500">No receipts issued yet.</p>
              ) : (
                receipts.map((rc) => (
                  <div key={rc.receiptId} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-stone-900">{rc.receiptNumber}</p>
                      <p className="text-stone-600 truncate mt-0.5 tabular-nums">
                        {rc.kathaNumber} · {rc.customerName} · ₹{roundRupees(rc.amount).toLocaleString("en-IN")}
                      </p>
                      <p className="text-stone-400 mt-0.5">{rc.issuedAtIst || formatIstTimestamp(rc.createdAt)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadKathaReceiptHtml(rc)}
                      className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-[#151412] hover:text-white font-semibold transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1"
                    >
                      <Download size={12} />
                      <span>HTML</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-white rounded-[26px] border border-stone-200/90 overflow-hidden">
            <div className="px-5 py-4 bg-[#faf9f6] border-b border-stone-100">
              <h2
                className="text-lg font-semibold text-stone-900"
                style={{ fontFamily: "'Fraunces', Georgia, serif" }}
              >
                Immutable Audit &amp; WhatsApp Log
              </h2>
            </div>
            <div className="divide-y divide-stone-100 max-h-[480px] overflow-y-auto">
              {auditLogs.length === 0 && whatsappLogs.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-500">No ledger actions logged yet.</p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.logId} className="p-4 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase tracking-wide text-orange-700">
                        {log.action.replace(/_/g, " ")}
                      </span>
                      <span className="text-stone-400">{formatIstTimestamp(log.createdAt)}</span>
                    </div>
                    <p className="text-stone-800">{log.summary}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* ==================== MODAL: CREATE KATHA RECORD ==================== */}
      {createOpen && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-[28px] max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 sm:p-7 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-stone-100 pb-4">
              <div>
                <h2
                  className="text-2xl font-bold text-stone-900"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  Open New Digital Katha
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  Enforces 1 OPEN Katha per customer per shop and automatically links registered accounts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-2 rounded-xl hover:bg-stone-100 text-stone-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateKathaSubmit} className="space-y-4">
              {/* Mobile Lookup Step */}
              <div className="p-4 rounded-2xl bg-[#faf9f6] border border-stone-200 space-y-3">
                <label className="block text-xs font-semibold text-stone-700">
                  Customer Mobile Number (10 digits) *
                </label>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    value={createMobile}
                    onChange={(e) => {
                      setCreateMobile(e.target.value);
                      setLookupResult(null);
                    }}
                    placeholder="e.g. 9876543210"
                    required
                    className="flex-1 px-3.5 py-2.5 bg-white rounded-xl border border-stone-200 text-sm font-mono outline-none focus:border-stone-900"
                  />
                  <button
                    type="button"
                    onClick={handleLookupMobile}
                    disabled={lookupBusy}
                    className="px-4 py-2.5 rounded-xl bg-[#151412] text-white text-xs font-semibold hover:bg-orange-600 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {lookupBusy ? "Checking..." : "Lookup"}
                  </button>
                </div>

                {lookupResult?.hasOpenRecord && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-red-900">
                      <p className="font-bold flex items-center gap-1.5">
                        <Ban size={14} /> Duplicate OPEN Katha Blocked
                      </p>
                      <p className="mt-0.5">
                        This customer already has an open ledger ({lookupResult.openRecord?.kathaNumber}) with ₹
                        {roundRupees(lookupResult.openRecord?.remainingBalance || 0).toLocaleString("en-IN")} due.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateOpen(false);
                        setSelectedRecordId(lookupResult.openRecord?.recordId);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer shrink-0"
                    >
                      Open Existing Ledger
                    </button>
                  </div>
                )}

                {lookupResult && !lookupResult.hasOpenRecord && lookupResult.registeredMatch && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-emerald-800 text-[11px]">
                        <UserCheck size={14} className="text-emerald-700 shrink-0" />
                        Existing VillageMart Customer
                      </span>
                      {createName.trim() !== lookupResult.registeredMatch.displayName && (
                        <button
                          type="button"
                          onClick={() => setCreateName(lookupResult.registeredMatch!.displayName)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 cursor-pointer text-[11px]"
                        >
                          Use Account Name
                        </button>
                      )}
                    </div>
                    <p className="text-sm font-bold text-stone-900">
                      {lookupResult.registeredMatch.displayName}
                    </p>
                    {lookupResult.registeredMatch.maskedHint && (
                      <p className="text-emerald-800 font-medium">
                        {lookupResult.registeredMatch.maskedHint}
                      </p>
                    )}
                    {lookupResult.existingKathaCustomer && (
                      <p className="text-[11px] text-emerald-900">
                        Returning shop Katha customer · {lookupResult.existingKathaCustomer.totalRecordsCount || 0} past record(s)
                      </p>
                    )}
                    <p className="text-[11px] text-emerald-700">
                      Katha will be linked securely to this customer&apos;s VillageMart My Digital Katha portal.
                    </p>
                  </div>
                )}

                {lookupResult && !lookupResult.hasOpenRecord && !lookupResult.registeredMatch && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                    <p className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-amber-800 text-[11px]">
                      <Users size={14} className="text-amber-700 shrink-0" />
                      Walk-In Customer — No VillageMart Account Found
                    </p>
                    {lookupResult.existingKathaCustomer ? (
                      <p className="text-amber-900">
                        Returning walk-in customer (<strong>{lookupResult.existingKathaCustomer.customerName}</strong> ·{" "}
                        {lookupResult.existingKathaCustomer.totalRecordsCount || 0} past record(s)) — details pre-filled.
                      </p>
                    ) : (
                      <p className="text-amber-900">
                        Enter the customer&apos;s name below to create a private shop-only Katha record.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Customer Full Name *</label>
                  <input
                    type="text"
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="e.g. Ramesh Kumar"
                    required
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Nickname / Shop Alias</label>
                  <input
                    type="text"
                    value={createNickname}
                    onChange={(e) => setCreateNickname(e.target.value)}
                    placeholder="Optional (e.g. Near Temple)"
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Alternate Phone</label>
                  <input
                    type="tel"
                    value={createAltPhone}
                    onChange={(e) => setCreateAltPhone(e.target.value)}
                    placeholder="Optional secondary number"
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={createDueDate}
                    onChange={(e) => setCreateDueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Credit Limit (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={createCreditLimit}
                    onChange={(e) => setCreateCreditLimit(e.target.value)}
                    placeholder="Optional cap (e.g. 5000)"
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Address / Street</label>
                  <input
                    type="text"
                    value={createAddress}
                    onChange={(e) => setCreateAddress(e.target.value)}
                    placeholder="Village / Ward / House"
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={createNotes}
                  onChange={(e) => setCreateNotes(e.target.value)}
                  placeholder="Optional reference notes"
                  className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                />
              </div>

              {/* Optional Initial Credit Bill */}
              <div className="p-4 rounded-2xl border border-stone-200 space-y-3">
                <label className="flex items-center gap-2.5 text-sm font-semibold text-stone-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeInitialPurchase}
                    onChange={(e) => setIncludeInitialPurchase(e.target.checked)}
                    className="w-4 h-4 accent-[#151412]"
                  />
                  <span>Add initial credit purchase right now</span>
                </label>

                {includeInitialPurchase && (
                  <div className="space-y-3 pt-2">
                    <MultiItemPurchaseBuilder
                      rows={initialItems}
                      setRows={setInitialItems}
                      shopProducts={shopProducts}
                      onSelectCatalog={(idx, pid) => handleSelectCatalogProduct(setInitialItems, idx, pid)}
                      billReference={initialBillRef}
                      setBillReference={setInitialBillRef}
                      billNote={initialBillNote}
                      setBillNote={setInitialBillNote}
                      subtotal={initialDraftSubtotal}
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingRecord || Boolean(lookupResult?.hasOpenRecord)}
                  className="px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {creatingRecord ? "Creating..." : "Create Katha Record"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: LEDGER DETAIL VIEW ==================== */}
      {selectedRecord && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-[#f7f6f2] rounded-[28px] max-w-4xl w-full max-h-[94vh] overflow-y-auto shadow-2xl border border-stone-300">
            {/* Obsidian Ledger Header */}
            <div className="bg-[#151412] text-white p-6 rounded-t-[28px] space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="font-mono font-bold text-amber-300">
                      {selectedRecord.kathaNumber}
                    </span>
                    <span aria-hidden="true" className="text-stone-500">·</span>
                    <KathaStatusLabel
                      status={selectedRecord.status}
                      overdue={isRecordEffectivelyOverdue(selectedRecord)}
                      onDark
                    />
                    <span aria-hidden="true" className="text-stone-500">·</span>
                    <span className={getLinkLabel(selectedRecord).linked ? "text-emerald-300 font-medium" : "text-stone-400"}>
                      {getLinkLabel(selectedRecord).text}
                    </span>
                  </div>
                  <h2
                    className="text-2xl sm:text-3xl font-bold text-white"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    {selectedRecord.customerName || "Customer"}
                    {selectedRecord.nickname ? (
                      <span className="text-sm font-sans font-normal text-stone-300 ml-2">
                        ({selectedRecord.nickname})
                      </span>
                    ) : null}
                  </h2>
                  <p className="text-xs text-stone-300 font-mono">
                    +91 {selectedRecord.normalizedPhone}
                    {selectedRecord.address ? ` · ${selectedRecord.address}` : ""}
                    {selectedRecord.dueDate ? ` · Due ${selectedRecord.dueDate}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRecordId(null)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* 4 Ledger Totals */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/10">
                <div>
                  <p className="text-[11px] text-stone-400">Total Credit</p>
                  <p className="text-lg sm:text-2xl font-bold text-white tabular-nums">
                    ₹{roundRupees(selectedRecord.totalCreditAmount).toLocaleString("en-IN")}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-stone-400">Cash Paid</p>
                  <p className="text-lg sm:text-2xl font-bold text-emerald-300 tabular-nums">
                    ₹{roundRupees(selectedRecord.totalPaidAmount).toLocaleString("en-IN")}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-stone-400">Adjustments</p>
                  <p className="text-lg sm:text-2xl font-bold text-stone-200 tabular-nums">
                    {selectedRecord.adjustmentsCount || 0}
                    {selectedRecord.totalAdjustmentAmount
                      ? ` (₹${roundRupees(selectedRecord.totalAdjustmentAmount).toLocaleString("en-IN")})`
                      : ""}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-stone-400">Remaining Due</p>
                  <p className="text-lg sm:text-2xl font-bold text-amber-300 tabular-nums">
                    ₹{roundRupees(selectedRecord.remainingBalance).toLocaleString("en-IN")}
                  </p>
                </div>
              </div>

              {/* Ledger Operations Toolbar (Strictly Physical Cash + Adjustments) */}
              {selectedRecord.status !== "closed" ? (
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPurchaseItems([emptyItemRow()]);
                      setPurchaseBillRef("");
                      setPurchaseBillNote("");
                      setPurchaseModalOpen(true);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-amber-300 text-[#151412] hover:bg-amber-200 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Plus size={14} /> Add Credit Purchase
                  </button>
                  <button
                    type="button"
                    disabled={selectedRecord.remainingBalance <= 0}
                    onClick={() => openReceiveCashModal(selectedRecord)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    <IndianRupee size={14} /> Receive Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustmentType("item_return");
                      setAdjustmentAmount("");
                      setAdjustmentReason("");
                      setAdjustmentPurchaseId("");
                      setAdjustmentModalOpen(true);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <RotateCcw size={14} /> Return / Adjustment
                  </button>
                  <button
                    type="button"
                    onClick={() => openWhatsappPreview(selectedRecord, "summary")}
                    className="px-3.5 py-2 rounded-xl bg-emerald-950/70 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-900 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <MessageSquare size={14} /> WhatsApp Statement
                  </button>
                  <button
                    type="button"
                    disabled={selectedRecord.remainingBalance > 0}
                    title={
                      selectedRecord.remainingBalance > 0
                        ? "Settle remaining balance to ₹0 before closing"
                        : "Close and archive this ledger"
                    }
                    onClick={() => {
                      setClosureNote("");
                      setCloseModalOpen(true);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-red-600/90 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    <Lock size={14} /> Close Katha
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-white/10 text-xs text-stone-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Lock size={14} className="text-amber-300" />
                    Closed &amp; Archived Record (Read-Only)
                    {selectedRecord.closureNote ? ` · ${selectedRecord.closureNote}` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => openWhatsappPreview(selectedRecord, "closure")}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                  >
                    <MessageSquare size={12} /> Send Settlement Notice
                  </button>
                </div>
              )}
            </div>

            {/* Sub-Tabs Inside Ledger Detail */}
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "purchases", label: `Purchases (${recordPurchases.length})` },
                    { id: "payments", label: `Cash Payments (${recordPayments.length})` },
                    { id: "adjustments", label: `Adjustments (${recordAdjustments.length})` },
                    { id: "receipts", label: `Receipts (${recordReceipts.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id)}
                    className={cn(
                      "px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap",
                      detailTab === t.id
                        ? "bg-[#151412] text-white"
                        : "bg-white border border-stone-200 text-stone-700"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {detailTab === "purchases" && (
                <div className="space-y-3">
                  {recordPurchases.length === 0 ? (
                    <div className="bg-white rounded-2xl p-8 text-center text-sm text-stone-500 border border-stone-200">
                      No credit purchases recorded yet.
                    </div>
                  ) : (
                    recordPurchases.map((pur) => (
                      <div key={pur.purchaseId} className="bg-white rounded-2xl p-4 border border-stone-200 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-stone-700">
                            {pur.dateIst} IST
                            {pur.billReference ? ` · Ref #${pur.billReference}` : ""}
                          </span>
                          <span className="text-base font-bold text-stone-950 tabular-nums">
                            +₹{roundRupees(pur.subtotalAmount).toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div className="divide-y divide-stone-100 text-xs">
                          {pur.items.map((it, i) => (
                            <div key={i} className="py-2 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {it.productImageUrl ? (
                                  <img
                                    src={it.productImageUrl}
                                    alt={it.productName}
                                    referrerPolicy="no-referrer"
                                    className="w-8 h-8 rounded-lg object-cover border border-stone-200 shrink-0"
                                  />
                                ) : (
                                  <div className="w-8 h-8 rounded-lg bg-stone-100 text-stone-500 flex items-center justify-center shrink-0">
                                    <ShoppingBag size={13} />
                                  </div>
                                )}
                                <span className="text-stone-800 font-medium truncate">
                                  {it.productName} ({it.quantity} {it.unit} × ₹{it.unitPrice})
                                </span>
                              </div>
                              <span className="font-semibold tabular-nums shrink-0">₹{it.lineTotal}</span>
                            </div>
                          ))}
                        </div>
                        {pur.billNote && <p className="text-xs text-stone-500">Note: {pur.billNote}</p>}
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === "payments" && (
                <div className="space-y-3">
                  {recordPayments.length === 0 ? (
                    <div className="bg-white rounded-2xl p-8 text-center text-sm text-stone-500 border border-stone-200">
                      No payments recorded yet. Receive physical cash at the shop counter to settle dues.
                    </div>
                  ) : (
                    recordPayments.map((pay) => (
                      <div key={pay.paymentId} className="bg-white rounded-2xl p-4 border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-stone-950 tabular-nums">
                              ₹{roundRupees(pay.amount).toLocaleString("en-IN")}
                            </span>
                            <span className="font-semibold uppercase text-stone-700">
                              {pay.mode === "cash"
                                ? "Physical Cash"
                                : `${pay.mode.replace("_", " ")} (Historical)`}
                            </span>
                            <span
                              className={cn(
                                "font-semibold",
                                pay.verificationStatus === "verified"
                                  ? "text-emerald-700"
                                  : pay.verificationStatus === "pending_verification"
                                  ? "text-amber-700"
                                  : "text-red-700"
                              )}
                            >
                              · {pay.verificationStatus.replace("_", " ")}
                            </span>
                          </div>
                          <p className="text-stone-600">
                            {pay.receiptNumber ? `Receipt: ${pay.receiptNumber} · ` : ""}
                            {pay.utrNumber ? `UTR: ${pay.utrNumber} · ` : ""}
                            {formatIstTimestamp(pay.createdAt)}
                          </p>
                          {pay.notes && <p className="text-stone-500">{pay.notes}</p>}
                        </div>
                        <span className="text-[11px] font-mono text-stone-500 tabular-nums">
                          {typeof pay.balanceAfter === "number"
                            ? `Bal: ₹${roundRupees(pay.balanceAfter).toLocaleString("en-IN")}`
                            : ""}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === "adjustments" && (
                <div className="space-y-3">
                  {recordAdjustments.length === 0 ? (
                    <div className="bg-white rounded-2xl p-8 text-center text-sm text-stone-500 border border-stone-200">
                      No item returns or ledger corrections logged yet.
                    </div>
                  ) : (
                    recordAdjustments.map((adj) => (
                      <div key={adj.adjustmentId} className="bg-white rounded-2xl p-4 border border-stone-200 flex items-center justify-between gap-3 text-xs">
                        <div className="space-y-1">
                          <p className="font-bold text-stone-900">
                            {adj.adjustmentType === "item_return"
                              ? "Item Return Credit"
                              : adj.adjustmentType === "correction_credit"
                              ? "Ledger Credit Correction"
                              : "Ledger Debit Correction"}{" "}
                            · {adj.dateIst} IST
                          </p>
                          <p className="text-stone-600">{adj.reason}</p>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <p
                            className={cn(
                              "font-bold text-sm",
                              adj.adjustmentType === "correction_debit" ? "text-orange-600" : "text-emerald-700"
                            )}
                          >
                            {adj.adjustmentType === "correction_debit" ? "+" : "-"}₹
                            {roundRupees(adj.amount).toLocaleString("en-IN")}
                          </p>
                          <p className="text-[11px] text-stone-500">
                            Bal: ₹{roundRupees(adj.newBalance || 0).toLocaleString("en-IN")}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === "receipts" && (
                <div className="space-y-3">
                  {recordReceipts.length === 0 ? (
                    <div className="bg-white rounded-2xl p-8 text-center text-sm text-stone-500 border border-stone-200">
                      Receipts appear here once cash payments or closure certificates are issued.
                    </div>
                  ) : (
                    recordReceipts.map((rc) => (
                      <div key={rc.receiptId} className="bg-white rounded-2xl p-4 border border-stone-200 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-mono font-bold text-stone-900">{rc.receiptNumber}</p>
                          <p className="text-stone-600 mt-0.5 tabular-nums">
                            ₹{roundRupees(rc.amount).toLocaleString("en-IN")} · {rc.issuedAtIst}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => downloadKathaReceiptHtml(rc)}
                          className="px-3.5 py-2 rounded-xl bg-[#151412] text-white font-semibold hover:bg-orange-600 cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Download size={13} /> Download Receipt
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: ADD PURCHASE ==================== */}
      {purchaseModalOpen && selectedRecord && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-[26px] max-w-2xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-xl font-bold text-stone-900" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                Add Credit Purchase ({selectedRecord.kathaNumber})
              </h3>
              <button type="button" onClick={() => setPurchaseModalOpen(false)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddPurchaseSubmit} className="space-y-4">
              <MultiItemPurchaseBuilder
                rows={purchaseItems}
                setRows={setPurchaseItems}
                shopProducts={shopProducts}
                onSelectCatalog={(idx, pid) => handleSelectCatalogProduct(setPurchaseItems, idx, pid)}
                billReference={purchaseBillRef}
                setBillReference={setPurchaseBillRef}
                billNote={purchaseBillNote}
                setBillNote={setPurchaseBillNote}
                subtotal={purchaseDraftSubtotal}
              />
              {selectedRecord.creditLimit &&
                selectedRecord.remainingBalance + purchaseDraftSubtotal > selectedRecord.creditLimit && (
                  <p className="text-xs font-semibold text-red-600 bg-red-50 p-3 rounded-xl border border-red-200">
                    Exceeds customer credit limit of ₹{selectedRecord.creditLimit.toLocaleString("en-IN")}.
                  </p>
                )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setPurchaseModalOpen(false)} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPurchase}
                  className="px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingPurchase ? "Saving..." : `Save ₹${purchaseDraftSubtotal.toLocaleString("en-IN")} Purchase`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: RECEIVE CASH (UPGRADED) ==================== */}
      {cashModalOpen && selectedRecord && (
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-xs z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receive-cash-modal-title"
        >
          <div className="bg-white rounded-t-[26px] sm:rounded-[26px] max-w-xl w-full max-h-[92dvh] flex flex-col shadow-2xl border border-stone-200 overflow-hidden">
            {/* Sticky Header */}
            <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-stone-200 bg-[#faf9f6] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-700">
                  <Banknote size={14} className="shrink-0" />
                  <span>Physical Cash Counter</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-stone-600 truncate">{selectedRecord.kathaNumber}</span>
                </div>
                <h3
                  id="receive-cash-modal-title"
                  className="text-xl sm:text-2xl font-bold text-stone-900 mt-0.5"
                  style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                >
                  {cashSuccessReceipt ? "Cash Payment Receipt" : "Receive Cash Payment"}
                </h3>
                <p className="text-xs text-stone-500 mt-0.5 truncate">
                  {shopDoc?.name || selectedRecord.shopName || "VillageMart Shop"} · Owner:{" "}
                  {profile?.name || user?.email || "Shopkeeper"}
                </p>
              </div>
              <button
                type="button"
                onClick={closeReceiveCashModal}
                disabled={savingCash}
                aria-label="Close cash payment modal"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-stone-200/70 text-stone-700 cursor-pointer disabled:opacity-40 shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {cashSuccessReceipt ? (
              /* ==================== POST-PAYMENT RECEIPT EXPERIENCE ==================== */
              <>
                <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                    <CheckCircle2 size={20} className="text-emerald-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-emerald-950">
                        Cash payment of ₹{roundRupees(cashSuccessReceipt.amount).toLocaleString("en-IN")} confirmed
                      </p>
                      <p className="text-xs text-emerald-800 mt-0.5">
                        Receipt <span className="font-mono font-semibold">{cashSuccessReceipt.receiptNumber}</span> saved to Digital Katha ledger. Remaining balance:{" "}
                        <strong className="tabular-nums">
                          ₹{roundRupees(cashSuccessReceipt.balanceAfter || 0).toLocaleString("en-IN")}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {/* Quick Receipt Actions */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReceiptPreview((prev) => !prev)}
                      className="min-h-[44px] px-3 py-2.5 rounded-xl border border-stone-200 bg-[#faf9f6] hover:bg-stone-100 text-stone-900 text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Eye size={14} /> {showReceiptPreview ? "Hide Receipt" : "View Receipt"}
                    </button>
                    <button
                      type="button"
                      onClick={() => printKathaReceiptHtml(cashSuccessReceipt)}
                      className="min-h-[44px] px-3 py-2.5 rounded-xl border border-stone-200 bg-[#faf9f6] hover:bg-stone-100 text-stone-900 text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Printer size={14} /> Print Receipt
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadKathaReceiptHtml(cashSuccessReceipt)}
                      className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Download size={14} /> Download Receipt
                    </button>
                  </div>

                  {showReceiptPreview && (
                    <div className="rounded-2xl border border-stone-200 bg-[#faf9f6] p-4 sm:p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-3">
                        <div>
                          <p className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">
                            Official Cash Receipt
                          </p>
                          <p className="text-base font-bold text-stone-950 mt-0.5">
                            {cashSuccessReceipt.shopName || shopDoc?.name || "VillageMart Shop"}
                          </p>
                          <p className="text-xs text-stone-500 mt-0.5">
                            {cashSuccessReceipt.issuedAtIst || formatIstTimestamp(Date.now())}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-stone-500">Receipt No.</p>
                          <p className="text-xs font-mono font-bold text-stone-900">
                            {cashSuccessReceipt.receiptNumber}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-stone-500">Customer Name</p>
                          <p className="font-semibold text-stone-900 mt-0.5">
                            {cashSuccessReceipt.customerName || selectedRecord.customerName || "Customer"}
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Customer Mobile</p>
                          <p className="font-mono font-semibold text-stone-900 mt-0.5">
                            +91 {cashSuccessReceipt.customerPhone || selectedRecord.normalizedPhone}
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Katha ID</p>
                          <p className="font-mono font-semibold text-stone-900 mt-0.5">
                            {cashSuccessReceipt.kathaNumber}
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Payment Method</p>
                          <p className="font-semibold text-emerald-800 mt-0.5">CASH</p>
                        </div>
                        <div>
                          <p className="text-stone-500">Previous Outstanding Balance</p>
                          <p className="font-semibold text-stone-900 tabular-nums mt-0.5">
                            ₹{roundRupees(cashSuccessReceipt.balanceBefore || 0).toLocaleString("en-IN")}
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Remaining Outstanding Balance</p>
                          <p className="font-bold text-stone-950 tabular-nums mt-0.5">
                            ₹{roundRupees(cashSuccessReceipt.balanceAfter || 0).toLocaleString("en-IN")}
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Received by Shop Owner</p>
                          <p className="font-semibold text-stone-900 mt-0.5">
                            {cashSuccessReceipt.receivedByName || profile?.name || user?.email || "Shop Owner"}
                          </p>
                        </div>
                        <div>
                          <p className="text-stone-500">Collection Date</p>
                          <p className="font-semibold text-stone-900 mt-0.5">
                            {cashSuccessReceipt.collectionDate || cashCollectionDate}
                          </p>
                        </div>
                      </div>

                      {cashSuccessReceipt.notes && (
                        <div className="p-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-700">
                          <span className="font-semibold text-stone-900">Notes: </span>
                          {cashSuccessReceipt.notes}
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-3 border-t border-stone-200">
                        <span className="text-xs font-semibold text-stone-700">Amount Received (CASH)</span>
                        <span className="text-2xl font-bold text-emerald-700 tabular-nums">
                          ₹{roundRupees(cashSuccessReceipt.amount).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-stone-200 bg-white flex items-center justify-end gap-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
                  <button
                    type="button"
                    onClick={closeReceiveCashModal}
                    className="min-h-[44px] px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
                  >
                    Done &amp; Return to Ledger
                  </button>
                </div>
              </>
            ) : (
              /* ==================== CASH COLLECTION FORM ==================== */
              <form id="receive-cash-form" onSubmit={handleCashSubmit} className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
                  {/* Zero-Balance Guard */}
                  {cashFormEvaluation.outstanding <= 0 && (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                      <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">No Outstanding Balance</p>
                        <p className="mt-0.5 text-amber-900">
                          This Katha ledger currently has ₹0 remaining balance. Cash collection is disabled.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Inline Backend / Validation Error Banner */}
                  {cashError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-900"
                    >
                      <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="font-bold">Payment Not Recorded</p>
                        <p className="mt-0.5 break-words">{cashError}</p>
                      </div>
                    </div>
                  )}

                  {/* Top Balance Strip */}
                  <div className="grid grid-cols-3 gap-2.5 p-3.5 rounded-2xl bg-[#faf9f6] border border-stone-200">
                    <div>
                      <p className="text-[11px] text-stone-500">Outstanding</p>
                      <p className="text-base sm:text-lg font-bold text-stone-950 tabular-nums mt-0.5">
                        ₹{cashFormEvaluation.outstanding.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-stone-500">Cash Entered</p>
                      <p className="text-base sm:text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                        ₹{cashFormEvaluation.validEffectiveAmount.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-stone-500">Remaining After</p>
                      <p className="text-base sm:text-lg font-bold text-amber-700 tabular-nums mt-0.5">
                        ₹{cashFormEvaluation.remainingAfter.toLocaleString("en-IN")}
                      </p>
                    </div>
                  </div>

                  {/* Two Selectable Entry Methods */}
                  <div>
                    <p className="text-xs font-semibold text-stone-700 mb-1.5">Cash Entry Method</p>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-stone-100 rounded-xl border border-stone-200">
                      <button
                        type="button"
                        onClick={() => setCashEntryMethod("quick")}
                        className={cn(
                          "min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap",
                          cashEntryMethod === "quick"
                            ? "bg-white text-stone-950 shadow-xs"
                            : "text-stone-600 hover:text-stone-900"
                        )}
                      >
                        <IndianRupee size={14} className="shrink-0" />
                        <span>Quick Amount Entry</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCashEntryMethod("denomination")}
                        className={cn(
                          "min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap",
                          cashEntryMethod === "denomination"
                            ? "bg-white text-stone-950 shadow-xs"
                            : "text-stone-600 hover:text-stone-900"
                        )}
                      >
                        <Calculator size={14} className="shrink-0" />
                        <span>Denomination Calculator</span>
                      </button>
                    </div>
                  </div>

                  {/* Method A: Quick Amount Entry */}
                  {cashEntryMethod === "quick" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="katha-cash-amount-input"
                          className="block text-xs font-semibold text-stone-700"
                        >
                          Cash Amount Received (₹) *
                        </label>
                        {cashAmount && (
                          <button
                            type="button"
                            onClick={() => {
                              setCashAmount("");
                              setCashError(null);
                              cashAmountInputRef.current?.focus();
                            }}
                            className="text-xs font-semibold text-stone-500 hover:text-stone-900 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold text-stone-400 pointer-events-none">
                          ₹
                        </span>
                        <input
                          ref={cashAmountInputRef}
                          id="katha-cash-amount-input"
                          type="number"
                          inputMode="decimal"
                          min="0.01"
                          max={cashFormEvaluation.outstanding || undefined}
                          step="0.01"
                          disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                          value={cashAmount}
                          onChange={(e) => {
                            setCashAmount(e.target.value);
                            setCashError(null);
                          }}
                          placeholder="0.00"
                          required
                          className={cn(
                            "w-full pl-10 pr-4 py-3.5 bg-[#faf9f6] rounded-2xl border text-2xl sm:text-3xl font-bold tabular-nums outline-none transition-colors disabled:opacity-50",
                            cashFormEvaluation.amountError
                              ? "border-red-400 focus:border-red-600 text-red-900"
                              : "border-stone-200 focus:border-stone-900 text-stone-950"
                          )}
                        />
                      </div>

                      {cashFormEvaluation.amountError && (
                        <p className="text-xs font-semibold text-red-600">{cashFormEvaluation.amountError}</p>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                          onClick={() => {
                            setCashAmount(String(cashFormEvaluation.outstanding));
                            setCashError(null);
                          }}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          Full ₹{cashFormEvaluation.outstanding.toLocaleString("en-IN")}
                        </button>
                        {cashFormEvaluation.halfAmount > 0 &&
                          cashFormEvaluation.halfAmount < cashFormEvaluation.outstanding && (
                            <button
                              type="button"
                              disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                              onClick={() => {
                                setCashAmount(String(cashFormEvaluation.halfAmount));
                                setCashError(null);
                              }}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200 text-stone-800 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                            >
                              Half ₹{cashFormEvaluation.halfAmount.toLocaleString("en-IN")}
                            </button>
                          )}
                        <button
                          type="button"
                          disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                          onClick={() => {
                            setCashAmount("");
                            setCashError(null);
                            cashAmountInputRef.current?.focus();
                          }}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          Custom Amount
                        </button>
                        {cashFormEvaluation.quickSuggestions.map((sug) => (
                          <button
                            key={sug}
                            type="button"
                            disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                            onClick={() => {
                              setCashAmount(String(sug));
                              setCashError(null);
                            }}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-200 border border-stone-200 text-stone-700 text-xs font-semibold tabular-nums cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            ₹{sug.toLocaleString("en-IN")}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Method B: Cash Denomination Calculator */}
                  {cashEntryMethod === "denomination" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-stone-800">
                            Count Indian Notes &amp; Coins
                          </p>
                          <p className="text-[11px] text-stone-500">
                            Entering quantities automatically updates Cash Amount Received.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setCashDenominations(createEmptyDenominations());
                            setCashAmount("");
                            setCashError(null);
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600 hover:text-stone-900 cursor-pointer whitespace-nowrap"
                        >
                          Reset Counts
                        </button>
                      </div>

                      {denominationComputed.hasInvalid && (
                        <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                          {denominationComputed.invalidMessage}
                        </p>
                      )}

                      <div className="rounded-2xl border border-stone-200 divide-y divide-stone-100 bg-[#faf9f6] overflow-hidden">
                        {denominationComputed.rows.map((row) => (
                          <div
                            key={row.value}
                            className="px-3 py-2 flex items-center justify-between gap-2 bg-white/80"
                          >
                            <div className="flex items-center gap-2 min-w-[84px]">
                              <span className="text-stone-400">
                                {row.kind === "Note" ? <Banknote size={15} /> : <Coins size={15} />}
                              </span>
                              <div>
                                <p className="text-xs font-bold text-stone-900 tabular-nums">
                                  {row.label}
                                </p>
                                <p className="text-[10px] text-stone-500">{row.kind}</p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={cashFormEvaluation.outstanding <= 0 || savingCash || row.qty <= 0}
                                onClick={() => handleDenominationStep(row.value, -1)}
                                aria-label={`Decrease ${row.label} count`}
                                className="w-9 h-9 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 flex items-center justify-center text-stone-700 cursor-pointer disabled:opacity-35"
                              >
                                <Minus size={13} />
                              </button>
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label={`${row.label} ${row.kind} quantity`}
                                disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                                value={row.raw}
                                onChange={(e) => handleDenominationQtyChange(row.value, e.target.value)}
                                placeholder="0"
                                className={cn(
                                  "w-14 h-9 text-center rounded-lg border text-xs font-bold tabular-nums outline-none bg-[#faf9f6]",
                                  row.isInvalid
                                    ? "border-red-400 text-red-700"
                                    : "border-stone-200 focus:border-stone-900 text-stone-950"
                                )}
                              />
                              <button
                                type="button"
                                disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                                onClick={() => handleDenominationStep(row.value, 1)}
                                aria-label={`Increase ${row.label} count`}
                                className="w-9 h-9 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 flex items-center justify-center text-stone-700 cursor-pointer disabled:opacity-35"
                              >
                                <Plus size={13} />
                              </button>
                            </div>

                            <div className="min-w-[78px] text-right">
                              <p className="text-xs font-bold text-stone-900 tabular-nums">
                                ₹{row.subtotal.toLocaleString("en-IN")}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-emerald-950">
                            Total Physical Cash Counted ({denominationComputed.totalPieces} pcs)
                          </p>
                          <p className="text-[11px] text-emerald-800">
                            Populates single Cash Amount Received transaction
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-bold text-emerald-800 tabular-nums">
                            ₹{denominationComputed.totalCounted.toLocaleString("en-IN")}
                          </p>
                          {denominationComputed.totalCounted > 0 &&
                            Number(cashAmount || 0) !== denominationComputed.totalCounted && (
                              <button
                                type="button"
                                onClick={() =>
                                  setCashAmount(String(denominationComputed.totalCounted))
                                }
                                className="text-[11px] font-bold text-emerald-900 underline cursor-pointer"
                              >
                                Apply ₹{denominationComputed.totalCounted.toLocaleString("en-IN")}
                              </button>
                            )}
                        </div>
                      </div>

                      {cashFormEvaluation.amountError && (
                        <p className="text-xs font-semibold text-red-600">{cashFormEvaluation.amountError}</p>
                      )}
                    </div>
                  )}

                  {/* Collection Date & Notes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="katha-cash-date-input"
                        className="block text-xs font-semibold text-stone-700 mb-1"
                      >
                        Collection Date
                      </label>
                      <div className="relative">
                        <Calendar
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
                        />
                        <input
                          id="katha-cash-date-input"
                          type="date"
                          max={cashFormEvaluation.todayIst}
                          value={cashCollectionDate}
                          onChange={(e) => {
                            setCashCollectionDate(e.target.value);
                            setCashError(null);
                          }}
                          disabled={savingCash}
                          className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[#faf9f6] rounded-xl border border-stone-200 text-xs font-semibold text-stone-900 outline-none focus:border-stone-900"
                        />
                      </div>
                      {cashFormEvaluation.dateError && (
                        <p className="text-[11px] text-red-600 mt-1">{cashFormEvaluation.dateError}</p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="katha-cash-notes-input"
                        className="block text-xs font-semibold text-stone-700 mb-1"
                      >
                        Collection Notes (Optional)
                      </label>
                      <input
                        id="katha-cash-notes-input"
                        type="text"
                        maxLength={300}
                        value={cashNotes}
                        onChange={(e) => setCashNotes(e.target.value)}
                        disabled={savingCash}
                        placeholder="e.g. Received at shop counter"
                        className="w-full min-h-[44px] px-3.5 py-2 bg-[#faf9f6] rounded-xl border border-stone-200 text-xs text-stone-900 outline-none focus:border-stone-900"
                      />
                    </div>
                  </div>

                  {/* Smart Payment Summary */}
                  <div className="rounded-2xl border border-stone-200 bg-[#faf9f6] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-2">
                      <span className="text-xs font-bold text-stone-900">Smart Payment Summary</span>
                      <span className="text-[11px] font-semibold text-stone-600">
                        {cashFormEvaluation.statusPreview}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                      <div className="text-stone-500">Customer</div>
                      <div className="text-right font-semibold text-stone-900 truncate">
                        {selectedRecord.customerName || "Customer"}
                      </div>

                      <div className="text-stone-500">Katha ID</div>
                      <div className="text-right font-mono font-semibold text-stone-900 truncate">
                        {selectedRecord.kathaNumber}
                      </div>

                      <div className="text-stone-500">Shop Name</div>
                      <div className="text-right font-semibold text-stone-900 truncate">
                        {shopDoc?.name || selectedRecord.shopName || "VillageMart Shop"}
                      </div>

                      <div className="text-stone-500">Current Outstanding Balance</div>
                      <div className="text-right font-semibold text-stone-900 tabular-nums">
                        ₹{cashFormEvaluation.outstanding.toLocaleString("en-IN")}
                      </div>

                      <div className="text-stone-500">Cash Being Received</div>
                      <div className="text-right font-bold text-emerald-700 tabular-nums">
                        ₹{cashFormEvaluation.validEffectiveAmount.toLocaleString("en-IN")}
                      </div>

                      <div className="text-stone-500">Previous Paid Amount</div>
                      <div className="text-right font-semibold text-stone-800 tabular-nums">
                        ₹{cashFormEvaluation.prevPaid.toLocaleString("en-IN")}
                      </div>

                      <div className="text-stone-500">New Total Paid Amount</div>
                      <div className="text-right font-semibold text-stone-900 tabular-nums">
                        ₹{cashFormEvaluation.newTotalPaid.toLocaleString("en-IN")}
                      </div>

                      <div className="text-stone-700 font-semibold pt-1 border-t border-stone-200">
                        Remaining Balance After Collection
                      </div>
                      <div className="text-right font-bold text-stone-950 tabular-nums pt-1 border-t border-stone-200">
                        ₹{cashFormEvaluation.remainingAfter.toLocaleString("en-IN")}
                      </div>
                    </div>
                    <p className="text-[11px] text-stone-500 pt-1">
                      Server timestamp, receipt number, and final balance are verified atomically when saved.
                    </p>
                  </div>

                  {/* Mandatory Physical Cash Confirmation */}
                  <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cashConfirmed}
                      disabled={cashFormEvaluation.outstanding <= 0 || savingCash}
                      onChange={(e) => {
                        setCashConfirmed(e.target.checked);
                        setCashError(null);
                      }}
                      className="w-5 h-5 mt-0.5 accent-emerald-700 shrink-0 cursor-pointer"
                    />
                    <span className="leading-relaxed">
                      I confirm that I have physically received this cash amount from the customer in hand.
                    </span>
                  </label>
                </div>

                {/* Sticky Action Footer (Always above mobile bottom nav) */}
                <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-stone-200 bg-white flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
                  <button
                    type="button"
                    onClick={closeReceiveCashModal}
                    disabled={savingCash}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!cashFormEvaluation.canSubmit}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    {savingCash ? (
                      <>
                        <Loader2 size={15} className="animate-spin shrink-0" />
                        <span>Processing Cash Payment...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={15} className="shrink-0" />
                        <span>Confirm Cash Received &amp; Generate Receipt</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL: LEDGER ADJUSTMENT / RETURN ==================== */}
      {adjustmentModalOpen && selectedRecord && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h3 className="text-xl font-bold text-stone-900" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                  Add Ledger Adjustment
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Append-only adjustment without deleting original bills.
                </p>
              </div>
              <button type="button" onClick={() => setAdjustmentModalOpen(false)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAdjustmentSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Adjustment Type *</label>
                <select
                  value={adjustmentType}
                  onChange={(e) => setAdjustmentType(e.target.value as KathaAdjustmentType)}
                  className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm font-semibold outline-none"
                >
                  <option value="item_return">Item Return (Reduces Remaining Balance)</option>
                  <option value="correction_credit">Credit Correction (Reduces Remaining Balance)</option>
                  <option value="correction_debit">Debit Correction (Adds Missed Charge)</option>
                </select>
              </div>

              {recordPurchases.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Reference Purchase (Optional)</label>
                  <select
                    value={adjustmentPurchaseId}
                    onChange={(e) => setAdjustmentPurchaseId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-xs font-medium outline-none"
                  >
                    <option value="">Not linked to a specific bill</option>
                    {recordPurchases.map((pur) => (
                      <option key={pur.purchaseId} value={pur.purchaseId}>
                        {pur.dateIst} — ₹{pur.subtotalAmount} ({pur.items.length} items)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Adjustment Amount (₹) *</label>
                <input
                  type="number"
                  min="0.01"
                  max={adjustmentType === "correction_debit" ? 100000 : selectedRecord.remainingBalance}
                  step="0.01"
                  value={adjustmentAmount}
                  onChange={(e) => setAdjustmentAmount(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm font-bold outline-none focus:border-stone-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Reason *</label>
                <input
                  type="text"
                  value={adjustmentReason}
                  onChange={(e) => setAdjustmentReason(e.target.value)}
                  placeholder="e.g. Returned 1kg rice bag unopened"
                  required
                  className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none focus:border-stone-900"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdjustmentModalOpen(false)} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdjustment}
                  className="px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingAdjustment ? "Saving..." : "Record Adjustment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: REVIEW WALK-IN CLAIM ==================== */}
      {reviewClaim && (
        <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-xl font-bold text-stone-900" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                Verify Walk-In Katha Link
              </h3>
              <button type="button" onClick={() => setReviewClaim(null)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <div className="p-3.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs space-y-1">
              <p>Katha #: <strong className="font-mono">{reviewClaim.kathaNumber}</strong></p>
              <p>Customer: <strong>{reviewClaim.customerName || "VillageMart Customer"}</strong></p>
              <p>OTP-Verified Phone: <strong className="font-mono">+91 {reviewClaim.verifiedPhone}</strong></p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Decision Note (required only if rejecting)
              </label>
              <input
                type="text"
                value={claimDecisionNote}
                onChange={(e) => setClaimDecisionNote(e.target.value)}
                placeholder="e.g. Approved after verifying shop visit"
                className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-xs outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={claimReviewBusy}
                onClick={() => handleReviewClaim("reject")}
                className="px-4 py-2.5 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={claimReviewBusy}
                onClick={() => handleReviewClaim("approve")}
                className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {claimReviewBusy ? "Saving..." : "Approve & Link"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: MANDATORY WHATSAPP PREVIEW ==================== */}
      {waPreviewRecord && (
        <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h3 className="text-xl font-bold text-stone-900" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                  Preview Official WhatsApp Statement
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Recipient: +91 {waPreviewRecord.normalizedPhone} ({waPreviewRecord.customerName})
                </p>
              </div>
              <button type="button" onClick={() => setWaPreviewRecord(null)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <textarea
              rows={9}
              value={waMessageText}
              onChange={(e) => setWaMessageText(e.target.value)}
              className="w-full p-3.5 rounded-2xl bg-[#faf9f6] border border-stone-200 text-xs font-mono text-stone-800 outline-none focus:border-stone-900"
            />

            <p className="text-[11px] text-stone-500">
              Clicking below opens official WhatsApp (wa.me) in a new tab with this cash-only statement and logs the action in your audit trail.
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWaPreviewRecord(null)}
                className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <a
                href={`https://wa.me/91${waPreviewRecord.normalizedPhone}?text=${encodeURIComponent(waMessageText)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (user?.uid) {
                    logKathaWhatsappAction({
                      shopId: user.uid,
                      actorUid: user.uid,
                      record: waPreviewRecord,
                      statementType: waStatementType,
                      action: "opened_whatsapp",
                    }).catch(() => {});
                  }
                  setWaPreviewRecord(null);
                  showToast("Opened WhatsApp statement composer");
                }}
                className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ExternalLink size={14} />
                <span>Open Official WhatsApp</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CLOSE KATHA ==================== */}
      {closeModalOpen && selectedRecord && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-xl font-bold text-stone-900" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                Close &amp; Archive Katha
              </h3>
              <button type="button" onClick={() => setCloseModalOpen(false)} className="p-2 rounded-xl hover:bg-stone-100 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCloseKathaSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                <p className="font-bold">Balance Settled: ₹0 remaining</p>
                <p>
                  Closing makes <strong>{selectedRecord.kathaNumber}</strong> permanently read-only and unlocks this customer to open a new Katha in future.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Closure Note</label>
                <input
                  type="text"
                  value={closureNote}
                  onChange={(e) => setClosureNote(e.target.value)}
                  placeholder="Settled in full"
                  className="w-full px-3.5 py-2.5 bg-[#faf9f6] rounded-xl border border-stone-200 text-sm outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCloseModalOpen(false)} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={closingRecord}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {closingRecord ? "Closing..." : "Confirm Close & Archive"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function KathaKpiCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ size?: number }>;
  tone: "emerald" | "orange" | "dark" | "danger" | "neutral";
}) {
  const iconCls =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "orange"
      ? "bg-orange-50 text-orange-600"
      : tone === "danger"
      ? "bg-red-50 text-red-600"
      : tone === "dark"
      ? "bg-[#151412] text-amber-300"
      : "bg-stone-100 text-stone-600";
  const valCls =
    tone === "danger"
      ? "text-red-600"
      : tone === "orange"
      ? "text-orange-600"
      : tone === "emerald"
      ? "text-emerald-700"
      : "text-stone-950";
  return (
    <div className="bg-white p-4 rounded-[22px] border border-stone-200/90 flex flex-col justify-between gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-stone-500 leading-tight">{label}</span>
        <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center shrink-0", iconCls)}>
          <Icon size={14} />
        </div>
      </div>
      <p
        className={cn("text-xl sm:text-2xl font-bold tabular-nums leading-none truncate", valCls)}
        style={{ fontFamily: "'Fraunces', Georgia, serif" }}
      >
        {value}
      </p>
    </div>
  );
}

function KathaStatusLabel({
  status,
  overdue,
  onDark = false,
}: {
  status: string;
  overdue: boolean;
  onDark?: boolean;
}) {
  if (status === "closed") {
    return (
      <span className={cn("text-[11px] font-bold uppercase tracking-wider", onDark ? "text-stone-300" : "text-stone-600")}>
        Closed
      </span>
    );
  }
  if (overdue) {
    return (
      <span className={cn("text-[11px] font-bold uppercase tracking-wider", onDark ? "text-red-300" : "text-red-600")}>
        Overdue
      </span>
    );
  }
  if (status === "settled") {
    return (
      <span className={cn("text-[11px] font-bold uppercase tracking-wider", onDark ? "text-emerald-300" : "text-emerald-700")}>
        Settled
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span className={cn("text-[11px] font-bold uppercase tracking-wider", onDark ? "text-amber-300" : "text-amber-700")}>
        Partial
      </span>
    );
  }
  return (
    <span className={cn("text-[11px] font-bold uppercase tracking-wider", onDark ? "text-amber-300" : "text-orange-600")}>
      Open
    </span>
  );
}

function MultiItemPurchaseBuilder({
  rows,
  setRows,
  shopProducts,
  onSelectCatalog,
  billReference,
  setBillReference,
  billNote,
  setBillNote,
  subtotal,
}: {
  rows: ItemDraftRow[];
  setRows: React.Dispatch<React.SetStateAction<ItemDraftRow[]>>;
  shopProducts: any[];
  onSelectCatalog: (idx: number, productId: string) => void;
  billReference: string;
  setBillReference: (v: string) => void;
  billNote: string;
  setBillNote: (v: string) => void;
  subtotal: number;
}) {
  return (
    <div className="space-y-3">
      {rows.map((row, idx) => (
        <div key={idx} className="p-3 rounded-xl bg-[#faf9f6] border border-stone-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <select
              value={row.productId || ""}
              onChange={(e) => onSelectCatalog(idx, e.target.value)}
              className="flex-1 w-full min-w-0 px-3 py-2 bg-white rounded-lg border border-stone-200 text-xs font-medium outline-none"
            >
              <option value="">Custom Item (Manual Entry)</option>
              {shopProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — ₹{p.price} / {p.unit}
                </option>
              ))}
            </select>
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                className="p-1.5 text-stone-400 hover:text-red-600 cursor-pointer shrink-0"
                aria-label="Remove item row"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
          <div className="grid grid-cols-12 gap-2">
            <input
              type="text"
              placeholder="Item name"
              value={row.productName}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) => (i === idx ? { ...r, productName: e.target.value } : r))
                )
              }
              className="col-span-12 sm:col-span-5 min-w-0 px-2.5 py-2 bg-white rounded-lg border border-stone-200 text-xs outline-none"
            />
            <input
              type="number"
              min="0.01"
              step="0.01"
              placeholder="Qty"
              value={row.quantity}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                )
              }
              className="col-span-4 sm:col-span-2 min-w-0 px-2.5 py-2 bg-white rounded-lg border border-stone-200 text-xs outline-none"
            />
            <input
              type="text"
              placeholder="Unit"
              value={row.unit}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r))
                )
              }
              className="col-span-4 sm:col-span-2 min-w-0 px-2.5 py-2 bg-white rounded-lg border border-stone-200 text-xs outline-none"
            />
            <input
              type="number"
              min="0.01"
              step="0.01"
              placeholder="₹ Price"
              value={row.unitPrice}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r))
                )
              }
              className="col-span-4 sm:col-span-3 min-w-0 px-2.5 py-2 bg-white rounded-lg border border-stone-200 text-xs outline-none"
            />
          </div>
        </div>
      ))}

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setRows((prev) => [...prev, emptyItemRow()])}
          className="px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-semibold text-stone-700 hover:border-stone-900 cursor-pointer inline-flex items-center gap-1"
        >
          <Plus size={13} /> Add Item Row
        </button>
        <p className="text-sm font-bold text-stone-950 tabular-nums">
          Subtotal: ₹{roundRupees(subtotal).toLocaleString("en-IN")}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <input
          type="text"
          value={billReference}
          onChange={(e) => setBillReference(e.target.value)}
          placeholder="Bill Ref # (optional)"
          className="px-3 py-2 bg-[#faf9f6] rounded-xl border border-stone-200 text-xs outline-none"
        />
        <input
          type="text"
          value={billNote}
          onChange={(e) => setBillNote(e.target.value)}
          placeholder="Bill note (optional)"
          className="px-3 py-2 bg-[#faf9f6] rounded-xl border border-stone-200 text-xs outline-none"
        />
      </div>
    </div>
  );
}
