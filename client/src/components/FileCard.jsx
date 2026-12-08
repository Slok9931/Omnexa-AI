import { Download, FileText, Presentation } from "lucide-react";
import { getAttachmentUrl } from "../utils/artifactUtils.js";

function FileCard({ title, format, url, onOpen }) {
  const isSlides = format === "pptx";
  const isPdf = format === "pdf";
  const Icon = isSlides ? Presentation : FileText;
  const downloadUrl = getAttachmentUrl(url, title, format);

  if (isPdf || isSlides) {
    const documentType = isPdf ? "PDF Document" : "PowerPoint Presentation";
    return (
      <div className="ml-11 mt-1 flex max-w-sm items-center rounded-xl border border-white/10 bg-white/4 p-2 transition-colors hover:border-indigo-400/40">
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg p-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <span className={`flex h-11 w-9 shrink-0 items-center justify-center rounded-md ${isSlides ? "bg-orange-500/15 text-orange-300" : "bg-rose-500/15 text-rose-300"}`}>
            <Icon size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-slate-100">{title}</span>
            <span className="text-xs text-slate-400">{documentType}</span>
          </span>
        </button>
        <a
          href={downloadUrl}
          download
          aria-label={`Download ${title || documentType}`}
          title={`Download ${title || documentType}`}
          className="ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/8 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Download size={16} />
        </a>
      </div>
    );
  }

  return (
    <a
      href={downloadUrl}
      download
      className="ml-11 mt-1 flex max-w-sm items-center gap-3 rounded-xl border border-white/10 bg-white/4 p-3 transition-colors hover:border-indigo-400/40 focus-visible:ring-2 focus-visible:ring-indigo-400"
    >
      <span className={`flex h-11 w-9 shrink-0 items-center justify-center rounded-md ${isSlides ? "bg-orange-500/15 text-orange-300" : "bg-rose-500/15 text-rose-300"}`}>
        <Icon size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-100">{title}</span>
        <span className="text-xs text-slate-400">{isSlides ? "PowerPoint presentation" : "PDF document"}</span>
      </span>
      <Download size={16} aria-label="Download" className="shrink-0 text-slate-400" />
    </a>
  );
}

export default FileCard;
