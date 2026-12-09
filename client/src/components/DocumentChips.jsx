import { FileText, Loader2, X } from "lucide-react";
import { useSelector } from "react-redux";
import { useDocuments } from "../hooks/useDocuments";

/** The PDFs attached to this conversation (and the one currently being indexed). */
function DocumentChips() {
  const { items, uploading } = useSelector((state) => state.document);
  const { remove } = useDocuments();
  if (!items.length && !uploading) return null;

  return (
    <ul aria-label="PDFs in this conversation" className="flex flex-wrap gap-2">
      {items.map((document) => (
        <li
          key={document.id}
          className="flex max-w-full items-center gap-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 py-1 pl-2.5 pr-1 text-xs text-indigo-100"
        >
          <FileText size={13} aria-hidden="true" className="shrink-0 text-indigo-300" />
          <span className="truncate">{document.filename}</span>
          <span className="shrink-0 text-indigo-300/70">
            {document.pages} {document.pages === 1 ? "page" : "pages"}
          </span>
          <button
            type="button"
            aria-label={`Remove ${document.filename}`}
            title="Remove this PDF"
            onClick={() => remove(document)}
            className="cursor-pointer rounded p-1 text-indigo-300/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X size={12} />
          </button>
        </li>
      ))}
      {uploading && (
        <li role="status" className="flex max-w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300">
          <Loader2 size={13} aria-hidden="true" className="shrink-0 animate-spin text-indigo-300 motion-reduce:animate-none" />
          <span className="truncate">Reading {uploading.name}…</span>
        </li>
      )}
    </ul>
  );
}

export default DocumentChips;
