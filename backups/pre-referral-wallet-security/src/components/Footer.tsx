import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Store, MapPin, Clock, Mail, ArrowUp, ArrowRight, Check } from "lucide-react";
import { useToast } from "../lib/ToastContext";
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
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      </svg>
    ),
  },
  {
    name: "X",
    href: "https://x.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[16px] h-[16px]" fill="currentColor" aria-hidden="true">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  {
    name: "YouTube",
    href: "https://youtube.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
        <path d="m10 15 5-3-5-3z" />
      </svg>
    ),
  },
  {
    name: "WhatsApp",
    href: "https://whatsapp.com",
    icon: (
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
        <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
      </svg>
    ),
  },
];

export default function Footer({ variant = "customer", className }: FooterProps) {
  const { showToast } = useToast();
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      showToast("Please enter a valid email address", "error");
      return;
    }
    setSubscribed(true);
    setEmail("");
    showToast("Subscribed to weekly village harvest updates");
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const year = new Date().getFullYear();

  return (
    <footer
      className={cn(
        "bg-[#151412] text-zinc-300 border-t border-zinc-800/90 mt-12",
        className
      )}
    >
      <div className="max-w-7xl mx-auto px-4 md:px-8 pt-12 pb-8 md:pt-16 md:pb-10">
        {/* Main Editorial Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8 pb-12 border-b border-white/10">
          {/* Brand Column + Social Icons */}
          <div className="lg:col-span-4 space-y-5">
            <Link
              to={variant === "customer" ? "/customer" : "/"}
              className="inline-flex items-center gap-3 group"
            >
              <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shadow-md shadow-orange-600/20 group-hover:bg-orange-500 transition-colors">
                <Store size={20} />
              </div>
              <span
                className="text-2xl font-bold tracking-tight text-white"
                style={{ fontFamily: "var(--font-display)" }}
              >
                VillageMart
              </span>
            </Link>

            <p className="text-sm text-zinc-400 leading-relaxed max-w-sm">
              Connecting village households directly with trusted neighborhood merchants for farm-fresh produce, grains, dairy, and everyday kitchen staples.
            </p>

            {/* Social Media Icons */}
            <div className="pt-1 space-y-2.5">
              <p className="text-xs font-medium text-amber-300/90">
                Follow our local market
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                {SOCIAL_LINKS.map((social) => (
                  <a
                    key={social.name}
                    href={social.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Follow VillageMart on ${social.name}`}
                    title={social.name}
                    className="w-10 h-10 rounded-full bg-white/[0.06] border border-white/10 text-zinc-300 flex items-center justify-center hover:bg-orange-600 hover:border-orange-500 hover:text-white hover:-translate-y-0.5 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                  >
                    {social.icon}
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* Column 2: Explore */}
          <div className="lg:col-span-2 space-y-4">
            <h3
              className="text-sm font-bold text-white tracking-tight"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Marketplace
            </h3>
            <ul className="space-y-2.5 text-sm">
              {variant === "customer" ? (
                <>
                  <li>
                    <Link to="/customer" className="text-zinc-400 hover:text-white transition-colors">
                      Shop Home
                    </Link>
                  </li>
                  <li>
                    <Link to="/customer/cart" className="text-zinc-400 hover:text-white transition-colors">
                      Your Basket
                    </Link>
                  </li>
                  <li>
                    <Link to="/customer/saved" className="text-zinc-400 hover:text-white transition-colors">
                      Saved Items
                    </Link>
                  </li>
                  <li>
                    <Link to="/customer/orders" className="text-zinc-400 hover:text-white transition-colors">
                      My Orders
                    </Link>
                  </li>
                  <li>
                    <Link to="/customer/payments" className="text-zinc-400 hover:text-white transition-colors">
                      Payment History
                    </Link>
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <Link to="/login" className="text-zinc-400 hover:text-white transition-colors">
                      Fresh Market
                    </Link>
                  </li>
                  <li>
                    <Link to="/login" className="text-zinc-400 hover:text-white transition-colors">
                      My Orders
                    </Link>
                  </li>
                  <li>
                    <Link to="/login" className="text-zinc-400 hover:text-white transition-colors">
                      Payment History
                    </Link>
                  </li>
                  <li>
                    <Link to="/signup" className="text-zinc-400 hover:text-white transition-colors">
                      Create Account
                    </Link>
                  </li>
                </>
              )}
            </ul>
          </div>

          {/* Column 3: Account & Support */}
          <div className="lg:col-span-2 space-y-4">
            <h3
              className="text-sm font-bold text-white tracking-tight"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Customer Care
            </h3>
            <ul className="space-y-2.5 text-sm">
              {variant === "customer" ? (
                <>
                  <li>
                    <Link to="/customer/profile" className="text-zinc-400 hover:text-white transition-colors">
                      Account Profile
                    </Link>
                  </li>
                  <li>
                    <Link to="/customer/notifications" className="text-zinc-400 hover:text-white transition-colors">
                      Notifications
                    </Link>
                  </li>
                  <li>
                    <Link to="/customer/checkout" className="text-zinc-400 hover:text-white transition-colors">
                      Quick Checkout
                    </Link>
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <Link to="/login" className="text-zinc-400 hover:text-white transition-colors">
                      Sign In
                    </Link>
                  </li>
                  <li>
                    <Link to="/signup" className="text-zinc-400 hover:text-white transition-colors">
                      Register a Shop
                    </Link>
                  </li>
                </>
              )}
              <li>
                <a
                  href="mailto:support@villagemart.local"
                  className="text-zinc-400 hover:text-white transition-colors"
                >
                  Help Desk
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={scrollToTop}
                  className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-amber-300 transition-colors"
                >
                  <span>Back to Top</span>
                  <ArrowUp size={13} />
                </button>
              </li>
            </ul>
          </div>

          {/* Column 4: Harvest Updates & Local Dispatch Info */}
          <div className="lg:col-span-4 space-y-5">
            <div className="space-y-2">
              <h3
                className="text-sm font-bold text-white tracking-tight"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Seasonal Harvest Notes
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Receive weekly alerts when fresh local harvests, farm dairy, and seasonal fruits arrive at nearby shops.
              </p>
            </div>

            {subscribed ? (
              <div className="flex items-center gap-2.5 text-xs font-medium text-emerald-300 py-2">
                <Check size={15} />
                <span>You are on the list for fresh village market updates.</span>
              </div>
            ) : (
              <form onSubmit={handleSubscribe} className="flex items-center gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  aria-label="Email for weekly harvest updates"
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-orange-500 transition-colors"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  Join
                  <ArrowRight size={13} />
                </button>
              </form>
            )}

            <div className="space-y-2 pt-1 text-xs text-zinc-400">
              <div className="flex items-center gap-2">
                <MapPin size={14} className="text-amber-300/90 shrink-0" />
                <span>Main Market Road, Village Center</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock size={14} className="text-amber-300/90 shrink-0" />
                <span>Daily Delivery · 7:00 AM – 9:00 PM</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail size={14} className="text-amber-300/90 shrink-0" />
                <a
                  href="mailto:support@villagemart.local"
                  className="hover:text-white transition-colors"
                >
                  support@villagemart.local
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Copyright & Payment Methods Bar */}
        <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-zinc-500">
          <p>
            © {year} VillageMart. Fresh from your village, delivered straight home.
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-zinc-400">
            <span>UPI Instant</span>
            <span aria-hidden="true">·</span>
            <span>Cards</span>
            <span aria-hidden="true">·</span>
            <span>Net Banking</span>
            <span aria-hidden="true">·</span>
            <span>Cash on Delivery</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
