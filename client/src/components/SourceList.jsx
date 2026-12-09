import { ExternalLink, FileText } from "lucide-react";

const hostnameOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const chipClass =
  "flex max-w-64 items-center gap-2 rounded-lg border border-white/8 bg-white/4 px-2.5 py-1.5 text-xs text-slate-300";

const NumberBadge = ({ n }) => (
  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-indigo-500/20 text-[10px] font-semibold text-indigo-200">{n}</span>
);

/** A web source links out; a PDF source is a page reference (hover shows the passage). */
function SourceChip({ source, index }) {
  if (!source.url) {
    return (
      <div title={source.snippet || source.title} className={chipClass}>
        <NumberBadge n={index + 1} />
        <FileText size={12} className="shrink-0 text-slate-500" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-slate-200">{source.title}</span>
      </div>
    );
  }
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      title={source.snippet || source.title}
      className={`${chipClass} transition-colors hover:border-indigo-400/30 hover:bg-indigo-500/8 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
    >
      <NumberBadge n={index + 1} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-slate-200">{source.title || hostnameOf(source.url)}</span>
        <span className="block truncate text-[10.5px] text-slate-500">{hostnameOf(source.url)}</span>
      </span>
      <ExternalLink size={12} className="shrink-0 text-slate-500" aria-hidden="true" />
    </a>
  );
}

/** Numbered citation chips; the numbers match the [n] markers in the answer. */
function SourceList({ sources = [] }) {
  if (!sources.length) return null;
  return (
    <section aria-label="Sources" className="mt-4">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-500">Sources</h3>
      <ol className="flex flex-wrap gap-2">
        {sources.map((source, index) => (
          <li key={source.url ?? `${source.documentId}-${source.page}`} className="min-w-0 max-w-full">
            <SourceChip source={source} index={index} />
          </li>
        ))}
      </ol>
    </section>
  );
}

export default SourceList;
