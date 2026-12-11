import { useState } from "react";
import { FileText, Loader2, X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { useDocuments } from "../hooks/useDocuments";
import ConfirmDialog from "./ConfirmDialog";
import { showPdfArtifact } from "../utils/pdfArtifact";

/** The PDFs indexed in this conversation (and the one currently being indexed). */
function DocumentChips() {
  const { items, uploading } = useSelector((state) => state.document);
  const artifacts = useSelector((state) => state.message.artifacts);
  const dispatch = useDispatch();
  const { remove } = useDocuments();
  const [pendingDelete, setPendingDelete] = useState(null);
  const openPdf = (document) => {
    showPdfArtifact({ id: document.id, filename: document.filename, artifacts, dispatch });
  };
  if (!items.length && !uploading) return null;

  return (
    <>
      <ul aria-label="PDFs in this conversation" className="flex flex-wrap gap-2">
        {items.map((document) => (
          <li
            key={document.id}
            className="flex max-w-full items-center gap-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 py-1 pl-2.5 pr-1 text-xs text-indigo-100"
          >
            <FileText size={13} aria-hidden="true" className="shrink-0 text-indigo-300" />
            <button type="button" onClick={() => openPdf(document)} className="min-w-0 cursor-pointer truncate text-left hover:text-white focus:outline-none focus-visible:underline" title={`Open ${document.filename}`}>
              {document.filename}
            </button>
            <span className="shrink-0 text-indigo-300/70">
              {document.pages} {document.pages === 1 ? "page" : "pages"}
            </span>
            <button
              type="button"
              aria-label={`Delete ${document.filename} and its indexed content`}
              title="Delete PDF and indexed content"
              onClick={() => setPendingDelete(document)}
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
      {pendingDelete && (
        <ConfirmDialog
          title="Delete this PDF from the conversation?"
          message={`This removes ${pendingDelete.filename} and its indexed content. The RAG agent will no longer be able to answer from it unless you upload it again.`}
          confirmLabel="Delete PDF"
          onConfirm={() => {
            remove(pendingDelete);
            setPendingDelete(null);
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </>
  );
}

export default DocumentChips;
