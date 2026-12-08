import { Download, FileText, Presentation } from "lucide-react";

function FileCard({ title, format, url }) {
  const isSlides = format === "pptx";
  const Icon = isSlides ? Presentation : FileText;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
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
