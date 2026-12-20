import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db, sendNotification } from "./firebase";
import {
  triggerAdminPushEvent,
  triggerCustomerPushEvent,
  triggerShopPushEvent,
} from "./pushNotificationService";

export type SupportLang = "en" | "te";

export type SupportCategoryId =
  | "order_issues"
  | "payment_issues"
  | "product_issues"
  | "delivery_issues"
  | "order_cancellation"
  | "refund_issues"
  | "wallet_issues"
  | "digital_katha_issues"
  | "account_login_issues"
  | "shop_seller_issues"
  | "offers_discounts"
  | "referral_rewards"
  | "membership_card_issues"
  | "other_issues";

export type SupportPriority = "low" | "medium" | "high" | "urgent";

export type SupportStatus =
  | "submitted"
  | "under_review"
  | "in_progress"
  | "waiting_for_customer"
  | "resolved"
  | "closed";

export interface SupportAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
}

export type SupportActorRole = "customer" | "shopkeeper" | "admin";

export type SupportContextType = "general" | "order" | "payment";

export interface SupportOrderItemSnapshot {
  name: string;
  quantity: number;
  price: number;
}

export interface SupportOrderSnapshot {
  orderId: string;
  orderDateIso: string;
  orderStatus: string;
  shopId: string;
  shopName: string;
  items: SupportOrderItemSnapshot[];
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  deliveryAddress: string;
  deliveryNote?: string;
}

export interface SupportPaymentSnapshot {
  paymentId: string;
  orderId: string;
  paymentDateIso: string;
  paymentMethod: string;
  paymentChannel: string;
  amount: number;
  paymentStatus: string;
  verificationStage: string;
  transactionRef?: string;
  refundStatus?: string;
  instrumentLabel?: string;
}

export function isOrderEligibleForSupport(status?: string | null): boolean {
  const norm = String(status || "").trim().toLowerCase();
  return norm !== "delivered";
}

export function isPaymentEligibleForSupport(
  status?: string | null,
  verificationStage?: string | null
): boolean {
  const normStatus = String(status || "").trim().toLowerCase();
  const normStage = String(verificationStage || "").trim().toLowerCase();
  return normStatus !== "verified" && normStage !== "verified";
}

export interface SupportStatusHistoryItem {
  status: SupportStatus;
  atIso: string;
  byRole: SupportActorRole;
  byName: string;
  note?: string;
}

export interface SupportTicketDoc {
  ticketId: string;
  ticketNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  category: SupportCategoryId;
  priority: SupportPriority;
  status: SupportStatus;
  subject: string;
  description: string;
  supportContextType?: SupportContextType;
  orderId: string;
  orderShortRef: string;
  orderAmount: number | null;
  paymentId?: string;
  paymentRef?: string;
  paymentAmount?: number | null;
  orderSnapshot?: SupportOrderSnapshot | null;
  paymentSnapshot?: SupportPaymentSnapshot | null;
  shopId: string;
  shopName: string;
  shopOwnerUid?: string;
  assignedTo?: "admin" | "shopkeeper";
  productName: string;
  attachments: SupportAttachment[];
  statusHistory: SupportStatusHistoryItem[];
  latestAdminReply: string;
  latestActivitySummary: string;
  latestActivityAtIso: string;
  lastAdminUid?: string;
  hiddenByCustomer: boolean;
  hiddenAtIso?: string;
  isEscalated: boolean;
  reopenReason?: string;
  rating?: number | null;
  ratingFeedback?: string;
  resolvedAtIso?: string;
  closedAtIso?: string;
  createdAtIso: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface SupportMessageDoc {
  messageId: string;
  ticketId: string;
  customerId: string;
  shopId?: string;
  shopOwnerUid?: string;
  senderUid: string;
  senderRole: SupportActorRole;
  senderName: string;
  body: string;
  attachments: SupportAttachment[];
  createdAtIso: string;
  createdAt?: any;
}

export interface SupportInternalNoteDoc {
  noteId: string;
  ticketId: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAtIso: string;
  createdAt?: any;
}

export interface SupportActivityLogDoc {
  logId: string;
  ticketId: string;
  customerId: string;
  shopId?: string;
  shopOwnerUid?: string;
  actorUid: string;
  actorRole: SupportActorRole;
  actorName: string;
  action: string;
  summary: string;
  createdAtIso: string;
  createdAt?: any;
}

export interface SupportFaqDoc {
  faqId: string;
  category: string;
  question: string;
  answer: string;
  questionTe?: string;
  answerTe?: string;
  helpfulCount: number;
  notHelpfulCount: number;
  isActive: boolean;
  sortOrder?: number;
  isBuiltIn?: boolean;
  updatedAt?: any;
}

export interface SupportTemplateDoc {
  templateId: string;
  title: string;
  category: string;
  body: string;
  createdAtIso?: string;
  updatedAt?: any;
}

export interface SupportSettingsDoc {
  settingId: string;
  responseTargetText: string;
  responseTargetTextTe: string;
  enableCustomerReopen: boolean;
  allowReopenWindowDays: number;
  updatedAt?: any;
}

export interface SupportCategoryMeta {
  id: SupportCategoryId;
  labelEn: string;
  labelTe: string;
  descEn: string;
  descTe: string;
  iconKey:
    | "package"
    | "creditCard"
    | "shoppingBag"
    | "truck"
    | "xCircle"
    | "rotateCcw"
    | "wallet"
    | "bookOpen"
    | "user"
    | "store"
    | "tag"
    | "gift"
    | "award"
    | "helpCircle";
  accentBg: string;
  accentText: string;
}

export const SUPPORT_CATEGORIES: SupportCategoryMeta[] = [
  {
    id: "order_issues",
    labelEn: "Orders",
    labelTe: "ఆర్డర్లు",
    descEn: "Status, items, or bill queries",
    descTe: "ఆర్డర్ స్థితి, వస్తువులు లేదా బిల్లు",
    iconKey: "package",
    accentBg: "bg-orange-50",
    accentText: "text-orange-700",
  },
  {
    id: "payment_issues",
    labelEn: "Payments",
    labelTe: "చెల్లింపులు",
    descEn: "UPI QR, UTR, COD & verification",
    descTe: "UPI QR, UTR, COD ధృవీకరణ",
    iconKey: "creditCard",
    accentBg: "bg-emerald-50",
    accentText: "text-emerald-700",
  },
  {
    id: "product_issues",
    labelEn: "Products",
    labelTe: "ఉత్పత్తులు",
    descEn: "Damaged, wrong, or missing items",
    descTe: "దెబ్బతిన్న, తప్పు లేదా తక్కువ వస్తువులు",
    iconKey: "shoppingBag",
    accentBg: "bg-amber-50",
    accentText: "text-amber-700",
  },
  {
    id: "delivery_issues",
    labelEn: "Delivery",
    labelTe: "డెలివరీ",
    descEn: "Delay, drop address, or arrival",
    descTe: "ఆలస్యం లేదా డెలివరీ చిరునామా",
    iconKey: "truck",
    accentBg: "bg-sky-50",
    accentText: "text-sky-700",
  },
  {
    id: "order_cancellation",
    labelEn: "Cancellation",
    labelTe: "ఆర్డర్ రద్దు",
    descEn: "Cancel or modify pending order",
    descTe: "పెండింగ్ ఆర్డర్‌ను రద్దు చేయడం",
    iconKey: "xCircle",
    accentBg: "bg-rose-50",
    accentText: "text-rose-700",
  },
  {
    id: "refund_issues",
    labelEn: "Refunds",
    labelTe: "రిఫండ్లు",
    descEn: "Refund status or reversals",
    descTe: "రిఫండ్ స్థితి లేదా మొత్తం తిరిగి",
    iconKey: "rotateCcw",
    accentBg: "bg-indigo-50",
    accentText: "text-indigo-700",
  },
  {
    id: "wallet_issues",
    labelEn: "Wallet",
    labelTe: "వాలెట్",
    descEn: "Smart Wallet balance & debits",
    descTe: "స్మార్ట్ వాలెట్ బ్యాలెన్స్ & లావాదేవీలు",
    iconKey: "wallet",
    accentBg: "bg-teal-50",
    accentText: "text-teal-700",
  },
  {
    id: "digital_katha_issues",
    labelEn: "Digital Katha",
    labelTe: "డిజిటల్ ఖాతా",
    descEn: "Credit book & physical cash receipts",
    descTe: "అప్పు ఖాతా & నగదు రసీదులు",
    iconKey: "bookOpen",
    accentBg: "bg-stone-100",
    accentText: "text-stone-800",
  },
  {
    id: "account_login_issues",
    labelEn: "Account & Login",
    labelTe: "ఖాతా & లాగిన్",
    descEn: "Sign-in, profile, or access help",
    descTe: "లాగిన్, ప్రొఫైల్ లేదా యాక్సెస్ సహాయం",
    iconKey: "user",
    accentBg: "bg-violet-50",
    accentText: "text-violet-700",
  },
  {
    id: "shop_seller_issues",
    labelEn: "Shop & Seller",
    labelTe: "షాప్ & విక్రేత",
    descEn: "Store timing, pricing, or service",
    descTe: "షాప్ సమయాలు, ధరలు లేదా సేవ",
    iconKey: "store",
    accentBg: "bg-orange-50",
    accentText: "text-orange-800",
  },
  {
    id: "offers_discounts",
    labelEn: "Offers & Combos",
    labelTe: "ఆఫర్లు & కాంబోలు",
    descEn: "Combo bundles & discounts",
    descTe: "కాంబో బండిల్స్ & తగ్గింపులు",
    iconKey: "tag",
    accentBg: "bg-pink-50",
    accentText: "text-pink-700",
  },
  {
    id: "referral_rewards",
    labelEn: "Referrals & Rewards",
    labelTe: "రిఫరల్ రివార్డులు",
    descEn: "Invite bonus & referral tracking",
    descTe: "ఆహ్వాన బోనస్ & రిఫరల్ ట్రాకింగ్",
    iconKey: "gift",
    accentBg: "bg-amber-50",
    accentText: "text-amber-800",
  },
  {
    id: "membership_card_issues",
    labelEn: "Membership Card",
    labelTe: "మెంబర్‌షిప్ కార్డ్",
    descEn: "2% discount card & renewals",
    descTe: "2% తగ్గింపు కార్డ్ & పునరుద్ధరణ",
    iconKey: "award",
    accentBg: "bg-yellow-50",
    accentText: "text-yellow-800",
  },
  {
    id: "other_issues",
    labelEn: "Other",
    labelTe: "ఇతర విషయాలు",
    descEn: "General questions or feedback",
    descTe: "సాధారణ ప్రశ్నలు లేదా సూచనలు",
    iconKey: "helpCircle",
    accentBg: "bg-zinc-100",
    accentText: "text-zinc-700",
  },
];

export const CATEGORY_MAP: Record<SupportCategoryId, SupportCategoryMeta> = SUPPORT_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SupportCategoryId, SupportCategoryMeta>
);

