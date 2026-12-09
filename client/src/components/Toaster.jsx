import { useEffect } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { dismissToast } from "../redux/uiSlice";

const STYLES = {
  error: { icon: AlertCircle, accent: "text-red-300", border: "border-red-400/25" },
  success: { icon: CheckCircle2, accent: "text-emerald-300", border: "border-emerald-400/25" },
  info: { icon: Info, accent: "text-indigo-300", border: "border-indigo-400/25" },
};

function Toast({ toast }) {
  const dispatch = useDispatch();
  const { icon: Icon, accent, border } = STYLES[toast.type] ?? STYLES.info;

  useEffect(() => {
    const timer = setTimeout(() => dispatch(dismissToast(toast.id)), toast.duration);
    return () => clearTimeout(timer);
  }, [dispatch, toast.id, toast.duration]);

  return (
    <div
      role={toast.type === "error" ? "alert" : "status"}
      className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border ${border} bg-[#171a23] px-4 py-3 text-sm text-slate-200 shadow-xl shadow-black/40`}
    >
      <Icon size={18} className={`mt-0.5 shrink-0 ${accent}`} aria-hidden="true" />
      <p className="min-w-0 flex-1 leading-snug">{toast.message}</p>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dispatch(dismissToast(toast.id))}
        className="shrink-0 rounded p-0.5 text-slate-500 transition-colors hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        <X size={14} />
      </button>
    </div>
  );
}

function Toaster() {
  const toasts = useSelector((state) => state.ui.toasts);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6">
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

export default Toaster;
