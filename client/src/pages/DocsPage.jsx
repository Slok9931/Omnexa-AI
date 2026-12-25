import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Download, ExternalLink } from "lucide-react";

const PDF_URL = "/docs/system-design.pdf";

const chapters = [
  { id: "I", kind: "index", title: "Contents & index", page: 1, file: "index.pdf", summary: "The cover, introduction, table of contents, figure list, and table list." },
  { id: "1", title: "Introduction", page: 15, summary: "What Omnexa is, the principles behind it, and the technologies it uses." },
  { id: "2", title: "Product tour", page: 20, summary: "A guided look at the workspace, specialist agents, and generated artifacts." },
  { id: "3", title: "System architecture", page: 36, summary: "The service topology, request lifecycle, state ownership, and design trade-offs." },
  { id: "4", title: "Shared backend foundation", page: 42, summary: "Common middleware, configuration, errors, validation, and service lifecycle." },
  { id: "5", title: "The gateway", page: 48, summary: "How public requests are authenticated, limited, and forwarded to services." },
  { id: "6", title: "The auth service", page: 52, summary: "Sign-in, sessions, profile preferences, and authentication failure modes." },
  { id: "7", title: "Chat service and data model", page: 57, summary: "Conversation storage, message structure, ownership checks, and endpoints." },
  { id: "8", title: "Agent service and graph", page: 62, summary: "The streamed turn lifecycle and the LangGraph execution model." },
  { id: "9", title: "Routing and orchestration", page: 69, summary: "How requests become plans and how agents share the results of earlier steps." },
  { id: "10", title: "The agents", page: 77, summary: "The roles, prompts, and output contracts of each specialist agent." },
  { id: "11", title: "Bring your own key and models", page: 84, summary: "Using your own provider keys, choosing models per agent, and how keys are protected." },
  { id: "12", title: "PDF question answering", page: 90, summary: "PDF ingestion, embeddings, retrieval, citations, and answer generation." },
  { id: "13", title: "PDFs, decks, charts and images", page: 96, summary: "The document generation pipeline, chart validation, and visual assets." },
  { id: "14", title: "Usage and developer metrics", page: 103, summary: "Token allowance, telemetry, answer grading, routing checks, and the developer page." },
  { id: "15", title: "The React client", page: 110, summary: "Frontend structure, Redux state, streaming, artifacts, and accessibility." },
  { id: "16", title: "API reference", page: 119, summary: "Public endpoints, request shapes, streaming events, and error codes." },
  { id: "17", title: "Security and privacy", page: 125, summary: "Trust boundaries, authentication, ownership, privacy, and residual risks." },
  { id: "18", title: "Testing and evaluation", page: 131, summary: "Test strategy, coverage, evaluation results, and lessons from real defects." },
  { id: "19", title: "Deployment and operations", page: 138, summary: "Local development, Docker, managed hosting, configuration, and troubleshooting." },
  { id: "20", title: "Limitations and roadmap", page: 143, summary: "Known constraints, additional observations, and recommended next steps." },
  { id: "A", kind: "appendix", title: "Environment variables", page: 147, summary: "Configuration reference for the client, gateway, and backend services." },
  { id: "B", kind: "appendix", title: "Prompt catalogue", page: 152, summary: "The model roles, output formats, and safeguards behind the system prompts." },
  { id: "C", kind: "appendix", title: "Glossary and source map", page: 154, summary: "Key terms and a quick map from system concepts to source files." },
].map((chapter, index) => ({
  ...chapter,
  file: chapter.file || `section-${String(index).padStart(2, "0")}.pdf`,
}));

