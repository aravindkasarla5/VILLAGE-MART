import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  Store,
  MapPin,
  Clock,
  Mail,
  ArrowUp,
  ArrowRight,
  Check,
  ShieldCheck,
  Truck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useToast } from "../lib/ToastContext";
import { useI18n } from "../i18n/I18nContext";
import { cn } from "../lib/utils";

interface FooterProps {
  variant?: "customer" | "public";
  className?: string;
}

const SOCIAL_LINKS = [
  {
    name: "Instagram",
    href: "https://instagram.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
      </svg>
    ),
  },
  {
    name: "Facebook",
    href: "https://facebook.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      </svg>
    ),
  },
  {
    name: "X",
    href: "https://x.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[15px] h-[15px]" fill="currentColor" aria-hidden="true">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  {
    name: "YouTube",
    href: "https://youtube.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
        <path d="m10 15 5-3-5-3z" />
      </svg>
    ),
  },
  {
    name: "WhatsApp",
    href: "https://whatsapp.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
        <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
      </svg>
    ),
  },
];

const MARKET_HIGHLIGHTS = [
  {
    icon: Sparkles,
    titleKey: "footer.h1Title",
    subtitleKey: "footer.h1Sub",
  },
  {
    icon: Truck,
    titleKey: "footer.h2Title",
    subtitleKey: "footer.h2Sub",
  },
  {
    icon: ShieldCheck,
    titleKey: "footer.h3Title",
    subtitleKey: "footer.h3Sub",
  },
  {
    icon: Wallet,
    titleKey: "footer.h4Title",
    subtitleKey: "footer.h4Sub",
  },
];

