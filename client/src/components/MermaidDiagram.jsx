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
      try {
        const mermaid = await loadMermaid();
        await mermaid.parse(code);
        const { svg: rendered } = await mermaid.render(elementId, code);
        if (!cancelled) {
          setSvg(rendered);
          setFailed(false);
        }
      } catch {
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
          {failed && !svg && <p className="px-4 pt-3 text-xs text-amber-300/80">Rendering the diagram… if this stays, the syntax may be invalid.</p>}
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