function DocsPage() {
  const [activeId, setActiveId] = useState("I");
  const activeIndex = chapters.findIndex((chapter) => chapter.id === activeId);
  const activeChapter = chapters[activeIndex] || chapters[0];
  const pageEnd = chapters[activeIndex + 1]?.page - 1 || 156;
  const printPageStart = activeChapter.page - 14;
  const printPageEnd = pageEnd - 14;
  const chapterFile = `/docs/chapters/${activeChapter.file}`;
  const viewerUrl = `${chapterFile}#toolbar=0&navpanes=0&view=FitH`;

  useEffect(() => {
    document.title = "System Design Documentation | Omnexa AI";
  }, []);

  const selectChapter = (id) => setActiveId(id);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#0b0d12] text-slate-100">
      <header className="z-10 flex h-16 shrink-0 items-center justify-between border-b border-white/8 bg-[#0e1016]/95 px-4 sm:px-7">
        <a href="/" className="flex items-center gap-3 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400" aria-label="Back to Omnexa AI">
          <img src="/Logo.png" alt="" className="h-8 w-8 object-contain" />
          <span className="font-display text-sm font-semibold tracking-tight">Omnexa <span className="text-slate-500">/</span> Docs</span>
        </a>
        <div className="flex items-center gap-2">
          <a href={PDF_URL} target="_blank" rel="noreferrer" className="hidden items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-100 sm:inline-flex">
            <ExternalLink size={14} /> Open PDF
          </a>
          <a href={PDF_URL} download="Omnexa-AI-System-Design.pdf" className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10">
            <Download size={14} /> <span className="hidden sm:inline">Download PDF</span>
          </a>
          <a href="/" className="ml-1 inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-xs text-slate-400 transition-colors hover:text-white">
            <ArrowLeft size={14} /><span className="hidden md:inline">Workspace</span>
          </a>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <nav aria-label="Document chapters" className="shrink-0 border-b border-white/8 bg-[#0e1016] lg:w-75 lg:overflow-y-auto lg:border-b-0 lg:border-r">
            <div className="hidden px-5 pb-3 pt-5 lg:block">
              <p className="text-[10px] font-semibold uppercase tracking-[.17em] text-slate-500">On this page</p>
            </div>
            <ol className="flex gap-1 overflow-x-auto px-3 py-2 scrollbar-none lg:block lg:space-y-0.5 lg:px-3 lg:py-0 lg:pb-5">
              {chapters.map((chapter, index) => {
                const selected = chapter.id === activeChapter.id;
                const appendix = chapter.kind === "appendix";
                return (
                  <li key={chapter.id} className={appendix && index === 21 ? "lg:mt-4 lg:border-t lg:border-white/7 lg:pt-3" : ""}>
                    <button
                      type="button"
                      aria-current={selected ? "page" : undefined}
                      onClick={() => selectChapter(chapter.id)}
                      className={`flex min-w-max items-center gap-2 rounded-lg px-3 py-2 text-left transition-colors lg:min-w-0 lg:w-full ${selected ? "bg-indigo-500/12 text-indigo-100 ring-1 ring-inset ring-indigo-400/15" : "text-slate-400 hover:bg-white/4 hover:text-slate-200"}`}
                    >
                      <span className={`w-5 shrink-0 text-center font-mono text-[10px] ${selected ? "text-indigo-300" : "text-slate-600"}`}>{chapter.id}</span>
                      <span className="truncate text-xs">{chapter.title}</span>
                      <span className="ml-auto hidden shrink-0 text-[10px] text-slate-600 lg:block">{chapter.kind === "index" ? "Front" : chapter.page - 14}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#11131a]">
            <div className="flex shrink-0 flex-col gap-4 border-b border-white/7 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div className="min-w-0">
                <div className="mb-1 flex items-center gap-2 text-[10px] font-medium uppercase tracking-[.16em] text-indigo-300/75">
                  <span>{activeChapter.kind === "index" ? "Front matter" : activeChapter.kind === "appendix" ? `Appendix ${activeChapter.id}` : `Chapter ${activeChapter.id}`}</span>
                  <span className="text-slate-700">/</span>
                  <span>{activeChapter.kind === "index" ? `PDF pages ${activeChapter.page}–${pageEnd}` : `Pages ${printPageStart}–${printPageEnd}`}</span>
                </div>
                <h2 className="truncate text-sm font-semibold text-slate-100">{activeChapter.title}</h2>
                <p className="mt-1 line-clamp-1 text-xs text-slate-500">{activeChapter.summary}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button type="button" onClick={() => setActiveId(chapters[Math.max(0, activeIndex - 1)].id)} disabled={activeIndex === 0} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/8 text-slate-400 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-30" aria-label="Previous chapter"><ArrowLeft size={15} /></button>
                <span className="min-w-18 text-center text-[10px] tabular-nums text-slate-500">{String(activeIndex + 1).padStart(2, "0")} / {chapters.length}</span>
                <button type="button" onClick={() => setActiveId(chapters[Math.min(chapters.length - 1, activeIndex + 1)].id)} disabled={activeIndex === chapters.length - 1} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/8 text-slate-400 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-30" aria-label="Next chapter"><ArrowRight size={15} /></button>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <iframe
                key={activeChapter.id}
                src={viewerUrl}
                title={`${activeChapter.title} — System Design PDF`}
                className="h-full min-h-0 w-full bg-transparent"
              />
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

export default DocsPage;