export const SUPPORT_TIMELINE_ORDER: SupportStatus[] = [
  "submitted",
  "under_review",
  "in_progress",
  "waiting_for_customer",
  "resolved",
  "closed",
];

export const SUPPORT_STATUS_META: Record<
  SupportStatus,
  {
    labelEn: string;
    labelTe: string;
    badgeClass: string;
    dotClass: string;
    descEn: string;
    descTe: string;
  }
> = {
  submitted: {
    labelEn: "Submitted",
    labelTe: "సమర్పించబడింది",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    dotClass: "bg-sky-500",
    descEn: "Ticket logged and queued for support review.",
    descTe: "టికెట్ నమోదు చేయబడింది మరియు సమీక్ష కోసం ఉంది.",
  },
  under_review: {
    labelEn: "Under Review",
    labelTe: "సమీక్షలో ఉంది",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    dotClass: "bg-indigo-500",
    descEn: "Support team is checking your issue details.",
    descTe: "సపోర్ట్ బృందం మీ సమస్య వివరాలను పరిశీలిస్తోంది.",
  },
  in_progress: {
    labelEn: "In Progress",
    labelTe: "పని జరుగుతోంది",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
    descEn: "We are actively working on resolving your request.",
    descTe: "మీ సమస్యను పరిష్కరించేందుకు పని చేస్తున్నాము.",
  },
  waiting_for_customer: {
    labelEn: "Waiting for Customer",
    labelTe: "మీ సమాధానం కోసం",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-300",
    dotClass: "bg-orange-600",
    descEn: "Please reply with the requested information.",
    descTe: "దయచేసి అడిగిన వివరాలతో సమాధానం ఇవ్వండి.",
  },
  resolved: {
    labelEn: "Resolved",
    labelTe: "పరిష్కరించబడింది",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dotClass: "bg-emerald-600",
    descEn: "Your issue has been marked resolved.",
    descTe: "మీ సమస్య పరిష్కరించబడినట్లు గుర్తించబడింది.",
  },
  closed: {
    labelEn: "Closed",
    labelTe: "మూసివేయబడింది",
    badgeClass: "bg-stone-100 text-stone-700 border-stone-300",
    dotClass: "bg-stone-500",
    descEn: "This ticket is closed and archived.",
    descTe: "ఈ టికెట్ మూసివేయబడింది.",
  },
};

export const SUPPORT_PRIORITY_META: Record<
  SupportPriority,
  {
    labelEn: string;
    labelTe: string;
    badgeClass: string;
  }
