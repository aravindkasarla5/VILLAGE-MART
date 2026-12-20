import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  collection,
  query,
  where,
  onSnapshot,
  limit,
  doc,
  updateDoc,
  addDoc,
  serverTimestamp,
} from "firebase/firestore";
import {
  CreditCard,
  Smartphone,
  Landmark,
  QrCode,
  Banknote,
  Clock,
  CheckCircle2,
  XCircle,
  Search,
  Download,
  FileText,
  ArrowUpRight,
  Copy,
  Check,
  X,
  ShieldCheck,
  Wallet,
  AlertTriangle,
  Eye,
  Headphones,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { db, sendNotification } from "../lib/firebase";
import { triggerOrderPushEvent } from "../lib/pushNotificationService";
import { useAuth } from "../lib/AuthContext";
import { useToast } from "../lib/ToastContext";
import { cn } from "../lib/utils";
import OnlinePaymentModal from "./OnlinePaymentModal";
import {
  CompletedPaymentDetails,
  PaymentChannelType,
  PaymentMethodType,
  PaymentRecord,
  PaymentStatusType,
  downloadPaymentReceiptHtml,
  exportPaymentsCsv,
  formatPaymentMethodLabel,
  formatTimestamp,
} from "../lib/paymentUtils";
import { isPaymentEligibleForSupport } from "../lib/supportService";

interface PaymentHistoryProps {
  scope?: "customer" | "shopkeeper" | "admin";
}

function getChannelIcon(channel?: string, method?: string) {
  if (method === "wallet") return Wallet;
  if (method === "online") {
    if (channel === "card") return CreditCard;
    if (channel === "netbanking") return Landmark;
    return Smartphone;
  }
  if (method === "qr") return QrCode;
  if (method === "later") return Clock;
  return Banknote;
}

function getStatusDisplay(status: string) {
  switch (status) {
    case "verified":
      return {
        label: "Verified",
        icon: ShieldCheck,
        color: "text-emerald-700",
      };
    case "paid":
      return {
        label: "Paid",
        icon: CheckCircle2,
        color: "text-emerald-700",
      };
    case "failed":
      return {
        label: "Failed",
        icon: XCircle,
        color: "text-red-600",
      };
    case "refunded":
      return {
        label: "Refunded",
        icon: ArrowUpRight,
        color: "text-zinc-600",
      };
    default:
      return {
        label: "Pending",
        icon: Clock,
        color: "text-amber-700",
      };
  }
}

export default function PaymentHistory({ scope }: PaymentHistoryProps) {
  const { user, profile, role } = useAuth();
  const { showToast } = useToast();
  const effectiveScope = scope || (role === "admin" ? "admin" : role === "shopkeeper" ? "shopkeeper" : "customer");

  const [paymentDocs, setPaymentDocs] = useState<PaymentRecord[]>([]);
  const [orderDocs, setOrderDocs] = useState<any[]>([]);
  const [paymentAlerts, setPaymentAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "verified" | "pending" | "failed">("all");
  const [methodFilter, setMethodFilter] = useState<"all" | PaymentMethodType>("all");
  const [search, setSearch] = useState("");
  const [selectedReceipt, setSelectedReceipt] = useState<PaymentRecord | null>(null);
  const [payNowTarget, setPayNowTarget] = useState<PaymentRecord | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PaymentRecord | null>(null);
  const [rejectAlertId, setRejectAlertId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string; utr?: string } | null>(null);
  const [resolvingAlertId, setResolvingAlertId] = useState<string | null>(null);
  const [reviewAlert, setReviewAlert] = useState<any | null>(null);
  const [confirmMoneyReceived, setConfirmMoneyReceived] = useState(false);
  const [confirmSingleOrderMatch, setConfirmSingleOrderMatch] = useState(false);
  const [acceptingAlertId, setAcceptingAlertId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    const paymentsQuery =
      effectiveScope === "admin"
        ? query(collection(db, "payments"), limit(150))
        : effectiveScope === "shopkeeper"
        ? query(collection(db, "payments"), where("shopId", "==", user.uid), limit(150))
        : query(collection(db, "payments"), where("customerId", "==", user.uid), limit(150));

    const ordersQuery =
      effectiveScope === "admin"
        ? query(collection(db, "orders"), limit(150))
        : effectiveScope === "shopkeeper"
        ? query(collection(db, "orders"), where("shopId", "==", user.uid), limit(150))
        : query(collection(db, "orders"), where("customerId", "==", user.uid), limit(150));

    let paymentsReady = false;
    let ordersReady = false;
    const checkDone = () => {
      if (paymentsReady || ordersReady) setLoading(false);
    };

    const unsubPayments = onSnapshot(
      paymentsQuery,
      (snap) => {
        setPaymentDocs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
        paymentsReady = true;
        checkDone();
      },
      () => {
        paymentsReady = true;
        checkDone();
      }
    );

    const unsubOrders = onSnapshot(
      ordersQuery,
      (snap) => {
        setOrderDocs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
        ordersReady = true;
        checkDone();
      },
      () => {
        ordersReady = true;
        checkDone();
      }
    );

    let unsubAlerts: (() => void) | undefined;
    if (effectiveScope === "admin" || effectiveScope === "shopkeeper") {
      const alertsQuery =
        effectiveScope === "admin"
          ? query(collection(db, "paymentAlerts"), limit(100))
          : query(collection(db, "paymentAlerts"), where("shopId", "==", user.uid), limit(100));
      unsubAlerts = onSnapshot(
        alertsQuery,
        (snap) => {
          setPaymentAlerts(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as any) }))
              .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
          );
        },
        () => {
          setPaymentAlerts([]);
        }
      );
    }

    return () => {
      unsubPayments();
      unsubOrders();
      if (unsubAlerts) unsubAlerts();
    };
  }, [user, effectiveScope]);

  // Merge dedicated `payments` documents with any legacy `orders` that don't yet have a payment doc
  const allRecords = useMemo<PaymentRecord[]>(() => {
    const ordersById = new Map<string, any>();
    orderDocs.forEach((o) => ordersById.set(o.id, o));

    const seenOrderIds = new Set<string>();
    const merged: PaymentRecord[] = paymentDocs.map((p) => {
      seenOrderIds.add(p.orderId);
      const linkedOrder = ordersById.get(p.orderId);
      const liveStatus =
        linkedOrder?.paymentStatus === "verified" ||
        linkedOrder?.paymentStatus === "failed" ||
        linkedOrder?.paymentStatus === "paid" ||
        linkedOrder?.paymentStatus === "refunded"
          ? (linkedOrder.paymentStatus as PaymentStatusType)
          : p.status;
      return {
        ...p,
        status: liveStatus,
        items: linkedOrder?.items || p.items,
        address: linkedOrder?.address || p.address,
        paymentScreenshotUrl: linkedOrder?.paymentScreenshotUrl || p.paymentScreenshotUrl,
        screenshotHash: linkedOrder?.screenshotHash || p.screenshotHash,
        extractedUtr: linkedOrder?.extractedUtr || p.extractedUtr,
        extractedAmount:
          typeof linkedOrder?.extractedAmount === "number"
            ? linkedOrder.extractedAmount
            : p.extractedAmount,
        amountMatchStatus: linkedOrder?.amountMatchStatus || p.amountMatchStatus,
        ocrPaymentApp: linkedOrder?.ocrPaymentApp || p.ocrPaymentApp,
        ocrTransactionDate: linkedOrder?.ocrTransactionDate || p.ocrTransactionDate,
        ocrStatus: linkedOrder?.ocrStatus || p.ocrStatus,
        paymentVerificationStage:
          linkedOrder?.paymentVerificationStage || p.paymentVerificationStage,
        paymentRejectionReason:
          linkedOrder?.paymentRejectionReason || p.paymentRejectionReason,
        isSuspicious: Boolean(linkedOrder?.isSuspicious || p.isSuspicious),
        suspiciousReason: linkedOrder?.suspiciousReason || p.suspiciousReason,
      };
    });

    orderDocs.forEach((o) => {
      if (seenOrderIds.has(o.id)) return;
      const method: PaymentMethodType =
        o.paymentMethod === "online" || o.paymentMethod === "qr" || o.paymentMethod === "later"
          ? o.paymentMethod
          : "cod";
      const channel: PaymentChannelType =
        (o.paymentChannel as PaymentChannelType) ||
        (method === "online"
          ? "upi"
          : method === "qr"
          ? "qr"
          : method === "later"
          ? "khata"
          : "cash");
      const status: PaymentStatusType =
        o.paymentStatus === "paid" ||
        o.paymentStatus === "verified" ||
        o.paymentStatus === "failed" ||
        o.paymentStatus === "refunded"
          ? o.paymentStatus
          : o.status === "delivered" && method === "cod"
          ? "paid"
          : "pending";

      merged.push({
        id: `ord-${o.id}`,
        orderId: o.id,
        customerId: o.customerId,
        customerName: o.customerName || "Customer",
        shopId: o.shopId,
        shopName: o.shopName || "Village Shop",
        amount: Number(o.totalAmount || 0),
        currency: "INR",
        method,
        channel,
        instrumentLabel: o.paymentLabel || (o.transactionId ? `UTR · ${o.transactionId}` : undefined),
        transactionId: o.transactionId || "",
        status,
        itemsSummary: Array.isArray(o.items)
          ? o.items.map((i: any) => `${i.quantity}× ${i.name}`).join(", ").slice(0, 260)
          : "VillageMart Order",
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        isFromOrderFallback: true,
        items: o.items,
        address: o.address,
        paymentScreenshotUrl: o.paymentScreenshotUrl,
        screenshotHash: o.screenshotHash,
        extractedUtr: o.extractedUtr,
        extractedAmount: o.extractedAmount,
        amountMatchStatus: o.amountMatchStatus,
        ocrPaymentApp: o.ocrPaymentApp,
        ocrTransactionDate: o.ocrTransactionDate,
        ocrStatus: o.ocrStatus,
        paymentVerificationStage: o.paymentVerificationStage,
        paymentRejectionReason: o.paymentRejectionReason,
        isSuspicious: Boolean(o.isSuspicious),
        suspiciousReason: o.suspiciousReason,
      });
    });

    return merged.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  }, [paymentDocs, orderDocs]);

  // Financial KPIs
  const metrics = useMemo(() => {
    let settledAmount = 0;
    let pendingAmount = 0;
    let onlineCount = 0;
    let qrCount = 0;
    let pendingCount = 0;

    allRecords.forEach((r) => {
      if (r.status === "paid" || r.status === "verified") {
        settledAmount += Number(r.amount || 0);
      } else if (r.status === "pending") {
        pendingAmount += Number(r.amount || 0);
        pendingCount += 1;
      }
      if (r.method === "online") onlineCount += 1;
      if (r.method === "qr") qrCount += 1;
    });

    const totalCount = allRecords.length;
    const avgValue = totalCount > 0 ? Math.round((settledAmount + pendingAmount) / totalCount) : 0;
    const digitalShare =
      totalCount > 0 ? Math.round(((onlineCount + qrCount) / totalCount) * 100) : 0;

    return {
      settledAmount,
      pendingAmount,
      onlineCount,
      qrCount,
      pendingCount,
      totalCount,
      avgValue,
      digitalShare,
    };
  }, [allRecords]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRecords.filter((r) => {
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "paid" && (r.status === "paid" || r.status === "verified")) ||
        r.status === statusFilter;
      const matchesMethod = methodFilter === "all" || r.method === methodFilter;
      const matchesSearch =
        !q ||
        (r.transactionId || "").toLowerCase().includes(q) ||
        (r.orderId || "").toLowerCase().includes(q) ||
        (r.shopName || "").toLowerCase().includes(q) ||
        (r.customerName || "").toLowerCase().includes(q) ||
        (r.instrumentLabel || "").toLowerCase().includes(q) ||
        (r.itemsSummary || "").toLowerCase().includes(q);
      return matchesStatus && matchesMethod && matchesSearch;
    });
  }, [allRecords, statusFilter, methodFilter, search]);

  const handleCopyRef = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(text);
    showToast("Transaction ID copied");
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleSettleOnline = async (payment: CompletedPaymentDetails) => {
    if (!payNowTarget || !user) return;
    try {
      // Update linked order
      await updateDoc(doc(db, "orders", payNowTarget.orderId), {
        paymentMethod: "online",
        paymentChannel: payment.channel,
        paymentLabel: payment.instrumentLabel,
        transactionId: payment.transactionId,
        paymentStatus: "paid",
        updatedAt: serverTimestamp(),
      });

      // Update existing payment doc or create one if this came from a legacy order
      if (payNowTarget.isFromOrderFallback) {
        await addDoc(collection(db, "payments"), {
          orderId: payNowTarget.orderId,
          customerId: user.uid,
          customerName: profile?.name || user.email?.split("@")[0] || "Customer",
          shopId: payNowTarget.shopId,
          shopName: payNowTarget.shopName || "Village Shop",
          amount: Number(payNowTarget.amount),
          currency: "INR",
          method: "online",
          channel: payment.channel,
          instrumentLabel: payment.instrumentLabel,
          transactionId: payment.transactionId,
          status: "paid",
          itemsSummary: (payNowTarget.itemsSummary || "VillageMart Order").slice(0, 280),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, "payments", payNowTarget.id), {
          method: "online",
          channel: payment.channel,
          instrumentLabel: payment.instrumentLabel,
          transactionId: payment.transactionId,
          status: "paid",
          updatedAt: serverTimestamp(),
        });
      }

      await sendNotification({
        userId: payNowTarget.shopId,
        title: "Online Payment Received",
        message: `${profile?.name || "Customer"} settled ₹${payNowTarget.amount} online (${payment.instrumentLabel} · Ref ${payment.transactionId}).`,
        type: "payment",
        orderId: payNowTarget.orderId,
      });

      await sendNotification({
        userId: user.uid,
        title: "Online Payment Confirmed",
        message: `Paid ₹${payNowTarget.amount} to ${payNowTarget.shopName || "Village Shop"} for Order #${payNowTarget.orderId.slice(-6).toUpperCase()} (${payment.instrumentLabel} · Ref ${payment.transactionId}).`,
        type: "payment",
        orderId: payNowTarget.orderId,
      });

      setPayNowTarget(null);
      showToast("Payment completed and receipt recorded!");
    } catch {
      showToast("Payment went through, but updating the record failed.", "error");
      throw new Error("Could not save payment status.");
    }
  };

  const handleVerifyPayment = async (record: PaymentRecord) => {
    if (!user) return;
    setVerifyingId(record.id);
    try {
      await updateDoc(doc(db, "orders", record.orderId), {
        paymentStatus: "verified",
        paymentVerificationStage: "verified",
        paymentRejectionReason: "",
        updatedAt: serverTimestamp(),
      });
      if (!record.isFromOrderFallback) {
        await updateDoc(doc(db, "payments", record.id), {
          status: "verified",
          paymentVerificationStage: "verified",
          paymentRejectionReason: "",
          updatedAt: serverTimestamp(),
        });
      }
      triggerOrderPushEvent(user, "payment_verified", record.orderId);
      await sendNotification({
        userId: record.customerId,
        title: "Payment Verified",
        message: `Your payment of ₹${record.amount} for order #${record.orderId.slice(-6).toUpperCase()} has been verified by ${record.shopName || "the shop"}.`,
        type: "payment",
        orderId: record.orderId,
      });
      showToast("Payment marked as verified");
    } catch {
      showToast("Could not verify payment", "error");
    } finally {
      setVerifyingId(null);
    }
  };

  const handleRejectPayment = async () => {
    if (!user || !rejectTarget) return;
    const cleanReason =
      rejectReason.trim() ||
      "Payment proof could not be verified. Please re-upload a valid screenshot or choose another payment method.";
    setVerifyingId(rejectTarget.id);
    try {
      await updateDoc(doc(db, "orders", rejectTarget.orderId), {
        paymentStatus: "failed",
        paymentVerificationStage: "rejected",
        paymentRejectionReason: cleanReason.slice(0, 295),
        updatedAt: serverTimestamp(),
      });
      if (!rejectTarget.isFromOrderFallback) {
        await updateDoc(doc(db, "payments", rejectTarget.id), {
          status: "failed",
          paymentVerificationStage: "rejected",
          paymentRejectionReason: cleanReason.slice(0, 295),
          updatedAt: serverTimestamp(),
        });
      }
      triggerOrderPushEvent(user, "payment_rejected", rejectTarget.orderId);
      await sendNotification({
        userId: rejectTarget.customerId,
        title: "Payment Rejected — Action Needed",
        message: `Your payment for order #${rejectTarget.orderId.slice(-6).toUpperCase()} was rejected. Reason: ${cleanReason.slice(0, 220)}. Please retry payment or switch payment method from My Orders.`,
        type: "payment",
        orderId: rejectTarget.orderId,
      });
      if (rejectAlertId) {
        await updateDoc(doc(db, "paymentAlerts", rejectAlertId), {
          resolved: true,
          paymentStatus: "failed",
          updatedAt: serverTimestamp(),
        });
      }
      setRejectTarget(null);
      setRejectAlertId(null);
      setRejectReason("");
      showToast("Payment rejected and customer notified");
    } catch {
      showToast("Could not reject payment", "error");
    } finally {
      setVerifyingId(null);
    }
  };

  const findLinkedRecordForAlert = (alertDoc: any): PaymentRecord | null => {
    if (!alertDoc || !alertDoc.shopId) return null;
    const alertOrderId = String(alertDoc.orderId || "").trim();
    const alertShopId = String(alertDoc.shopId || "").trim();
    const alertCustomerId = String(alertDoc.customerId || "").trim();
    const alertPaymentId = String(alertDoc.paymentId || "").trim();

    if (alertOrderId) {
      const exactOrderMatch = allRecords.find(
        (r) =>
          String(r.orderId || "") === alertOrderId &&
          String(r.shopId || "") === alertShopId &&
          (!alertCustomerId || String(r.customerId || "") === alertCustomerId)
      );
      if (exactOrderMatch) return exactOrderMatch;
    }

    if (alertPaymentId) {
      const exactPaymentMatch = allRecords.find(
        (r) =>
          !r.isFromOrderFallback &&
          String(r.id || "") === alertPaymentId &&
          String(r.shopId || "") === alertShopId &&
          (!alertCustomerId || String(r.customerId || "") === alertCustomerId)
      );
      if (exactPaymentMatch) return exactPaymentMatch;
    }

    return null;
  };

  const getAlertDuplicateSignals = (alertDoc: any, linkedRecord: PaymentRecord | null) => {
    const cleanUtr = String(alertDoc?.extractedUtr || "").trim().toUpperCase();
    const cleanHash = String(alertDoc?.screenshotHash || "").trim();
    const targetOrderId = String(linkedRecord?.orderId || alertDoc?.orderId || "").trim();

    const duplicateUtrOrders = cleanUtr
      ? allRecords
          .filter((r) => {
            if (targetOrderId && String(r.orderId || "") === targetOrderId) return false;
            const recUtrs = [r.extractedUtr, r.transactionId]
              .map((v) => String(v || "").trim().toUpperCase())
              .filter(Boolean);
            return recUtrs.includes(cleanUtr);
          })
          .map((r) => `#${String(r.orderId || "").slice(-6).toUpperCase()}`)
      : [];

    const duplicateHashOrders = cleanHash
      ? allRecords
          .filter((r) => {
            if (targetOrderId && String(r.orderId || "") === targetOrderId) return false;
            return String(r.screenshotHash || "").trim() === cleanHash;
          })
          .map((r) => `#${String(r.orderId || "").slice(-6).toUpperCase()}`)
      : [];

    return {
      duplicateUtrOrders: [...new Set(duplicateUtrOrders)],
      duplicateHashOrders: [...new Set(duplicateHashOrders)],
    };
  };

  const openAlertManualCheck = (alertDoc: any) => {
    setReviewAlert(alertDoc);
    setConfirmMoneyReceived(false);
    setConfirmSingleOrderMatch(false);
  };

  const closeAlertManualCheck = () => {
    if (acceptingAlertId) return;
    setReviewAlert(null);
    setConfirmMoneyReceived(false);
    setConfirmSingleOrderMatch(false);
  };

  const handleAcceptAlertPayment = async (alertDoc: any) => {
    if (!user || !alertDoc) return;
    const linkedRecord = findLinkedRecordForAlert(alertDoc);
    if (!linkedRecord) {
      showToast("No exact linked payment found for this alert.", "error");
      return;
    }
    if (linkedRecord.status === "verified") {
      showToast("This linked payment is already verified.", "info");
      return;
    }
    if (effectiveScope !== "admin" && linkedRecord.shopId !== user.uid) {
      showToast("Only the owning shopkeeper or admin can accept this payment.", "error");
      return;
    }
    if (String(linkedRecord.shopId || "") !== String(alertDoc.shopId || "")) {
      showToast("Safety check failed: alert shop does not match payment shop.", "error");
      return;
    }
    if (!confirmMoneyReceived || !confirmSingleOrderMatch) {
      showToast("Please complete both manual verification checks first.", "error");
      return;
    }

    const exactOrderId = String(linkedRecord.orderId || "").trim();
    if (!exactOrderId) {
      showToast("Safety check failed: missing exact order ID.", "error");
      return;
    }

    setAcceptingAlertId(alertDoc.id);
    try {
      await updateDoc(doc(db, "orders", exactOrderId), {
        paymentStatus: "verified",
        paymentVerificationStage: "verified",
        paymentRejectionReason: "",
        updatedAt: serverTimestamp(),
      });

      if (!linkedRecord.isFromOrderFallback && linkedRecord.id) {
        await updateDoc(doc(db, "payments", linkedRecord.id), {
          status: "verified",
          paymentVerificationStage: "verified",
          paymentRejectionReason: "",
          updatedAt: serverTimestamp(),
        });
      }

      await updateDoc(doc(db, "paymentAlerts", alertDoc.id), {
        resolved: true,
        paymentStatus: "verified",
        updatedAt: serverTimestamp(),
      });

      triggerOrderPushEvent(user, "payment_verified", exactOrderId);
      if (linkedRecord.customerId) {
        await sendNotification({
          userId: linkedRecord.customerId,
          title: "Payment Verified",
          message: `Your payment of ₹${linkedRecord.amount} for order #${exactOrderId.slice(-6).toUpperCase()} was manually checked and verified by ${linkedRecord.shopName || "the shop"}.`,
          type: "payment",
          orderId: exactOrderId,
        });
      }

      setReviewAlert(null);
      setConfirmMoneyReceived(false);
      setConfirmSingleOrderMatch(false);
      showToast(
        `Verified payment for Order #${exactOrderId.slice(-6).toUpperCase()} only.`
      );
    } catch {
      showToast("Could not verify this linked payment.", "error");
    } finally {
      setAcceptingAlertId(null);
    }
  };

  const handleToggleAlertResolved = async (alertDoc: any) => {
    setResolvingAlertId(alertDoc.id);
    try {
      await updateDoc(doc(db, "paymentAlerts", alertDoc.id), {
        resolved: !alertDoc.resolved,
        updatedAt: serverTimestamp(),
      });
      showToast(alertDoc.resolved ? "Alert re-opened" : "Alert marked as reviewed");
    } catch {
      showToast("Could not update alert status", "error");
    } finally {
      setResolvingAlertId(null);
    }
  };

  const headingTitle =
    effectiveScope === "admin"
      ? "Platform Payment Ledger"
      : effectiveScope === "shopkeeper"
      ? "Shop Payments & Settlements"
      : "Payment History";

  const headingSubtitle =
    effectiveScope === "admin"
      ? "Audit online transactions, UPI settlements, and pending cash orders across VillageMart."
      : effectiveScope === "shopkeeper"
      ? "Track incoming customer payments, verify UPI transfers, and export settlement statements."
      : "View all online payments, download official receipts, and settle any pending village dues.";

  return (
    <div className="space-y-8">
      {/* Editorial Financial Hero Banner */}
      <section className="rounded-3xl bg-zinc-900 text-white p-6 sm:p-8 lg:p-10 border border-zinc-800 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-orange-500/15 blur-3xl pointer-events-none"
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-amber-300/90">
              <span>VillageMart Ledger</span>
              <span aria-hidden="true">·</span>
              <span>{metrics.totalCount} Total Transactions</span>
              <span aria-hidden="true">·</span>
              <span>{metrics.digitalShare}% Digital</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              {headingTitle}
            </h1>
            <p className="text-sm text-zinc-300 leading-relaxed max-w-xl">
              {headingSubtitle}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col sm:items-end justify-between gap-4 shrink-0 border-t lg:border-t-0 border-zinc-800 pt-5 lg:pt-0">
            <div className="lg:text-right">
              <p className="text-xs text-zinc-400">
                {effectiveScope === "customer" ? "Total Paid Volume" : "Settled Revenue"}
              </p>
              <p
                className="text-3xl sm:text-4xl font-bold text-white tabular-nums mt-0.5"
                style={{ fontFamily: "var(--font-display)" }}
              >
                ₹{metrics.settledAmount.toLocaleString("en-IN")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (filteredRecords.length === 0) {
                  showToast("No transactions to export", "info");
                  return;
                }
                exportPaymentsCsv(filteredRecords);
                showToast("Payment statement exported as CSV");
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-zinc-900 hover:bg-orange-500 hover:text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Download size={15} />
              Export CSV Statement
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column Financial KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">Settled Payments</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              ₹{metrics.settledAmount.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-emerald-700 font-medium mt-1">Paid & verified</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 size={19} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">Pending Dues</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              ₹{metrics.pendingAmount.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-zinc-500 mt-1 tabular-nums">
              {metrics.pendingCount} {metrics.pendingCount === 1 ? "open balance" : "open balances"}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Clock size={19} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">Online Payments</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              {metrics.onlineCount}
            </p>
            <p className="text-xs text-zinc-500 mt-1 tabular-nums">
              {metrics.qrCount} via Shop UPI QR
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
            <CreditCard size={19} />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500">Average Transaction</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1 tabular-nums">
              ₹{metrics.avgValue.toLocaleString("en-IN")}
            </p>
            <p className="text-xs text-zinc-500 mt-1 tabular-nums">
              Across {metrics.totalCount} orders
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0">
            <Wallet size={19} />
          </div>
        </div>
      </section>

      {/* Suspicious Payment Alerts Panel (Admin & Shop Owner Scoped) */}
      {(effectiveScope === "admin" || effectiveScope === "shopkeeper") &&
        paymentAlerts.length > 0 && (
          <section className="bg-white rounded-[26px] border border-red-200/90 shadow-[0_6px_28px_-14px_rgba(220,38,38,0.16)] overflow-hidden">
            <div className="px-5 py-4 sm:px-6 bg-red-950 text-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-red-500/20 text-red-300 flex items-center justify-center shrink-0">
                  <AlertTriangle size={18} />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-white">
                    Suspicious Payment Alerts
                  </h2>
                  <p className="text-[11px] text-red-200/85">
                    Automatic fraud detection logs for mismatched amounts, reused UTRs, and failed screenshot attempts.
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-500/25 text-red-100 tabular-nums">
                {paymentAlerts.filter((a) => !a.resolved).length} Open · {paymentAlerts.length} Total
              </span>
            </div>

            <div className="divide-y divide-stone-100 max-h-[420px] overflow-y-auto">
              {paymentAlerts.map((alert) => {
                const linkedRecord = findLinkedRecordForAlert(alert);
                const linkedStatus = linkedRecord?.status || alert.paymentStatus || "";
                return (
                <div
                  key={alert.id}
                  className={cn(
                    "p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs",
                    alert.resolved ? "bg-stone-50/70 opacity-85" : "bg-white"
                  )}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    {alert.paymentScreenshotUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            src: alert.paymentScreenshotUrl,
                            title: `Suspicious Proof · ${alert.shopName || "Shop"}`,
                            utr: alert.extractedUtr,
                          })
                        }
                        className="w-14 h-14 rounded-xl overflow-hidden border border-red-200 shrink-0 bg-stone-100 cursor-pointer"
                        title="Inspect flagged screenshot"
                      >
                        <img
                          src={alert.paymentScreenshotUrl}
                          alt="Flagged payment screenshot"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                        <AlertTriangle size={18} />
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-zinc-950">
                          {alert.customerName || "Customer"}
                        </span>
                        <span className="text-stone-400">·</span>
                        <span className="font-semibold text-stone-700">
                          {alert.shopName || "Village Shop"}
                        </span>
                        {alert.orderId && (
                          <span className="font-mono text-[11px] text-stone-500">
                            Order #{String(alert.orderId).slice(-6).toUpperCase()}
                          </span>
                        )}
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-bold uppercase",
                            alert.severity === "critical" || alert.severity === "high"
                              ? "bg-red-100 text-red-800"
                              : "bg-amber-100 text-amber-800"
                          )}
                        >
                          {String(alert.alertType || "flagged").replace(/_/g, " ")}
                        </span>
                      </div>

                      <p className="text-red-700 font-medium leading-snug">{alert.reason}</p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500">
                        <span>
                          Order:{" "}
                          <strong className="text-stone-800 tabular-nums">
                            ₹{Number(linkedRecord?.amount ?? alert.orderAmount ?? 0).toLocaleString("en-IN")}
                          </strong>
                        </span>
                        {typeof alert.extractedAmount === "number" && (
                          <span>
                            Extracted:{" "}
                            <strong className="text-red-700 tabular-nums">
                              ₹{Number(alert.extractedAmount).toLocaleString("en-IN")}
                            </strong>
                          </span>
                        )}
                        {alert.extractedUtr && (
                          <span className="font-mono">UTR: {alert.extractedUtr}</span>
                        )}
                        <span>{formatTimestamp(alert.createdAt)}</span>
                        <span
                          className={cn(
                            "font-semibold",
                            linkedStatus === "verified"
                              ? "text-emerald-700"
                              : linkedStatus === "failed"
                              ? "text-red-700"
                              : "text-amber-700"
                          )}
                        >
                          {linkedRecord
                            ? `Payment: ${linkedStatus.charAt(0).toUpperCase() + linkedStatus.slice(1)}`
                            : "No linked payment"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-semibold",
                        alert.resolved
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-800"
                      )}
                    >
                      {alert.resolved ? "Reviewed" : "Open"}
                    </span>
                    <button
                      type="button"
                      onClick={() => openAlertManualCheck(alert)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151412] text-white hover:bg-orange-600 font-semibold text-[11px] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Eye size={13} />
                      Manual Check
                    </button>
                    <button
                      type="button"
                      disabled={resolvingAlertId === alert.id}
                      onClick={() => handleToggleAlertResolved(alert)}
                      className="px-3 py-1.5 rounded-xl border border-stone-200 text-stone-700 hover:border-zinc-900 hover:text-zinc-950 font-semibold text-[11px] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {alert.resolved ? "Re-open" : "Mark Reviewed"}
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          </section>
        )}

      {/* Filter & Search Toolbar */}
      <section className="bg-white p-3.5 sm:p-4 rounded-[22px] border border-stone-200/90 shadow-[0_2px_12px_-6px_rgba(24,20,16,0.07)] flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        {/* Status Segmented Control — fits cleanly on all mobile widths */}
        <div className="grid grid-cols-5 sm:flex sm:items-center gap-1 p-1 bg-stone-100 rounded-xl">
          {([
            { id: "all", label: "All" },
            { id: "paid", label: "Paid" },
            { id: "verified", label: "Verified" },
            { id: "pending", label: "Pending" },
            { id: "failed", label: "Failed" },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={cn(
                "px-1.5 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap text-center",
                statusFilter === tab.id
                  ? "bg-[#151412] text-white shadow-xs"
                  : "text-stone-600 hover:text-zinc-950"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search & Method Filter */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400"
            />
            <input
              type="text"
              placeholder="Search transaction ID, order, shop..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2.5 bg-stone-50 border border-stone-200 focus:bg-white focus:border-orange-500 rounded-xl text-xs outline-none transition-colors"
            />
          </div>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as any)}
            aria-label="Filter by payment method"
            className="px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs font-semibold text-stone-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="all">All Methods</option>
            <option value="online">Online Payment</option>
            <option value="qr">Shop UPI QR</option>
            <option value="cod">Cash on Delivery</option>
            <option value="later">Pay Later</option>
          </select>
        </div>
      </section>

      {/* Luxury Payment Folio Cards */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-pulse">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="bg-white rounded-[26px] border border-stone-200/80 overflow-hidden">
              <div className="h-20 bg-zinc-900/90" />
              <div className="p-5 space-y-3">
                <div className="h-12 bg-stone-100 rounded-xl" />
                <div className="h-4 bg-stone-100 rounded w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="bg-white rounded-[26px] border border-stone-200/90 p-12 sm:p-16 text-center space-y-4 shadow-[0_2px_14px_-6px_rgba(24,20,16,0.06)]">
          <div className="w-14 h-14 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto">
            <CreditCard size={24} />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-zinc-900">No payment records found</h3>
            <p className="text-sm text-stone-500 max-w-sm mx-auto">
              {allRecords.length === 0
                ? "Completed online payments, UPI transfers, and order bills will automatically appear here."
                : "No transactions match your current filter criteria."}
            </p>
          </div>
          {allRecords.length === 0 && effectiveScope === "customer" ? (
            <Link
              to="/customer"
              className="inline-block px-5 py-2.5 bg-[#151412] text-white rounded-2xl text-sm font-semibold hover:bg-orange-600 transition-colors"
            >
              Explore Village Market
            </Link>
          ) : allRecords.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setMethodFilter("all");
                setSearch("");
              }}
              className="px-4 py-2 bg-[#151412] text-white rounded-xl text-xs font-semibold hover:bg-orange-600 transition-colors"
            >
              Clear Filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredRecords.map((rec) => {
            const MethodIcon = getChannelIcon(rec.channel, rec.method);
            const statusInfo = getStatusDisplay(rec.status);
            const StatusIcon = statusInfo.icon;
            const displayRef = rec.transactionId || `ORD-${rec.orderId.slice(-6).toUpperCase()}`;
            const shortOrderId = `#${rec.orderId.slice(-6).toUpperCase()}`;
            const methodLabel = formatPaymentMethodLabel(rec.method, rec.channel);
            const detailSubtext =
              rec.instrumentLabel ||
              (rec.method === "cod"
                ? "Cash at doorstep"
                : rec.method === "later"
                ? "Village credit account"
                : "Instant digital settlement");
            const statusHint =
              rec.status === "verified" || rec.paymentVerificationStage === "verified"
                ? "Payment verified"
                : rec.status === "failed" || rec.paymentVerificationStage === "rejected"
                ? "Payment rejected"
                : rec.method === "qr" &&
                  (rec.paymentVerificationStage === "pending_verification" ||
                    rec.paymentScreenshotUrl ||
                    rec.transactionId)
                ? "Pending verification"
                : rec.status === "paid"
                ? "Settled online"
                : rec.status === "refunded"
                ? "Amount returned"
                : "Awaiting settlement";

            const canReviewProof =
              (effectiveScope === "shopkeeper" || effectiveScope === "admin") &&
              rec.status !== "verified" &&
              rec.paymentVerificationStage !== "verified" &&
              (rec.status === "paid" ||
                (rec.method === "qr" &&
                  rec.status !== "failed" &&
                  rec.paymentVerificationStage !== "rejected" &&
                  (rec.paymentVerificationStage === "pending_verification" ||
                    Boolean(rec.paymentScreenshotUrl || rec.transactionId))));

            return (
              <article
                key={rec.id}
                className="bg-white rounded-[26px] border border-stone-200/90 shadow-[0_6px_28px_-14px_rgba(24,20,16,0.14)] hover:shadow-[0_18px_40px_-18px_rgba(24,20,16,0.18)] transition-all duration-300 overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Dark Obsidian Header Band */}
                  <div className="px-5 py-4 sm:px-6 sm:py-5 bg-[#151412] text-white flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-white/[0.08] text-amber-300 ring-1 ring-white/15 flex items-center justify-center shrink-0">
                        <MethodIcon size={20} />
                      </div>
                      <div className="min-w-0">
                        <h3
                          className="font-bold text-base sm:text-lg text-white truncate leading-tight"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          {effectiveScope === "shopkeeper"
                            ? rec.customerName || "Customer"
                            : rec.shopName || "Village Shop"}
                        </h3>
                        <p className="text-[11px] sm:text-xs text-zinc-400 mt-1 tabular-nums truncate">
                          {formatTimestamp(rec.createdAt)}
                          {effectiveScope === "admin" && rec.customerName
                            ? ` · ${rec.customerName}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="text-[10px] font-medium text-zinc-400 leading-none">
                          Amount
                        </p>
                        <p
                          className="text-2xl sm:text-[1.7rem] font-bold text-amber-300 tabular-nums leading-tight mt-1"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          ₹{Number(rec.amount).toLocaleString("en-IN")}
                        </p>
                      </div>
                      {effectiveScope === "customer" &&
                        isPaymentEligibleForSupport(rec.status, rec.paymentVerificationStage) && (
                          <Link
                            to={`/customer/support?paymentId=${encodeURIComponent(rec.id)}`}
                            aria-label="Get support for this payment"
                            title="Get support for this payment"
                            className="text-zinc-400 hover:text-amber-300 transition-colors shrink-0"
                          >
                            <Headphones size={17} />
                          </Link>
                        )}
                    </div>
                  </div>

                  {/* Highlighted 3-Column Financial Details Strip */}
                  <div className="grid grid-cols-3 divide-x divide-stone-200/80 bg-stone-50/90 border-b border-stone-200/80">
                    {/* Transaction ID + Copy */}
                    <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-medium text-stone-500 leading-none">
                        Transaction ID
                      </p>
                      <div className="flex items-center gap-1 mt-1.5 min-w-0">
                        <span className="font-mono font-bold text-[11px] sm:text-xs text-zinc-950 tracking-tight truncate">
                          {displayRef}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyRef(displayRef)}
                          className="p-0.5 text-stone-400 hover:text-orange-600 transition-colors shrink-0"
                          aria-label="Copy transaction ID"
                          title="Copy Transaction ID"
                        >
                          {copiedId === displayRef ? (
                            <Check size={12} className="text-emerald-600" />
                          ) : (
                            <Copy size={12} />
                          )}
                        </button>
                      </div>
                      <p className="text-[10px] sm:text-[11px] font-mono text-stone-500 mt-0.5 truncate">
                        Order {shortOrderId}
                      </p>
                    </div>

                    {/* Payment Status */}
                    <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-medium text-stone-500 leading-none">
                        Status
                      </p>
                      <p
                        className={cn(
                          "inline-flex items-center gap-1 text-xs sm:text-sm font-bold mt-1.5 max-w-full",
                          statusInfo.color
                        )}
                      >
                        <StatusIcon size={13} className="shrink-0" />
                        <span className="truncate">{statusInfo.label}</span>
                      </p>
                      <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                        {statusHint}
                      </p>
                    </div>

                    {/* Payment Method & Details */}
                    <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 min-w-0">
                      <p className="text-[10px] sm:text-[11px] font-medium text-stone-500 leading-none">
                        Payment Details
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-zinc-950 mt-1.5 truncate">
                        {methodLabel}
                      </p>
                      <p className="text-[10px] sm:text-[11px] text-stone-500 mt-0.5 truncate">
                        {detailSubtext}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Items Summary + Tactile Action Bar */}
                <div className="px-5 py-4 sm:px-6 space-y-4">
                  <div className="flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-zinc-900">Items: </span>
                      <span className="text-stone-600 capitalize">
                        {rec.itemsSummary || "VillageMart Grocery Basket"}
                      </span>
                    </div>
                  </div>

                  {rec.isSuspicious && (
                    <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800 text-[11px] flex items-start gap-2">
                      <AlertTriangle size={14} className="text-red-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Suspicious Flag:</strong>{" "}
                        {rec.suspiciousReason || "Requires manual verification."}
                      </span>
                    </div>
                  )}

                  {(rec.status === "failed" || rec.paymentVerificationStage === "rejected") &&
                    rec.paymentRejectionReason && (
                      <div className="px-3 py-2 rounded-xl bg-red-50/75 border border-red-200 text-red-800 text-[11px]">
                        <strong>Rejection Reason:</strong> {rec.paymentRejectionReason}
                      </div>
                    )}

                  {rec.paymentScreenshotUrl && (
                    <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200/90 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              src: rec.paymentScreenshotUrl!,
                              title: `Payment Proof · Order ${shortOrderId}`,
                              utr: rec.transactionId || rec.extractedUtr,
                            })
                          }
                          className="w-11 h-11 rounded-lg overflow-hidden border border-stone-300 bg-white shrink-0 cursor-pointer"
                          title="Inspect payment screenshot"
                        >
                          <img
                            src={rec.paymentScreenshotUrl}
                            alt="Uploaded payment proof"
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <div className="min-w-0">
                          <p className="font-semibold text-zinc-900 truncate">
                            Uploaded QR Proof
                            {rec.ocrPaymentApp ? ` · ${rec.ocrPaymentApp}` : ""}
                          </p>
                          <p className="text-[11px] text-stone-500 truncate">
                            {typeof rec.extractedAmount === "number"
                              ? `Extracted ₹${Number(rec.extractedAmount).toLocaleString("en-IN")} (${
                                  rec.amountMatchStatus === "matched"
                                    ? "Exact Match"
                                    : rec.amountMatchStatus === "mismatch"
                                    ? "Mismatch"
                                    : "Checked"
                                })`
                              : "Click to inspect screenshot"}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            src: rec.paymentScreenshotUrl!,
                            title: `Payment Proof · Order ${shortOrderId}`,
                            utr: rec.transactionId || rec.extractedUtr,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-zinc-800 hover:border-zinc-900 text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        <Eye size={13} />
                        View
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-3.5 border-t border-stone-100">
                    {effectiveScope === "customer" &&
                      (rec.status === "pending" || rec.status === "failed") && (
                        <button
                          type="button"
                          onClick={() => setPayNowTarget(rec)}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#151412] text-white rounded-xl text-xs font-semibold hover:bg-orange-600 shadow-xs transition-colors whitespace-nowrap"
                        >
                          <CreditCard size={14} />
                          Pay Online Now
                        </button>
                      )}

                    {canReviewProof && (
                      <>
                        <button
                          type="button"
                          disabled={verifyingId === rec.id}
                          onClick={() => handleVerifyPayment(rec)}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-700 text-white rounded-xl text-xs font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldCheck size={14} />
                          {verifyingId === rec.id ? "Saving..." : "Approve Payment"}
                        </button>
                        <button
                          type="button"
                          disabled={verifyingId === rec.id}
                          onClick={() => {
                            setRejectTarget(rec);
                            setRejectReason("");
                          }}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border border-red-200 text-red-700 hover:bg-red-50 hover:border-red-400 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle size={14} />
                          Reject
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedReceipt(rec)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 border border-stone-200 text-stone-700 hover:border-zinc-950 hover:text-zinc-950 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <FileText size={14} />
                      View Receipt
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        downloadPaymentReceiptHtml(rec);
                        showToast("Receipt downloaded");
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 border border-stone-200 text-stone-600 hover:border-zinc-950 hover:text-zinc-950 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
                      aria-label="Download receipt"
                      title="Download Receipt"
                    >
                      <Download size={14} />
                      <span className="hidden sm:inline">Download</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Digital Payment Receipt Modal */}
      <AnimatePresence>
        {selectedReceipt && (
          <div
            className="fixed inset-0 bg-zinc-950/55 backdrop-blur-xs z-[125] flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setSelectedReceipt(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl border border-zinc-200 max-w-lg w-full overflow-hidden shadow-2xl"
            >
              <div className="bg-zinc-900 text-white px-6 py-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-zinc-400">Official Payment Receipt</p>
                  <p
                    className="text-3xl font-bold tabular-nums mt-1"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    ₹{Number(selectedReceipt.amount).toLocaleString("en-IN")}
                  </p>
                  <p className="text-xs text-zinc-300 mt-1">
                    {formatTimestamp(selectedReceipt.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReceipt(null)}
                  className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                  aria-label="Close receipt"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="text-zinc-500">Transaction Reference</p>
                    <p className="font-mono font-semibold text-zinc-900 mt-0.5 break-all">
                      {selectedReceipt.transactionId || `ORD-${selectedReceipt.orderId.slice(-6).toUpperCase()}`}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Order Reference</p>
                    <p className="font-mono font-semibold text-zinc-900 mt-0.5">
                      #{selectedReceipt.orderId.slice(-6).toUpperCase()}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Merchant</p>
                    <p className="font-semibold text-zinc-900 mt-0.5">
                      {selectedReceipt.shopName || "Village Shop"}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Status</p>
                    <p className="font-semibold text-zinc-900 capitalize mt-0.5">
                      {selectedReceipt.status}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-zinc-500">Payment Method</p>
                    <p className="font-semibold text-zinc-900 mt-0.5">
                      {formatPaymentMethodLabel(selectedReceipt.method, selectedReceipt.channel)}
                      {selectedReceipt.instrumentLabel ? ` · ${selectedReceipt.instrumentLabel}` : ""}
                    </p>
                  </div>
                  {typeof selectedReceipt.extractedAmount === "number" && (
                    <div className="col-span-2">
                      <p className="text-zinc-500">OCR Amount Verification</p>
                      <p className="font-semibold text-zinc-900 mt-0.5">
                        Extracted ₹{Number(selectedReceipt.extractedAmount).toLocaleString("en-IN")} vs Order ₹
                        {Number(selectedReceipt.amount).toLocaleString("en-IN")}
                        {selectedReceipt.amountMatchStatus === "matched"
                          ? " · Exact Match"
                          : selectedReceipt.amountMatchStatus === "mismatch"
                          ? " · Mismatch"
                          : ""}
                      </p>
                    </div>
                  )}
                </div>

                {selectedReceipt.paymentScreenshotUrl && (
                  <div className="border-t border-zinc-100 pt-4 space-y-2">
                    <p className="text-xs font-semibold text-zinc-500">Uploaded Payment Proof</p>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          src: selectedReceipt.paymentScreenshotUrl!,
                          title: `Payment Proof · Order #${selectedReceipt.orderId.slice(-6).toUpperCase()}`,
                          utr: selectedReceipt.transactionId || selectedReceipt.extractedUtr,
                        })
                      }
                      className="w-full rounded-2xl overflow-hidden border border-zinc-200 bg-zinc-50 max-h-48 flex items-center justify-center cursor-pointer"
                    >
                      <img
                        src={selectedReceipt.paymentScreenshotUrl}
                        alt="Uploaded payment proof"
                        className="max-h-48 object-contain"
                      />
                    </button>
                  </div>
                )}

                {selectedReceipt.items && selectedReceipt.items.length > 0 && (
                  <div className="border-t border-zinc-100 pt-4 space-y-2">
                    <p className="text-xs font-semibold text-zinc-500">Items Paid For</p>
                    <div className="divide-y divide-zinc-100">
                      {selectedReceipt.items.map((item, idx) => (
                        <div key={idx} className="py-2 flex items-center justify-between text-sm">
                          <span className="text-zinc-700">
                            {item.quantity}× {item.name}
                          </span>
                          <span className="font-semibold text-zinc-900 tabular-nums">
                            ₹{Number(item.price) * Number(item.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-zinc-200 flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      downloadPaymentReceiptHtml(selectedReceipt);
                      showToast("Receipt downloaded");
                    }}
                    className="flex-1 py-3 px-4 bg-zinc-900 text-white rounded-xl text-xs font-semibold hover:bg-orange-600 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <Download size={15} />
                    Download Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyRef(
                        selectedReceipt.transactionId ||
                          `ORD-${selectedReceipt.orderId.slice(-6).toUpperCase()}`
                      )
                    }
                    className="py-3 px-4 border border-zinc-200 text-zinc-700 hover:border-zinc-900 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <Copy size={14} />
                    Copy Ref
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full-Screen Payment Screenshot Lightbox */}
      <AnimatePresence>
        {lightboxImage && (
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-xs z-[135] flex items-center justify-center p-4"
            onClick={() => setLightboxImage(null)}
          >
            <div
              className="bg-white rounded-3xl max-w-xl w-full overflow-hidden shadow-2xl border border-stone-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-[#151412] text-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{lightboxImage.title}</p>
                  {lightboxImage.utr && (
                    <p className="text-xs font-mono text-amber-300 mt-0.5 truncate">
                      UTR: {lightboxImage.utr}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="p-2 rounded-xl text-stone-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Close screenshot preview"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-4 bg-stone-100 flex items-center justify-center max-h-[75vh] overflow-auto">
                <img
                  src={lightboxImage.src}
                  alt="Customer payment proof"
                  className="max-w-full max-h-[68vh] rounded-xl object-contain shadow-sm"
                />
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Manual Suspicious Alert Check & Single-Payment Accept Modal */}
      <AnimatePresence>
        {reviewAlert && (() => {
          const linkedRecord = findLinkedRecordForAlert(reviewAlert);
          const dupSignals = getAlertDuplicateSignals(reviewAlert, linkedRecord);
          const displayAmount = Number(linkedRecord?.amount ?? reviewAlert.orderAmount ?? 0);
          const exactOrderRef = linkedRecord?.orderId
            ? `#${String(linkedRecord.orderId).slice(-6).toUpperCase()}`
            : reviewAlert.orderId
            ? `#${String(reviewAlert.orderId).slice(-6).toUpperCase()}`
            : "Not linked";
          const alreadyVerified = linkedRecord?.status === "verified";
          const canAccept =
            Boolean(linkedRecord) &&
            !alreadyVerified &&
            confirmMoneyReceived &&
            confirmSingleOrderMatch &&
            acceptingAlertId !== reviewAlert.id;

          return (
            <div
              className="fixed inset-0 bg-zinc-950/65 backdrop-blur-xs z-[132] flex items-center justify-center p-4"
              onClick={closeAlertManualCheck}
            >
              <div
                className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-stone-200"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-6 py-5 bg-[#151412] text-white flex items-center justify-between gap-3 sticky top-0 z-10">
                  <div className="min-w-0">
                    <p className="text-[11px] text-amber-300 font-semibold">
                      Manual Payment Verification · {exactOrderRef}
                    </p>
                    <h3 className="text-lg font-bold mt-0.5 truncate">
                      Check Suspicious Alert
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeAlertManualCheck}
                    className="p-2 rounded-xl text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    aria-label="Close manual check dialog"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="p-6 space-y-5 text-xs">
                  {/* Flag reason */}
                  <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 space-y-1">
                    <p className="text-[11px] font-bold uppercase text-red-800">
                      {String(reviewAlert.alertType || "manual_review").replace(/_/g, " ")}
                    </p>
                    <p className="text-red-700 font-medium leading-relaxed">
                      {reviewAlert.reason}
                    </p>
                  </div>

                  {/* Screenshot preview */}
                  {reviewAlert.paymentScreenshotUrl ? (
                    <div className="space-y-1.5">
                      <p className="font-semibold text-stone-600">Payment Screenshot Proof</p>
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            src: reviewAlert.paymentScreenshotUrl,
                            title: `Suspicious Proof · ${exactOrderRef}`,
                            utr: reviewAlert.extractedUtr,
                          })
                        }
                        className="w-full rounded-2xl overflow-hidden border border-stone-200 bg-stone-100 max-h-60 flex items-center justify-center cursor-pointer hover:border-stone-400 transition-colors"
                      >
                        <img
                          src={reviewAlert.paymentScreenshotUrl}
                          alt="Flagged payment proof"
                          className="max-h-60 w-auto object-contain"
                        />
                      </button>
                      <p className="text-[11px] text-stone-400">Tap screenshot to inspect full screen</p>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 text-stone-500">
                      No screenshot image attached to this alert. Verify directly in your UPI / bank app.
                    </div>
                  )}

                  {/* Strict side-by-side amounts & metadata */}
                  <div className="grid grid-cols-2 gap-3 bg-stone-50 p-4 rounded-2xl border border-stone-200">
                    <div>
                      <p className="text-[11px] text-stone-500">Order Total</p>
                      <p className="text-base font-bold text-zinc-950 tabular-nums mt-0.5">
                        ₹{displayAmount.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-stone-500">OCR Extracted</p>
                      <p className="text-base font-bold text-red-700 tabular-nums mt-0.5">
                        {typeof reviewAlert.extractedAmount === "number"
                          ? `₹${Number(reviewAlert.extractedAmount).toLocaleString("en-IN")}`
                          : "Unreadable"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-stone-500">Customer</p>
                      <p className="font-semibold text-zinc-900 mt-0.5 truncate">
                        {reviewAlert.customerName || "Customer"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-stone-500">Shop</p>
                      <p className="font-semibold text-zinc-900 mt-0.5 truncate">
                        {reviewAlert.shopName || "Village Shop"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-stone-500">Linked Payment Status</p>
                      <p
                        className={cn(
                          "font-bold capitalize mt-0.5",
                          !linkedRecord
                            ? "text-stone-500"
                            : linkedRecord.status === "verified"
                            ? "text-emerald-700"
                            : linkedRecord.status === "failed"
                            ? "text-red-700"
                            : "text-amber-700"
                        )}
                      >
                        {linkedRecord ? linkedRecord.status : "No exact match"}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-stone-500">Flagged Time</p>
                      <p className="font-medium text-stone-700 mt-0.5">
                        {formatTimestamp(reviewAlert.createdAt)}
                      </p>
                    </div>
                  </div>

                  {/* UTR Copy Box */}
                  {reviewAlert.extractedUtr && (
                    <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-stone-50 border border-stone-200">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase text-stone-500">
                          UTR / Reference Number
                        </p>
                        <p className="font-mono font-bold text-zinc-900 truncate mt-0.5">
                          {reviewAlert.extractedUtr}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyRef(String(reviewAlert.extractedUtr))}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:border-zinc-900 text-zinc-800 font-semibold text-[11px] shrink-0 cursor-pointer"
                      >
                        {copiedId === String(reviewAlert.extractedUtr) ? (
                          <Check size={13} className="text-emerald-600" />
                        ) : (
                          <Copy size={13} />
                        )}
                        {copiedId === String(reviewAlert.extractedUtr) ? "Copied" : "Copy UTR"}
                      </button>
                    </div>
                  )}

                  {/* Duplicate cross-check warnings */}
                  {(dupSignals.duplicateUtrOrders.length > 0 ||
                    dupSignals.duplicateHashOrders.length > 0) && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-1 text-amber-900">
                      <p className="font-bold flex items-center gap-1.5">
                        <AlertTriangle size={14} className="shrink-0" />
                        Duplicate Proof Signal Detected
                      </p>
                      {dupSignals.duplicateUtrOrders.length > 0 && (
                        <p className="text-[11px]">
                          This UTR also appears on other order(s):{" "}
                          <strong className="font-mono">
                            {dupSignals.duplicateUtrOrders.join(", ")}
                          </strong>
                        </p>
                      )}
                      {dupSignals.duplicateHashOrders.length > 0 && (
                        <p className="text-[11px]">
                          This screenshot hash also appears on other order(s):{" "}
                          <strong className="font-mono">
                            {dupSignals.duplicateHashOrders.join(", ")}
                          </strong>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Strict single-payment scope guarantee */}
                  {linkedRecord ? (
                    <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-emerald-900 space-y-1">
                      <p className="font-bold flex items-center gap-1.5">
                        <ShieldCheck size={15} className="text-emerald-700 shrink-0" />
                        Applies Strictly to Order {exactOrderRef} Only
                      </p>
                      <p className="text-[11px] leading-relaxed">
                        Accepting or rejecting here updates ONLY Order{" "}
                        <strong className="font-mono">{exactOrderRef}</strong>
                        {!linkedRecord.isFromOrderFallback
                          ? ` and its linked payment record`
                          : ""}{" "}
                        plus this alert. No other customer or order payments will be modified.
                      </p>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-stone-100 border border-stone-200 text-stone-700 text-[11px]">
                      No exact matching order/payment record was found for this alert, so accepting
                      money is disabled to prevent updating the wrong payment. You can still mark
                      the alert as reviewed.
                    </div>
                  )}

                  {/* Mandatory manual check confirmation boxes */}
                  {linkedRecord && !alreadyVerified && (
                    <div className="space-y-2.5">
                      <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 bg-stone-50/70 cursor-pointer hover:border-stone-400">
                        <input
                          type="checkbox"
                          checked={confirmMoneyReceived}
                          onChange={(e) => setConfirmMoneyReceived(e.target.checked)}
                          className="mt-0.5 accent-emerald-600"
                        />
                        <span className="text-[11px] text-stone-700 leading-snug">
                          I manually checked my UPI / bank statement and confirmed{" "}
                          <strong className="text-zinc-950">
                            ₹{displayAmount.toLocaleString("en-IN")}
                          </strong>{" "}
                          was actually credited.
                        </span>
                      </label>
                      <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 bg-stone-50/70 cursor-pointer hover:border-stone-400">
                        <input
                          type="checkbox"
                          checked={confirmSingleOrderMatch}
                          onChange={(e) => setConfirmSingleOrderMatch(e.target.checked)}
                          className="mt-0.5 accent-emerald-600"
                        />
                        <span className="text-[11px] text-stone-700 leading-snug">
                          I confirmed this proof belongs strictly to{" "}
                          <strong className="font-mono text-zinc-950">Order {exactOrderRef}</strong>{" "}
                          only and has not been used for another order.
                        </span>
                      </label>
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-stone-100">
                    {linkedRecord && !alreadyVerified && (
                      <button
                        type="button"
                        disabled={!canAccept}
                        onClick={() => handleAcceptAlertPayment(reviewAlert)}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 size={15} />
                        {acceptingAlertId === reviewAlert.id
                          ? "Verifying..."
                          : `Accept & Verify ₹${displayAmount.toLocaleString("en-IN")}`}
                      </button>
                    )}
                    {linkedRecord && !alreadyVerified && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewAlert(null);
                          setConfirmMoneyReceived(false);
                          setConfirmSingleOrderMatch(false);
                          setRejectTarget(linkedRecord);
                          setRejectAlertId(reviewAlert.id);
                          setRejectReason(
                            reviewAlert.alertType === "amount_mismatch"
                              ? "Screenshot amount does not match order total"
                              : reviewAlert.alertType === "duplicate_utr" ||
                                reviewAlert.alertType === "reused_screenshot"
                              ? "Duplicate or reused screenshot detected"
                              : "Payment not credited to shop account"
                          );
                        }}
                        className="py-2.5 px-4 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 font-semibold text-xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <XCircle size={15} />
                        Reject This Payment
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={closeAlertManualCheck}
                      className="py-2.5 px-4 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 font-semibold text-xs transition-colors cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* Reject Payment With Reason Modal */}
      <AnimatePresence>
        {rejectTarget && (
          <div
            className="fixed inset-0 bg-zinc-950/60 backdrop-blur-xs z-[135] flex items-center justify-center p-4"
            onClick={() => {
              setRejectTarget(null);
              setRejectAlertId(null);
            }}
          >
            <div
              className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-stone-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-5 bg-[#151412] text-white flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-amber-300 font-semibold">Payment Verification</p>
                  <h3 className="text-lg font-bold mt-0.5">
                    Reject Payment #{rejectTarget.orderId.slice(-6).toUpperCase()}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(null);
                    setRejectAlertId(null);
                  }}
                  className="p-2 rounded-xl text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Close reject dialog"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-xs text-stone-600 leading-relaxed">
                  Provide a reason for rejecting this payment. The customer will be notified and can re-upload proof or choose another payment method.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    "Payment not credited to shop account",
                    "Screenshot amount does not match order total",
                    "Invalid or unreadable UTR reference",
                    "Duplicate or reused screenshot detected",
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRejectReason(preset)}
                      className={cn(
                        "px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors text-left cursor-pointer",
                        rejectReason === preset
                          ? "bg-red-50 border-red-400 text-red-800"
                          : "bg-stone-50 border-stone-200 text-stone-700 hover:border-stone-400"
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Enter rejection reason..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white focus:border-red-500 text-xs outline-none resize-none"
                />
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTarget(null);
                      setRejectAlertId(null);
                    }}
                    className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-700 text-xs font-semibold hover:bg-stone-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={verifyingId === rejectTarget.id}
                    onClick={handleRejectPayment}
                    className="flex-1 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {verifyingId === rejectTarget.id ? "Rejecting..." : "Confirm Rejection"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Pay Pending Balance Online Modal */}
      <AnimatePresence>
        {payNowTarget && (
          <OnlinePaymentModal
            amount={Number(payNowTarget.amount)}
            orderId={payNowTarget.orderId}
            merchantLabel={payNowTarget.shopName || "Village Shop"}
            orderSummary={`Settling Order #${payNowTarget.orderId.slice(-6).toUpperCase()}`}
            customerName={profile?.name || user?.displayName || ""}
            customerEmail={profile?.email || user?.email || ""}
            onClose={() => setPayNowTarget(null)}
            onSuccess={handleSettleOnline}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
