import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Headphones,
  LifeBuoy,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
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
  SUPPORT_COPY,
  SUPPORT_FAQ_CATEGORIES,
  SUPPORT_PRIORITY_META,
  SUPPORT_STATUS_META,
  SUPPORT_TIMELINE_ORDER,
  SupportActivityLogDoc,
  SupportAttachment,
  SupportCategoryId,
  SupportContextType,
  SupportFaqDoc,
  SupportLang,
  SupportMessageDoc,
  SupportOrderSnapshot,
  SupportPaymentSnapshot,
  SupportPriority,
  SupportSettingsDoc,
  SupportTicketDoc,
  createSupportTicket,
  detectDuplicateTickets,
  fetchSupportContextApi,
  formatBytes,
  formatSupportDateTime,
  hideResolvedTicketForCustomer,
  isTicketHideable,
  prepareAttachmentFromFile,
  prepareSupportTicketApi,
  rateResolvedTicket,
  reopenSupportTicket,
  sendSupportReply,
  suggestCategoryLocal,
  validateSupportReplyApi,
  voteFaqHelpful,
} from "../../lib/supportService";
import {
  SupportAttachmentGallery,
  SupportCategoryIcon,
  SupportImageLightbox,
  SupportLinkedContextCards,
} from "./SupportShared";

type SupportView = "home" | "create" | "detail" | "created";
type TicketListFilter = "all" | "open" | "waiting" | "resolved";

