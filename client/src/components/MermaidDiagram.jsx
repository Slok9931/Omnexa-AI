import { useEffect, useId, useState } from "react";
import { Download } from "lucide-react";
import CopyButton from "./CopyButton";

const RENDER_DELAY_MS = 500;
let mermaidPromise;

/** Mermaid is large, so it is only fetched the first time a diagram appears. */
const loadMermaid = () => {
  mermaidPromise ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict", fontFamily: "inherit" });
    return mermaid;
  });
  return mermaidPromise;
};

const RESERVED_NODE_IDS = /\bend\b/;

/**
 * Mermaid keeps `end` for closing a subgraph, so a model that names a node `end`
 * emits a diagram that can never parse. Rewrite only the positions where the
 * word is unambiguously a node: a shape bracket after it, or an edge on either
 * side. A bare `end` on its own line is left alone because that closes a subgraph.
 */
const repairReservedNodeIds = (source) =>
  source
    .replace(/\bend(?=\s*[[({>])/g, "endNode")
    .replace(/(--+>|-\.->|==+>|---)\s*end\b/g, "$1 endNode")
    .replace(/\bend(?=\s*(?:--+>|-\.->|==+>|---))/g, "endNode");

/**
 * Renders a ```mermaid block as an SVG. Rendering is debounced because the code
 * arrives token by token while streaming; half-written diagrams simply keep
 * showing the previous render (or the source) until they parse.
 */
function MermaidDiagram({ code }) {
  const elementId = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState("");
  const [failed, setFailed] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      // Declared outside the try so the repair path below can still render.
      let mermaid;
      try {
        mermaid = await loadMermaid();
        await mermaid.parse(code);
        const { svg: rendered } = await mermaid.render(elementId, code);
        if (!cancelled) {
          setSvg(rendered);
          setFailed(false);
        }
      } catch (error) {
        // The common failure is a node named `end`, which mermaid reserves. Retry
        // once with those ids rewritten before giving up.
        try {
          const repaired = repairReservedNodeIds(code);
          if (RESERVED_NODE_IDS.test(code) && repaired !== code) {
            await mermaid.parse(repaired);
            const { svg: rendered } = await mermaid.render(`${elementId}r`, repaired);
            if (!cancelled) {
              setSvg(rendered);
              setFailed(false);
            }
            return;
          }
        } catch (retryError) {
          console.warn("Mermaid render failed", retryError);
        }
        console.warn("Mermaid render failed", error);
        if (!cancelled) setFailed(true);
      }
    }, RENDER_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, elementId]);

  const downloadSvg = () => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "diagram.svg" });
    link.click();
    URL.revokeObjectURL(url);
  };

  const showSource = showCode || (!svg && failed);

  return (
    <figure className="my-4 overflow-hidden rounded-xl border border-white/10 bg-[#0b0d12]">
      <figcaption className="flex items-center justify-between border-b border-white/10 bg-white/4 py-1 pl-4 pr-2">
        <span className="text-xs font-medium text-slate-400">diagram</span>
        <div className="flex items-center gap-1">
          {svg && (
            <button
              type="button"
              onClick={() => setShowCode((value) => !value)}
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              {showCode ? "View diagram" : "View code"}
            </button>
          )}
          {svg && (
            <button
              type="button"
              onClick={downloadSvg}
              aria-label="Download diagram as SVG"
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <Download size={13} aria-hidden="true" /> SVG
            </button>
          )}
          <CopyButton text={code} label="Copy diagram code" />
        </div>
      </figcaption>

      {showSource ? (
        <div>
          {failed && !svg && <p className="px-4 pt-3 text-xs text-amber-300/80">This diagram could not be drawn from the code below.</p>}
          <pre className="overflow-x-auto p-4 text-[13px] leading-6 text-slate-200"><code className="font-mono">{code}</code></pre>
        </div>
      ) : svg ? (
        <div className="flex justify-center overflow-x-auto p-4 [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <div role="status" className="p-6 text-center text-xs text-slate-500">Drawing diagram…</div>
      )}
    </figure>
  );
}

export default MermaidDiagram;
