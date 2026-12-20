import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  EyeOff,
  Headphones,
  Loader2,
  MessageSquare,
  Package,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Star,
  Store,
  User,
  X,
} from "lucide-react";
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { db } from "../../lib/firebase";
import { useAuth } from "../../lib/AuthContext";
import { useToast } from "../../lib/ToastContext";
import { cn } from "../../lib/utils";
import {
  CATEGORY_MAP,
  SUPPORT_PRIORITY_META,
  SUPPORT_STATUS_META,
  SupportActivityLogDoc,
  SupportAttachment,
  SupportMessageDoc,
  SupportStatus,
  SupportTicketDoc,
  formatSupportDateTime,
  isTicketHideable,
  prepareAttachmentFromFile,
  sendSupportReply,
  shopkeeperUpdateSupportTicket,
  validateSupportReplyApi,
} from "../../lib/supportService";
import {
  SupportAttachmentGallery,
  SupportCategoryIcon,
  SupportImageLightbox,
  SupportLinkedContextCards,
} from "./SupportShared";

type DetailSubTab = "conversation" | "history";

export default function ShopkeeperSupportPanel() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const shopOwnerName = profile?.name || user?.email?.split("@")[0] || "Shop Owner";

  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<DetailSubTab>("conversation");

  const [messages, setMessages] = useState<SupportMessageDoc[]>([]);
  const [logs, setLogs] = useState<SupportActivityLogDoc[]>([]);
  const [replyText, setReplyText] = useState("");
  const [replyNextStatus, setReplyNextStatus] = useState<"" | SupportStatus>("");
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<SupportAttachment | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const replyFileRef = useRef<HTMLInputElement | null>(null);

  // Strictly scoped to tickets assigned to this shop owner
  useEffect(() => {
    if (!user) {
      setTickets([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const q = query(
      collection(db, "supportTickets"),
      where("shopOwnerUid", "==", user.uid),
      limit(150)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ticketId: d.id, ...(d.data() as any) } as SupportTicketDoc))
          .sort((a, b) =>
            String(b.latestActivityAtIso || b.createdAtIso || "").localeCompare(
              String(a.latestActivityAtIso || a.createdAtIso || "")
            )
          );
        setTickets(list);
        setLoading(false);
      },
      (err) => {
        console.error("Shopkeeper support tickets listener error:", err);
        setError("Could not load support tickets routed to your shop.");
        setLoading(false);
      }
    );
  }, [user?.uid]);

  // Scoped messages & activity logs for selected ticket
  useEffect(() => {
    if (!user || !selectedTicketId) {
      setMessages([]);
      setLogs([]);
      return;
    }
    const uMsg = onSnapshot(
      query(
        collection(db, "supportMessages"),
        where("shopOwnerUid", "==", user.uid),
        where("ticketId", "==", selectedTicketId),
        limit(150)
      ),
      (snap) => {
        setMessages(
          snap.docs
            .map((d) => ({ messageId: d.id, ...(d.data() as any) } as SupportMessageDoc))
            .sort((a, b) => String(a.createdAtIso || "").localeCompare(String(b.createdAtIso || "")))
        );
      },
      (err) => console.error("Shopkeeper messages listener error:", err)
    );
    const uLogs = onSnapshot(
      query(
        collection(db, "supportActivityLogs"),
        where("shopOwnerUid", "==", user.uid),
        where("ticketId", "==", selectedTicketId),
        limit(100)
      ),
      (snap) => {
        setLogs(
          snap.docs
            .map((d) => ({ logId: d.id, ...(d.data() as any) } as SupportActivityLogDoc))
            .sort((a, b) => String(b.createdAtIso || "").localeCompare(String(a.createdAtIso || "")))
        );
      },
      (err) => console.error("Shopkeeper logs listener error:", err)
    );
    return () => {
      uMsg();
      uLogs();
    };
  }, [user?.uid, selectedTicketId]);

  const kpis = useMemo(
    () => ({
      total: tickets.length,
      open: tickets.filter((t) => !isTicketHideable(t.status)).length,
      waiting: tickets.filter((t) => t.status === "waiting_for_customer").length,
      resolved: tickets.filter((t) => isTicketHideable(t.status)).length,
      urgent: tickets.filter((t) => t.priority === "urgent" && !isTicketHideable(t.status)).length,
    }),
    [tickets]
  );

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        (t.customerName || "").toLowerCase().includes(q) ||
        (t.orderShortRef || "").toLowerCase().includes(q)
      );
    });
  }, [tickets, search, statusFilter]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.ticketId === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(text);
      showToast("Ticket ID copied", "success");
      setTimeout(() => setCopiedId((p) => (p === text ? null : p)), 2000);
    } catch {
      showToast("Could not copy automatically", "info");
    }
  };

  const handleStatusChange = async (status: SupportStatus, note?: string) => {
    if (!user || !selectedTicket || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      await shopkeeperUpdateSupportTicket(user, shopOwnerName, selectedTicket, { status, note });
      showToast(`Ticket marked ${SUPPORT_STATUS_META[status].labelEn}`, "success");
    } catch (err: any) {
      showToast(err?.message || "Could not update ticket status.", "error");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleAttach = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (replyAttachments.length >= 3) {
      showToast("Maximum 3 attachments per reply.", "error");
      return;
    }
    setUploadingFile(true);
    try {
      const next: SupportAttachment[] = [];
      for (const file of Array.from(files).slice(0, 3 - replyAttachments.length)) {
        next.push(await prepareAttachmentFromFile(file));
      }
      setReplyAttachments((prev) => [...prev, ...next].slice(0, 3));
    } catch (err: any) {
      showToast(err?.message || "Could not attach file.", "error");
    } finally {
      setUploadingFile(false);
      if (replyFileRef.current) replyFileRef.current.value = "";
    }
  };

  const handleSendReply = async (e: React.FormEvent, forcedStatus?: SupportStatus) => {
    e.preventDefault();
    if (!user || !selectedTicket || sendingReply) return;
    if (replyText.trim().length < 2 && replyAttachments.length === 0) {
      showToast("Please write a reply or attach a file.", "error");
      return;
    }
    setSendingReply(true);
    try {
      const validated = await validateSupportReplyApi(user, {
        ticketId: selectedTicket.ticketId,
        body: replyText.trim(),
        attachments: replyAttachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          dataUrl: a.dataUrl,
        })),
      });
      await sendSupportReply(user, validated, selectedTicket, {
        nextStatus: forcedStatus || replyNextStatus || undefined,
      });
      setReplyText("");
      setReplyAttachments([]);
      setReplyNextStatus("");
      showToast(
        forcedStatus === "waiting_for_customer"
          ? "Requested more information from customer"
          : "Reply sent to customer",
        "success"
      );
    } catch (err: any) {
      showToast(err?.message || "Could not send reply.", "error");
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white px-5 sm:px-8 py-6 shadow-[0_20px_46px_-24px_rgba(21,20,18,0.65)]">
        <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-amber-400/14 blur-3xl" />
        <div className="relative space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-amber-300 font-semibold">
            <Headphones size={13} />
            <span>Shop Customer Support</span>
          </div>
          <h1
            className="text-2xl sm:text-3xl font-bold tracking-tight"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            Customer Support Tickets
          </h1>
          <p className="text-xs sm:text-sm text-stone-300">
            Tickets sent directly to your shop by customers. Respond promptly and mark issues
            resolved once handled.
          </p>
        </div>
      </section>

      {/* Live KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: "Total", value: kpis.total, color: "text-stone-900" },
          { label: "Open", value: kpis.open, color: "text-indigo-700" },
          { label: "Waiting", value: kpis.waiting, color: "text-orange-700" },
          { label: "Resolved/Closed", value: kpis.resolved, color: "text-emerald-700" },
          { label: "Urgent", value: kpis.urgent, color: "text-rose-700" },
        ].map((c) => (
          <div key={c.label} className="bg-white rounded-2xl border border-stone-200/90 p-4 text-center">
            <p className="text-[11px] font-semibold text-stone-500">{c.label}</p>
            <p
              className={cn("text-2xl font-bold tabular-nums mt-0.5", c.color)}
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {c.value}
            </p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-stone-200/90 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Ticket ID, customer, subject, or Order ID..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs sm:text-sm outline-none focus:border-orange-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs font-semibold outline-none"
        >
          <option value="all">All Statuses</option>
          {(Object.keys(SUPPORT_STATUS_META) as SupportStatus[]).map((st) => (
            <option key={st} value={st}>
              {SUPPORT_STATUS_META[st].labelEn}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center gap-2">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}

      {/* Queue + Detail Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Queue */}
        <div
          className={cn(
            "lg:col-span-5 bg-white rounded-[26px] border border-stone-200/90 shadow-[0_10px_30px_-18px_rgba(21,20,18,0.18)] overflow-hidden",
            selectedTicketId ? "hidden lg:block" : "block"
          )}
        >
          {/* Dark Obsidian Queue Header */}
          <div className="px-5 py-4 bg-[#151412] text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-400/15 text-amber-300 ring-1 ring-white/10 flex items-center justify-center shrink-0">
                <Store size={17} />
              </div>
              <div className="min-w-0">
                <h2
                  className="text-sm sm:text-[15px] font-bold text-white leading-tight truncate"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Your Shop Tickets
                </h2>
                <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                  Routed directly to your shop
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p
                className="text-xl font-bold text-amber-300 tabular-nums leading-none"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {filteredTickets.length}
              </p>
              <p className="text-[10px] text-zinc-400 mt-0.5">
                {filteredTickets.length === 1 ? "ticket" : "tickets"}
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-stone-500">
              <Loader2 size={17} className="animate-spin text-orange-600" />
              <span>Loading tickets...</span>
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="p-10 text-center space-y-2 text-sm text-stone-500">
              <MessageSquare size={26} className="mx-auto text-stone-300" />
              <p className="font-semibold text-stone-700">No tickets routed to your shop</p>
              <p className="text-xs">
                When customers submit a support request for your shop or orders, it appears here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-200/80 max-h-[680px] overflow-y-auto">
              {filteredTickets.map((t) => {
                const active = t.ticketId === selectedTicketId;
                const sm = SUPPORT_STATUS_META[t.status];
                const pm = SUPPORT_PRIORITY_META[t.priority];
                const cat = CATEGORY_MAP[t.category] || CATEGORY_MAP.other_issues;
                const displayAmount =
                  typeof t.orderAmount === "number"
                    ? t.orderAmount
                    : typeof t.paymentAmount === "number"
                    ? t.paymentAmount
                    : null;
                const isPaymentTicket = t.supportContextType === "payment" || Boolean(t.paymentId);
                const priorityAccent =
                  t.priority === "urgent"
                    ? "border-l-rose-600"
                    : t.priority === "high"
                    ? "border-l-orange-600"
                    : t.priority === "medium"
                    ? "border-l-amber-500"
                    : "border-l-stone-300";
                const statusTextColor =
                  t.status === "resolved" || t.status === "closed"
                    ? "text-emerald-700"
                    : t.status === "waiting_for_customer"
                    ? "text-amber-700"
                    : t.status === "in_progress"
                    ? "text-orange-700"
                    : "text-stone-800";
                const priorityTextColor =
                  t.priority === "urgent"
                    ? "text-rose-700"
                    : t.priority === "high"
                    ? "text-orange-700"
                    : t.priority === "medium"
                    ? "text-amber-700"
                    : "text-stone-500";
                const attachCount = Array.isArray(t.attachments) ? t.attachments.length : 0;

                return (
                  <button
                    key={t.ticketId}
                    type="button"
                    onClick={() => {
                      setSelectedTicketId(t.ticketId);
                      setDetailSubTab("conversation");
                    }}
                    className={cn(
                      "group w-full text-left border-l-4 transition-all duration-200 block",
                      active
                        ? "border-l-orange-600 bg-orange-50/55"
                        : `${priorityAccent} bg-white hover:bg-[#faf9f6]`
                    )}
                  >
                    {/* Primary Info Block */}
                    <div className="px-4 pt-4 pb-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-stone-950 tracking-tight truncate">
                            {t.ticketNumber}
                          </span>
                          <span aria-hidden="true" className="text-stone-300">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-stone-600 font-medium truncate">
                            <SupportCategoryIcon iconKey={cat.iconKey} size={12} className="shrink-0" />
                            <span className="truncate">{cat.labelEn}</span>
                          </span>
                        </div>
                        <ChevronRight
                          size={15}
                          className={cn(
                            "shrink-0 transition-transform duration-200",
                            active
                              ? "text-orange-600 translate-x-0.5"
                              : "text-stone-300 group-hover:text-orange-500 group-hover:translate-x-0.5"
                          )}
                        />
                      </div>

                      <div className="space-y-1">
                        <h3
                          className="text-[15px] sm:text-base font-bold text-stone-950 leading-snug line-clamp-2 group-hover:text-orange-800 transition-colors"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          {t.subject}
                        </h3>
                        {(t.latestActivitySummary || t.description) && (
                          <p className="text-xs text-stone-500 line-clamp-1 leading-relaxed">
                            {t.latestActivitySummary || t.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Highlighted 3-Column Key Details Strip */}
                    <div className="grid grid-cols-3 divide-x divide-stone-200/80 border-t border-stone-200/70 bg-[#faf9f6]/90 px-2 py-2.5">
                      <div className="px-2 min-w-0">
                        <p className="text-[10px] font-medium text-stone-400 leading-none flex items-center gap-1">
                          <User size={10} className="shrink-0" />
                          <span>Customer</span>
                        </p>
                        <p className="text-xs font-bold text-stone-900 truncate mt-1">
                          {t.customerName || "Customer"}
                        </p>
                      </div>

                      <div className="px-2 min-w-0">
                        <p className="text-[10px] font-medium text-stone-400 leading-none flex items-center gap-1">
                          {isPaymentTicket ? (
                            <CreditCard size={10} className="shrink-0" />
                          ) : (
                            <Package size={10} className="shrink-0" />
                          )}
                          <span>{isPaymentTicket ? "Payment" : t.orderShortRef ? "Order" : "Ref"}</span>
                        </p>
                        <p className="text-xs font-bold text-stone-900 truncate mt-1">
                          {t.orderShortRef ? (
                            <span className="font-mono">{t.orderShortRef}</span>
                          ) : isPaymentTicket ? (
                            "Linked"
                          ) : (
                            "General"
                          )}
                        </p>
                        {displayAmount !== null && (
                          <p className="text-[10px] font-bold text-emerald-700 tabular-nums truncate">
                            ₹{displayAmount.toLocaleString("en-IN")}
                          </p>
                        )}
                      </div>

                      <div className="px-2 min-w-0">
                        <p className="text-[10px] font-medium text-stone-400 leading-none">
                          Status
                        </p>
                        <p className={cn("text-xs font-bold truncate mt-1", statusTextColor)}>
                          {sm.labelEn}
                        </p>
                        <p className={cn("text-[10px] font-semibold truncate", priorityTextColor)}>
                          {pm.labelEn} priority
                        </p>
                      </div>
                    </div>

                    {/* Quiet Bottom Timestamp & Signals Row */}
                    <div className="px-4 py-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock size={11} className="text-stone-400" />
                        {formatSupportDateTime(t.latestActivityAtIso || t.createdAtIso)}
                      </span>
                      <div className="flex items-center gap-2.5">
                        {attachCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-stone-600 font-medium tabular-nums">
                            <Paperclip size={11} />
                            {attachCount}
                          </span>
                        )}
                        {t.hiddenByCustomer && (
                          <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                            <EyeOff size={11} />
                            Hidden by customer
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Detail */}
        <div
          className={cn(
            "lg:col-span-7 bg-white rounded-3xl border border-stone-200/90 overflow-hidden",
            selectedTicketId ? "block" : "hidden lg:block"
          )}
        >
          {!selectedTicket ? (
            <div className="p-14 text-center space-y-2 text-stone-500">
              <MessageSquare size={28} className="mx-auto text-stone-300" />
              <p className="text-sm font-semibold text-stone-700">
                Select a ticket to view & reply
              </p>
              <p className="text-xs">
                Respond to customer inquiries, view linked orders, and mark resolved tickets.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              <div className="p-5 space-y-4">
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTicketId(null)}
                    className="lg:hidden inline-flex items-center gap-1 text-xs font-semibold text-stone-600 mb-1"
                  >
                    <ArrowLeft size={14} />
                    Back to tickets
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(selectedTicket.ticketNumber)}
                      className="inline-flex items-center gap-1.5 font-mono text-xs font-bold bg-[#151412] text-amber-300 px-2.5 py-1 rounded-lg"
                    >
                      <span>{selectedTicket.ticketNumber}</span>
                      {copiedId === selectedTicket.ticketNumber ? (
                        <Check size={12} />
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>
                    <span
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-xs font-bold border",
                        SUPPORT_STATUS_META[selectedTicket.status].badgeClass
                      )}
                    >
                      {SUPPORT_STATUS_META[selectedTicket.status].labelEn}
                    </span>
                    {selectedTicket.rating && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        <Star size={12} className="fill-amber-400 text-amber-400" />
                        {selectedTicket.rating}/5
                      </span>
                    )}
                  </div>
                  <h2
                    className="text-lg sm:text-xl font-bold text-stone-900"
                    style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                  >
                    {selectedTicket.subject}
                  </h2>
                  <p className="text-xs text-stone-600">
                    <span className="font-semibold text-stone-900">
                      {selectedTicket.customerName}
                    </span>
                    {selectedTicket.customerPhone ? ` · ${selectedTicket.customerPhone}` : ""}
                    {selectedTicket.customerEmail ? ` · ${selectedTicket.customerEmail}` : ""}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#faf9f6] border border-stone-200/80 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-stone-600">
                    <span className="inline-flex items-center gap-1">
                      <SupportCategoryIcon
                        iconKey={
                          (CATEGORY_MAP[selectedTicket.category] || CATEGORY_MAP.other_issues)
                            .iconKey
                        }
                        size={13}
                      />
                      {CATEGORY_MAP[selectedTicket.category]?.labelEn}
                    </span>
                    {selectedTicket.orderShortRef && (
                      <span className="font-mono text-stone-800">
                        · Order {selectedTicket.orderShortRef}
                        {typeof selectedTicket.orderAmount === "number"
                          ? ` (₹${selectedTicket.orderAmount.toLocaleString("en-IN")})`
                          : ""}
                      </span>
                    )}
                    {selectedTicket.productName && <span>· {selectedTicket.productName}</span>}
                  </div>
                  <p className="text-sm text-stone-800 whitespace-pre-wrap leading-relaxed">
                    {selectedTicket.description}
                  </p>
                  <SupportAttachmentGallery
                    attachments={selectedTicket.attachments}
                    onPreviewImage={setPreviewAttachment}
                    compact
                  />
                </div>

                {(selectedTicket.orderSnapshot || selectedTicket.paymentSnapshot) && (
                  <SupportLinkedContextCards
                    orderSnapshot={selectedTicket.orderSnapshot}
                    paymentSnapshot={selectedTicket.paymentSnapshot}
                    viewerRole="shopkeeper"
                  />
                )}

                {/* Quick Status Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    disabled={updatingStatus}
                    value={selectedTicket.status}
                    onChange={(e) => handleStatusChange(e.target.value as SupportStatus)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 text-xs font-semibold outline-none focus:border-orange-500"
                  >
                    {(Object.keys(SUPPORT_STATUS_META) as SupportStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {SUPPORT_STATUS_META[st].labelEn}
                      </option>
                    ))}
                  </select>
                  {selectedTicket.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusChange("resolved")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 size={13} />
                      Mark Resolved
                    </button>
                  )}
                  {isTicketHideable(selectedTicket.status) && (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusChange("in_progress", "Reopened by shop owner")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold"
                    >
                      <RotateCcw size={13} />
                      Reopen
                    </button>
                  )}
                </div>
              </div>

              {/* Tabs */}
              <div className="px-5 flex gap-4 bg-[#faf9f6] text-xs font-bold">
                {(
                  [
                    { id: "conversation", label: `Conversation (${messages.length})` },
                    { id: "history", label: `Activity (${logs.length})` },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setDetailSubTab(st.id)}
                    className={cn(
                      "py-3 border-b-2 transition-colors",
                      detailSubTab === st.id
                        ? "border-orange-600 text-orange-700"
                        : "border-transparent text-stone-500 hover:text-stone-800"
                    )}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {detailSubTab === "conversation" && (
                <div className="p-5 space-y-4">
                  <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                    {messages.length === 0 ? (
                      <p className="text-xs text-stone-500 text-center py-4 bg-[#faf9f6] rounded-xl">
                        No replies yet. Send your first response to the customer below.
                      </p>
                    ) : (
                      messages.map((m) => {
                        const isMine = m.senderRole === "shopkeeper";
                        const isAdmin = m.senderRole === "admin";
                        return (
                          <div
                            key={m.messageId}
                            className={cn("flex", isMine ? "justify-end" : "justify-start")}
                          >
                            <div
                              className={cn(
                                "max-w-[85%] rounded-2xl px-4 py-3 space-y-2 border",
                                isMine
                                  ? "bg-[#151412] border-[#151412] text-white"
                                  : isAdmin
                                  ? "bg-amber-50 border-amber-200 text-stone-900"
                                  : "bg-[#faf9f6] border-stone-200 text-stone-900"
                              )}
                            >
                              <div className="flex items-center justify-between gap-4 text-[11px]">
                                <span
                                  className={cn(
                                    "font-bold",
                                    isMine
                                      ? "text-amber-300"
                                      : isAdmin
                                      ? "text-amber-800"
                                      : "text-orange-700"
                                  )}
                                >
                                  {isMine
                                    ? "You (Shop Owner)"
                                    : isAdmin
                                    ? `${m.senderName || "Admin"} (Admin)`
                                    : m.senderName || "Customer"}
                                </span>
                                <span
                                  className={cn(
                                    "tabular-nums",
                                    isMine ? "text-zinc-400" : "text-stone-400"
                                  )}
                                >
                                  {formatSupportDateTime(m.createdAtIso)}
                                </span>
                              </div>
                              {m.body && (
                                <p className="text-sm whitespace-pre-wrap leading-relaxed">
                                  {m.body}
                                </p>
                              )}
                              <SupportAttachmentGallery
                                attachments={m.attachments}
                                onPreviewImage={setPreviewAttachment}
                                compact
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {selectedTicket.status !== "closed" && (
                    <form
                      onSubmit={(e) => handleSendReply(e)}
                      className="space-y-3 pt-3 border-t border-stone-100"
                    >
                      <textarea
                        rows={3}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        maxLength={2500}
                        placeholder="Write your reply to the customer..."
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
                      />
                      {replyAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {replyAttachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 text-xs"
                            >
                              <Paperclip size={11} />
                              <span className="max-w-[130px] truncate">{att.name}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyAttachments((p) => p.filter((x) => x.id !== att.id))
                                }
                              >
                                <X size={12} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            ref={replyFileRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,application/pdf"
                            multiple
                            className="hidden"
                            onChange={(e) => handleAttach(e.target.files)}
                          />
                          <button
                            type="button"
                            disabled={uploadingFile || replyAttachments.length >= 3}
                            onClick={() => replyFileRef.current?.click()}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:border-orange-400"
                          >
                            {uploadingFile ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Paperclip size={13} />
                            )}
                            <span>Attach</span>
                          </button>
                          <select
                            value={replyNextStatus}
                            onChange={(e) => setReplyNextStatus(e.target.value as any)}
                            className="px-2.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-medium outline-none"
                          >
                            <option value="">Keep status</option>
                            <option value="in_progress">→ In Progress</option>
                            <option value="waiting_for_customer">→ Waiting for Customer</option>
                            <option value="resolved">→ Resolved</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={sendingReply}
                            onClick={(e) => handleSendReply(e, "waiting_for_customer")}
                            className="px-3 py-2 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-semibold"
                          >
                            Request Info
                          </button>
                          <button
                            type="submit"
                            disabled={sendingReply || uploadingFile}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold disabled:opacity-60"
                          >
                            {sendingReply ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Send size={14} />
                            )}
                            <span>Send Reply</span>
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {detailSubTab === "history" && (
                <div className="p-5">
                  {logs.length === 0 ? (
                    <p className="text-xs text-stone-500">No activity recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-stone-100">
                      {logs.map((l) => (
                        <div key={l.logId} className="py-3 flex flex-wrap justify-between gap-2 text-xs">
                          <div>
                            <span className="font-bold text-stone-900">{l.actorName}</span>
                            <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 ml-1.5">
                              {l.actorRole}
                            </span>
                            <p className="text-stone-700 mt-0.5">{l.summary}</p>
                          </div>
                          <span className="text-stone-400 tabular-nums">
                            {formatSupportDateTime(l.createdAtIso)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <SupportImageLightbox
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