function makeIdempotencyKey() {
  return `supp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function CustomerSupportCenter() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [lang, setLang] = useState<SupportLang>("en");
  const copy = SUPPORT_COPY[lang];

  const [view, setView] = useState<SupportView>("home");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [createdTicket, setCreatedTicket] = useState<SupportTicketDoc | null>(null);

  // Live Firestore state
  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [dbFaqs, setDbFaqs] = useState<SupportFaqDoc[]>([]);
  const [settings, setSettings] = useState<SupportSettingsDoc>(DEFAULT_SUPPORT_SETTINGS);
  const [messages, setMessages] = useState<SupportMessageDoc[]>([]);
  const [activityLogs, setActivityLogs] = useState<SupportActivityLogDoc[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [errorTickets, setErrorTickets] = useState<string | null>(null);

  // Filters & search
  const [ticketSearch, setTicketSearch] = useState("");
  const [ticketFilter, setTicketFilter] = useState<TicketListFilter>("all");
  const [faqSearch, setFaqSearch] = useState("");
  const [faqCategory, setFaqCategory] = useState("all");
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [votedFaqs, setVotedFaqs] = useState<Record<string, "up" | "down">>({});

  // Create form state
  const [category, setCategory] = useState<SupportCategoryId>("order_issues");
  const [priority, setPriority] = useState<SupportPriority>("medium");
  const [contextType, setContextType] = useState<SupportContextType>("general");
  const [orderId, setOrderId] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const [attachedOrderSnapshot, setAttachedOrderSnapshot] = useState<SupportOrderSnapshot | null>(null);
  const [attachedPaymentSnapshot, setAttachedPaymentSnapshot] = useState<SupportPaymentSnapshot | null>(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);
  const [selectedShopId, setSelectedShopId] = useState("");
  const [productName, setProductName] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [attachments, setAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [idemKey, setIdeKey] = useState<string>(makeIdempotencyKey);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastHandledDeepLinkRef = useRef<string>("");

  // Reply state
  const [replyText, setReplyText] = useState("");
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingReplyFile, setUploadingReplyFile] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const replyFileRef = useRef<HTMLInputElement | null>(null);

  // Reopen & Rating & Hide modal state
  const [showReopenBox, setShowReopenBox] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [reopening, setReopening] = useState(false);
  const [ratingDraft, setRatingDraft] = useState<number>(0);
  const [ratingFeedback, setRatingFeedback] = useState("");
  const [savingRating, setSavingRating] = useState(false);
  const [hideTarget, setHideTarget] = useState<SupportTicketDoc | null>(null);
  const [hidingTicket, setHidingTicket] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<SupportAttachment | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.phone && !contactPhone) {
      setContactPhone(String(profile.phone));
    }
  }, [profile?.phone]);

  // Auto-open existing Create Ticket form when launched via Order or Payment Help icon
  useEffect(() => {
    const paramOrderId = (searchParams.get("orderId") || "").trim();
    const paramPaymentId = (searchParams.get("paymentId") || "").trim();
    if (!user || (!paramOrderId && !paramPaymentId)) return;

    const key = paramPaymentId ? `pay:${paramPaymentId}` : `ord:${paramOrderId}`;
    if (lastHandledDeepLinkRef.current === key) return;
    lastHandledDeepLinkRef.current = key;

    let active = true;
    setView("create");
    setFormError(null);
    setContextError(null);
    setContextLoading(true);
    setContextType(paramPaymentId ? "payment" : "order");
    setOrderId(paramOrderId);
    setPaymentId(paramPaymentId);
    setAttachedOrderSnapshot(null);
    setAttachedPaymentSnapshot(null);
    setProductName("");
    setSubject("");
    setDescription("");
    setAttachments([]);
    setIdeKey(makeIdempotencyKey());
    if (profile?.phone) setContactPhone(String(profile.phone));
    window.scrollTo({ top: 0, behavior: "smooth" });

    fetchSupportContextApi(user, {
      ...(paramPaymentId ? { paymentId: paramPaymentId } : { orderId: paramOrderId }),
    })
      .then((res) => {
        if (!active) return;
        setContextType(res.contextType);
        setCategory(res.suggestedCategory);
        setOrderId(res.orderId || "");
        setPaymentId(res.paymentId || "");
        setSelectedShopId(res.shopId || "");
        setAttachedOrderSnapshot(res.orderSnapshot || null);
        setAttachedPaymentSnapshot(res.paymentSnapshot || null);
      })
      .catch((err: any) => {
        if (!active) return;
        setContextError(
          err?.message ||
            "This order or payment could not be attached for instant support."
        );
      })
      .finally(() => {
        if (active) setContextLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, searchParams]);

  // Subscribe to caller's tickets
  useEffect(() => {
    if (!user) {
      setTickets([]);
      setLoadingTickets(false);
      return;
    }
    setLoadingTickets(true);
    setErrorTickets(null);
    const q = query(
      collection(db, "supportTickets"),
      where("customerId", "==", user.uid),
      limit(100)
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
        setLoadingTickets(false);
      },
      (err) => {
        console.error("Support tickets listener error:", err);
        setErrorTickets("Could not load your support tickets right now. Please try again.");
        setLoadingTickets(false);
      }
    );
  }, [user?.uid]);

  // Subscribe to caller's own orders (strictly scoped)
  useEffect(() => {
    if (!user) {
      setOrders([]);
      return;
    }
    const q = query(collection(db, "orders"), where("customerId", "==", user.uid), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as any))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() || 0;
            const tb = b.createdAt?.toMillis?.() || 0;
            return tb - ta;
          });
        setOrders(list);
      },
      (err) => {
        console.error("Orders listener error in support:", err);
      }
    );
  }, [user?.uid]);

  // Subscribe to neighborhood shops so customers can route tickets to a specific shop owner
  useEffect(() => {
    if (!user) {
      setShops([]);
      return;
    }
    const q = query(collection(db, "shops"), limit(100));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => {
            if (Boolean(a.isApproved) !== Boolean(b.isApproved)) return a.isApproved ? -1 : 1;
            return String(a.name || "").localeCompare(String(b.name || ""));
          });
        setShops(list);
      },
      (err) => {
        console.error("Shops listener error in support:", err);
      }
    );
  }, [user?.uid]);

  // Subscribe to active FAQs
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "supportFaqs"), limit(100));
    return onSnapshot(
      q,
      (snap) => {
        setDbFaqs(
          snap.docs
            .map((d) => ({ faqId: d.id, ...(d.data() as any) } as SupportFaqDoc))
            .filter((f) => f.isActive !== false)
        );
      },
      (err) => {
        console.error("Support FAQs listener error:", err);
      }
    );
  }, [user?.uid]);

  // Subscribe to Support Settings (configurable response target & reopen window)
  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, "supportSettings", "global"),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as any;
          setSettings({
            settingId: "global",
            responseTargetText: String(data.responseTargetText || ""),
            responseTargetTextTe: String(data.responseTargetTextTe || ""),
            enableCustomerReopen: data.enableCustomerReopen !== false,
            allowReopenWindowDays: Number.isFinite(Number(data.allowReopenWindowDays))
              ? Number(data.allowReopenWindowDays)
              : 7,
          });
        } else {
          setSettings(DEFAULT_SUPPORT_SETTINGS);
        }
      },
      () => {
        setSettings(DEFAULT_SUPPORT_SETTINGS);
      }
    );
  }, [user?.uid]);

  // Active selected ticket (always reads live snapshot)
  const selectedTicket = useMemo(
    () => tickets.find((t) => t.ticketId === selectedTicketId && !t.hiddenByCustomer) || null,
    [tickets, selectedTicketId]
  );

  // Messages & activity for selected ticket
  useEffect(() => {
    if (!user || !selectedTicketId || view !== "detail") {
      setMessages([]);
      setActivityLogs([]);
      return;
    }
    const mq = query(
      collection(db, "supportMessages"),
      where("customerId", "==", user.uid),
      where("ticketId", "==", selectedTicketId),
      limit(150)
    );
    const unsubMsg = onSnapshot(
      mq,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ messageId: d.id, ...(d.data() as any) } as SupportMessageDoc))
          .sort((a, b) => String(a.createdAtIso || "").localeCompare(String(b.createdAtIso || "")));
        setMessages(list);
      },
      (err) => {
        console.error("Support messages listener error:", err);
      }
    );

    const lq = query(
      collection(db, "supportActivityLogs"),
      where("customerId", "==", user.uid),
      where("ticketId", "==", selectedTicketId),
      limit(100)
    );
    const unsubLog = onSnapshot(
      lq,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ logId: d.id, ...(d.data() as any) } as SupportActivityLogDoc))
          .sort((a, b) => String(b.createdAtIso || "").localeCompare(String(a.createdAtIso || "")));
        setActivityLogs(list);
      },
      (err) => {
        console.error("Support logs listener error:", err);
      }
    );

    return () => {
      unsubMsg();
      unsubLog();
    };
  }, [user?.uid, selectedTicketId, view]);

  // Visible tickets (strictly exclude customer-hidden tickets)
  const visibleTickets = useMemo(() => tickets.filter((t) => !t.hiddenByCustomer), [tickets]);

  const filteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return visibleTickets.filter((t) => {
      if (ticketFilter === "open" && isTicketHideable(t.status)) return false;
      if (ticketFilter === "waiting" && t.status !== "waiting_for_customer") return false;
      if (ticketFilter === "resolved" && !isTicketHideable(t.status)) return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        (t.orderId || "").toLowerCase().includes(q) ||
        (t.orderShortRef || "").toLowerCase().includes(q) ||
        (t.productName || "").toLowerCase().includes(q) ||
        CATEGORY_MAP[t.category]?.labelEn.toLowerCase().includes(q)
      );
    });
  }, [visibleTickets, ticketSearch, ticketFilter]);

  const ticketCounts = useMemo(
    () => ({
      all: visibleTickets.length,
      open: visibleTickets.filter((t) => !isTicketHideable(t.status)).length,
      waiting: visibleTickets.filter((t) => t.status === "waiting_for_customer").length,
      resolved: visibleTickets.filter((t) => isTicketHideable(t.status)).length,
    }),
    [visibleTickets]
  );

  // Merge DB FAQs with built-in defaults only if no DB FAQs exist yet
  const allFaqs = useMemo(() => (dbFaqs.length > 0 ? dbFaqs : DEFAULT_SUPPORT_FAQS), [dbFaqs]);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return allFaqs.filter((f) => {
      if (faqCategory !== "all" && f.category !== faqCategory) return false;
      if (!q) return true;
      return (
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q) ||
        (f.questionTe || "").toLowerCase().includes(q) ||
        (f.answerTe || "").toLowerCase().includes(q)
      );
    });
  }, [allFaqs, faqSearch, faqCategory]);

  const categoryFaqs = useMemo(
    () => allFaqs.filter((f) => f.category === category).slice(0, 3),
    [allFaqs, category]
  );

  const selectedOrderDoc = useMemo(
    () => orders.find((o) => o.id === orderId) || null,
    [orders, orderId]
  );

  const orderProducts = useMemo(() => {
    if (!selectedOrderDoc || !Array.isArray(selectedOrderDoc.items)) return [] as string[];
    return Array.from(
      new Set(
        selectedOrderDoc.items
          .map((i: any) => String(i?.name || i?.title || "").trim())
          .filter(Boolean)
      )
    );
  }, [selectedOrderDoc]);

  const suggestedCategory = useMemo(() => {
    const det = suggestCategoryLocal(`${subject} ${description}`);
    if (det && det !== category) return det;
    return null;
  }, [subject, description, category]);

  const duplicateMatches = useMemo(() => {
    if (subject.trim().length < 4 && !orderId) return [];
    return detectDuplicateTickets(visibleTickets, category, subject, orderId).slice(0, 2);
  }, [visibleTickets, category, subject, orderId]);

  const openCreateFlow = (preselectedCategory?: SupportCategoryId) => {
    lastHandledDeepLinkRef.current = "";
    if (searchParams.get("orderId") || searchParams.get("paymentId")) {
      setSearchParams({}, { replace: true });
    }
    setCategory(preselectedCategory || "order_issues");
    setPriority("medium");
    setContextType("general");
    setOrderId("");
    setPaymentId("");
    setAttachedOrderSnapshot(null);
    setAttachedPaymentSnapshot(null);
    setContextLoading(false);
    setContextError(null);
    setSelectedShopId("");
    setProductName("");
    setSubject("");
    setDescription("");
    setAttachments([]);
    setFormError(null);
    setIdeKey(makeIdempotencyKey());
    if (profile?.phone) setContactPhone(String(profile.phone));
    setView("create");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openTicketDetail = (ticketId: string) => {
    setSelectedTicketId(ticketId);
    setReplyText("");
    setReplyAttachments([]);
    setShowReopenBox(false);
    setReopenReason("");
    setRatingDraft(0);
    setRatingFeedback("");
    setView("detail");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(text);
      showToast("Ticket ID copied", "success");
      setTimeout(() => setCopiedId((prev) => (prev === text ? null : prev)), 2000);
    } catch {
      showToast("Could not copy automatically", "info");
    }
  };

  const handleFileAdd = async (
    files: FileList | null,
    target: "create" | "reply"
  ) => {
    if (!files || files.length === 0) return;
    const current = target === "create" ? attachments : replyAttachments;
    if (current.length >= 3) {
      showToast("Maximum 3 attachments allowed.", "error");
      return;
    }
    const setLoading = target === "create" ? setUploadingFile : setUploadingReplyFile;
    const setList = target === "create" ? setAttachments : setReplyAttachments;
    setLoading(true);
    try {
      const toAdd: SupportAttachment[] = [];
      const room = 3 - current.length;
      for (const file of Array.from(files).slice(0, room)) {
        const prepared = await prepareAttachmentFromFile(file);
        toAdd.push(prepared);
      }
      setList((prev) => [...prev, ...toAdd].slice(0, 3));
    } catch (err: any) {
      showToast(err?.message || "Could not attach file.", "error");
    } finally {
      setLoading(false);
      if (target === "create" && fileInputRef.current) fileInputRef.current.value = "";
      if (target === "reply" && replyFileRef.current) replyFileRef.current.value = "";
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submittingTicket) return;
    setFormError(null);

    if (contextError) {
      setFormError(contextError);
      return;
    }

    if (subject.trim().length < 5) {
      setFormError(
        lang === "te"
          ? "సమస్య శీర్షిక కనీసం 5 అక్షరాలు ఉండాలి."
          : "Issue subject must be at least 5 characters."
      );
      return;
    }
    if (description.trim().length < 15) {
      setFormError(
        lang === "te"
          ? "దయచేసి మీ సమస్యను కనీసం 15 అక్షరాలలో వివరించండి."
          : "Please describe your issue in at least 15 characters."
      );
      return;
    }

    setSubmittingTicket(true);
    try {
      const prepared = await prepareSupportTicketApi(user, {
        category,
        priority,
        subject: subject.trim(),
        description: description.trim(),
        contextType,
        orderId: orderId || undefined,
        paymentId: paymentId || undefined,
        shopId: !orderId && !paymentId && selectedShopId ? selectedShopId : undefined,
        productName: productName.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        attachments: attachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          dataUrl: a.dataUrl,
        })),
        idempotencyKey: idemKey,
      });
      const saved = await createSupportTicket(user, prepared);
      setCreatedTicket(saved);
      setSelectedTicketId(saved.ticketId);
      setAttachedOrderSnapshot(null);
      setAttachedPaymentSnapshot(null);
      setPaymentId("");
      setContextType("general");
      setContextError(null);
      lastHandledDeepLinkRef.current = "";
      if (searchParams.get("orderId") || searchParams.get("paymentId")) {
        setSearchParams({}, { replace: true });
      }
      setIdeKey(makeIdempotencyKey());
      setView("created");
      showToast(`Ticket ${saved.ticketNumber} created`, "success");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: any) {
      if (err?.code === "ORDER_ALREADY_DELIVERED" || err?.code === "PAYMENT_ALREADY_VERIFIED") {
        setContextError(err.message);
      }
      setFormError(err?.message || "Could not submit your ticket. Please try again.");
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTicket || sendingReply) return;
    if (replyText.trim().length < 2 && replyAttachments.length === 0) {
      showToast("Please write a message or attach a file.", "error");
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
      await sendSupportReply(user, validated, selectedTicket);
      setReplyText("");
      setReplyAttachments([]);
      showToast("Reply sent to VillageMart Support", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not send reply.", "error");
    } finally {
      setSendingReply(false);
    }
  };

  const handleConfirmHide = async () => {
    if (!user || !hideTarget || hidingTicket) return;
    setHidingTicket(true);
    try {
      await hideResolvedTicketForCustomer(user, hideTarget);
      if (selectedTicketId === hideTarget.ticketId) {
        setSelectedTicketId(null);
        setView("home");
      }
      setHideTarget(null);
      showToast("Ticket removed from your list.", "info");
    } catch (err: any) {
      showToast(err?.message || "Could not remove ticket.", "error");
    } finally {
      setHidingTicket(false);
    }
  };

  const handleReopenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTicket || reopening) return;
    setReopening(true);
    try {
      await reopenSupportTicket(user, selectedTicket, reopenReason, settings);
      setShowReopenBox(false);
      setReopenReason("");
      showToast("Ticket reopened for support review.", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not reopen ticket.", "error");
    } finally {
      setReopening(false);
    }
  };

  const handleRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTicket || savingRating || ratingDraft < 1) return;
    setSavingRating(true);
    try {
      await rateResolvedTicket(user, selectedTicket, ratingDraft, ratingFeedback);
      showToast("Thank you for rating VillageMart Support!", "success");
    } catch (err: any) {
      showToast(err?.message || "Could not save your rating.", "error");
    } finally {
      setSavingRating(false);
    }
  };

  const handleVoteFaq = async (faq: SupportFaqDoc, helpful: boolean) => {
    if (votedFaqs[faq.faqId]) return;
    setVotedFaqs((prev) => ({ ...prev, [faq.faqId]: helpful ? "up" : "down" }));
    if (!faq.isBuiltIn) {
      try {
        await voteFaqHelpful(faq.faqId, helpful);
      } catch {
        // Ignore silent vote failure
      }
    }
    showToast(
      helpful ? "Glad this helped!" : "Thanks for the feedback — raise a ticket anytime.",
      "info"
    );
  };

  const canReopenSelected = useMemo(() => {
    if (!selectedTicket || !isTicketHideable(selectedTicket.status)) return false;
    if (!settings.enableCustomerReopen) return false;
    const refIso =
      selectedTicket.resolvedAtIso ||
      selectedTicket.closedAtIso ||
      selectedTicket.latestActivityAtIso;
    if (!refIso || settings.allowReopenWindowDays <= 0) return true;
    const ageDays = (Date.now() - new Date(refIso).getTime()) / (1000 * 60 * 60 * 24);
    return ageDays <= settings.allowReopenWindowDays;
  }, [selectedTicket, settings]);

  const responseTargetDisplay =
    lang === "te"
      ? settings.responseTargetTextTe || settings.responseTargetText
      : settings.responseTargetText;

  return (
    <div className="space-y-7 pb-10">
      {/* Top Language & Breadcrumb Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {view !== "home" ? (
          <button
            type="button"
            onClick={() => setView("home")}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:border-stone-400 text-xs sm:text-sm font-semibold text-stone-800 transition-colors"
          >
            <ArrowLeft size={15} />
            <span>{copy.backToHome}</span>
          </button>
        ) : (
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-stone-500">
            <LifeBuoy size={15} className="text-orange-600" />
            <span>{copy.eyebrow}</span>
          </div>
        )}

        <div
          className="inline-flex items-center rounded-xl border border-stone-200 bg-white p-1 shadow-xs"
          role="group"
          aria-label="Language switcher"
        >
          <button
            type="button"
            onClick={() => setLang("en")}
            className={cn(
              "px-3 py-1 rounded-lg text-xs font-semibold transition-colors",
              lang === "en" ? "bg-[#151412] text-white" : "text-stone-600 hover:text-stone-900"
            )}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLang("te")}
            className={cn(
              "px-3 py-1 rounded-lg text-xs font-semibold transition-colors",
              lang === "te" ? "bg-[#151412] text-white" : "text-stone-600 hover:text-stone-900"
            )}
          >
            తెలుగు
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* HOME VIEW                                                    */}
      {/* ============================================================ */}
      {view === "home" && (
        <>
          {/* Premium Obsidian Support Canopy */}
          <section className="relative overflow-hidden rounded-[28px] bg-[#151412] text-white border border-zinc-800/90 p-6 sm:p-9 shadow-[0_22px_52px_-24px_rgba(21,20,18,0.65)]">
            <div className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-amber-400/15 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-orange-600/15 blur-3xl" />

            <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-8 space-y-4">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Headphones size={15} />
                  <span>{copy.eyebrow}</span>
                </div>
                <h1
                  className="text-3xl sm:text-4xl lg:text-[2.6rem] font-bold tracking-tight text-white leading-[1.1]"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {copy.heading}
                </h1>
                <p className="text-sm sm:text-base text-zinc-300 max-w-2xl leading-relaxed">
                  {copy.subtitle}
                </p>

                {responseTargetDisplay && (
                  <div className="inline-flex items-center gap-2 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2 text-xs font-medium text-amber-200">
                    <Clock size={14} className="shrink-0" />
                    <span>{responseTargetDisplay}</span>
                  </div>
                )}

                <div className="pt-1 flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={() => openCreateFlow()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold transition-colors shadow-lg shadow-orange-950/30 whitespace-nowrap"
                  >
                    <Plus size={18} />
                    <span>{copy.createNewTicket}</span>
                  </button>
                  <div className="relative flex-1 max-w-md">
                    <Search
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400"
                    />
                    <input
                      type="text"
                      value={ticketSearch}
                      onChange={(e) => setTicketSearch(e.target.value)}
                      placeholder={copy.searchTicketsPlaceholder}
                      className="w-full pl-10 pr-9 py-3 rounded-2xl bg-white text-zinc-900 placeholder:text-zinc-400 text-sm outline-none ring-1 ring-white/10 focus:ring-2 focus:ring-orange-500"
                    />
                    {ticketSearch && (
                      <button
                        type="button"
                        onClick={() => setTicketSearch("")}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800"
                        aria-label="Clear search"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick Summary Card */}
              <div className="lg:col-span-4">
                <div className="rounded-2xl bg-white/8 backdrop-blur border border-white/12 p-5 space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-amber-300/15 text-amber-300 flex items-center justify-center shrink-0">
                      <ShieldCheck size={22} />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-amber-200">
                        {lang === "te" ? "సురక్షిత టికెట్ ట్రాకింగ్" : "Secure Ticket Tracking"}
                      </p>
                      <p className="text-[11px] text-zinc-300">
                        {lang === "te"
                          ? "ప్రతి టికెట్‌కు ప్రత్యేక ID & లైవ్ అప్‌డేట్"
                          : "Unique ID & full history on every ticket"}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/10 text-center">
                    <div>
                      <p
                        className="text-xl font-bold text-white tabular-nums"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {ticketCounts.open}
                      </p>
                      <p className="text-[11px] text-zinc-300">
                        {lang === "te" ? "ఓపెన్" : "Open"}
                      </p>
                    </div>
                    <div className="border-x border-white/10">
                      <p
                        className="text-xl font-bold text-amber-300 tabular-nums"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {ticketCounts.waiting}
                      </p>
                      <p className="text-[11px] text-zinc-300">
                        {lang === "te" ? "జవాబు" : "Reply"}
                      </p>
                    </div>
                    <div>
                      <p
                        className="text-xl font-bold text-emerald-400 tabular-nums"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {ticketCounts.resolved}
                      </p>
                      <p className="text-[11px] text-zinc-300">
                        {lang === "te" ? "పూర్తి" : "Resolved"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 14 Quick-Access Category Cards */}
          <section className="space-y-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2
                  className="text-xl sm:text-2xl font-bold text-stone-900"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {copy.browseCategories}
                </h2>
                <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                  {lang === "te"
                    ? "మీ సమస్యకు సరిపోయే వర్గాన్ని ఎంచుకుని టికెట్ ప్రారంభించండి."
                    : "Tap any category to start a pre-filled support ticket."}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {SUPPORT_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => openCreateFlow(cat.id)}
                  className="group text-left bg-white rounded-2xl border border-stone-200/90 hover:border-orange-400 p-4 transition-all duration-200 shadow-[0_6px_18px_-14px_rgba(21,20,18,0.16)] hover:-translate-y-0.5 flex flex-col gap-2.5"
                >
                  <div
                    className={cn(
                      "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105",
                      cat.accentBg,
                      cat.accentText
                    )}
                  >
                    <SupportCategoryIcon iconKey={cat.iconKey} size={19} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-stone-900 leading-tight group-hover:text-orange-700 transition-colors">
                      {lang === "te" ? cat.labelTe : cat.labelEn}
                    </p>
                    <p className="text-[11px] text-stone-500 mt-1 line-clamp-2 leading-snug">
                      {lang === "te" ? cat.descTe : cat.descEn}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* My Support Tickets Section */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h2
                  className="text-xl sm:text-2xl font-bold text-stone-900"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {copy.myTicketsTitle}
                </h2>
                <p className="text-xs sm:text-sm text-stone-500 mt-0.5">{copy.myTicketsSubtitle}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all", label: lang === "te" ? "అన్నీ" : "All", count: ticketCounts.all },
                    { id: "open", label: lang === "te" ? "ఓపెన్" : "Open", count: ticketCounts.open },
                    {
                      id: "waiting",
                      label: lang === "te" ? "సమాధానం" : "Needs Reply",
                      count: ticketCounts.waiting,
                    },
                    {
                      id: "resolved",
                      label: lang === "te" ? "పరిష్కరించబడినవి" : "Resolved/Closed",
                      count: ticketCounts.resolved,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTicketFilter(tab.id)}
                    className={cn(
                      "px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap tabular-nums",
                      ticketFilter === tab.id
                        ? "bg-[#151412] text-white border-[#151412]"
                        : "bg-white text-stone-600 border-stone-200 hover:border-stone-400"
                    )}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>
            </div>

            {errorTickets && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center gap-2.5">
                <AlertCircle size={18} className="shrink-0" />
                <span>{errorTickets}</span>
              </div>
            )}

            {loadingTickets ? (
              <div className="bg-white rounded-3xl border border-stone-200 p-10 flex items-center justify-center gap-2.5 text-sm text-stone-500">
                <Loader2 size={18} className="animate-spin text-orange-600" />
                <span>Loading your support tickets...</span>
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-3">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center">
                  <MessageSquare size={26} />
                </div>
                <h3
                  className="text-lg font-bold text-stone-900"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {copy.noTicketsTitle}
                </h3>
                <p className="text-sm text-stone-500 max-w-md mx-auto">{copy.noTicketsDesc}</p>
                <button
                  type="button"
                  onClick={() => openCreateFlow()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
                >
                  <Plus size={15} />
                  <span>{copy.createNewTicket}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredTickets.map((ticket) => {
                  const cat = CATEGORY_MAP[ticket.category] || CATEGORY_MAP.other_issues;
                  const statusMeta = SUPPORT_STATUS_META[ticket.status];
                  const priorityMeta = SUPPORT_PRIORITY_META[ticket.priority];
                  const canHide = isTicketHideable(ticket.status);
                  const needsReply = ticket.status === "waiting_for_customer";
                  const isPaymentTicket =
                    ticket.supportContextType === "payment" || Boolean(ticket.paymentId);
                  const displayAmount =
                    typeof ticket.orderAmount === "number"
                      ? ticket.orderAmount
                      : typeof ticket.paymentAmount === "number"
                      ? ticket.paymentAmount
                      : null;
                  const attachCount = Array.isArray(ticket.attachments)
                    ? ticket.attachments.length
                    : 0;
                  const priorityTextOnDark =
                    ticket.priority === "urgent"
                      ? "text-rose-300"
                      : ticket.priority === "high"
                      ? "text-orange-300"
                      : ticket.priority === "medium"
                      ? "text-amber-300"
                      : "text-zinc-400";
                  const statusTextColor =
                    ticket.status === "resolved" || ticket.status === "closed"
                      ? "text-emerald-700"
                      : ticket.status === "waiting_for_customer"
                      ? "text-orange-700"
                      : ticket.status === "in_progress"
                      ? "text-amber-700"
                      : "text-stone-900";
                  const sentToLabel =
                    ticket.shopName || (lang === "te" ? "అడ్మిన్ సపోర్ట్" : "Admin Support");
                  const refLabel = ticket.orderShortRef
                    ? ticket.orderShortRef
                    : isPaymentTicket
                    ? ticket.paymentRef || (lang === "te" ? "పేమెంట్" : "Payment")
                    : lang === "te"
                    ? "సాధారణ"
                    : "General";

                  return (
                    <article
                      key={ticket.ticketId}
                      className={cn(
                        "group bg-white rounded-[26px] border overflow-hidden flex flex-col justify-between transition-all duration-200 shadow-[0_10px_28px_-18px_rgba(21,20,18,0.22)] hover:shadow-[0_18px_38px_-18px_rgba(21,20,18,0.26)]",
                        needsReply
                          ? "border-orange-400 ring-2 ring-orange-200/70"
                          : "border-stone-200/90 hover:border-stone-300"
                      )}
                    >
                      {/* Top Content */}
                      <div className="flex flex-col flex-1">
                        {/* Obsidian Header Band */}
                        <div className="bg-[#151412] text-white px-5 py-3.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-white/[0.08] text-amber-300 ring-1 ring-white/15 flex items-center justify-center shrink-0">
                              <SupportCategoryIcon iconKey={cat.iconKey} size={17} />
                            </div>
                            <div className="min-w-0">
                              <p className="font-mono text-xs font-bold tracking-wide text-amber-300 truncate">
                                {ticket.ticketNumber}
                              </p>
                              <p className="text-[11px] text-zinc-400 font-medium truncate">
                                {lang === "te" ? cat.labelTe : cat.labelEn}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <div className="text-right leading-tight">
                              <span
                                className={cn(
                                  "text-[11px] font-bold uppercase tracking-wider block",
                                  priorityTextOnDark
                                )}
                              >
                                {lang === "te" ? priorityMeta.labelTe : priorityMeta.labelEn}
                              </span>
                              <span className="text-[10px] text-zinc-500 font-medium">
                                {lang === "te" ? "ప్రాధాన్యత" : "Priority"}
                              </span>
                            </div>

                            {canHide && (
                              <button
                                type="button"
                                onClick={() => setHideTarget(ticket)}
                                className="p-2 rounded-xl text-zinc-400 hover:text-rose-300 hover:bg-white/10 transition-colors shrink-0"
                                title={copy.removeTicket}
                                aria-label={`${copy.removeTicket} ${ticket.ticketNumber}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Subject Block */}
                        <div className="px-5 pt-4 pb-3.5 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <h3
                              className="text-base sm:text-[17px] font-bold text-stone-950 leading-snug line-clamp-2"
                              style={{ fontFamily: "var(--font-display)" }}
                            >
                              {ticket.subject}
                            </h3>
                          </div>
                          {(ticket.isEscalated || needsReply) && (
                            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                              {needsReply && (
                                <span className="inline-flex items-center gap-1.5 text-orange-700">
                                  <span className="w-1.5 h-1.5 rounded-full bg-orange-600 animate-pulse" />
                                  {lang === "te"
                                    ? "మీ సమాధానం కోసం వేచి ఉంది"
                                    : "Action needed — awaiting your reply"}
                                </span>
                              )}
                              {ticket.isEscalated && (
                                <span className="inline-flex items-center gap-1 text-rose-700">
                                  <AlertTriangle size={12} />
                                  {lang === "te" ? "ఎస్కలేట్ చేయబడింది" : "Escalated"}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Highlighted 3-Column Key Details Strip */}
                        <div className="grid grid-cols-3 divide-x divide-stone-200/80 bg-[#faf9f6] border-y border-stone-200/80">
                          <div className="px-3.5 sm:px-4 py-2.5 min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                              {lang === "te" ? "స్థితి" : "Status"}
                            </p>
                            <p
                              className={cn(
                                "mt-0.5 text-xs font-bold flex items-center gap-1.5 truncate",
                                statusTextColor
                              )}
                            >
                              <span
                                className={cn(
                                  "w-1.5 h-1.5 rounded-full shrink-0",
                                  statusMeta.dotClass
                                )}
                              />
                              <span className="truncate">
                                {lang === "te" ? statusMeta.labelTe : statusMeta.labelEn}
                              </span>
                            </p>
                          </div>

                          <div className="px-3.5 sm:px-4 py-2.5 min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                              {lang === "te" ? "పంపబడిన షాప్" : "Sent To"}
                            </p>
                            <p className="mt-0.5 text-xs font-bold text-stone-900 truncate">
                              {sentToLabel}
                            </p>
                          </div>

                          <div className="px-3.5 sm:px-4 py-2.5 min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 truncate">
                              {ticket.orderShortRef
                                ? lang === "te"
                                  ? "ఆర్డర్"
                                  : "Order Ref"
                                : isPaymentTicket
                                ? lang === "te"
                                  ? "పేమెంట్"
                                  : "Payment"
                                : lang === "te"
                                ? "సూచన"
                                : "Reference"}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                              <span
                                className={cn(
                                  "text-xs font-bold text-stone-900 truncate",
                                  (ticket.orderShortRef || (isPaymentTicket && ticket.paymentRef)) &&
                                    "font-mono"
                                )}
                              >
                                {refLabel}
                              </span>
                              {displayAmount !== null && (
                                <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                                  ₹{displayAmount.toLocaleString("en-IN")}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Latest Reply / Activity Preview */}
                        <div className="px-5 pt-3.5 pb-3 flex-1">
                          <div
                            className={cn(
                              "pl-3 border-l-2 space-y-0.5",
                              ticket.latestAdminReply ? "border-orange-500" : "border-stone-200"
                            )}
                          >
                            {ticket.latestAdminReply ? (
                              <>
                                <p className="text-[11px] font-bold text-orange-700 uppercase tracking-wide">
                                  {lang === "te" ? "తాజా సమాధానం" : "Latest Reply"}
                                </p>
                                <p className="text-[13px] text-stone-800 line-clamp-2 leading-relaxed">
                                  {ticket.latestAdminReply}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider">
                                  {lang === "te" ? "తాజా అప్‌డేట్" : "Latest Update"}
                                </p>
                                <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                                  {ticket.latestActivitySummary || copy.noTicketsDesc}
                                </p>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Footer: Quiet Timestamps + Primary Actions */}
                      <div className="px-5 pb-4 pt-2 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-stone-500 tabular-nums border-t border-stone-100 pt-2.5">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            <span>
                              {lang === "te" ? "సృష్టించినది" : "Created"}:{" "}
                              <span className="text-stone-700 font-medium">
                                {formatSupportDateTime(ticket.createdAtIso)}
                              </span>
                            </span>
                            <span aria-hidden="true" className="text-stone-300 hidden sm:inline">
                              ·
                            </span>
                            <span>
                              {lang === "te" ? "అప్‌డేట్" : "Updated"}:{" "}
                              <span className="text-stone-700 font-medium">
                                {formatSupportDateTime(
                                  ticket.latestActivityAtIso || ticket.createdAtIso
                                )}
                              </span>
                            </span>
                          </div>
                          {attachCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-stone-600 font-medium shrink-0">
                              <Paperclip size={11} />
                              {attachCount}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openTicketDetail(ticket.ticketId)}
                            className={cn(
                              "flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-xs font-semibold transition-colors",
                              needsReply
                                ? "bg-orange-600 hover:bg-orange-700 shadow-sm"
                                : "bg-[#151412] hover:bg-orange-600"
                            )}
                          >
                            <span>{needsReply ? copy.replyNeeded : copy.viewDetails}</span>
                            <ChevronRight size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openTicketDetail(ticket.ticketId)}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-stone-200 hover:border-stone-400 hover:bg-[#faf9f6] text-stone-700 text-xs font-semibold transition-colors"
                          >
                            <Clock size={14} />
                            <span>{copy.trackTicket}</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* FAQ / Help Center */}
          <section className="bg-white rounded-[28px] border border-stone-200/90 p-5 sm:p-8 space-y-5 shadow-[0_12px_32px_-24px_rgba(21,20,18,0.18)]">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h2
                  className="text-xl sm:text-2xl font-bold text-stone-900"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {copy.faqTitle}
                </h2>
                <p className="text-xs sm:text-sm text-stone-500 mt-0.5">{copy.faqSubtitle}</p>
              </div>
              <div className="relative w-full md:w-72">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400"
                />
                <input
                  type="text"
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder={copy.faqSearchPlaceholder}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
              {SUPPORT_FAQ_CATEGORIES.map((fc) => (
                <button
                  key={fc.id}
                  type="button"
                  onClick={() => setFaqCategory(fc.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition-colors shrink-0",
                    faqCategory === fc.id
                      ? "bg-orange-600 text-white border-orange-600"
                      : "bg-white text-stone-600 border-stone-200 hover:border-stone-400"
                  )}
                >
                  {lang === "te" ? fc.labelTe : fc.labelEn}
                </button>
              ))}
            </div>

            {filteredFaqs.length === 0 ? (
              <p className="text-sm text-stone-500 py-6 text-center">
                No matching FAQ articles found. Try raising a support ticket above.
              </p>
            ) : (
              <div className="divide-y divide-stone-100 border border-stone-200/80 rounded-2xl overflow-hidden">
                {filteredFaqs.map((faq) => {
                  const isOpen = openFaqId === faq.faqId;
                  const question =
                    lang === "te" ? faq.questionTe || faq.question : faq.question;
                  const answer = lang === "te" ? faq.answerTe || faq.answer : faq.answer;
                  const voted = votedFaqs[faq.faqId];

                  return (
                    <div key={faq.faqId} className="bg-white">
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.faqId)}
                        className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-[#faf9f6] transition-colors"
                      >
                        <span className="text-sm font-semibold text-stone-900">{question}</span>
                        <ChevronDown
                          size={17}
                          className={cn(
                            "text-stone-400 shrink-0 transition-transform",
                            isOpen && "rotate-180 text-orange-600"
                          )}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-5 space-y-3 bg-[#faf9f6]/60">
                          <p className="text-sm text-stone-700 leading-relaxed">{answer}</p>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] font-medium text-stone-500">
                              {lang === "te" ? "ఇది ఉపయోగకరంగా ఉందా?" : "Was this helpful?"}
                            </span>
                            <button
                              type="button"
                              disabled={Boolean(voted)}
                              onClick={() => handleVoteFaq(faq, true)}
                              className={cn(
                                "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors",
                                voted === "up"
                                  ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                                  : "bg-white border-stone-200 text-stone-600 hover:border-emerald-300"
                              )}
                            >
                              <ThumbsUp size={12} />
                              {copy.helpful}
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(voted)}
                              onClick={() => handleVoteFaq(faq, false)}
                              className={cn(
                                "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors",
                                voted === "down"
                                  ? "bg-rose-50 border-rose-300 text-rose-700"
                                  : "bg-white border-stone-200 text-stone-600 hover:border-rose-300"
                              )}
                            >
                              <ThumbsDown size={12} />
                              {copy.notHelpful}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* ============================================================ */}
      {/* CREATE TICKET VIEW                                           */}
      {/* ============================================================ */}
      {view === "create" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateSubmit}
            className="lg:col-span-8 bg-white rounded-[28px] border border-stone-200/90 p-5 sm:p-8 space-y-6 shadow-[0_14px_34px_-22px_rgba(21,20,18,0.18)]"
          >
            <div>
              <h1
                className="text-2xl sm:text-3xl font-bold text-stone-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {copy.createNewTicket}
              </h1>
              <p className="text-sm text-stone-500 mt-1">
                {lang === "te"
                  ? "ఒక ప్రత్యేక టికెట్ ID మీ సమస్య సమర్పించిన వెంటనే సృష్టించబడుతుంది."
                  : "A unique Ticket ID will be generated automatically as soon as you submit."}
              </p>
            </div>

            {formError && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center gap-2.5">
                <AlertCircle size={18} className="shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {/* Instant Help Icon: Server-verified Read-Only Order / Payment Summary */}
            {contextLoading && (
              <div className="rounded-2xl border border-stone-200 bg-[#faf9f6] px-4 py-3 text-xs text-stone-600 flex items-center gap-2">
                <Loader2 size={15} className="animate-spin text-orange-600" />
                <span>Loading verified order/payment details...</span>
              </div>
            )}
            {contextError && !contextLoading && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-700" />
                  <span>{contextError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => openCreateFlow(category)}
                  className="text-xs font-bold text-amber-900 underline underline-offset-2"
                >
                  Start a general support ticket instead
                </button>
              </div>
            )}
            {(attachedOrderSnapshot || attachedPaymentSnapshot) && !contextLoading && (
              <div className="space-y-2">
                <SupportLinkedContextCards
                  orderSnapshot={attachedOrderSnapshot}
                  paymentSnapshot={attachedPaymentSnapshot}
                  viewerRole="customer"
                />
              </div>
            )}

            {/* Category & Priority */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-700">
                  {lang === "te" ? "సమస్య వర్గం *" : "Issue Category *"}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SupportCategoryId)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm font-medium outline-none focus:border-orange-500"
                  required
                >
                  {SUPPORT_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {lang === "te" ? `${c.labelTe} (${c.labelEn})` : c.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-700">
                  {lang === "te" ? "ప్రాధాన్యత స్థాయి *" : "Priority Level *"}
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as SupportPriority)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm font-medium outline-none focus:border-orange-500"
                >
                  {(["low", "medium", "high", "urgent"] as SupportPriority[]).map((p) => (
                    <option key={p} value={p}>
                      {lang === "te"
                        ? SUPPORT_PRIORITY_META[p].labelTe
                        : SUPPORT_PRIORITY_META[p].labelEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Order & Product Link */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-700">
                  {lang === "te" ? "సంబంధిత ఆర్డర్ (ఐచ్ఛికం)" : "Related Order (Optional)"}
                </label>
                <select
                  value={orderId}
                  disabled={contextType === "order" || contextType === "payment"}
                  onChange={(e) => {
                    const nextOrderId = e.target.value;
                    setOrderId(nextOrderId);
                    setProductName("");
                    const found = orders.find((o) => o.id === nextOrderId);
                    if (found?.shopId) {
                      setSelectedShopId(String(found.shopId));
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500 disabled:opacity-75"
                >
                  <option value="">
                    {lang === "te" ? "ఆర్డర్ లింక్ లేదు" : "No specific order"}
                  </option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      #{String(o.id).slice(-6).toUpperCase()} · {o.shopName || "Village Shop"} · ₹
                      {Number(o.totalAmount || 0).toLocaleString("en-IN")} ({o.status || "pending"})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-700">
                  {lang === "te" ? "టికెట్ ఎవరికి పంపాలి? (షాప్)" : "Send Ticket To (Shop Owner)"}
                </label>
                <select
                  value={selectedOrderDoc?.shopId || selectedShopId}
                  disabled={Boolean(selectedOrderDoc?.shopId)}
                  onChange={(e) => setSelectedShopId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500 disabled:opacity-75"
                >
                  <option value="">
                    {lang === "te"
                      ? "VillageMart అడ్మిన్ సపోర్ట్"
                      : "VillageMart Admin / General Support"}
                  </option>
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || "Village Shop"} {s.isApproved ? "" : "(Pending)"}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-stone-500">
                  {selectedOrderDoc?.shopId
                    ? lang === "te"
                      ? "ఎంచుకున్న ఆర్డర్ షాప్ యజమానికి స్వయంచాలకంగా పంపబడుతుంది."
                      : "Automatically routed to the shop owner of your selected order."
                    : lang === "te"
                    ? "నిర్దిష్ట షాప్‌ను ఎంచుకుంటే ఆ షాప్ యజమానికి నేరుగా పంపబడుతుంది."
                    : "Choose a specific shop to send this ticket directly to that shop owner."}
                </p>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-bold text-stone-700">
                  {lang === "te" ? "సంబంధిత ఉత్పత్తి (ఐచ్ఛికం)" : "Related Product (Optional)"}
                </label>
                {orderProducts.length > 0 ? (
                  <select
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
                  >
                    <option value="">Select item from order...</option>
                    {orderProducts.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    maxLength={140}
                    placeholder="e.g., Sona Masoori Rice 5kg"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
                  />
                )}
              </div>
            </div>

            {/* Subject */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label className="font-bold text-stone-700">
                  {lang === "te" ? "సమస్య శీర్షిక *" : "Issue Subject *"}
                </label>
                <span className="text-stone-400 tabular-nums">{subject.length}/140</span>
              </div>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={140}
                required
                placeholder={
                  lang === "te"
                    ? "ఉదా: UPI QR చెల్లింపు ఇంకా ధృవీకరించబడలేదు"
                    : "e.g., UPI QR payment still pending verification"
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500"
              />
            </div>

            {/* Auto-Suggestion Chip */}
            {suggestedCategory && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-amber-900 font-medium">
                  <Sparkles size={14} className="text-amber-600" />
                  {lang === "te" ? "సూచించిన వర్గం:" : "Suggested category:"}{" "}
                  <strong>
                    {lang === "te"
                      ? CATEGORY_MAP[suggestedCategory].labelTe
                      : CATEGORY_MAP[suggestedCategory].labelEn}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setCategory(suggestedCategory)}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 transition-colors"
                >
                  {lang === "te" ? "దీనిని ఎంచుకోండి" : "Apply"}
                </button>
              </div>
            )}

            {/* Duplicate Warning */}
            {duplicateMatches.length > 0 && (
              <div className="rounded-2xl bg-orange-50 border border-orange-200 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-orange-800">
                  <AlertTriangle size={15} />
                  <span>
                    {lang === "te"
                      ? "మీకు ఇప్పటికే ఇదే విధమైన ఓపెన్ టికెట్ ఉంది"
                      : "You already have a similar open ticket"}
                  </span>
                </div>
                {duplicateMatches.map((dup) => (
                  <button
                    key={dup.ticketId}
                    type="button"
                    onClick={() => openTicketDetail(dup.ticketId)}
                    className="w-full text-left px-3 py-2 rounded-xl bg-white border border-orange-200 hover:border-orange-400 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate font-semibold text-stone-900">
                      <span className="font-mono text-orange-700 mr-1.5">{dup.ticketNumber}</span>
                      {dup.subject}
                    </span>
                    <span className="text-orange-700 font-bold shrink-0">View</span>
                  </button>
                ))}
              </div>
            )}

            {/* Description */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label className="font-bold text-stone-700">
                  {lang === "te" ? "వివరణాత్మక వివరాలు *" : "Detailed Description *"}
                </label>
                <span className="text-stone-400 tabular-nums">{description.length}/2500</span>
              </div>
              <textarea
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={2500}
                required
                placeholder={
                  lang === "te"
                    ? "ఏమి జరిగిందో స్పష్టంగా రాయండి (UTR నంబర్, వస్తువు పేరు, సమయం మొదలైనవి)..."
                    : "Describe what happened clearly (include UTR, item names, or dates if relevant)..."
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500 resize-y"
              />
            </div>

            {/* Attachments */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-stone-700">{copy.attachmentsLabel}</label>
                <span className="text-[11px] text-stone-400 tabular-nums">
                  {attachments.length}/3
                </span>
              </div>
              <div className="rounded-2xl border border-dashed border-stone-300 bg-[#faf9f6] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-stone-500">
                  <p className="font-semibold text-stone-700">
                    {lang === "te"
                      ? "స్క్రీన్‌షాట్ లేదా PDF జత చేయండి"
                      : "Attach screenshot, photo, or PDF"}
                  </p>
                  <p className="mt-0.5">{copy.uploadHint}</p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFileAdd(e.target.files, "create")}
                />
                <button
                  type="button"
                  disabled={uploadingFile || attachments.length >= 3}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-stone-300 hover:border-orange-500 text-xs font-semibold text-stone-800 disabled:opacity-50 shrink-0"
                >
                  {uploadingFile ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  <span>{uploadingFile ? "Processing..." : "Choose File"}</span>
                </button>
              </div>

              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2.5">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 pl-2 pr-1.5 py-1.5 rounded-xl bg-white border border-stone-200 max-w-[230px]"
                    >
                      {att.mimeType.startsWith("image/") ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className="w-8 h-8 rounded-lg object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                          <FileText size={15} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold text-stone-800 truncate">
                          {att.name}
                        </p>
                        <p className="text-[10px] text-stone-400 tabular-nums">
                          {formatBytes(att.sizeBytes)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        className="p-1 text-stone-400 hover:text-rose-600"
                        aria-label={`Remove ${att.name}`}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Auto-populated Contact Details */}
            <div className="rounded-2xl bg-[#faf9f6] border border-stone-200/80 p-4 space-y-3">
              <p className="text-xs font-bold text-stone-800">{copy.contactInfoTitle}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-stone-500 block">Name</span>
                  <span className="font-semibold text-stone-900">
                    {profile?.name || user?.email?.split("@")[0] || "Customer"}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 block">Email</span>
                  <span className="font-semibold text-stone-900 truncate block">
                    {user?.email || "—"}
                  </span>
                </div>
                <div>
                  <label className="text-stone-500 block mb-1">Phone</label>
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    maxLength={24}
                    placeholder="Phone number"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-xs outline-none focus:border-orange-500"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={submittingTicket || uploadingFile || contextLoading || Boolean(contextError)}
                className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#151412] hover:bg-orange-600 text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {submittingTicket ? (
                  <>
                    <Loader2 size={17} className="animate-spin" />
                    <span>{copy.submitting}</span>
                  </>
                ) : (
                  <>
                    <Send size={16} />
                    <span>{copy.submitTicket}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setView("home")}
                className="px-5 py-3.5 rounded-2xl border border-stone-200 hover:border-stone-400 text-sm font-semibold text-stone-700"
              >
                {copy.cancel}
              </button>
            </div>
          </form>

          {/* Right Rail: Suggested FAQs for Selected Category */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-3xl border border-stone-200/90 p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
                    CATEGORY_MAP[category].accentBg,
                    CATEGORY_MAP[category].accentText
                  )}
                >
                  <SupportCategoryIcon iconKey={CATEGORY_MAP[category].iconKey} size={17} />
                </div>
                <div>
                  <p className="text-xs font-bold text-stone-900">
                    {lang === "te" ? "త్వరిత సహాయం" : "Quick Answers"}
                  </p>
                  <p className="text-[11px] text-stone-500">
                    {lang === "te"
                      ? CATEGORY_MAP[category].labelTe
                      : CATEGORY_MAP[category].labelEn}
                  </p>
                </div>
              </div>

              {categoryFaqs.length === 0 ? (
                <p className="text-xs text-stone-500">
                  Submit your details and our support team will review your ticket.
                </p>
              ) : (
                <div className="space-y-3">
                  {categoryFaqs.map((faq) => (
                    <div
                      key={faq.faqId}
                      className="rounded-2xl bg-[#faf9f6] border border-stone-100 p-3.5 space-y-1.5"
                    >
                      <p className="text-xs font-bold text-stone-900">
                        {lang === "te" ? faq.questionTe || faq.question : faq.question}
                      </p>
                      <p className="text-xs text-stone-600 leading-relaxed">
                        {lang === "te" ? faq.answerTe || faq.answer : faq.answer}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ============================================================ */}
      {/* TICKET CREATED CONFIRMATION VIEW                             */}
      {/* ============================================================ */}
      {view === "created" && createdTicket && (
        <section className="max-w-2xl mx-auto bg-white rounded-[32px] border border-stone-200 p-7 sm:p-10 text-center space-y-5 shadow-[0_18px_40px_-24px_rgba(21,20,18,0.22)]">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center ring-4 ring-emerald-50">
            <CheckCircle2 size={34} />
          </div>
          <div className="space-y-1.5">
            <h1
              className="text-2xl sm:text-3xl font-bold text-stone-900"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {copy.ticketCreatedTitle}
            </h1>
            <p className="text-sm text-stone-500">{copy.ticketCreatedSubtitle}</p>
          </div>

          <div className="inline-flex items-center gap-3 rounded-2xl bg-[#151412] text-white px-5 py-3.5">
            <span className="font-mono text-lg sm:text-xl font-bold tracking-wider text-amber-300">
              {createdTicket.ticketNumber}
            </span>
            <button
              type="button"
              onClick={() => handleCopyText(createdTicket.ticketNumber)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors"
              aria-label="Copy ticket ID"
            >
              {copiedId === createdTicket.ticketNumber ? (
                <Check size={16} className="text-emerald-400" />
              ) : (
                <Copy size={16} />
              )}
            </button>
          </div>

          <div className="rounded-2xl bg-[#faf9f6] border border-stone-200/80 p-4 text-left space-y-1.5 text-xs">
            <p className="font-bold text-stone-900 text-sm">{createdTicket.subject}</p>
            <p className="text-stone-600">
              Category: {CATEGORY_MAP[createdTicket.category]?.labelEn} · Priority:{" "}
              {SUPPORT_PRIORITY_META[createdTicket.priority].labelEn}
            </p>
            {createdTicket.orderShortRef && (
              <p className="text-stone-600 font-mono">
                Linked Order: {createdTicket.orderShortRef}
              </p>
            )}
            <p className="text-emerald-800 font-semibold">
              Sent to: {createdTicket.shopName ? `${createdTicket.shopName} (Shop Owner)` : "VillageMart Admin Support"}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => openTicketDetail(createdTicket.ticketId)}
              className="px-5 py-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold transition-colors"
            >
              {copy.trackTicket}
            </button>
            <button
              type="button"
              onClick={() => setView("home")}
              className="px-5 py-3 rounded-xl border border-stone-200 hover:border-stone-400 text-stone-700 text-sm font-semibold"
            >
              {copy.backToHome}
            </button>
          </div>
        </section>
      )}

      {/* ============================================================ */}
      {/* TICKET DETAIL & LIVE TRACKING VIEW                           */}
      {/* ============================================================ */}
      {view === "detail" && (
        selectedTicket ? (
          <div className="space-y-6">
            {/* Ticket Summary Header */}
            <section className="bg-white rounded-[28px] border border-stone-200/90 p-5 sm:p-7 space-y-5 shadow-[0_14px_34px_-24px_rgba(21,20,18,0.18)]">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyText(selectedTicket.ticketNumber)}
                      className="inline-flex items-center gap-1.5 font-mono text-xs font-bold bg-[#151412] text-amber-300 px-3 py-1 rounded-lg hover:bg-stone-800 transition-colors"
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
                        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border",
                        SUPPORT_STATUS_META[selectedTicket.status].badgeClass
                      )}
                    >
                      <span
                        className={cn(
                          "w-1.5 h-1.5 rounded-full",
                          SUPPORT_STATUS_META[selectedTicket.status].dotClass
                        )}
                      />
                      {lang === "te"
                        ? SUPPORT_STATUS_META[selectedTicket.status].labelTe
                        : SUPPORT_STATUS_META[selectedTicket.status].labelEn}
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold border",
                        SUPPORT_PRIORITY_META[selectedTicket.priority].badgeClass
                      )}
                    >
                      {lang === "te"
                        ? SUPPORT_PRIORITY_META[selectedTicket.priority].labelTe
                        : SUPPORT_PRIORITY_META[selectedTicket.priority].labelEn}
                    </span>
                    {selectedTicket.isEscalated && (
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-600 text-white">
                        Escalated
                      </span>
                    )}
                  </div>

                  <h1
                    className="text-xl sm:text-2xl font-bold text-stone-900 leading-snug"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {selectedTicket.subject}
                  </h1>
                  <p className="text-xs text-stone-500 tabular-nums">
                    {lang === "te"
                      ? CATEGORY_MAP[selectedTicket.category]?.labelTe
                      : CATEGORY_MAP[selectedTicket.category]?.labelEn}{" "}
                    · Created {formatSupportDateTime(selectedTicket.createdAtIso)} · Last updated{" "}
                    {formatSupportDateTime(
                      selectedTicket.latestActivityAtIso || selectedTicket.createdAtIso
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canReopenSelected && (
                    <button
                      type="button"
                      onClick={() => setShowReopenBox((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors"
                    >
                      <RotateCcw size={14} />
                      <span>{copy.reopenTicket}</span>
                    </button>
                  )}
                  {isTicketHideable(selectedTicket.status) && (
                    <button
                      type="button"
                      onClick={() => setHideTarget(selectedTicket)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-600 hover:text-white text-rose-700 text-xs font-semibold transition-colors"
                    >
                      <Trash2 size={14} />
                      <span>{copy.removeTicket}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Description & Linked Order Info */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-stone-100">
                <div className="lg:col-span-8 space-y-3">
                  <p className="text-sm text-stone-700 whitespace-pre-wrap leading-relaxed">
                    {selectedTicket.description}
                  </p>
                  <SupportAttachmentGallery
                    attachments={selectedTicket.attachments}
                    onPreviewImage={setPreviewAttachment}
                  />
                </div>
                {(selectedTicket.orderSnapshot ||
                  selectedTicket.paymentSnapshot ||
                  selectedTicket.orderId ||
                  selectedTicket.productName ||
                  selectedTicket.shopName) && (
                  <div className="lg:col-span-4 space-y-2.5 text-xs">
                    {(selectedTicket.orderSnapshot || selectedTicket.paymentSnapshot) && (
                      <SupportLinkedContextCards
                        orderSnapshot={selectedTicket.orderSnapshot}
                        paymentSnapshot={selectedTicket.paymentSnapshot}
                        viewerRole="customer"
                      />
                    )}
                    {!selectedTicket.orderSnapshot && !selectedTicket.paymentSnapshot && (
                      <div className="rounded-2xl bg-[#faf9f6] border border-stone-200/80 p-4 space-y-2 text-xs">
                        <p className="font-bold text-stone-900">Related Order / Item</p>
                        {selectedTicket.orderShortRef && (
                          <p className="text-stone-700 font-mono">
                            Order: {selectedTicket.orderShortRef}
                          </p>
                        )}
                        {selectedTicket.shopName && (
                          <p className="text-stone-700">Shop: {selectedTicket.shopName}</p>
                        )}
                        {typeof selectedTicket.orderAmount === "number" && (
                          <p className="text-stone-700 tabular-nums">
                            Amount: ₹{selectedTicket.orderAmount.toLocaleString("en-IN")}
                          </p>
                        )}
                        {selectedTicket.productName && (
                          <p className="text-stone-700">Product: {selectedTicket.productName}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Reopen Form */}
              {showReopenBox && canReopenSelected && (
                <form
                  onSubmit={handleReopenSubmit}
                  className="rounded-2xl bg-amber-50/80 border border-amber-200 p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-amber-900">
                    {lang === "te"
                      ? "టికెట్‌ను మళ్లీ తెరవడానికి కారణం:"
                      : "Reason for reopening this ticket:"}
                  </p>
                  <textarea
                    rows={2}
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    maxLength={400}
                    required
                    placeholder="Briefly explain why the issue still needs attention..."
                    className="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-sm outline-none focus:border-amber-500"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={reopening}
                      className="px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {reopening ? "Reopening..." : copy.reopenTicket}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowReopenBox(false)}
                      className="px-3 py-2 rounded-xl border border-amber-300 text-xs font-semibold text-amber-900"
                    >
                      {copy.cancel}
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* 6-Stage Progress Timeline */}
            <section className="bg-white rounded-[28px] border border-stone-200/90 p-5 sm:p-6 space-y-4">
              <h2
                className="text-lg font-bold text-stone-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {copy.timelineTitle}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {SUPPORT_TIMELINE_ORDER.map((step, idx) => {
                  const currentIdx = SUPPORT_TIMELINE_ORDER.indexOf(selectedTicket.status);
                  const isCurrent = step === selectedTicket.status;
                  const isDone = idx < currentIdx || (isCurrent && (step === "resolved" || step === "closed"));
                  const meta = SUPPORT_STATUS_META[step];
                  const histEntry = [...(selectedTicket.statusHistory || [])]
                    .reverse()
                    .find((h) => h.status === step);

                  return (
                    <div
                      key={step}
                      className={cn(
                        "rounded-2xl border p-3 space-y-1.5 transition-all",
                        isCurrent
                          ? "bg-[#151412] text-white border-[#151412]"
                          : isDone
                          ? "bg-emerald-50/60 border-emerald-200 text-emerald-950"
                          : "bg-[#faf9f6] border-stone-200/80 text-stone-500"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={cn(
                            "w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center",
                            isCurrent
                              ? "bg-amber-300 text-[#151412]"
                              : isDone
                              ? "bg-emerald-600 text-white"
                              : "bg-stone-200 text-stone-600"
                          )}
                        >
                          {isDone ? <Check size={11} /> : idx + 1}
                        </span>
                      </div>
                      <p className="text-xs font-bold leading-tight">
                        {lang === "te" ? meta.labelTe : meta.labelEn}
                      </p>
                      <p
                        className={cn(
                          "text-[10px] tabular-nums",
                          isCurrent ? "text-zinc-300" : "text-stone-400"
                        )}
                      >
                        {histEntry?.atIso ? formatSupportDateTime(histEntry.atIso) : "Pending"}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Satisfaction Rating (only on resolved / closed) */}
            {isTicketHideable(selectedTicket.status) && (
              <section className="bg-white rounded-[28px] border border-emerald-200 p-5 sm:p-6 space-y-3">
                <h2
                  className="text-lg font-bold text-stone-900"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {copy.rateExperience}
                </h2>
                {selectedTicket.rating ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          size={20}
                          className={
                            n <= Number(selectedTicket.rating)
                              ? "fill-amber-400 text-amber-400"
                              : "text-stone-300"
                          }
                        />
                      ))}
                      <span className="ml-2 text-xs font-bold text-stone-700">
                        {selectedTicket.rating}/5 Submitted
                      </span>
                    </div>
                    {selectedTicket.ratingFeedback && (
                      <p className="text-xs text-stone-600">"{selectedTicket.ratingFeedback}"</p>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleRatingSubmit} className="space-y-3">
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRatingDraft(n)}
                          className="p-1"
                          aria-label={`Rate ${n} stars`}
                        >
                          <Star
                            size={24}
                            className={
                              n <= ratingDraft
                                ? "fill-amber-400 text-amber-400"
                                : "text-stone-300 hover:text-amber-300"
                            }
                          />
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={ratingFeedback}
                      onChange={(e) => setRatingFeedback(e.target.value)}
                      maxLength={500}
                      placeholder="Optional feedback about your support experience..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      disabled={ratingDraft < 1 || savingRating}
                      className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {savingRating ? "Saving..." : "Submit Rating"}
                    </button>
                  </form>
                )}
              </section>
            )}

            {/* Conversation Thread + Composer */}
            <section className="bg-white rounded-[28px] border border-stone-200/90 p-5 sm:p-6 space-y-5">
              <h2
                className="text-lg font-bold text-stone-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {copy.conversationTitle}
              </h2>

              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {messages.length === 0 ? (
                  <p className="text-sm text-stone-500 py-4 text-center bg-[#faf9f6] rounded-2xl border border-stone-100">
                    No messages yet. You can add more details below anytime.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isStaff = msg.senderRole === "admin" || msg.senderRole === "shopkeeper";
                    const isShopOwner = msg.senderRole === "shopkeeper";
                    return (
                      <div
                        key={msg.messageId}
                        className={cn(
                          "flex",
                          isStaff ? "justify-start" : "justify-end"
                        )}
                      >
                        <div
                          className={cn(
                            "max-w-[88%] sm:max-w-[75%] rounded-2xl px-4 py-3 space-y-2 border",
                            isStaff
                              ? isShopOwner
                                ? "bg-emerald-50/70 border-emerald-200 text-stone-900"
                                : "bg-[#faf9f6] border-stone-200 text-stone-900"
                              : "bg-[#151412] border-[#151412] text-white"
                          )}
                        >
                          <div className="flex items-center justify-between gap-4 text-[11px]">
                            <span
                              className={cn(
                                "font-bold",
                                isStaff
                                  ? isShopOwner
                                    ? "text-emerald-800"
                                    : "text-orange-700"
                                  : "text-amber-300"
                              )}
                            >
                              {isShopOwner
                                ? `${msg.senderName || "Shop Owner"} (Shop Owner)`
                                : msg.senderRole === "admin"
                                ? msg.senderName || "VillageMart Support"
                                : "You"}
                            </span>
                            <span
                              className={cn(
                                "tabular-nums",
                                isStaff ? "text-stone-400" : "text-zinc-400"
                              )}
                            >
                              {formatSupportDateTime(msg.createdAtIso)}
                            </span>
                          </div>
                          {msg.body && (
                            <p className="text-sm whitespace-pre-wrap leading-relaxed">
                              {msg.body}
                            </p>
                          )}
                          <SupportAttachmentGallery
                            attachments={msg.attachments}
                            onPreviewImage={setPreviewAttachment}
                            compact
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Reply Composer (enabled on non-closed tickets) */}
              {selectedTicket.status !== "closed" && (
                <form
                  onSubmit={handleSendReply}
                  className="pt-4 border-t border-stone-100 space-y-3"
                >
                  <textarea
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    maxLength={2500}
                    placeholder={copy.replyPlaceholder}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[#faf9f6] border border-stone-200 text-sm outline-none focus:border-orange-500 resize-y"
                  />

                  {replyAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {replyAttachments.map((att) => (
                        <div
                          key={att.id}
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-stone-100 text-xs"
                        >
                          <Paperclip size={12} className="text-stone-500" />
                          <span className="truncate max-w-[140px] font-medium">{att.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyAttachments((prev) => prev.filter((x) => x.id !== att.id))
                            }
                            className="text-stone-400 hover:text-rose-600"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <input
                        ref={replyFileRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        multiple
                        className="hidden"
                        onChange={(e) => handleFileAdd(e.target.files, "reply")}
                      />
                      <button
                        type="button"
                        disabled={uploadingReplyFile || replyAttachments.length >= 3}
                        onClick={() => replyFileRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:border-orange-400 text-xs font-semibold text-stone-700 disabled:opacity-50"
                      >
                        {uploadingReplyFile ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Paperclip size={14} />
                        )}
                        <span>Attach ({replyAttachments.length}/3)</span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={sendingReply || uploadingReplyFile}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60"
                    >
                      {sendingReply ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Send size={15} />
                      )}
                      <span>{copy.sendReply}</span>
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Activity History */}
            {activityLogs.length > 0 && (
              <section className="bg-white rounded-[28px] border border-stone-200/90 p-5 sm:p-6 space-y-3">
                <h3 className="text-sm font-bold text-stone-900">Ticket Activity History</h3>
                <div className="divide-y divide-stone-100">
                  {activityLogs.map((log) => (
                    <div key={log.logId} className="py-2.5 flex flex-wrap justify-between gap-2 text-xs">
                      <span className="text-stone-700">{log.summary}</span>
                      <span className="text-stone-400 tabular-nums">
                        {formatSupportDateTime(log.createdAtIso)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center space-y-3">
            <p className="text-sm text-stone-600">Ticket not found or no longer visible.</p>
            <button
              type="button"
              onClick={() => setView("home")}
              className="px-4 py-2 rounded-xl bg-[#151412] text-white text-xs font-semibold"
            >
              {copy.backToHome}
            </button>
          </div>
        )
      )}

      {/* ============================================================ */}
      {/* SOFT-HIDE CONFIRMATION MODAL (RESOLVED/CLOSED ONLY)          */}
      {/* ============================================================ */}
      {hideTarget && (
        <div
          className="fixed inset-0 z-[95] bg-[#151412]/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !hidingTicket && setHideTarget(null)}
        >
          <div
            className="bg-white rounded-3xl border border-stone-200 max-w-md w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <Trash2 size={22} />
            </div>
            <div className="space-y-1.5">
              <h3
                className="text-lg font-bold text-stone-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {copy.hideConfirmTitle}
              </h3>
              <p className="text-xs font-mono font-semibold text-stone-600">
                {hideTarget.ticketNumber} · {hideTarget.subject}
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">{copy.hideConfirmBody}</p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={hidingTicket}
                onClick={() => setHideTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                disabled={hidingTicket}
                onClick={handleConfirmHide}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {hidingTicket && <Loader2 size={14} className="animate-spin" />}
                <span>{copy.confirmRemove}</span>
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
