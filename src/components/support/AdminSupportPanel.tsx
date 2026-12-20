import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  EyeOff,
  FileText,
  Headphones,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  collection,
  doc,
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
  DEFAULT_SUPPORT_FAQS,
  DEFAULT_SUPPORT_SETTINGS,
  SUPPORT_CATEGORIES,
  SUPPORT_FAQ_CATEGORIES,
  SUPPORT_PRIORITY_META,
  SUPPORT_STATUS_META,
  SupportActivityLogDoc,
  SupportAttachment,
  SupportFaqDoc,
  SupportInternalNoteDoc,
  SupportMessageDoc,
  SupportPriority,
  SupportSettingsDoc,
  SupportStatus,
  SupportTemplateDoc,
  SupportTicketDoc,
  adminAddInternalNote,
  adminAssignTicketToShop,
  adminDeleteFaq,
  adminDeleteTemplate,
  adminSaveFaq,
  adminSaveSupportSettings,
  adminSaveTemplate,
  adminUpdateSupportTicket,
  formatSupportDateTime,
  isTicketHideable,
  prepareAttachmentFromFile,
  sendSupportReply,
  validateSupportReplyApi,
} from "../../lib/supportService";
import {
  SupportAttachmentGallery,
  SupportCategoryIcon,
  SupportImageLightbox,
  SupportLinkedContextCards,
} from "./SupportShared";

type AdminTab = "tickets" | "faqs" | "templates" | "settings";
type DetailSubTab = "conversation" | "notes" | "history";
type DateRangeFilter = "all" | "today" | "7d" | "30d";
type SortOption = "activity" | "newest" | "oldest";

