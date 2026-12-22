import React, { createContext, useContext, useState, useCallback } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useI18n } from "../i18n/I18nContext";

type ToastType = "success" | "error" | "info";

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType>({
  showToast: () => {},
});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { translatePhrase, t } = useI18n();
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, type: ToastType = "success") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismiss = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className={`pointer-events-auto flex items-center gap-3 px-4 py-3.5 rounded-xl border shadow-lg text-sm font-medium ${
                toast.type === "success"
                  ? "bg-zinc-900 text-white border-zinc-800"
                  : toast.type === "error"
                  ? "bg-red-600 text-white border-red-700"
                  : "bg-white text-zinc-900 border-zinc-200"
              }`}
            >
              {toast.type === "success" && <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />}
              {toast.type === "error" && <AlertCircle size={18} className="text-white shrink-0" />}
              {toast.type === "info" && <Info size={18} className="text-orange-600 shrink-0" />}
              <span className="flex-1 leading-snug">{translatePhrase(toast.message)}</span>
              <button
                onClick={() => dismiss(toast.id)}
                className="opacity-70 hover:opacity-100 p-1"
                aria-label={t("common.dismissNotification")}
              >
                <X size={15} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
