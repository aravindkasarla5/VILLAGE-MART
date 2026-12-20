import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Banknote, BookOpenCheck, ShieldCheck } from "lucide-react";
import { useAuth } from "../../lib/AuthContext";

export default function KathaPaymentLinkPage() {
  const { user, loading: authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="max-w-lg mx-auto my-16 p-8 bg-white rounded-3xl border border-stone-200 text-center text-sm text-stone-500">
        Loading Digital Katha notice...
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4.5rem)] bg-[#f7f6f2] px-4 py-10 sm:py-16">
      <div className="max-w-lg mx-auto bg-white rounded-[28px] border border-stone-200 shadow-[0_24px_60px_-28px_rgba(21,20,18,0.22)] overflow-hidden">
        <div className="bg-[#151412] text-white p-6 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
            <ShieldCheck size={14} />
            <span>VillageMart Digital Katha Policy</span>
          </div>
          <h1
            className="text-2xl font-bold"
            style={{ fontFamily: "'Fraunces', Georgia, serif" }}
          >
            Physical Shop Cash Payment Only
          </h1>
          <p className="text-xs text-stone-300">
            Online payment links and digital payment submissions are disabled for Digital Katha accounts.
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="p-4 rounded-2xl bg-[#fffaf4] border border-amber-200 text-xs sm:text-sm text-stone-700 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Banknote size={18} />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-stone-900">Settle Balances in Person at the Shop</p>
              <p className="text-xs text-stone-600 leading-relaxed">
                All Digital Katha dues must be paid physically in cash at the issuing shop counter. Your
                shopkeeper records the cash payment directly and updates your Digital Katha ledger
                immediately.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            {user ? (
              <Link
                to="/customer/katha"
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <BookOpenCheck size={16} />
                <span>Open My Digital Katha</span>
                <ArrowRight size={15} />
              </Link>
            ) : (
              <Link
                to="/login"
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#151412] hover:bg-orange-600 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <span>Sign In to View My Digital Katha</span>
                <ArrowRight size={15} />
              </Link>
            )}
            <Link
              to="/"
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-stone-200 hover:border-stone-900 text-stone-800 text-xs sm:text-sm font-semibold flex items-center justify-center"
            >
              VillageMart Home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