export default function AdminSupportPanel() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const adminName = profile?.name || user?.email?.split("@")[0] || "VillageMart Admin";

  const [tab, setTab] = useState<AdminTab>("tickets");
  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [ticketsError, setTicketsError] = useState<string | null>(null);

  const [faqs, setFaqs] = useState<SupportFaqDoc[]>([]);
  const [templates, setTemplates] = useState<SupportTemplateDoc[]>([]);
  const [settings, setSettings] = useState<SupportSettingsDoc>(DEFAULT_SUPPORT_SETTINGS);

  // Ticket filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [shopFilter, setShopFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<DateRangeFilter>("all");
  const [includeHidden, setIncludeHidden] = useState(true);
  const [sortBy, setSortBy] = useState<SortOption>("activity");

  // Selected ticket workspace
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<DetailSubTab>("conversation");
  const [messages, setMessages] = useState<SupportMessageDoc[]>([]);
  const [notes, setNotes] = useState<SupportInternalNoteDoc[]>([]);
  const [logs, setLogs] = useState<SupportActivityLogDoc[]>([]);

  // Reply state
  const [replyText, setReplyText] = useState("");
  const [replyNextStatus, setReplyNextStatus] = useState<"" | SupportStatus>("");
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingReplyFile, setUploadingReplyFile] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const replyFileRef = useRef<HTMLInputElement | null>(null);

  // Internal note state
  const [noteBody, setNoteBody] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [updatingMeta, setUpdatingMeta] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<SupportAttachment | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // FAQ form state
  const [faqEditingId, setFaqEditingId] = useState<string | null>(null);
  const [faqCategory, setFaqCategory] = useState("order_issues");
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");
  const [faqQuestionTe, setFaqQuestionTe] = useState("");
  const [faqAnswerTe, setFaqAnswerTe] = useState("");
  const [faqActive, setFaqActive] = useState(true);
  const [savingFaq, setSavingFaq] = useState(false);
  const [seedingFaqs, setSeedingFaqs] = useState(false);

  // Template form state
  const [tplEditingId, setTplEditingId] = useState<string | null>(null);
  const [tplTitle, setTplTitle] = useState("");
  const [tplCategory, setTplCategory] = useState("order_issues");
  const [tplBody, setTplBody] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState({
    responseTargetText: "",
    responseTargetTextTe: "",
    enableCustomerReopen: true,
    allowReopenWindowDays: 7,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // Confirm delete modals (no window.confirm)
  const [faqDeleteTarget, setFaqDeleteTarget] = useState<SupportFaqDoc | null>(null);
  const [tplDeleteTarget, setTplDeleteTarget] = useState<SupportTemplateDoc | null>(null);

  useEffect(() => {
    setLoadingTickets(true);
    setTicketsError(null);
    return onSnapshot(
      query(collection(db, "supportTickets"), limit(250)),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ ticketId: d.id, ...(d.data() as any) } as SupportTicketDoc)
        );
        setTickets(list);
        setLoadingTickets(false);
      },
      (err) => {
        console.error("Admin support tickets error:", err);
        setTicketsError("Could not load support tickets. Check your admin access.");
        setLoadingTickets(false);
      }
    );
  }, []);

  useEffect(() => {
    const u1 = onSnapshot(
      query(collection(db, "supportFaqs"), limit(150)),
      (snap) => {
        setFaqs(snap.docs.map((d) => ({ faqId: d.id, ...(d.data() as any) } as SupportFaqDoc)));
      },
      (err) => console.error("Admin FAQs listener error:", err)
    );
    const u2 = onSnapshot(
      query(collection(db, "supportTemplates"), limit(100)),
      (snap) => {
        setTemplates(
          snap.docs.map((d) => ({ templateId: d.id, ...(d.data() as any) } as SupportTemplateDoc))
        );
      },
      (err) => console.error("Admin templates listener error:", err)
    );
    const u3 = onSnapshot(
      doc(db, "supportSettings", "global"),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as any;
          const next = {
            settingId: "global",
            responseTargetText: String(data.responseTargetText || ""),
            responseTargetTextTe: String(data.responseTargetTextTe || ""),
            enableCustomerReopen: data.enableCustomerReopen !== false,
            allowReopenWindowDays: Number.isFinite(Number(data.allowReopenWindowDays))
              ? Number(data.allowReopenWindowDays)
              : 7,
          };
          setSettings(next);
          setSettingsDraft({
            responseTargetText: next.responseTargetText,
            responseTargetTextTe: next.responseTargetTextTe,
            enableCustomerReopen: next.enableCustomerReopen,
            allowReopenWindowDays: next.allowReopenWindowDays,
          });
        }
      },
      () => {}
    );
    const u4 = onSnapshot(
      query(collection(db, "shops"), limit(150)),
      (snap) => {
        setShops(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) }))
            .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
        );
      },
      (err) => console.error("Admin shops listener error:", err)
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  // Load selected ticket thread, private admin notes, and audit history
  useEffect(() => {
    if (!selectedTicketId) {
      setMessages([]);
      setNotes([]);
      setLogs([]);
      return;
    }
    const uMsg = onSnapshot(
      query(collection(db, "supportMessages"), where("ticketId", "==", selectedTicketId), limit(200)),
      (snap) => {
        setMessages(
          snap.docs
            .map((d) => ({ messageId: d.id, ...(d.data() as any) } as SupportMessageDoc))
            .sort((a, b) => String(a.createdAtIso || "").localeCompare(String(b.createdAtIso || "")))
        );
      },
      (err) => console.error("Admin messages error:", err)
    );
    const uNotes = onSnapshot(
      query(
        collection(db, "supportInternalNotes"),
        where("ticketId", "==", selectedTicketId),
        limit(100)
      ),
      (snap) => {
        setNotes(
          snap.docs
            .map((d) => ({ noteId: d.id, ...(d.data() as any) } as SupportInternalNoteDoc))
            .sort((a, b) => String(b.createdAtIso || "").localeCompare(String(a.createdAtIso || "")))
        );
      },
      (err) => console.error("Admin internal notes error:", err)
    );
    const uLogs = onSnapshot(
      query(
        collection(db, "supportActivityLogs"),
        where("ticketId", "==", selectedTicketId),
        limit(150)
      ),
      (snap) => {
        setLogs(
          snap.docs
            .map((d) => ({ logId: d.id, ...(d.data() as any) } as SupportActivityLogDoc))
            .sort((a, b) => String(b.createdAtIso || "").localeCompare(String(a.createdAtIso || "")))
        );
      },
      (err) => console.error("Admin logs error:", err)
    );
    return () => {
      uMsg();
      uNotes();
      uLogs();
    };
  }, [selectedTicketId]);

  const kpis = useMemo(() => {
    const total = tickets.length;
    const submitted = tickets.filter((t) => t.status === "submitted").length;
    const open = tickets.filter((t) => !isTicketHideable(t.status)).length;
    const inProgress = tickets.filter((t) => t.status === "in_progress").length;
    const waiting = tickets.filter((t) => t.status === "waiting_for_customer").length;
    const resolved = tickets.filter((t) => t.status === "resolved").length;
    const closed = tickets.filter((t) => t.status === "closed").length;
    const urgent = tickets.filter((t) => t.priority === "urgent" && !isTicketHideable(t.status)).length;
    return { total, submitted, open, inProgress, waiting, resolved, closed, urgent };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const list = tickets.filter((t) => {
      if (!includeHidden && t.hiddenByCustomer) return false;
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (categoryFilter !== "all" && t.category !== categoryFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (shopFilter === "admin_only" && t.shopId) return false;
      if (shopFilter !== "all" && shopFilter !== "admin_only" && t.shopId !== shopFilter) return false;
      if (dateRange !== "all" && t.createdAtIso) {
        const ageMs = now - new Date(t.createdAtIso).getTime();
        const limitMs =
          dateRange === "today"
            ? 24 * 60 * 60 * 1000
            : dateRange === "7d"
            ? 7 * 24 * 60 * 60 * 1000
            : 30 * 24 * 60 * 60 * 1000;
        if (ageMs > limitMs) return false;
      }
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        (t.customerName || "").toLowerCase().includes(q) ||
        (t.customerEmail || "").toLowerCase().includes(q) ||
        (t.orderId || "").toLowerCase().includes(q) ||
        (t.orderShortRef || "").toLowerCase().includes(q) ||
        (t.shopName || "").toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      if (sortBy === "oldest") {
        return String(a.createdAtIso || "").localeCompare(String(b.createdAtIso || ""));
      }
      if (sortBy === "newest") {
        return String(b.createdAtIso || "").localeCompare(String(a.createdAtIso || ""));
      }
      return String(b.latestActivityAtIso || b.createdAtIso || "").localeCompare(
        String(a.latestActivityAtIso || a.createdAtIso || "")
      );
    });
  }, [tickets, search, statusFilter, categoryFilter, priorityFilter, shopFilter, dateRange, includeHidden, sortBy]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.ticketId === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(text);
      showToast("Copied Ticket ID", "success");
      setTimeout(() => setCopiedId((p) => (p === text ? null : p)), 2000);
    } catch {
      showToast("Could not copy automatically", "info");
    }
  };

  const handleStatusChange = async (
    updates: {
      status?: SupportStatus;
      priority?: SupportPriority;
      isEscalated?: boolean;
      note?: string;
    }
  ) => {
    if (!user || !selectedTicket || updatingMeta) return;
    setUpdatingMeta(true);
    try {
      await adminUpdateSupportTicket(user, adminName, selectedTicket, updates);
      showToast("Ticket updated", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not update ticket.", "error");
    } finally {
      setUpdatingMeta(false);
    }
  };

  const handleAttachReply = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (replyAttachments.length >= 3) {
      showToast("Maximum 3 attachments per reply.", "error");
      return;
    }
    setUploadingReplyFile(true);
    try {
      const next: SupportAttachment[] = [];
      for (const file of Array.from(files).slice(0, 3 - replyAttachments.length)) {
        next.push(await prepareAttachmentFromFile(file));
      }
      setReplyAttachments((prev) => [...prev, ...next].slice(0, 3));
    } catch (err: any) {
      showToast(err?.message || "Could not attach file.", "error");
    } finally {
      setUploadingReplyFile(false);
      if (replyFileRef.current) replyFileRef.current.value = "";
    }
  };

  const handleSendAdminReply = async (e: React.FormEvent, forcedStatus?: SupportStatus) => {
    e.preventDefault();
    if (!user || !selectedTicket || sendingReply) return;
    if (replyText.trim().length < 2 && replyAttachments.length === 0) {
      showToast("Enter a reply message or attach a file.", "error");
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
        nextStatus: forcedStatus || (replyNextStatus || undefined),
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

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTicket || savingNote || !noteBody.trim()) return;
    setSavingNote(true);
    try {
      await adminAddInternalNote(user, adminName, selectedTicket, noteBody);
      setNoteBody("");
      showToast("Private internal note saved", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not save note.", "error");
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingFaq) return;
    if (faqQuestion.trim().length < 5 || faqAnswer.trim().length < 5) {
      showToast("Question and answer must be at least 5 characters.", "error");
      return;
    }
    setSavingFaq(true);
    try {
      await adminSaveFaq({
        faqId: faqEditingId || undefined,
        category: faqCategory,
        question: faqQuestion,
        answer: faqAnswer,
        questionTe: faqQuestionTe,
        answerTe: faqAnswerTe,
        isActive: faqActive,
      });
      setFaqEditingId(null);
      setFaqQuestion("");
      setFaqAnswer("");
      setFaqQuestionTe("");
      setFaqAnswerTe("");
      setFaqActive(true);
      showToast("FAQ saved", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not save FAQ.", "error");
    } finally {
      setSavingFaq(false);
    }
  };

  const handleSeedDefaultFaqs = async () => {
    if (seedingFaqs) return;
    setSeedingFaqs(true);
    try {
      for (const f of DEFAULT_SUPPORT_FAQS) {
        await adminSaveFaq({
          faqId: f.faqId,
          category: f.category,
          question: f.question,
          answer: f.answer,
          questionTe: f.questionTe,
          answerTe: f.answerTe,
          isActive: true,
        });
      }
      showToast("Loaded all 10 VillageMart FAQs into Help Center.", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not seed FAQs.", "error");
    } finally {
      setSeedingFaqs(false);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingTpl) return;
    if (!tplTitle.trim() || tplBody.trim().length < 5) {
      showToast("Enter a template title and message (min 5 characters).", "error");
      return;
    }
    setSavingTpl(true);
    try {
      await adminSaveTemplate({
        templateId: tplEditingId || undefined,
        title: tplTitle,
        category: tplCategory,
        body: tplBody,
      });
      setTplEditingId(null);
      setTplTitle("");
      setTplBody("");
      showToast("Reply template saved", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not save template.", "error");
    } finally {
      setSavingTpl(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      await adminSaveSupportSettings(settingsDraft);
      showToast("Support settings updated", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not save settings.", "error");
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white px-5 sm:px-8 py-6 shadow-[0_20px_46px_-24px_rgba(21,20,18,0.65)]">
        <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-amber-400/14 blur-3xl" />
        <div className="relative flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-amber-300 font-semibold">
              <Headphones size={13} />
              <span>VillageMart Support Operations</span>
            </div>
            <h1
              className="text-2xl sm:text-3xl font-bold tracking-tight"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              Customer Support Center
            </h1>
            <p className="text-xs sm:text-sm text-stone-300">
              Manage customer tickets, private admin notes, FAQs, reply templates, and audit history.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 bg-white/10 p-1 rounded-2xl border border-white/10 shrink-0">
            {(
              [
                { id: "tickets", label: "Tickets", icon: MessageSquare },
                { id: "faqs", label: "FAQs", icon: BookOpen },
                { id: "templates", label: "Templates", icon: FileText },
                { id: "settings", label: "Settings", icon: Settings },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap",
                    tab === item.id
                      ? "bg-amber-300 text-[#151412]"
                      : "text-stone-200 hover:bg-white/10"
                  )}
                >
                  <Icon size={14} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 8 Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {[
          { label: "Total", value: kpis.total, color: "text-stone-900" },
          { label: "New", value: kpis.submitted, color: "text-sky-700" },
          { label: "Open", value: kpis.open, color: "text-indigo-700" },
          { label: "In Progress", value: kpis.inProgress, color: "text-amber-700" },
          { label: "Waiting", value: kpis.waiting, color: "text-orange-700" },
          { label: "Resolved", value: kpis.resolved, color: "text-emerald-700" },
          { label: "Closed", value: kpis.closed, color: "text-stone-600" },
          { label: "Urgent", value: kpis.urgent, color: "text-rose-700" },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white rounded-2xl border border-stone-200/90 p-3.5 text-center shadow-xs"
          >
            <p className="text-[11px] font-semibold text-stone-500">{card.label}</p>
            <p
              className={cn("text-2xl font-bold tabular-nums mt-0.5", card.color)}
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* ============================================================ */}
      {/* TICKETS TAB                                                  */}
      {/* ============================================================ */}
      {tab === "tickets" && (
        <div className="space-y-4">
          {/* Filters Toolbar */}
          <div className="bg-white rounded-2xl border border-stone-200/90 p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <div className="md:col-span-4 relative">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Ticket ID, customer, subject, order..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs sm:text-sm outline-none focus:border-orange-500"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="md:col-span-2 px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs font-medium outline-none"
              >
                <option value="all">All Statuses</option>
                {(Object.keys(SUPPORT_STATUS_META) as SupportStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {SUPPORT_STATUS_META[st].labelEn}
                  </option>
                ))}
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="md:col-span-2 px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs font-medium outline-none"
              >
                <option value="all">All Categories</option>
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.labelEn}
                  </option>
                ))}
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="md:col-span-2 px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs font-medium outline-none"
              >
                <option value="all">All Priorities</option>
                {(["low", "medium", "high", "urgent"] as SupportPriority[]).map((p) => (
                  <option key={p} value={p}>
                    {SUPPORT_PRIORITY_META[p].labelEn}
                  </option>
                ))}
              </select>
              <select
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
                className="md:col-span-2 px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs font-medium outline-none"
              >
                <option value="all">All Dates</option>
                <option value="today">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
              <label className="inline-flex items-center gap-2 font-medium text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHidden}
                  onChange={(e) => setIncludeHidden(e.target.checked)}
                  className="rounded border-stone-300 accent-orange-600"
                />
                <span>Include tickets hidden by customer</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-stone-500">Shop:</span>
                <select
                  value={shopFilter}
                  onChange={(e) => setShopFilter(e.target.value)}
                  className="px-2.5 py-1 rounded-lg bg-[#faf9f6] border border-stone-200 font-semibold outline-none max-w-[180px]"
                >
                  <option value="all">All Shops & Admin</option>
                  <option value="admin_only">Admin Only (No Shop)</option>
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || s.id}
                    </option>
                  ))}
                </select>
                <span className="text-stone-500 ml-1">Sort:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="px-2.5 py-1 rounded-lg bg-[#faf9f6] border border-stone-200 font-semibold outline-none"
                >
                  <option value="activity">Latest Activity</option>
                  <option value="newest">Newest Created</option>
                  <option value="oldest">Oldest First</option>
                </select>
              </div>
            </div>
          </div>

          {ticketsError && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center gap-2">
              <AlertCircle size={17} />
              <span>{ticketsError}</span>
            </div>
          )}

          {/* Split Queue + Detail Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Queue List */}
            <div
              className={cn(
                "lg:col-span-5 bg-white rounded-3xl border border-stone-200/90 overflow-hidden",
                selectedTicketId ? "hidden lg:block" : "block"
              )}
            >
              <div className="px-4 py-3 bg-[#faf9f6] border-b border-stone-100 flex items-center justify-between text-xs font-semibold text-stone-600">
                <span>Support Queue</span>
                <span className="tabular-nums">{filteredTickets.length} tickets</span>
              </div>

              {loadingTickets ? (
                <div className="p-10 flex items-center justify-center gap-2 text-sm text-stone-500">
                  <Loader2 size={17} className="animate-spin text-orange-600" />
                  <span>Loading tickets...</span>
                </div>
              ) : filteredTickets.length === 0 ? (
                <div className="p-10 text-center text-sm text-stone-500">
                  No tickets match your current filters.
                </div>
              ) : (
                <div className="divide-y divide-stone-100 max-h-[680px] overflow-y-auto">
                  {filteredTickets.map((t) => {
                    const active = t.ticketId === selectedTicketId;
                    const sm = SUPPORT_STATUS_META[t.status];
                    const pm = SUPPORT_PRIORITY_META[t.priority];
                    return (
                      <button
                        key={t.ticketId}
                        type="button"
                        onClick={() => {
                          setSelectedTicketId(t.ticketId);
                          setDetailSubTab("conversation");
                        }}
                        className={cn(
                          "w-full text-left p-4 space-y-2 transition-colors",
                          active ? "bg-orange-50/70 border-l-4 border-l-orange-600" : "hover:bg-stone-50"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-bold text-stone-900 bg-stone-100 px-1.5 py-0.5 rounded">
                              {t.ticketNumber}
                            </span>
                            {t.isEscalated && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-600 text-white">
                                ESCALATED
                              </span>
                            )}
                            {t.hiddenByCustomer && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-800 text-amber-200">
                                <EyeOff size={10} />
                                Hidden by customer
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-stone-400 tabular-nums shrink-0">
                            {formatSupportDateTime(t.latestActivityAtIso || t.createdAtIso)}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-stone-900 line-clamp-1">{t.subject}</p>
                        <p className="text-xs text-stone-500 truncate">
                          {t.customerName || "Customer"} · {CATEGORY_MAP[t.category]?.labelEn}
                          {t.orderShortRef ? ` · Order ${t.orderShortRef}` : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[10px] font-bold border",
                              sm.badgeClass
                            )}
                          >
                            {sm.labelEn}
                          </span>
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[10px] font-bold border",
                              pm.badgeClass
                            )}
                          >
                            {pm.labelEn}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Detail Workspace */}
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
                    Select a ticket to view & manage
                  </p>
                  <p className="text-xs">
                    Reply to customers, update statuses, write private notes, or inspect audit logs.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-stone-100">
                  {/* Top Ticket Controls */}
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedTicketId(null)}
                          className="lg:hidden inline-flex items-center gap-1 text-xs font-semibold text-stone-600 mb-1"
                        >
                          <ArrowLeft size={14} />
                          Back to queue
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
                          {selectedTicket.hiddenByCustomer && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-stone-900 text-amber-300">
                              <EyeOff size={12} />
                              Hidden by customer (preserved)
                            </span>
                          )}
                          {selectedTicket.rating && (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              <Star size={12} className="fill-amber-400 text-amber-400" />
                              {selectedTicket.rating}/5
                            </span>
                          )}
                        </div>
                        <h2
                          className="text-lg sm:text-xl font-bold text-stone-900 leading-snug"
                          style={{ fontFamily: "'Fraunces', Georgia, serif" }}
                        >
                          {selectedTicket.subject}
                        </h2>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                          <span className="font-semibold text-stone-900">
                            {selectedTicket.customerName}
                          </span>
                          <span>{selectedTicket.customerEmail}</span>
                          {selectedTicket.customerPhone && <span>{selectedTicket.customerPhone}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Description & Linked Order */}
                    <div className="rounded-2xl bg-[#faf9f6] border border-stone-200/80 p-4 space-y-3">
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
                        {selectedTicket.shopName && <span>· {selectedTicket.shopName}</span>}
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
                        viewerRole="admin"
                      />
                    )}

                    {/* Status, Priority, Escalation & Quick Actions */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[11px] font-bold text-stone-500 block mb-1">
                          Status
                        </label>
                        <select
                          disabled={updatingMeta}
                          value={selectedTicket.status}
                          onChange={(e) =>
                            handleStatusChange({ status: e.target.value as SupportStatus })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white border border-stone-200 text-xs font-semibold outline-none focus:border-orange-500"
                        >
                          {(Object.keys(SUPPORT_STATUS_META) as SupportStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {SUPPORT_STATUS_META[st].labelEn}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-stone-500 block mb-1">
                          Priority
                        </label>
                        <select
                          disabled={updatingMeta}
                          value={selectedTicket.priority}
                          onChange={(e) =>
                            handleStatusChange({ priority: e.target.value as SupportPriority })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white border border-stone-200 text-xs font-semibold outline-none focus:border-orange-500"
                        >
                          {(["low", "medium", "high", "urgent"] as SupportPriority[]).map((p) => (
                            <option key={p} value={p}>
                              {SUPPORT_PRIORITY_META[p].labelEn}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          disabled={updatingMeta}
                          onClick={() =>
                            handleStatusChange({ isEscalated: !selectedTicket.isEscalated })
                          }
                          className={cn(
                            "w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors",
                            selectedTicket.isEscalated
                              ? "bg-rose-600 text-white border-rose-600"
                              : "bg-white text-stone-700 border-stone-200 hover:border-rose-300"
                          )}
                        >
                          <AlertTriangle size={13} />
                          <span>{selectedTicket.isEscalated ? "Escalated" : "Escalate"}</span>
                        </button>
                      </div>
                    </div>

                    {/* Route / Assign to Particular Shop Owner */}
                    <div className="rounded-2xl bg-emerald-50/60 border border-emerald-200/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="text-xs">
                        <p className="font-bold text-emerald-900">Routed To (Shop Owner)</p>
                        <p className="text-[11px] text-emerald-800">
                          {selectedTicket.shopName
                            ? `Visible to ${selectedTicket.shopName} & Admin`
                            : "Admin Support only — assign a shop owner below to share"}
                        </p>
                      </div>
                      <select
                        disabled={updatingMeta}
                        value={selectedTicket.shopId || ""}
                        onChange={async (e) => {
                          if (!user || updatingMeta) return;
                          const nextId = e.target.value;
                          setUpdatingMeta(true);
                          try {
                            if (!nextId) {
                              await adminAssignTicketToShop(user, adminName, selectedTicket, null);
                              showToast("Returned ticket to Admin Support", "info");
                            } else {
                              const shopObj = shops.find((s) => s.id === nextId);
                              if (shopObj) {
                                await adminAssignTicketToShop(user, adminName, selectedTicket, {
                                  shopId: shopObj.id,
                                  shopName: String(shopObj.name || "Village Shop"),
                                  shopOwnerUid: String(shopObj.ownerUid || shopObj.id),
                                });
                                showToast(`Ticket sent to ${shopObj.name || "shop owner"}`, "success");
                              }
                            }
                          } catch (err: any) {
                            showToast(err?.message || "Could not route ticket.", "error");
                          } finally {
                            setUpdatingMeta(false);
                          }
                        }}
                        className="px-3 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-semibold outline-none focus:border-emerald-600"
                      >
                        <option value="">Admin Support Only</option>
                        {shops.map((s) => (
                          <option key={s.id} value={s.id}>
                            Send to: {s.name || s.id}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {selectedTicket.status !== "resolved" && (
                        <button
                          type="button"
                          disabled={updatingMeta}
                          onClick={() => handleStatusChange({ status: "resolved" })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                        >
                          <CheckCircle2 size={13} />
                          Mark Resolved
                        </button>
                      )}
                      {selectedTicket.status !== "closed" && (
                        <button
                          type="button"
                          disabled={updatingMeta}
                          onClick={() => handleStatusChange({ status: "closed" })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-800 hover:bg-stone-900 text-white text-xs font-semibold"
                        >
                          Close Ticket
                        </button>
                      )}
                      {isTicketHideable(selectedTicket.status) && (
                        <button
                          type="button"
                          disabled={updatingMeta}
                          onClick={() => handleStatusChange({ status: "in_progress", note: "Reopened by admin" })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold"
                        >
                          <RotateCcw size={13} />
                          Reopen
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Detail Sub-tabs */}
                  <div className="px-5 flex gap-4 bg-[#faf9f6] text-xs font-bold overflow-x-auto">
                    {(
                      [
                        { id: "conversation", label: `Conversation (${messages.length})` },
                        { id: "notes", label: `Private Notes (${notes.length})` },
                        { id: "history", label: `Audit History (${logs.length})` },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setDetailSubTab(st.id)}
                        className={cn(
                          "py-3 border-b-2 whitespace-nowrap transition-colors",
                          detailSubTab === st.id
                            ? "border-orange-600 text-orange-700"
                            : "border-transparent text-stone-500 hover:text-stone-800"
                        )}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  {/* Conversation & Reply Composer */}
                  {detailSubTab === "conversation" && (
                    <div className="p-5 space-y-4">
                      <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                        {messages.length === 0 ? (
                          <p className="text-xs text-stone-500 text-center py-4 bg-[#faf9f6] rounded-xl">
                            No messages yet. Send the first response below.
                          </p>
                        ) : (
                          messages.map((m) => {
                            const isAdm = m.senderRole === "admin";
                            const isShop = m.senderRole === "shopkeeper";
                            return (
                              <div
                                key={m.messageId}
                                className={cn("flex", isAdm ? "justify-end" : "justify-start")}
                              >
                                <div
                                  className={cn(
                                    "max-w-[85%] rounded-2xl px-4 py-3 space-y-2 border",
                                    isAdm
                                      ? "bg-[#151412] border-[#151412] text-white"
                                      : isShop
                                      ? "bg-emerald-50 border-emerald-200 text-stone-900"
                                      : "bg-[#faf9f6] border-stone-200 text-stone-900"
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-4 text-[11px]">
                                    <span
                                      className={cn(
                                        "font-bold",
                                        isAdm
                                          ? "text-amber-300"
                                          : isShop
                                          ? "text-emerald-800"
                                          : "text-orange-700"
                                      )}
                                    >
                                      {isAdm
                                        ? m.senderName || "Support"
                                        : isShop
                                        ? `${m.senderName || "Shop Owner"} (Shop Owner)`
                                        : m.senderName || "Customer"}
                                    </span>
                                    <span
                                      className={cn(
                                        "tabular-nums",
                                        isAdm ? "text-zinc-400" : "text-stone-400"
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

                      <form onSubmit={(e) => handleSendAdminReply(e)} className="space-y-3 pt-3 border-t border-stone-100">
                        {templates.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-bold text-stone-500">Template:</span>
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                const tpl = templates.find((x) => x.templateId === e.target.value);
                                if (tpl) setReplyText(tpl.body);
                                e.target.value = "";
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#faf9f6] border border-stone-200 text-xs outline-none"
                            >
                              <option value="">Insert saved reply...</option>
                              {templates.map((tpl) => (
                                <option key={tpl.templateId} value={tpl.templateId}>
                                  {tpl.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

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
                              onChange={(e) => handleAttachReply(e.target.files)}
                            />
                            <button
                              type="button"
                              disabled={uploadingReplyFile || replyAttachments.length >= 3}
                              onClick={() => replyFileRef.current?.click()}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:border-orange-400"
                            >
                              {uploadingReplyFile ? (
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
                              onClick={(e) => handleSendAdminReply(e, "waiting_for_customer")}
                              className="px-3 py-2 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-semibold"
                            >
                              Request Info
                            </button>
                            <button
                              type="submit"
                              disabled={sendingReply || uploadingReplyFile}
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
                    </div>
                  )}

                  {/* Private Admin-Only Notes */}
                  {detailSubTab === "notes" && (
                    <div className="p-5 space-y-4">
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs font-medium text-amber-900 flex items-center gap-2">
                        <Lock size={14} className="shrink-0" />
                        <span>Internal notes are strictly Admin-only and never shown to customers.</span>
                      </div>
                      <form onSubmit={handleAddInternalNote} className="space-y-2.5">
                        <textarea
                          rows={3}
                          value={noteBody}
                          onChange={(e) => setNoteBody(e.target.value)}
                          maxLength={2000}
                          placeholder="Add an internal investigation note..."
                          className="w-full px-3.5 py-2.5 rounded-2xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-amber-500"
                        />
                        <button
                          type="submit"
                          disabled={savingNote || !noteBody.trim()}
                          className="px-4 py-2 rounded-xl bg-[#151412] hover:bg-stone-800 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {savingNote ? "Saving..." : "Save Private Note"}
                        </button>
                      </form>
                      <div className="space-y-2.5">
                        {notes.length === 0 ? (
                          <p className="text-xs text-stone-500">No internal notes recorded yet.</p>
                        ) : (
                          notes.map((n) => (
                            <div
                              key={n.noteId}
                              className="rounded-2xl bg-amber-50/50 border border-amber-200/80 p-3.5 space-y-1"
                            >
                              <div className="flex justify-between text-[11px]">
                                <span className="font-bold text-amber-900">{n.authorName}</span>
                                <span className="text-stone-500 tabular-nums">
                                  {formatSupportDateTime(n.createdAtIso)}
                                </span>
                              </div>
                              <p className="text-sm text-stone-800 whitespace-pre-wrap">{n.body}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {/* Audit Activity History */}
                  {detailSubTab === "history" && (
                    <div className="p-5 space-y-2">
                      {logs.length === 0 ? (
                        <p className="text-xs text-stone-500">No activity logs found.</p>
                      ) : (
                        <div className="divide-y divide-stone-100">
                          {logs.map((l) => (
                            <div key={l.logId} className="py-3 flex flex-wrap justify-between gap-2 text-xs">
                              <div>
                                <span className="font-bold text-stone-900">{l.actorName}</span>{" "}
                                <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 ml-1">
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
        </div>
      )}

      {/* ============================================================ */}
      {/* FAQS MANAGEMENT TAB                                          */}
      {/* ============================================================ */}
      {tab === "faqs" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveFaq}
            className="lg:col-span-5 bg-white rounded-3xl border border-stone-200 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-stone-900">
                {faqEditingId ? "Edit FAQ" : "Add New FAQ"}
              </h2>
              {faqEditingId && (
                <button
                  type="button"
                  onClick={() => {
                    setFaqEditingId(null);
                    setFaqQuestion("");
                    setFaqAnswer("");
                    setFaqQuestionTe("");
                    setFaqAnswerTe("");
                  }}
                  className="text-xs font-semibold text-stone-500 hover:text-stone-900"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <select
              value={faqCategory}
              onChange={(e) => setFaqCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs font-semibold"
            >
              {SUPPORT_FAQ_CATEGORIES.filter((c) => c.id !== "all").map((c) => (
                <option key={c.id} value={c.id}>
                  {c.labelEn}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              maxLength={240}
              value={faqQuestion}
              onChange={(e) => setFaqQuestion(e.target.value)}
              placeholder="Question (English)"
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
            <textarea
              rows={3}
              required
              maxLength={2000}
              value={faqAnswer}
              onChange={(e) => setFaqAnswer(e.target.value)}
              placeholder="Answer (English)"
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
            <input
              type="text"
              maxLength={240}
              value={faqQuestionTe}
              onChange={(e) => setFaqQuestionTe(e.target.value)}
              placeholder="Question (Telugu - optional)"
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
            <textarea
              rows={2}
              maxLength={2000}
              value={faqAnswerTe}
              onChange={(e) => setFaqAnswerTe(e.target.value)}
              placeholder="Answer (Telugu - optional)"
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                checked={faqActive}
                onChange={(e) => setFaqActive(e.target.checked)}
                className="accent-orange-600"
              />
              Published & visible to customers
            </label>
            <button
              type="submit"
              disabled={savingFaq}
              className="w-full py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {savingFaq ? "Saving..." : faqEditingId ? "Update FAQ" : "Save FAQ"}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white rounded-3xl border border-stone-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-stone-900">
                Help Center Articles ({faqs.length})
              </h2>
              {faqs.length === 0 && (
                <button
                  type="button"
                  disabled={seedingFaqs}
                  onClick={handleSeedDefaultFaqs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold"
                >
                  {seedingFaqs ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  Seed 10 Default FAQs
                </button>
              )}
            </div>
            {faqs.length === 0 ? (
              <p className="text-xs text-stone-500 py-6 text-center">
                No custom FAQs saved yet. Customers currently see VillageMart's built-in default help
                articles. Click "Seed 10 Default FAQs" to edit them directly.
              </p>
            ) : (
              <div className="divide-y divide-stone-100">
                {faqs.map((f) => (
                  <div key={f.faqId} className="py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-bold text-stone-900">{f.question}</p>
                      <p className="text-xs text-stone-600 line-clamp-2">{f.answer}</p>
                      <p className="text-[11px] text-stone-400">
                        {f.category} · {f.isActive ? "Published" : "Hidden"} · 👍{" "}
                        {f.helpfulCount || 0} / 👎 {f.notHelpfulCount || 0}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setFaqEditingId(f.faqId);
                          setFaqCategory(f.category);
                          setFaqQuestion(f.question);
                          setFaqAnswer(f.answer);
                          setFaqQuestionTe(f.questionTe || "");
                          setFaqAnswerTe(f.answerTe || "");
                          setFaqActive(f.isActive !== false);
                        }}
                        className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                        aria-label="Edit FAQ"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setFaqDeleteTarget(f)}
                        className="p-2 rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Delete FAQ"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* SAVED REPLY TEMPLATES TAB                                    */}
      {/* ============================================================ */}
      {tab === "templates" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveTemplate}
            className="lg:col-span-5 bg-white rounded-3xl border border-stone-200 p-5 space-y-3.5"
          >
            <h2 className="text-base font-bold text-stone-900">
              {tplEditingId ? "Edit Template" : "Create Reply Template"}
            </h2>
            <input
              type="text"
              required
              maxLength={120}
              value={tplTitle}
              onChange={(e) => setTplTitle(e.target.value)}
              placeholder="Template title (e.g., Request UTR Screenshot)"
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
            <select
              value={tplCategory}
              onChange={(e) => setTplCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-xs font-semibold"
            >
              {SUPPORT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.labelEn}
                </option>
              ))}
            </select>
            <textarea
              rows={4}
              required
              maxLength={2000}
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              placeholder="Standard response text..."
              className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={savingTpl}
                className="flex-1 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold"
              >
                {savingTpl ? "Saving..." : tplEditingId ? "Update Template" : "Save Template"}
              </button>
              {tplEditingId && (
                <button
                  type="button"
                  onClick={() => {
                    setTplEditingId(null);
                    setTplTitle("");
                    setTplBody("");
                  }}
                  className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 bg-white rounded-3xl border border-stone-200 p-5 space-y-3">
            <h2 className="text-base font-bold text-stone-900">
              Saved Reply Templates ({templates.length})
            </h2>
            {templates.length === 0 ? (
              <p className="text-xs text-stone-500 py-6 text-center">
                No templates created yet. Saved replies make ticket responses faster.
              </p>
            ) : (
              <div className="divide-y divide-stone-100">
                {templates.map((tpl) => (
                  <div key={tpl.templateId} className="py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-bold text-stone-900">{tpl.title}</p>
                      <p className="text-xs text-stone-600 whitespace-pre-wrap">{tpl.body}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTplEditingId(tpl.templateId);
                          setTplTitle(tpl.title);
                          setTplCategory(tpl.category);
                          setTplBody(tpl.body);
                        }}
                        className="p-2 rounded-lg text-stone-500 hover:bg-stone-100"
                        aria-label="Edit template"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setTplDeleteTarget(tpl)}
                        className="p-2 rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Delete template"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* SUPPORT SETTINGS TAB                                         */}
      {/* ============================================================ */}
      {tab === "settings" && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-2xl bg-white rounded-3xl border border-stone-200 p-6 space-y-5"
        >
          <div>
            <h2 className="text-lg font-bold text-stone-900">Support Center Settings</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Optional response-time notice shown on the customer support banner (leave blank to
              hide).
            </p>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-stone-700">
              Response Target Note (English, optional)
            </label>
            <input
              type="text"
              maxLength={200}
              value={settingsDraft.responseTargetText}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, responseTargetText: e.target.value }))
              }
              placeholder="e.g., Support hours: 9 AM – 8 PM IST"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-stone-700">
              Response Target Note (Telugu, optional)
            </label>
            <input
              type="text"
              maxLength={200}
              value={settingsDraft.responseTargetTextTe}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, responseTargetTextTe: e.target.value }))
              }
              placeholder="ఉదా: సహాయ సమయాలు: ఉదయం 9 – రాత్రి 8"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <label className="flex items-center gap-2.5 text-xs font-semibold text-stone-800">
              <input
                type="checkbox"
                checked={settingsDraft.enableCustomerReopen}
                onChange={(e) =>
                  setSettingsDraft((p) => ({ ...p, enableCustomerReopen: e.target.checked }))
                }
                className="accent-orange-600"
              />
              Allow customers to reopen resolved tickets
            </label>
            <div className="space-y-1">
              <label className="text-xs font-bold text-stone-700 block">
                Reopen window (days; 0 = unlimited)
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={settingsDraft.allowReopenWindowDays}
                onChange={(e) =>
                  setSettingsDraft((p) => ({
                    ...p,
                    allowReopenWindowDays: Number(e.target.value) || 0,
                  }))
                }
                className="w-full px-3 py-2 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors disabled:opacity-60"
          >
            {savingSettings ? "Saving..." : "Save Settings"}
          </button>
        </form>
      )}

      {/* Delete Confirm Modals */}
      {faqDeleteTarget && (
        <div
          className="fixed inset-0 z-[95] bg-[#151412]/60 flex items-center justify-center p-4"
          onClick={() => setFaqDeleteTarget(null)}
        >
          <div
            className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 border border-stone-200"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-stone-900">Delete FAQ article?</h3>
            <p className="text-xs text-stone-600">{faqDeleteTarget.question}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFaqDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminDeleteFaq(faqDeleteTarget.faqId);
                    showToast("FAQ deleted", "info");
                  } catch (err: any) {
                    showToast(err?.message || "Could not delete FAQ", "error");
                  } finally {
                    setFaqDeleteTarget(null);
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {tplDeleteTarget && (
        <div
          className="fixed inset-0 z-[95] bg-[#151412]/60 flex items-center justify-center p-4"
          onClick={() => setTplDeleteTarget(null)}
        >
          <div
            className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 border border-stone-200"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-stone-900">Delete reply template?</h3>
            <p className="text-xs text-stone-600">{tplDeleteTarget.title}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTplDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminDeleteTemplate(tplDeleteTarget.templateId);
                    showToast("Template deleted", "info");
                  } catch (err: any) {
                    showToast(err?.message || "Could not delete template", "error");
                  } finally {
                    setTplDeleteTarget(null);
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <SupportImageLightbox
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