> = {
  low: {
    labelEn: "Low",
    labelTe: "తక్కువ",
    badgeClass: "bg-stone-100 text-stone-700 border-stone-200",
  },
  medium: {
    labelEn: "Medium",
    labelTe: "సాధారణం",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  high: {
    labelEn: "High",
    labelTe: "అధికం",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  urgent: {
    labelEn: "Urgent",
    labelTe: "అత్యవసరం",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
};

export const SUPPORT_FAQ_CATEGORIES = [
  { id: "all", labelEn: "All Topics", labelTe: "అన్ని అంశాలు" },
  { id: "order_issues", labelEn: "Orders", labelTe: "ఆర్డర్లు" },
  { id: "payment_issues", labelEn: "Payments", labelTe: "చెల్లింపులు" },
  { id: "delivery_issues", labelEn: "Delivery", labelTe: "డెలివరీ" },
  { id: "refund_issues", labelEn: "Refunds", labelTe: "రిఫండ్లు" },
  { id: "order_cancellation", labelEn: "Cancellations", labelTe: "రద్దు" },
  { id: "wallet_issues", labelEn: "Wallet", labelTe: "వాలెట్" },
  { id: "digital_katha_issues", labelEn: "Digital Katha", labelTe: "డిజిటల్ ఖాతా" },
  { id: "membership_card_issues", labelEn: "Membership", labelTe: "మెంబర్‌షిప్" },
  { id: "referral_rewards", labelEn: "Referrals & Offers", labelTe: "రిఫరల్స్ & ఆఫర్లు" },
  { id: "account_login_issues", labelEn: "Account", labelTe: "ఖాతా" },
];

export const DEFAULT_SUPPORT_FAQS: SupportFaqDoc[] = [
  {
    faqId: "faq_default_orders_1",
    category: "order_issues",
    question: "How can I track my VillageMart order status?",
    answer:
      "Open My Orders from the menu or bottom bar to see live updates from Pending to Accepted, Shipped, and Delivered for each shop order.",
    questionTe: "నా VillageMart ఆర్డర్ స్థితిని ఎలా ట్రాక్ చేయాలి?",
    answerTe:
      "మెనూ లేదా బాటమ్ బార్‌లో 'My Orders' తెరిచి, పెండింగ్ నుండి ఆమోదించబడిన, పంపబడిన మరియు డెలివరీ అయిన లైవ్ స్థితిని చూడవచ్చు.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_payments_1",
    category: "payment_issues",
    question: "Why is my UPI QR payment showing pending manual review?",
    answer:
      "When you pay by UPI QR and upload a screenshot or UTR, VillageMart runs verification checks. If the amount or UTR cannot be read clearly, the shop owner or admin reviews it manually before confirming.",
    questionTe: "నా UPI QR చెల్లింపు మాన్యువల్ సమీక్షలో ఎందుకు ఉంది?",
    answerTe:
      "మీరు UPI QR ద్వారా చెల్లించి స్క్రీన్‌షాట్ లేదా UTR అప్‌లోడ్ చేసినప్పుడు, మొత్తం లేదా UTR స్పష్టంగా చదవబడకపోతే షాప్ యజమాని లేదా అడ్మిన్ మాన్యువల్‌గా తనిఖీ చేసి నిర్ధారిస్తారు.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_katha_1",
    category: "digital_katha_issues",
    question: "Can I pay my Digital Katha balance online?",
    answer:
      "Digital Katha dues follow the shop's physical cash counter policy. Please pay cash directly at the village shop counter so the shopkeeper can record the payment and issue an official cash receipt.",
    questionTe: "నా డిజిటల్ ఖాతా బ్యాలెన్స్‌ను ఆన్‌లైన్‌లో చెల్లించవచ్చా?",
    answerTe:
      "డిజిటల్ ఖాతా బకాయిలను షాప్ కౌంటర్ వద్ద నేరుగా నగదు రూపంలో చెల్లించాలి. షాప్ యజమాని మీ చెల్లింపును నమోదు చేసి అధికారిక నగదు రసీదు జారీ చేస్తారు.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_membership_1",
    category: "membership_card_issues",
    question: "How does the VillageMart 2% Membership Card discount work?",
    answer:
      "When you hold an active paid digital Membership Card for a specific neighborhood shop, your eligible orders from that shop automatically receive the 2% discount during checkout.",
    questionTe: "VillageMart 2% మెంబర్‌షిప్ కార్డ్ తగ్గింపు ఎలా పని చేస్తుంది?",
    answerTe:
      "నిర్దిష్ట షాప్ కోసం యాక్టివ్ మెంబర్‌షిప్ కార్డ్ ఉన్నప్పుడు, ఆ షాప్ నుండి మీరు చేసే అర్హత గల ఆర్డర్లపై చెక్‌అవుట్ సమయంలో స్వయంచాలకంగా 2% తగ్గింపు వర్తిస్తుంది.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_wallet_1",
    category: "wallet_issues",
    question: "Where can I check my Smart Wallet balance and transactions?",
    answer:
      "Go to Smart Wallet in your side menu to view your available wallet balance, cashback credits, referral rewards, and full transaction ledger.",
    questionTe: "నా స్మార్ట్ వాలెట్ బ్యాలెన్స్ మరియు లావాదేవీలను ఎక్కడ చూడాలి?",
    answerTe:
      "సైడ్ మెనూలో 'Smart Wallet' తెరిచి మీ అందుబాటులో ఉన్న బ్యాలెన్స్, క్యాష్‌బ్యాక్, రిఫరల్ రివార్డులు మరియు లావాదేవీల చరిత్రను చూడవచ్చు.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_referral_1",
    category: "referral_rewards",
    question: "How do Referral Rewards and Combo Offers work?",
    answer:
      "Share your referral code from Refer & Earn. When a new friend completes their qualifying first order, rewards are processed to your Smart Wallet. Combo Offers let you buy bundled shop items at discounted rates.",
    questionTe: "రిఫరల్ రివార్డులు మరియు కాంబో ఆఫర్లు ఎలా పని చేస్తాయి?",
    answerTe:
      "'Refer & Earn' నుండి మీ రిఫరల్ కోడ్‌ను షేర్ చేయండి. కొత్త స్నేహితుడు అర్హత గల మొదటి ఆర్డర్ పూర్తి చేసిన తర్వాత రివార్డ్ మీ స్మార్ట్ వాలెట్‌లో జమ అవుతుంది.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_cancel_1",
    category: "order_cancellation",
    question: "How do I request an order cancellation?",
    answer:
      "If your order has not been packed or shipped yet, open a Cancellation ticket with your Order ID selected so our team can coordinate with the shop quickly.",
    questionTe: "ఆర్డర్ రద్దు చేయాలని ఎలా అభ్యర్థించాలి?",
    answerTe:
      "మీ ఆర్డర్ ఇంకా ప్యాక్ లేదా షిప్ కాకపోతే, మీ Order ID ఎంచుకుని Cancellation టికెట్ సృష్టించండి.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_refund_1",
    category: "refund_issues",
    question: "What should I include when raising a refund issue?",
    answer:
      "Select the related order, enter your UTR or payment reference if you paid online, and attach a clear screenshot or product photo (JPG, PNG, WebP, or PDF).",
    questionTe: "రిఫండ్ సమస్య కోసం టికెట్ వేసేటప్పుడు ఏ వివరాలు ఇవ్వాలి?",
    answerTe:
      "సంబంధిత ఆర్డర్‌ను ఎంచుకోండి, ఆన్‌లైన్ చెల్లింపు అయితే UTR నంబర్ ఇవ్వండి మరియు స్పష్టమైన స్క్రీన్‌షాట్ లేదా ఫోటో జత చేయండి.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_delivery_1",
    category: "delivery_issues",
    question: "What if a shop is marked CLOSED when I want to order?",
    answer:
      "Shopkeepers independently control their OPEN/CLOSED status and operating hours. Closed shops show their expected reopening time and pause new orders until reopened.",
    questionTe: "నేను ఆర్డర్ చేయాలనుకున్నప్పుడు షాప్ CLOSED అని చూపిస్తే ఏమి చేయాలి?",
    answerTe:
      "షాప్ యజమానులు తమ OPEN/CLOSED స్థితిని స్వయంగా నిర్వహిస్తారు. మూసి ఉన్న షాప్‌లు మళ్లీ తెరిచే సమయాన్ని చూపుతాయి.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
  {
    faqId: "faq_default_account_1",
    category: "account_login_issues",
    question: "How do I update my phone number or delivery address?",
    answer:
      "Open My Profile from the navigation menu to update your name, contact phone, profile photo, and saved village delivery addresses.",
    questionTe: "నా ఫోన్ నంబర్ లేదా డెలివరీ చిరునామాను ఎలా మార్చాలి?",
    answerTe:
      "మెనూలో 'My Profile' తెరిచి మీ పేరు, ఫోన్ నంబర్, ఫోటో మరియు డెలివరీ చిరునామాను నవీకరించవచ్చు.",
    helpfulCount: 0,
    notHelpfulCount: 0,
    isActive: true,
    isBuiltIn: true,
  },
];

export const DEFAULT_SUPPORT_SETTINGS: SupportSettingsDoc = {
  settingId: "global",
  responseTargetText: "",
  responseTargetTextTe: "",
  enableCustomerReopen: true,
  allowReopenWindowDays: 7,
};

export const SUPPORT_COPY: Record<
  SupportLang,
  {
    eyebrow: string;
    heading: string;
    subtitle: string;
    createNewTicket: string;
    searchTicketsPlaceholder: string;
    browseCategories: string;
    myTicketsTitle: string;
    myTicketsSubtitle: string;
    noTicketsTitle: string;
    noTicketsDesc: string;
    faqTitle: string;
    faqSubtitle: string;
    faqSearchPlaceholder: string;
    viewDetails: string;
    trackTicket: string;
    replyNeeded: string;
    removeTicket: string;
    backToHome: string;
    submitTicket: string;
    submitting: string;
    helpful: string;
    notHelpful: string;
    reopenTicket: string;
    rateExperience: string;
    hideConfirmTitle: string;
    hideConfirmBody: string;
    cancel: string;
    confirmRemove: string;
    hiddenNote: string;
    attachmentsLabel: string;
    uploadHint: string;
    contactInfoTitle: string;
    timelineTitle: string;
    conversationTitle: string;
    sendReply: string;
    replyPlaceholder: string;
    ticketCreatedTitle: string;
    ticketCreatedSubtitle: string;
  }
> = {
  en: {
    eyebrow: "VillageMart Help & Support",
    heading: "How can we help you?",
    subtitle:
      "Get help with orders, UPI QR payments, Digital Katha, memberships, wallet rewards, or delivery issues.",
    createNewTicket: "Create New Ticket",
    searchTicketsPlaceholder: "Search by Ticket ID, Order ID, or issue title...",
    browseCategories: "Choose an Issue Category",
    myTicketsTitle: "My Support Tickets",
    myTicketsSubtitle: "Track live updates, reply to support, and review past resolutions.",
    noTicketsTitle: "No support tickets found",
    noTicketsDesc: "Need assistance? Create a new ticket and our team will review it.",
    faqTitle: "Help Center & FAQs",
    faqSubtitle: "Quick answers for real VillageMart features before raising a ticket.",
    faqSearchPlaceholder: "Search help articles...",
    viewDetails: "View Details",
    trackTicket: "Track Ticket",
    replyNeeded: "Reply Now",
    removeTicket: "Remove",
    backToHome: "Back to Support Home",
    submitTicket: "Submit Support Ticket",
    submitting: "Submitting Ticket...",
    helpful: "Helpful",
    notHelpful: "Not helpful",
    reopenTicket: "Reopen Ticket",
    rateExperience: "Rate Support Resolution",
    hideConfirmTitle: "Remove this ticket from your list?",
    hideConfirmBody:
      "This will only hide the resolved/closed ticket from your view. Your full record remains safely stored in VillageMart Admin history.",
    cancel: "Cancel",
    confirmRemove: "Remove Ticket",
    hiddenNote: "Hidden from customer view — preserved in Admin history.",
    attachmentsLabel: "Attachments (Optional)",
    uploadHint: "JPG, PNG, WebP or PDF · Up to 3 files (max 250 KB each; images auto-compressed)",
    contactInfoTitle: "Your Contact Details",
    timelineTitle: "Live Ticket Progress",
    conversationTitle: "Support Conversation",
    sendReply: "Send Reply",
    replyPlaceholder: "Write your message to VillageMart Support...",
    ticketCreatedTitle: "Support Ticket Created",
    ticketCreatedSubtitle: "Save your unique Ticket ID below to track status updates anytime.",
  },
  te: {
    eyebrow: "VillageMart సహాయ కేంద్రం",
    heading: "మేము మీకు ఎలా సహాయపడగలము?",
    subtitle:
      "ఆర్డర్లు, UPI QR చెల్లింపులు, డిజిటల్ ఖాతా, మెంబర్‌షిప్, వాలెట్ లేదా డెలివరీ సమస్యలపై సహాయం పొందండి.",
    createNewTicket: "కొత్త టికెట్ సృష్టించండి",
    searchTicketsPlaceholder: "టికెట్ ID, ఆర్డర్ ID లేదా సమస్య పేరుతో వెతకండి...",
    browseCategories: "సమస్య వర్గాన్ని ఎంచుకోండి",
    myTicketsTitle: "నా సపోర్ట్ టికెట్లు",
    myTicketsSubtitle: "లైవ్ అప్‌డేట్‌లను ట్రాక్ చేయండి మరియు సపోర్ట్‌కు సమాధానం ఇవ్వండి.",
    noTicketsTitle: "సపోర్ట్ టికెట్లు లేవు",
    noTicketsDesc: "సహాయం కావాలా? కొత్త టికెట్ సృష్టించండి, మా బృందం పరిశీలిస్తుంది.",
    faqTitle: "సహాయ కేంద్రం & FAQ",
    faqSubtitle: "టికెట్ వేసే ముందు సాధారణ ప్రశ్నలకు తక్షణ సమాధానాలు.",
    faqSearchPlaceholder: "సహాయ కథనాలను వెతకండి...",
    viewDetails: "వివరాలు చూడండి",
    trackTicket: "ట్రాక్ చేయండి",
    replyNeeded: "సమాధానం ఇవ్వండి",
    removeTicket: "తొలగించు",
    backToHome: "సపోర్ట్ హోమ్‌కు తిరిగి",
    submitTicket: "సపోర్ట్ టికెట్ సమర్పించండి",
    submitting: "సమర్పిస్తున్నాము...",
    helpful: "ఉపయోగకరం",
    notHelpful: "ఉపయోగకరం కాదు",
    reopenTicket: "టికెట్ మళ్లీ తెరవండి",
    rateExperience: "సపోర్ట్ సేవకు రేటింగ్ ఇవ్వండి",
    hideConfirmTitle: "ఈ టికెట్‌ను మీ జాబితా నుండి తొలగించాలా?",
    hideConfirmBody:
      "ఈ పరిష్కరించబడిన/మూసివేయబడిన టికెట్ మీ వీక్షణ నుండి మాత్రమే దాచబడుతుంది. పూర్తి రికార్డ్ VillageMart అడ్మిన్ చరిత్రలో సురక్షితంగా ఉంటుంది.",
    cancel: "రద్దు",
    confirmRemove: "టికెట్ తొలగించు",
    hiddenNote: "కస్టమర్ వీక్షణ నుండి దాచబడింది — అడ్మిన్ చరిత్రలో సురక్షితంగా ఉంది.",
    attachmentsLabel: "అటాచ్‌మెంట్లు (ఐచ్ఛికం)",
    uploadHint: "JPG, PNG, WebP లేదా PDF · గరిష్టంగా 3 ఫైళ్లు (ఒక్కోటి 250 KB లోపు)",
    contactInfoTitle: "మీ సంప్రదింపు వివరాలు",
    timelineTitle: "లైవ్ టికెట్ పురోగతి",
    conversationTitle: "సపోర్ట్ సంభాషణ",
    sendReply: "సమాధానం పంపండి",
    replyPlaceholder: "VillageMart సపోర్ట్‌కు మీ సందేశం రాయండి...",
    ticketCreatedTitle: "సపోర్ట్ టికెట్ సృష్టించబడింది",
    ticketCreatedSubtitle: "స్టేటస్ అప్‌డేట్‌లను ట్రాక్ చేయడానికి మీ టికెట్ IDని భద్రపరుచుకోండి.",
  },
};

export function isTicketHideable(status: SupportStatus): boolean {
  return status === "resolved" || status === "closed";
}

export function safeSupportAttachmentUrl(raw?: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return trimmed;
  if (/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return trimmed;
  return null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSupportDateTime(isoOrValue?: any): string {
  if (!isoOrValue) return "—";
  let date: Date | null = null;
  if (typeof isoOrValue === "string") {
    const parsed = new Date(isoOrValue);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  } else if (typeof isoOrValue?.toDate === "function") {
    date = isoOrValue.toDate();
  } else if (typeof isoOrValue === "number") {
    date = new Date(isoOrValue);
  }
  if (!date || Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function suggestCategoryLocal(text: string): SupportCategoryId | null {
  const s = (text || "").toLowerCase().trim();
  if (s.length < 4) return null;
  if (/(katha|credit book|udhar|khata|due balance|cash receipt)/.test(s)) return "digital_katha_issues";
  if (/(membership|member card|2% discount|card expired|renewal)/.test(s)) return "membership_card_issues";
  if (/(refer|referral|invite|reward bonus|friend code)/.test(s)) return "referral_rewards";
  if (/(wallet|cashback|balance credit|wallet debit)/.test(s)) return "wallet_issues";
  if (/(refund|money back|return amount|reversed)/.test(s)) return "refund_issues";
  if (/(cancel|cancelled|cancellation|stop order)/.test(s)) return "order_cancellation";
  if (/(upi|qr|utr|screenshot|payment|paid|transaction|charged|failed payment)/.test(s))
    return "payment_issues";
  if (/(combo|offer|discount|coupon|deal|promo)/.test(s)) return "offers_discounts";
  if (/(deliver|delivery|late|not arrived|rider|address|drop)/.test(s)) return "delivery_issues";
  if (/(login|password|signup|account|blocked|suspended|otp|profile|sign in)/.test(s))
    return "account_login_issues";
  if (/(shop|seller|shopkeeper|store closed|merchant|behaviour|behavior)/.test(s))
    return "shop_seller_issues";
  if (/(damaged|expired|stale|rotten|wrong item|missing item|quality|product|quantity)/.test(s))
    return "product_issues";
  if (/(order|ordered|tracking|status|bill)/.test(s)) return "order_issues";
  return null;
}

export function detectDuplicateTickets(
  existing: SupportTicketDoc[],
  category: SupportCategoryId,
  subject: string,
  orderId: string
): SupportTicketDoc[] {
  const openTickets = existing.filter(
    (t) => !t.hiddenByCustomer && t.status !== "resolved" && t.status !== "closed"
  );
  const normSubj = subject.trim().toLowerCase();
  const words = normSubj.split(/\s+/).filter((w) => w.length >= 4);

  return openTickets.filter((t) => {
    if (orderId && t.orderId === orderId && t.category === category) return true;
    if (t.category === category && words.length >= 2) {
      const other = `${t.subject} ${t.description}`.toLowerCase();
      const hits = words.filter((w) => other.includes(w)).length;
      if (hits >= Math.min(2, words.length)) return true;
    }
    return false;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

async function compressSupportImage(file: File): Promise<{ dataUrl: string; sizeBytes: number; mimeType: string }> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Invalid image file."));
    img.src = rawUrl;
  });

  const maxSide = 1100;
  let { width, height } = img;
  if (width > maxSide || height > maxSide) {
    const scale = Math.min(maxSide / width, maxSide / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing unavailable.");
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.78;
  let outUrl = canvas.toDataURL("image/jpeg", quality);
  while (outUrl.length * 0.75 > 220 * 1024 && quality > 0.35) {
    quality -= 0.12;
    outUrl = canvas.toDataURL("image/jpeg", quality);
  }
  const base64Part = outUrl.split(",")[1] || "";
  const sizeBytes = Math.ceil((base64Part.length * 3) / 4);
  if (sizeBytes > 255 * 1024) {
    throw new Error("Image is still too large after compression. Please choose a smaller screenshot.");
  }
  return { dataUrl: outUrl, sizeBytes, mimeType: "image/jpeg" };
}

export async function prepareAttachmentFromFile(file: File): Promise<SupportAttachment> {
  const name = (file.name || "attachment").replace(/[<>:"/\\|?*]/g, "_").slice(0, 80);
  const mime = (file.type || "").toLowerCase();
  const isPdf = mime === "application/pdf" || name.toLowerCase().endsWith(".pdf");
  const isImage = ["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(mime);

  if (!isPdf && !isImage) {
    throw new Error("Only JPG, PNG, WebP images and PDF files are supported.");
  }

  if (isPdf) {
    if (file.size > 250 * 1024) {
      throw new Error("PDF attachments must be 250 KB or smaller.");
    }
    const dataUrl = await readFileAsDataUrl(file);
    if (!dataUrl.startsWith("data:application/pdf;base64,")) {
      throw new Error("Invalid PDF file encoding.");
    }
    return {
      id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      mimeType: "application/pdf",
      sizeBytes: file.size,
      dataUrl,
    };
  }

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Image file is too large (max 8 MB before compression).");
  }
  const compressed = await compressSupportImage(file);
  return {
    id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.replace(/\.(png|webp|jpeg|jpg)$/i, "") + ".jpg",
    mimeType: compressed.mimeType,
    sizeBytes: compressed.sizeBytes,
    dataUrl: compressed.dataUrl,
  };
}

async function getBearerHeaders(user: User): Promise<HeadersInit> {
  const token = await user.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchSupportContextApi(
  user: User,
  params: { orderId?: string; paymentId?: string }
) {
  const res = await fetch("/api/support/context-preview", {
    method: "POST",
    headers: await getBearerHeaders(user),
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || "Could not load linked order or payment details.") as Error & {
      code?: string;
      status?: number;
    };
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }
  return data as {
    ok: true;
    contextType: "order" | "payment";
    suggestedCategory: SupportCategoryId;
    orderId: string;
    orderShortRef: string;
    paymentId: string;
    shopId: string;
    shopName: string;
    shopOwnerUid: string;
    orderSnapshot: SupportOrderSnapshot | null;
    paymentSnapshot: SupportPaymentSnapshot | null;
  };
}

export async function prepareSupportTicketApi(
  user: User,
  payload: {
    category: SupportCategoryId;
    priority: SupportPriority;
    subject: string;
    description: string;
    contextType?: SupportContextType;
    orderId?: string;
    paymentId?: string;
    shopId?: string;
    productName?: string;
    contactPhone?: string;
    attachments: Array<{ name: string; mimeType: string; dataUrl: string }>;
    idempotencyKey: string;
  }
) {
  const res = await fetch("/api/support/prepare-ticket", {
    method: "POST",
    headers: await getBearerHeaders(user),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || "Could not validate support ticket.") as Error & {
      code?: string;
      status?: number;
    };
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }
  return data as {
    ok: true;
    ticketId: string;
    ticketNumber: string;
    customerId: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    category: SupportCategoryId;
    priority: SupportPriority;
    subject: string;
    description: string;
    supportContextType: SupportContextType;
    orderId: string;
    orderShortRef: string;
    orderAmount: number | null;
    paymentId: string;
    paymentRef: string;
    paymentAmount: number | null;
    orderSnapshot: SupportOrderSnapshot | null;
    paymentSnapshot: SupportPaymentSnapshot | null;
    shopId: string;
    shopName: string;
    shopOwnerUid: string;
    assignedTo: "admin" | "shopkeeper";
    productName: string;
    attachments: SupportAttachment[];
    createdAtIso: string;
  };
}

export async function validateSupportReplyApi(
  user: User,
  payload: {
    ticketId: string;
    body: string;
    attachments: Array<{ name: string; mimeType: string; dataUrl: string }>;
  }
) {
  const res = await fetch("/api/support/validate-reply", {
    method: "POST",
    headers: await getBearerHeaders(user),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || "Could not validate reply.");
  }
  return data as {
    ok: true;
    messageId: string;
    ticketId: string;
    customerId: string;
    shopId: string;
    shopOwnerUid: string;
    senderUid: string;
    senderRole: SupportActorRole;
    senderName: string;
    body: string;
    attachments: SupportAttachment[];
    createdAtIso: string;
  };
}

function makeLogId(): string {
  return `slog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function createSupportTicket(
  user: User,
  prepared: Awaited<ReturnType<typeof prepareSupportTicketApi>>
): Promise<SupportTicketDoc> {
  const logId = makeLogId();
  const initialHistory: SupportStatusHistoryItem[] = [
    {
      status: "submitted",
      atIso: prepared.createdAtIso,
      byRole: "customer",
      byName: prepared.customerName,
      note: "Ticket created",
    },
  ];

  const ticketDoc: SupportTicketDoc = {
    ticketId: prepared.ticketId,
    ticketNumber: prepared.ticketNumber,
    customerId: prepared.customerId,
    customerName: prepared.customerName,
    customerEmail: prepared.customerEmail,
    customerPhone: prepared.customerPhone,
    category: prepared.category,
    priority: prepared.priority,
    status: "submitted",
    subject: prepared.subject,
    description: prepared.description,
    supportContextType: prepared.supportContextType || "general",
    orderId: prepared.orderId,
    orderShortRef: prepared.orderShortRef,
    orderAmount: prepared.orderAmount,
    paymentId: prepared.paymentId || "",
    paymentRef: prepared.paymentRef || "",
    paymentAmount:
      typeof prepared.paymentAmount === "number" ? prepared.paymentAmount : null,
    orderSnapshot: prepared.orderSnapshot || null,
    paymentSnapshot: prepared.paymentSnapshot || null,
    shopId: prepared.shopId,
    shopName: prepared.shopName,
    shopOwnerUid: prepared.shopOwnerUid || "",
    assignedTo: prepared.assignedTo || "admin",
    productName: prepared.productName,
    attachments: prepared.attachments,
    statusHistory: initialHistory,
    latestAdminReply: "",
    latestActivitySummary: prepared.shopOwnerUid
      ? `Ticket sent to ${prepared.shopName || "Shop Owner"} for review.`
      : "Ticket submitted for VillageMart Support review.",
    latestActivityAtIso: prepared.createdAtIso,
    hiddenByCustomer: false,
    isEscalated: false,
    rating: null,
    ratingFeedback: "",
    createdAtIso: prepared.createdAtIso,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, "supportTickets", prepared.ticketId), {
    ...ticketDoc,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: prepared.ticketId,
    customerId: prepared.customerId,
    shopId: prepared.shopId || "",
    shopOwnerUid: prepared.shopOwnerUid || "",
    actorUid: user.uid,
    actorRole: "customer",
    actorName: prepared.customerName,
    action: "ticket_created",
    summary: prepared.shopOwnerUid
      ? `Ticket ${prepared.ticketNumber} sent to ${prepared.shopName || "Shop Owner"} (${CATEGORY_MAP[prepared.category].labelEn}).`
      : `Ticket ${prepared.ticketNumber} created (${CATEGORY_MAP[prepared.category].labelEn}).`,
    createdAtIso: prepared.createdAtIso,
    createdAt: serverTimestamp(),
  });

  await batch.commit();

  // Notify the customer
  try {
    await sendNotification({
      userId: prepared.customerId,
      title: `Support Ticket Created (${prepared.ticketNumber})`,
      message: prepared.shopOwnerUid
        ? `Sent directly to ${prepared.shopName || "the shop owner"}: "${prepared.subject}".`
        : `We received your request: "${prepared.subject}". Track updates in Customer Support.`,
      type: "system",
      orderId: prepared.orderId || undefined,
    });
  } catch {
    // Non-blocking notification
  }

  // Notify the specific shop owner immediately when routed to a shop
  if (prepared.shopOwnerUid && prepared.shopOwnerUid !== prepared.customerId) {
    try {
      await sendNotification({
        userId: prepared.shopOwnerUid,
        title: `New Customer Ticket (${prepared.ticketNumber})`,
        message: `${prepared.customerName} submitted a ${CATEGORY_MAP[prepared.category].labelEn} ticket: "${prepared.subject}"`,
        type: "system",
        orderId: prepared.orderId || undefined,
      });
    } catch {
      // Non-blocking notification
    }
    triggerShopPushEvent(user, {
      eventType: "shop_support_ticket_created",
      ticketId: prepared.ticketId,
    });
  }

  // Notify Platform Admins for admin-routed or high/urgent priority tickets
  if (!prepared.shopOwnerUid || prepared.priority === "high" || prepared.priority === "urgent") {
    triggerAdminPushEvent(user, {
      eventType: "admin_support_ticket",
      ticketId: prepared.ticketId,
    });
  }

  return ticketDoc;
}

export async function sendSupportReply(
  user: User,
  validated: Awaited<ReturnType<typeof validateSupportReplyApi>>,
  ticket: SupportTicketDoc,
  options?: { nextStatus?: SupportStatus; note?: string }
) {
  const isAdmin = validated.senderRole === "admin";
  const isShopkeeper = validated.senderRole === "shopkeeper";
  const isStaff = isAdmin || isShopkeeper;
  const shopId = validated.shopId || ticket.shopId || "";
  const shopOwnerUid = validated.shopOwnerUid || ticket.shopOwnerUid || ticket.shopId || "";

  const logId = makeLogId();
  const nextStatus: SupportStatus =
    options?.nextStatus ||
    (!isStaff && ticket.status === "waiting_for_customer" ? "in_progress" : ticket.status);

  const nextHistory = [...(ticket.statusHistory || [])];
  if (nextStatus !== ticket.status && nextHistory.length < 40) {
    nextHistory.push({
      status: nextStatus,
      atIso: validated.createdAtIso,
      byRole: validated.senderRole,
      byName: validated.senderName,
      note:
        options?.note ||
        (isStaff ? "Status updated with reply" : "Customer replied"),
    });
  }

  const summary = isAdmin
    ? nextStatus === "waiting_for_customer"
      ? "Support requested more information."
      : "Support team replied."
    : isShopkeeper
    ? nextStatus === "waiting_for_customer"
      ? "Shop owner requested more information."
      : "Shop owner replied."
    : "Customer sent a reply.";

  const batch = writeBatch(db);
  batch.set(doc(db, "supportMessages", validated.messageId), {
    messageId: validated.messageId,
    ticketId: validated.ticketId,
    customerId: validated.customerId,
    shopId,
    shopOwnerUid,
    senderUid: validated.senderUid,
    senderRole: validated.senderRole,
    senderName: validated.senderName,
    body: validated.body,
    attachments: validated.attachments,
    createdAtIso: validated.createdAtIso,
    createdAt: serverTimestamp(),
  });

  if (isAdmin) {
    batch.update(doc(db, "supportTickets", ticket.ticketId), {
      status: nextStatus,
      statusHistory: nextHistory.slice(-40),
      latestAdminReply: (validated.body || "Sent an attachment.").slice(0, 380),
      latestActivitySummary: summary,
      latestActivityAtIso: validated.createdAtIso,
      lastAdminUid: user.uid,
      updatedAt: serverTimestamp(),
      ...(nextStatus === "resolved" ? { resolvedAtIso: validated.createdAtIso } : {}),
      ...(nextStatus === "closed" ? { closedAtIso: validated.createdAtIso } : {}),
    });
  } else if (isShopkeeper) {
    batch.update(doc(db, "supportTickets", ticket.ticketId), {
      status: nextStatus,
      statusHistory: nextHistory.slice(-40),
      latestAdminReply: (validated.body || "Sent an attachment.").slice(0, 380),
      latestActivitySummary: summary,
      latestActivityAtIso: validated.createdAtIso,
      updatedAt: serverTimestamp(),
      ...(nextStatus === "resolved" ? { resolvedAtIso: validated.createdAtIso } : {}),
      ...(nextStatus === "closed" ? { closedAtIso: validated.createdAtIso } : {}),
    });
  } else {
    batch.update(doc(db, "supportTickets", ticket.ticketId), {
      status: nextStatus,
      statusHistory: nextHistory.slice(-40),
      latestActivitySummary: summary,
      latestActivityAtIso: validated.createdAtIso,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: ticket.ticketId,
    customerId: ticket.customerId,
    shopId,
    shopOwnerUid,
    actorUid: user.uid,
    actorRole: validated.senderRole,
    actorName: validated.senderName,
    action: isAdmin ? "admin_replied" : isShopkeeper ? "shopkeeper_replied" : "customer_replied",
    summary: options?.note ? `${summary} ${options.note}`.slice(0, 380) : summary,
    createdAtIso: validated.createdAtIso,
    createdAt: serverTimestamp(),
  });

  await batch.commit();

  if (isStaff) {
    try {
      await sendNotification({
        userId: ticket.customerId,
        title:
          nextStatus === "waiting_for_customer"
            ? `Action Needed: Ticket ${ticket.ticketNumber}`
            : isShopkeeper
            ? `Shop Owner Reply: Ticket ${ticket.ticketNumber}`
            : `Support Reply: Ticket ${ticket.ticketNumber}`,
        message: (validated.body || "Sent an attachment on your ticket.").slice(0, 180),
        type: "system",
        orderId: ticket.orderId || undefined,
      });
    } catch {
      // Non-blocking
    }
    triggerCustomerPushEvent(user, {
      eventType: "support_reply",
      ticketId: ticket.ticketId,
      messageId: validated.messageId,
    });
  } else {
    // Customer replied — notify the assigned shop owner and/or last admin
    if (shopOwnerUid && shopOwnerUid !== user.uid) {
      try {
        await sendNotification({
          userId: shopOwnerUid,
          title: `Customer Reply: ${ticket.ticketNumber}`,
          message: `${validated.senderName} replied: ${(validated.body || "Attachment sent").slice(0, 140)}`,
          type: "system",
          orderId: ticket.orderId || undefined,
        });
      } catch {
        // Non-blocking
      }
      triggerShopPushEvent(user, {
        eventType: "shop_support_reply",
        ticketId: ticket.ticketId,
        messageId: validated.messageId,
      });
    }
    if (ticket.lastAdminUid && ticket.lastAdminUid !== user.uid && ticket.lastAdminUid !== shopOwnerUid) {
      try {
        await sendNotification({
          userId: ticket.lastAdminUid,
          title: `Customer Reply: ${ticket.ticketNumber}`,
          message: `${validated.senderName} replied: ${(validated.body || "Attachment sent").slice(0, 140)}`,
          type: "system",
        });
      } catch {
        // Non-blocking
      }
    }
    if (!shopOwnerUid || (ticket.lastAdminUid && ticket.lastAdminUid !== user.uid)) {
      triggerAdminPushEvent(user, {
        eventType: "admin_support_reply",
        ticketId: ticket.ticketId,
        messageId: validated.messageId,
      });
    }
  }
}

export async function hideResolvedTicketForCustomer(user: User, ticket: SupportTicketDoc) {
  if (!isTicketHideable(ticket.status)) {
    throw new Error("Only resolved or closed tickets can be removed from your list.");
  }
  const nowIso = new Date().toISOString();
  const logId = makeLogId();
  const batch = writeBatch(db);
  batch.update(doc(db, "supportTickets", ticket.ticketId), {
    hiddenByCustomer: true,
    hiddenAtIso: nowIso,
    latestActivitySummary: "Ticket hidden from customer view (preserved in admin history).",
    latestActivityAtIso: nowIso,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: ticket.ticketId,
    customerId: ticket.customerId,
    actorUid: user.uid,
    actorRole: "customer",
    actorName: ticket.customerName || "Customer",
    action: "customer_hidden",
    summary: `Customer hid ${ticket.status} ticket ${ticket.ticketNumber} from their personal list.`,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function rateResolvedTicket(
  user: User,
  ticket: SupportTicketDoc,
  rating: number,
  feedback: string
) {
  if (!isTicketHideable(ticket.status)) {
    throw new Error("Rating is available after your ticket is resolved or closed.");
  }
  const cleanRating = Math.min(5, Math.max(1, Math.round(rating)));
  const cleanFeedback = feedback.trim().slice(0, 500);
  const nowIso = new Date().toISOString();
  const logId = makeLogId();
  const batch = writeBatch(db);
  batch.update(doc(db, "supportTickets", ticket.ticketId), {
    rating: cleanRating,
    ratingFeedback: cleanFeedback,
    latestActivitySummary: `Customer rated support ${cleanRating}/5 stars.`,
    latestActivityAtIso: nowIso,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: ticket.ticketId,
    customerId: ticket.customerId,
    actorUid: user.uid,
    actorRole: "customer",
    actorName: ticket.customerName || "Customer",
    action: "customer_rated",
    summary: `Customer submitted ${cleanRating}/5 rating.${cleanFeedback ? ` "${cleanFeedback.slice(0, 120)}"` : ""}`,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function reopenSupportTicket(
  user: User,
  ticket: SupportTicketDoc,
  reason: string,
  settings: SupportSettingsDoc
) {
  if (!isTicketHideable(ticket.status)) {
    throw new Error("This ticket is already open.");
  }
  if (!settings.enableCustomerReopen) {
    throw new Error("Reopening tickets is currently disabled. Please create a new ticket.");
  }
  const refIso = ticket.resolvedAtIso || ticket.closedAtIso || ticket.latestActivityAtIso;
  if (refIso && settings.allowReopenWindowDays > 0) {
    const ageDays = (Date.now() - new Date(refIso).getTime()) / (1000 * 60 * 60 * 24);
    if (ageDays > settings.allowReopenWindowDays) {
      throw new Error(
        `Tickets can be reopened within ${settings.allowReopenWindowDays} days. Please create a new ticket.`
      );
    }
  }
  const cleanReason = reason.trim().slice(0, 400);
  if (cleanReason.length < 5) {
    throw new Error("Please share a brief reason (at least 5 characters) to reopen.");
  }

  const nowIso = new Date().toISOString();
  const logId = makeLogId();
  const nextHistory: SupportStatusHistoryItem[] = [
    ...(ticket.statusHistory || []).slice(-39),
    {
      status: "submitted",
      atIso: nowIso,
      byRole: "customer",
      byName: ticket.customerName || "Customer",
      note: `Reopened: ${cleanReason}`,
    },
  ];
  const batch = writeBatch(db);
  batch.update(doc(db, "supportTickets", ticket.ticketId), {
    status: "submitted",
    reopenReason: cleanReason,
    statusHistory: nextHistory,
    latestActivitySummary: "Customer reopened ticket.",
    latestActivityAtIso: nowIso,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: ticket.ticketId,
    customerId: ticket.customerId,
    shopId: ticket.shopId || "",
    shopOwnerUid: ticket.shopOwnerUid || ticket.shopId || "",
    actorUid: user.uid,
    actorRole: "customer",
    actorName: ticket.customerName || "Customer",
    action: "customer_reopened",
    summary: `Ticket reopened by customer: ${cleanReason}`,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
  });
  await batch.commit();

  const notifyTargets = new Set<string>();
  const routedOwner = ticket.shopOwnerUid || ticket.shopId || "";
  if (routedOwner && routedOwner !== user.uid) notifyTargets.add(routedOwner);
  if (ticket.lastAdminUid && ticket.lastAdminUid !== user.uid) notifyTargets.add(ticket.lastAdminUid);
  for (const targetUid of notifyTargets) {
    try {
      await sendNotification({
        userId: targetUid,
        title: `Ticket Reopened (${ticket.ticketNumber})`,
        message: `${ticket.customerName || "Customer"} reopened "${ticket.subject}": ${cleanReason.slice(0, 140)}`,
        type: "system",
        orderId: ticket.orderId || undefined,
      });
    } catch {
      // Non-blocking
    }
  }
  if (routedOwner && routedOwner !== user.uid) {
    triggerShopPushEvent(user, {
      eventType: "shop_support_reopened",
      ticketId: ticket.ticketId,
    });
  }
  if (!routedOwner || (ticket.lastAdminUid && ticket.lastAdminUid !== user.uid)) {
    triggerAdminPushEvent(user, {
      eventType: "admin_support_reopened",
      ticketId: ticket.ticketId,
    });
  }
}

export async function adminUpdateSupportTicket(
  user: User,
  adminName: string,
  ticket: SupportTicketDoc,
  updates: {
    status?: SupportStatus;
    priority?: SupportPriority;
    isEscalated?: boolean;
    note?: string;
  }
) {
  const nowIso = new Date().toISOString();
  const nextStatus = updates.status || ticket.status;
  const nextPriority = updates.priority || ticket.priority;
  const nextEscalated =
    typeof updates.isEscalated === "boolean" ? updates.isEscalated : Boolean(ticket.isEscalated);

  const changes: string[] = [];
  if (nextStatus !== ticket.status) {
    changes.push(`Status → ${SUPPORT_STATUS_META[nextStatus].labelEn}`);
  }
  if (nextPriority !== ticket.priority) {
    changes.push(`Priority → ${SUPPORT_PRIORITY_META[nextPriority].labelEn}`);
  }
  if (nextEscalated !== Boolean(ticket.isEscalated)) {
    changes.push(nextEscalated ? "Escalated" : "Escalation cleared");
  }
  if (changes.length === 0 && !updates.note?.trim()) return;

  const summary = [changes.join(" · "), updates.note?.trim()].filter(Boolean).join(" — ").slice(0, 290);
  const nextHistory = [...(ticket.statusHistory || [])];
  if (nextStatus !== ticket.status && nextHistory.length < 40) {
    nextHistory.push({
      status: nextStatus,
      atIso: nowIso,
      byRole: "admin",
      byName: adminName,
      note: updates.note?.trim().slice(0, 180) || SUPPORT_STATUS_META[nextStatus].labelEn,
    });
  }

  const logId = makeLogId();
  const batch = writeBatch(db);
  batch.update(doc(db, "supportTickets", ticket.ticketId), {
    status: nextStatus,
    priority: nextPriority,
    isEscalated: nextEscalated,
    statusHistory: nextHistory.slice(-40),
    latestActivitySummary: summary || "Ticket updated by admin.",
    latestActivityAtIso: nowIso,
    lastAdminUid: user.uid,
    updatedAt: serverTimestamp(),
    ...(nextStatus === "resolved" ? { resolvedAtIso: nowIso } : {}),
    ...(nextStatus === "closed" ? { closedAtIso: nowIso } : {}),
  });
  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: ticket.ticketId,
    customerId: ticket.customerId,
    actorUid: user.uid,
    actorRole: "admin",
    actorName: adminName,
    action: nextStatus !== ticket.status ? `status_${nextStatus}` : "ticket_updated",
    summary: summary || "Ticket details updated by admin.",
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
  });
  await batch.commit();

  if (nextStatus !== ticket.status) {
    try {
      await sendNotification({
        userId: ticket.customerId,
        title: `Ticket ${ticket.ticketNumber}: ${SUPPORT_STATUS_META[nextStatus].labelEn}`,
        message: SUPPORT_STATUS_META[nextStatus].descEn,
        type: "system",
        orderId: ticket.orderId || undefined,
      });
    } catch {
      // Non-blocking
    }
    triggerCustomerPushEvent(user, {
      eventType: "support_status_changed",
      ticketId: ticket.ticketId,
    });
  }
  if (nextEscalated && !ticket.isEscalated) {
    triggerAdminPushEvent(user, {
      eventType: "admin_support_escalated",
      ticketId: ticket.ticketId,
    });
  }
}

export async function shopkeeperUpdateSupportTicket(
  user: User,
  shopOwnerName: string,
  ticket: SupportTicketDoc,
  updates: { status: SupportStatus; note?: string }
) {
  const nowIso = new Date().toISOString();
  const nextStatus = updates.status;
  if (nextStatus === ticket.status && !updates.note?.trim()) return;

  const summary = [`Status → ${SUPPORT_STATUS_META[nextStatus].labelEn}`, updates.note?.trim()]
    .filter(Boolean)
    .join(" — ")
    .slice(0, 290);

  const nextHistory = [...(ticket.statusHistory || [])];
  if (nextStatus !== ticket.status && nextHistory.length < 40) {
    nextHistory.push({
      status: nextStatus,
      atIso: nowIso,
      byRole: "shopkeeper",
      byName: shopOwnerName,
      note: updates.note?.trim().slice(0, 180) || SUPPORT_STATUS_META[nextStatus].labelEn,
    });
  }

  const logId = makeLogId();
  const batch = writeBatch(db);
  batch.update(doc(db, "supportTickets", ticket.ticketId), {
    status: nextStatus,
    statusHistory: nextHistory.slice(-40),
    latestActivitySummary: summary,
    latestActivityAtIso: nowIso,
    updatedAt: serverTimestamp(),
    ...(nextStatus === "resolved" ? { resolvedAtIso: nowIso } : {}),
    ...(nextStatus === "closed" ? { closedAtIso: nowIso } : {}),
  });
  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: ticket.ticketId,
    customerId: ticket.customerId,
    shopId: ticket.shopId || "",
    shopOwnerUid: ticket.shopOwnerUid || ticket.shopId || "",
    actorUid: user.uid,
    actorRole: "shopkeeper",
    actorName: shopOwnerName,
    action: `status_${nextStatus}`,
    summary,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
  });
  await batch.commit();

  try {
    await sendNotification({
      userId: ticket.customerId,
      title: `Ticket ${ticket.ticketNumber}: ${SUPPORT_STATUS_META[nextStatus].labelEn}`,
      message: `${ticket.shopName || "Shop owner"} updated your ticket status to ${SUPPORT_STATUS_META[nextStatus].labelEn}.`,
      type: "system",
      orderId: ticket.orderId || undefined,
    });
  } catch {
    // Non-blocking
  }
  if (nextStatus !== ticket.status) {
    triggerCustomerPushEvent(user, {
      eventType: "support_status_changed",
      ticketId: ticket.ticketId,
    });
  }
}

export async function adminAssignTicketToShop(
  user: User,
  adminName: string,
  ticket: SupportTicketDoc,
  target: { shopId: string; shopName: string; shopOwnerUid: string } | null
) {
  const nowIso = new Date().toISOString();
  const nextShopId = target?.shopId || "";
  const nextShopName = target?.shopName || "";
  const nextShopOwnerUid = target?.shopOwnerUid || "";
  const nextAssignedTo: "admin" | "shopkeeper" = nextShopOwnerUid ? "shopkeeper" : "admin";

  const summary = nextShopOwnerUid
    ? `Routed ticket to shop owner: ${nextShopName || nextShopId}`
    : "Returned ticket to VillageMart Admin Support";

  const logId = makeLogId();
  const handoffMsgId = `smsg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const batch = writeBatch(db);
  batch.update(doc(db, "supportTickets", ticket.ticketId), {
    shopId: nextShopId,
    shopName: nextShopName,
    shopOwnerUid: nextShopOwnerUid,
    assignedTo: nextAssignedTo,
    latestActivitySummary: summary,
    latestActivityAtIso: nowIso,
    lastAdminUid: user.uid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "supportActivityLogs", logId), {
    logId,
    ticketId: ticket.ticketId,
    customerId: ticket.customerId,
    shopId: nextShopId,
    shopOwnerUid: nextShopOwnerUid,
    actorUid: user.uid,
    actorRole: "admin",
    actorName: adminName,
    action: nextShopOwnerUid ? "routed_to_shop" : "routed_to_admin",
    summary,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
  });
  // Post a brief routing message carrying the new shopOwnerUid so the shop owner immediately has context
  if (nextShopOwnerUid) {
    batch.set(doc(db, "supportMessages", handoffMsgId), {
      messageId: handoffMsgId,
      ticketId: ticket.ticketId,
      customerId: ticket.customerId,
      shopId: nextShopId,
      shopOwnerUid: nextShopOwnerUid,
      senderUid: user.uid,
      senderRole: "admin",
      senderName: adminName,
      body: `This ticket has been routed to ${nextShopName || "the shop owner"} for direct follow-up.`,
      attachments: [],
      createdAtIso: nowIso,
      createdAt: serverTimestamp(),
    });
  }
  await batch.commit();

  if (nextShopOwnerUid) {
    try {
      await sendNotification({
        userId: nextShopOwnerUid,
        title: `Assigned Support Ticket (${ticket.ticketNumber})`,
        message: `Admin routed a ticket from ${ticket.customerName} to your shop: "${ticket.subject}".`,
        type: "system",
        orderId: ticket.orderId || undefined,
      });
    } catch {
      // Non-blocking
    }
    triggerShopPushEvent(user, {
      eventType: "shop_support_assigned",
      ticketId: ticket.ticketId,
    });
  }
}

export async function adminAddInternalNote(
  user: User,
  authorName: string,
  ticket: SupportTicketDoc,
  body: string
) {
  const cleanBody = body.trim().slice(0, 2000);
  if (!cleanBody) throw new Error("Note cannot be empty.");
  const nowIso = new Date().toISOString();
  const noteId = `snote_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, "supportInternalNotes", noteId), {
    noteId,
    ticketId: ticket.ticketId,
    authorUid: user.uid,
    authorName: authorName.slice(0, 120),
    body: cleanBody,
    createdAtIso: nowIso,
    createdAt: serverTimestamp(),
  });
}

export async function adminSaveFaq(input: {
  faqId?: string;
  category: string;
  question: string;
  answer: string;
  questionTe?: string;
  answerTe?: string;
  isActive: boolean;
}) {
  const faqId = input.faqId || `faq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  await setDoc(
    doc(db, "supportFaqs", faqId),
    {
      faqId,
      category: input.category,
      question: input.question.trim().slice(0, 240),
      answer: input.answer.trim().slice(0, 2000),
      questionTe: (input.questionTe || "").trim().slice(0, 240),
      answerTe: (input.answerTe || "").trim().slice(0, 2000),
      isActive: input.isActive,
      helpfulCount: 0,
      notHelpfulCount: 0,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return faqId;
}

export async function adminDeleteFaq(faqId: string) {
  await deleteDoc(doc(db, "supportFaqs", faqId));
}

export async function voteFaqHelpful(faqId: string, helpful: boolean) {
  await updateDoc(doc(db, "supportFaqs", faqId), {
    [helpful ? "helpfulCount" : "notHelpfulCount"]: increment(1),
  });
}

export async function adminSaveTemplate(input: {
  templateId?: string;
  title: string;
  category: string;
  body: string;
}) {
  const templateId =
    input.templateId || `stpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  await setDoc(
    doc(db, "supportTemplates", templateId),
    {
      templateId,
      title: input.title.trim().slice(0, 120),
      category: input.category,
      body: input.body.trim().slice(0, 2000),
      createdAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return templateId;
}

export async function adminDeleteTemplate(templateId: string) {
  await deleteDoc(doc(db, "supportTemplates", templateId));
}

export async function adminSaveSupportSettings(settings: Omit<SupportSettingsDoc, "settingId" | "updatedAt">) {
  await setDoc(
    doc(db, "supportSettings", "global"),
    {
      settingId: "global",
      responseTargetText: settings.responseTargetText.trim().slice(0, 200),
      responseTargetTextTe: settings.responseTargetTextTe.trim().slice(0, 200),
      enableCustomerReopen: Boolean(settings.enableCustomerReopen),
      allowReopenWindowDays: Math.min(90, Math.max(0, Math.round(Number(settings.allowReopenWindowDays) || 0))),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export { collection };
