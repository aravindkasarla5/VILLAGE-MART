export type OnlineChannel = "upi" | "card" | "netbanking";
export type PaymentMethodType = "online" | "qr" | "cod" | "later" | "wallet";
export type PaymentChannelType = "upi" | "card" | "netbanking" | "qr" | "cash" | "khata" | "wallet";
export type PaymentStatusType = "pending" | "paid" | "verified" | "failed" | "refunded";

export interface CompletedPaymentDetails {
  method: "online";
  channel: OnlineChannel;
  instrumentLabel: string;
  transactionId: string;
  status: "paid";
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  customerId: string;
  customerName?: string;
  shopId: string;
  shopName?: string;
  amount: number;
  currency?: string;
  method: PaymentMethodType;
  channel: PaymentChannelType;
  instrumentLabel?: string;
  transactionId?: string;
  status: PaymentStatusType;
  itemsSummary?: string;
  createdAt?: any;
  updatedAt?: any;
  isFromOrderFallback?: boolean;
  items?: Array<{ name: string; quantity: number; price: number }>;
  address?: string;
  paymentScreenshotUrl?: string;
  screenshotHash?: string;
  extractedUtr?: string;
  extractedAmount?: number | null;
  amountMatchStatus?: string;
  ocrPaymentApp?: string;
  ocrTransactionDate?: string;
  ocrStatus?: string;
  paymentVerificationStage?: string;
  paymentRejectionReason?: string;
  isSuspicious?: boolean;
  suspiciousReason?: string;
}

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function generatePaymentReference(channel: OnlineChannel): string {
  const prefix = channel === "upi" ? "UPI" : channel === "card" ? "CRD" : "NBK";
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `VM-${prefix}-${y}${m}${d}-${rand}`;
}

export function validateUpiId(upi: string): boolean {
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(upi.trim());
}

export function detectCardBrand(digits: string): string {
  if (/^4/.test(digits)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "Mastercard";
  if (/^(60|6521|6522|81|82|508)/.test(digits)) return "RuPay";
  if (/^3[47]/.test(digits)) return "Amex";
  return "Card";
}

export function formatCardNumber(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

export function formatExpiry(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits.length >= 3) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return digits;
}

export function validateCardExpiry(expiry: string): boolean {
  const match = expiry.trim().match(/^(\d{2})\/(\d{2})$/);
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  return year > currentYear || (year === currentYear && month >= currentMonth);
}

export function formatPaymentMethodLabel(method?: string, channel?: string): string {
  if (method === "wallet" || channel === "wallet") return "Smart Wallet";
  if (method === "online") {
    if (channel === "upi") return "Online UPI";
    if (channel === "card") return "Debit / Credit Card";
    if (channel === "netbanking") return "Net Banking";
    return "Online Payment";
  }
  if (method === "qr") return "Shop UPI QR";
  if (method === "later") return "Pay Later (Khata)";
  return "Cash on Delivery";
}

export function formatTimestamp(ts: any): string {
  if (!ts) return "Just now";
  const date = ts?.seconds ? new Date(ts.seconds * 1000) : new Date(ts);
  if (Number.isNaN(date.getTime())) return "Just now";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function downloadPaymentReceiptHtml(record: PaymentRecord): void {
  const dateStr = formatTimestamp(record.createdAt);
  const methodLabel = formatPaymentMethodLabel(record.method, record.channel);
  const itemsRows =
    record.items && record.items.length > 0
      ? record.items
          .map(
            (i) =>
              `<tr>
                <td style="padding:10px 8px;border-bottom:1px solid #e4e4e7">${escapeHtml(i.name)}</td>
                <td style="padding:10px 8px;border-bottom:1px solid #e4e4e7;text-align:center">${escapeHtml(i.quantity)}</td>
                <td style="padding:10px 8px;border-bottom:1px solid #e4e4e7;text-align:right">₹${escapeHtml(i.price)}</td>
                <td style="padding:10px 8px;border-bottom:1px solid #e4e4e7;text-align:right">₹${escapeHtml(Number(i.price) * Number(i.quantity))}</td>
              </tr>`
          )
          .join("")
      : `<tr>
          <td style="padding:10px 8px;border-bottom:1px solid #e4e4e7" colspan="3">${escapeHtml(record.itemsSummary || "VillageMart Grocery Order")}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e4e4e7;text-align:right">₹${escapeHtml(record.amount)}</td>
        </tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Payment Receipt ${escapeHtml(record.transactionId || record.orderId.slice(-6))}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:36px auto;color:#18181b;padding:28px;background:#fafaf9">
  <div style="background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;padding:32px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #e4e4e7;padding-bottom:20px">
      <div>
        <h1 style="margin:0;font-size:24px">VillageMart Payment Receipt</h1>
        <p style="margin:6px 0 0;color:#71717a;font-size:13px">${escapeHtml(dateStr)}</p>
      </div>
      <div style="text-align:right">
        <div style="font-size:12px;color:#71717a">Status</div>
        <div style="font-weight:700;text-transform:uppercase;color:${record.status === "paid" || record.status === "verified" ? "#047857" : "#b45309"}">${escapeHtml(record.status)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:20px 0;font-size:13px">
      <div><strong>Reference ID:</strong><br/><code>${escapeHtml(record.transactionId || `ORD-${record.orderId.slice(-6).toUpperCase()}`)}</code></div>
      <div><strong>Order ID:</strong><br/><code>#${escapeHtml(record.orderId.slice(-6).toUpperCase())}</code></div>
      <div><strong>Merchant:</strong><br/>${escapeHtml(record.shopName || "Village Shop")}</div>
      <div><strong>Payment Method:</strong><br/>${escapeHtml(methodLabel)}${record.instrumentLabel ? ` (${escapeHtml(record.instrumentLabel)})` : ""}</div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-top:20px;font-size:14px">
      <thead>
        <tr style="background:#f4f4f5">
          <th style="padding:10px 8px;text-align:left">Description</th>
          <th style="padding:10px 8px;text-align:center">Qty</th>
          <th style="padding:10px 8px;text-align:right">Rate</th>
          <th style="padding:10px 8px;text-align:right">Amount</th>
        </tr>
      </thead>
      <tbody>${itemsRows}</tbody>
    </table>

    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:24px;padding-top:16px;border-top:2px solid #18181b">
      <span style="font-size:15px;font-weight:600">Total Amount</span>
      <span style="font-size:24px;font-weight:700">₹${escapeHtml(record.amount)}</span>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `VillageMart-Receipt-${(record.transactionId || record.orderId.slice(-6)).replace(/[^a-zA-Z0-9_-]/g, "")}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportPaymentsCsv(records: PaymentRecord[]): void {
  const headers = [
    "Date",
    "Transaction ID",
    "Order ID",
    "Shop",
    "Customer",
    "Method",
    "Instrument",
    "Status",
    "Amount (INR)",
  ];
  const escapeCsv = (val: unknown) => {
    let s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    return `"${s.replace(/"/g, '""')}"`;
  };

  const rows = records.map((r) => [
    formatTimestamp(r.createdAt),
    r.transactionId || `ORD-${r.orderId.slice(-6).toUpperCase()}`,
    `#${r.orderId.slice(-6).toUpperCase()}`,
    r.shopName || "Village Shop",
    r.customerName || "Customer",
    formatPaymentMethodLabel(r.method, r.channel),
    r.instrumentLabel || "-",
    r.status,
    r.amount,
  ]);

  const csv = [headers.map(escapeCsv).join(","), ...rows.map((r) => r.map(escapeCsv).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `VillageMart-Payments-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
