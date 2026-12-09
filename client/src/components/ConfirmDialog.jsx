import { useEffect, useRef } from "react";

/** Small modal that asks before a destructive action. Escape or the backdrop cancels. */
function ConfirmDialog({ title, message, confirmLabel = "Delete", onConfirm, onCancel }) {
  const cancelRef = useRef(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKeyDown = (event) => event.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div role="presentation" onClick={onCancel} className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-white/8 bg-[#13151c] p-6 shadow-2xl"
      >
        <h2 id="confirm-title" className="text-base font-semibold text-slate-100">{title}</h2>
        <p id="confirm-message" className="mt-2 text-sm leading-relaxed text-slate-400">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} className="cursor-pointer rounded-lg bg-white/8 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
            Cancel
          </button>
          <button type="button" onClick={onConfirm} className="cursor-pointer rounded-lg bg-red-500/80 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300">
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;