export default function Footer({ variant = "customer", className }: FooterProps) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      showToast(t("err.invalidEmail"), "error");
      return;
    }
    setSubscribed(true);
    setEmail("");
    showToast(t("footer.subscribedBox"));
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const year = new Date().getFullYear();

  const linkClass =
    "group inline-flex items-center gap-1.5 text-zinc-400 hover:text-amber-300 transition-colors";

  return (
    <footer
      className={cn(
        "relative overflow-hidden bg-[#151412] text-zinc-300 mt-14 border-t border-white/10",
        className
      )}
    >
      {/* Signature Top Accent Gradient Line */}
      <div
        aria-hidden="true"
        className="h-[2px] w-full bg-gradient-to-r from-transparent via-orange-500/80 to-transparent"
      />

      {/* Ambient Atmospheric Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-[-6%] w-80 h-80 rounded-full bg-orange-600/12 blur-[100px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-[-6%] w-80 h-80 rounded-full bg-amber-400/8 blur-[100px]"
      />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 md:px-8 pt-10 pb-6 md:pt-14 md:pb-8">
        {/* Market Highlights Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-10 md:mb-12">
          {MARKET_HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.titleKey}
                className="flex items-center gap-3 rounded-2xl bg-white/[0.035] border border-white/[0.08] px-3.5 py-3.5 sm:px-4 hover:border-amber-400/30 hover:bg-white/[0.05] transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-amber-400/10 text-amber-300 ring-1 ring-amber-300/20 flex items-center justify-center shrink-0">
                  <Icon size={17} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-[13px] font-semibold text-white leading-tight truncate">
                    {t(item.titleKey)}
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                    {t(item.subtitleKey)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Main Editorial Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 pb-10 border-b border-white/10">
          {/* Brand Column + Socials */}
          <div className="lg:col-span-4 space-y-5">
            <Link
              to={variant === "customer" ? "/customer" : "/"}
              className="inline-flex items-center gap-3 group"
            >
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-orange-500 to-orange-700 text-white flex items-center justify-center shadow-[0_10px_28px_-8px_rgba(234,88,12,0.7)] ring-1 ring-white/20 group-hover:scale-105 transition-transform">
                <Store size={21} />
              </div>
              <div>
                <span
                  className="block text-2xl font-bold tracking-tight text-white leading-none"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  VillageMart
                </span>
                <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-300/90 mt-1">
                  {t("footer.tagline")}
                </span>
              </div>
            </Link>

            <p className="text-sm text-zinc-400 leading-relaxed max-w-sm">
              {t("footer.desc")}
            </p>

            {/* Social Media Tiles */}
            <div className="space-y-2.5 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-300/90">
                {t("footer.followUs")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {SOCIAL_LINKS.map((social) => (
                  <a
                    key={social.name}
                    href={social.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Follow VillageMart on ${social.name}`}
                    title={social.name}
                    className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/10 text-zinc-300 flex items-center justify-center hover:bg-orange-600 hover:border-orange-500 hover:text-white hover:-translate-y-0.5 hover:shadow-[0_8px_20px_-8px_rgba(234,88,12,0.6)] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    {social.icon}
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* 2-Column Side-by-Side Links on Mobile & Tablet */}
          <div className="lg:col-span-4 grid grid-cols-2 gap-6 sm:gap-8">
            {/* Marketplace */}
            <div className="space-y-4">
              <div>
                <h3
                  className="text-sm font-bold text-white tracking-tight"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {t("footer.marketplace")}
                </h3>
                <div className="mt-1.5 h-[2px] w-7 rounded-full bg-orange-500" />
              </div>
              <ul className="space-y-2.5 text-sm">
                {variant === "customer" ? (
                  <>
                    <li>
                      <Link to="/customer" className={linkClass}>
                        <span>{t("footer.shopHome")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/customer/cart" className={linkClass}>
                        <span>{t("footer.yourBasket")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/customer/saved" className={linkClass}>
                        <span>{t("nav.savedItems")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/customer/orders" className={linkClass}>
                        <span>{t("nav.myOrders")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/customer/payments" className={linkClass}>
                        <span>{t("nav.paymentHistory")}</span>
                      </Link>
                    </li>
                  </>
                ) : (
                  <>
                    <li>
                      <Link to="/login" className={linkClass}>
                        <span>{t("footer.freshMarket")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/login" className={linkClass}>
                        <span>{t("nav.myOrders")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/login" className={linkClass}>
                        <span>{t("nav.paymentHistory")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/signup" className={linkClass}>
                        <span>{t("nav.createAccount")}</span>
                      </Link>
                    </li>
                  </>
                )}
              </ul>
            </div>

            {/* Customer Care */}
            <div className="space-y-4">
              <div>
                <h3
                  className="text-sm font-bold text-white tracking-tight"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {t("footer.customerCare")}
                </h3>
                <div className="mt-1.5 h-[2px] w-7 rounded-full bg-amber-400" />
              </div>
              <ul className="space-y-2.5 text-sm">
                {variant === "customer" ? (
                  <>
                    <li>
                      <Link to="/customer/profile" className={linkClass}>
                        <span>{t("footer.accountProfile")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/customer/notifications" className={linkClass}>
                        <span>{t("nav.notifications")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/customer/checkout" className={linkClass}>
                        <span>{t("footer.quickCheckout")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/customer/support" className={linkClass}>
                        <span>{t("footer.helpDesk")}</span>
                      </Link>
                    </li>
                  </>
                ) : (
                  <>
                    <li>
                      <Link to="/login" className={linkClass}>
                        <span>{t("nav.signIn")}</span>
                      </Link>
                    </li>
                    <li>
                      <Link to="/signup" className={linkClass}>
                        <span>{t("footer.registerShop")}</span>
                      </Link>
                    </li>
                    <li>
                      <a href="mailto:support@villagemart.local" className={linkClass}>
                        <span>{t("footer.helpDesk")}</span>
                      </a>
                    </li>
                  </>
                )}
                <li>
                  <button
                    type="button"
                    onClick={scrollToTop}
                    className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-amber-300 transition-colors"
                  >
                    <span>{t("footer.backToTop")}</span>
                    <ArrowUp size={13} />
                  </button>
                </li>
              </ul>
            </div>
          </div>

          {/* Framed Harvest Notes Newsletter Card */}
          <div className="lg:col-span-4">
            <div className="rounded-[24px] bg-gradient-to-br from-white/[0.06] to-white/[0.02] border border-white/10 p-5 sm:p-6 space-y-4 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.8)]">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">
                  <Sparkles size={12} />
                  <span>{t("footer.weeklyDispatch")}</span>
                </span>
                <h3
                  className="text-lg font-bold text-white leading-snug"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {t("footer.seasonalNotes")}
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {t("footer.seasonalDesc")}
                </p>
              </div>

              {subscribed ? (
                <div className="flex items-center gap-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 px-3.5 py-3 text-xs font-medium text-emerald-300">
                  <Check size={15} className="shrink-0" />
                  <span>{t("footer.subscribedBox")}</span>
                </div>
              ) : (
                <form onSubmit={handleSubscribe} className="flex items-center gap-2">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t("footer.emailPlaceholder")}
                    aria-label={t("footer.emailPlaceholder")}
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#151412]/80 border border-white/15 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-orange-500 transition-colors"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold transition-all whitespace-nowrap shrink-0 shadow-md shadow-orange-600/25"
                  >
                    <span>{t("footer.join")}</span>
                    <ArrowRight size={13} />
                  </button>
                </form>
              )}

              <div className="space-y-2 pt-2 border-t border-white/[0.08] text-xs text-zinc-400">
                <div className="flex items-center gap-2.5">
                  <MapPin size={14} className="text-amber-300 shrink-0" />
                  <span>{t("footer.addressLine")}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Clock size={14} className="text-amber-300 shrink-0" />
                  <span>{t("footer.deliveryHours")}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Mail size={14} className="text-amber-300 shrink-0" />
                  <a
                    href="mailto:support@villagemart.local"
                    className="hover:text-white transition-colors truncate"
                  >
                    support@villagemart.local
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Copyright, Payments & Scroll-Top Bar */}
        <div className="pt-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs text-zinc-500">
          <p className="text-zinc-400">
            © {year}{" "}
            <span className="font-semibold text-white">VillageMart</span>.{" "}
            {t("footer.copyrightTagline")}
          </p>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-zinc-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <span>{t("footer.upiInstant")}</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span>{t("footer.cards")}</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span>{t("footer.netBanking")}</span>
              <span aria-hidden="true" className="text-white/20">·</span>
              <span>{t("status.cod")}</span>
            </div>

            <button
              type="button"
              onClick={scrollToTop}
              aria-label={t("footer.backToTop")}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-orange-600 border border-white/10 text-zinc-200 hover:text-white text-[11px] font-semibold transition-colors"
            >
              <ArrowUp size={12} />
              <span>{t("footer.top")}</span>
            </button>
          </div>
        </div>

        {/* Subtle Editorial Wordmark */}
        <div
          aria-hidden="true"
          className="mt-6 -mb-3 sm:-mb-5 text-center select-none pointer-events-none overflow-hidden"
        >
          <span
            className="block text-[44px] sm:text-[84px] lg:text-[128px] font-bold tracking-[0.12em] leading-none text-white/[0.03] uppercase"
            style={{ fontFamily: "var(--font-display)" }}
          >
            VillageMart
          </span>
        </div>
      </div>
    </footer>
  );
}
