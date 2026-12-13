import {
  Archive,
  Code2,
  Download,
  Eye,
  FileCode2,
  Monitor,
  PanelRightClose,
  PanelRightOpen,
  RotateCw,
  Smartphone,
  Tablet,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import CopyButton from "./CopyButton";
import InfinityLoader from "./InfinityLoader";
import {
  buildPreviewDocument,
  createZipBlob,
  formatBytes,
  getAttachmentUrl,
  getBaseName,
  getExtension,
  highlightLines,
  iconColorByExtension,
  languageByExtension,
} from "../utils/artifactUtils.js";
import "./highlight.css";

const MIN_WIDTH = 380;
const MAX_WIDTH = 960;
const KEY_STEP = 24;

const devices = [
  { id: "desktop", label: "Desktop", width: 1280, Icon: Monitor },
  { id: "tablet", label: "Tablet", width: 768, Icon: Tablet },
  { id: "mobile", label: "Mobile", width: 390, Icon: Smartphone },
];

const getLimits = (parentWidth) => ({
  min: MIN_WIDTH,
  max: Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, parentWidth * 0.7)),
});

const saveBlob = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};

function IconButton({ label, onClick, children, className = "", ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`relative flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/5 hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

function ViewToggle({ view, onChange }) {
  const options = [
    { id: "preview", label: "Preview", Icon: Eye },
    { id: "code", label: "Code", Icon: Code2 },
  ];

  return (
    <div role="group" aria-label="View mode" className="flex shrink-0 rounded-lg border border-white/8 bg-white/3 p-0.5">
      {options.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          onClick={() => onChange(id)}
          className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
            view === id ? "bg-indigo-500/20 text-indigo-200" : "text-slate-500 hover:text-slate-300"
          }`}
        >
          <Icon size={13} />
          {label}
        </button>
      ))}
    </div>
  );
}

function PreviewPane({ doc }) {
  const [deviceId, setDeviceId] = useState("desktop");
  const [reloadKey, setReloadKey] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const viewportRef = useRef(null);
  const device = devices.find((item) => item.id === deviceId);

  useLayoutEffect(() => {
    const node = viewportRef.current;
    if (!node) return undefined;
    const update = () => setSize({ width: node.clientWidth, height: node.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const framed = deviceId !== "desktop";
  const pad = framed ? 16 : 0;
  const availableWidth = Math.max(size.width - pad * 2, 0);
  const availableHeight = Math.max(size.height - pad * 2, 0);
  const scale = availableWidth ? Math.min(1, availableWidth / device.width) : 1;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/6 px-3">
        <div role="group" aria-label="Preview size" className="flex gap-0.5">
          {devices.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={deviceId === id}
              aria-label={`${label} preview`}
              title={`${label} (${devices.find((item) => item.id === id).width}px)`}
              onClick={() => setDeviceId(id)}
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                deviceId === id ? "bg-white/8 text-slate-100" : "text-slate-500 hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[11px] tabular-nums text-slate-500">
            {device.width}px · {Math.round(scale * 100)}%
          </span>
          <IconButton label="Reload preview" onClick={() => setReloadKey((value) => value + 1)}>
            <RotateCw size={14} />
          </IconButton>
        </div>
      </div>

      <div ref={viewportRef} className="relative min-h-0 flex-1 overflow-hidden bg-[#090b10]">
        {size.width > 0 && (
          <div
            className={`absolute left-1/2 overflow-hidden bg-white ${framed ? "rounded-xl shadow-2xl ring-1 ring-white/15" : ""}`}
            style={{
              top: pad,
              width: device.width * scale,
              height: availableHeight,
              transform: "translateX(-50%)",
            }}
          >
            <iframe
              key={reloadKey}
              title="Project preview"
              srcDoc={doc}
              sandbox="allow-scripts allow-forms allow-modals allow-popups"
              className="block border-0 bg-white"
              style={{
                width: device.width,
                height: scale ? availableHeight / scale : availableHeight,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function CodeViewer({ code, language }) {
  const lines = useMemo(() => highlightLines(code, language), [code, language]);
  const gutterWidth = `${String(lines.length).length + 3}ch`;

  return (
    <div className="hljs h-full overflow-auto bg-[#090b10] py-3 font-mono text-[12.5px] leading-5 scrollbar-none">
      <div className="min-w-max">
        {lines.map((html, index) => (
          <div key={index} className="group flex hover:bg-white/3">
            <span
              style={{ minWidth: gutterWidth }}
              className="sticky left-0 shrink-0 select-none bg-[#090b10] pl-3 pr-4 text-right text-slate-600 group-hover:text-slate-400"
            >
              {index + 1}
            </span>
            <span className="whitespace-pre pr-6" dangerouslySetInnerHTML={{ __html: html || " " }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center px-6 text-center">
      <div className="flex max-w-64 flex-col items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/8 bg-white/3 text-slate-500">
          <Code2 size={22} />
        </div>
        <p className="text-sm font-medium text-slate-300">No artifacts yet</p>
        <p className="text-xs leading-5 text-slate-500">
          Ask for a page or an app and the generated files will show up here with a live preview.
        </p>
      </div>
    </div>
  );
}

function PdfPreview({ url, title, page = 1 }) {
  const [pdfResult, setPdfResult] = useState({ key: null, url: null, failed: false });
  const [retry, setRetry] = useState(0);
  const requestKey = `${url}:${retry}`;

  useEffect(() => {
    let cancelled = false;
    let objectUrl;
    // Cloudinary is a third party, so this is a plain CORS fetch rather than the
    // API client, whose auth header turns the request into a preflight the CDN
    // rejects. If the fetch still fails the iframe is pointed at the file itself,
    // which the browser can render without a blob.
    fetch(url, { credentials: "omit" })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.blob();
      })
      .then((data) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(data);
        setPdfResult({ key: requestKey, url: objectUrl, failed: false });
      })
      .catch(() => {
        if (!cancelled) setPdfResult({ key: requestKey, url, failed: false });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, retry, requestKey]);

  const currentResult = pdfResult.key === requestKey ? pdfResult : null;

  if (currentResult?.failed) {
    return (
      <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-slate-300">This preview couldn’t load. The file itself is fine.</p>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg bg-white/8 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          Open the file in a new tab
        </a>
        <button type="button" onClick={() => setRetry((value) => value + 1)} className="cursor-pointer rounded-lg bg-white/8 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
          Try again
        </button>
      </div>
    );
  }

  if (!currentResult?.url) return <div className="flex min-h-0 flex-1 items-center justify-center"><InfinityLoader label={`Loading ${title || "PDF"}…`} centered /></div>;

  return (
    <iframe
      title={`${title || "PDF document"} preview`}
      src={`${currentResult.url}#page=${page}&view=FitH`}
      className="min-h-0 flex-1 border-0 bg-white"
    />
  );
}

function PptPreview({ url, title }) {
  const viewerUrl = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`;

  return (
    <iframe
      title={`${title || "Presentation"} preview`}
      src={viewerUrl}
      className="min-h-0 flex-1 border-0 bg-white"
      allowFullScreen
    />
  );
}

function Artifact() {
  const { artifacts, activeArtifactId, activeArtifactFileName, artifactOpenRequest } = useSelector(
    (state) => state.message
  );

  const artifact =
    artifacts?.find((item) => item.id === activeArtifactId) || artifacts?.[artifacts.length - 1];

  const files = useMemo(
    () =>
      Array.isArray(artifact?.files)
        ? artifact.files.filter((file) => file && typeof file.name === "string")
        : [],
    [artifact]
  );

  const previewDoc = useMemo(() => buildPreviewDocument(files), [files]);
  const hasPreview = Boolean(previewDoc);
  const isPdfArtifact = artifact?.format === "pdf" && Boolean(artifact.url);
  const isPptArtifact = artifact?.format === "pptx" && Boolean(artifact.url);
  const isDocumentArtifact = isPdfArtifact || isPptArtifact;
  const hasArtifactContent = files.length > 0 || isDocumentArtifact;
  const firstFileName = files[0]?.name || "";

  const [collapsed, setCollapsed] = useState(!hasArtifactContent);
  const [activeFileName, setActiveFileName] = useState(firstFileName);
  const [view, setView] = useState("code");
  const [width, setWidth] = useState(null);
  const [dragging, setDragging] = useState(false);
  const asideRef = useRef(null);
  const tabRefs = useRef([]);

  const activeFile = files.find((file) => file.name === activeFileName) || files[0];
  const fileContent = typeof activeFile?.content === "string" ? activeFile.content : "";
  const extension = getExtension(activeFile?.name);
  const language = languageByExtension[extension] || extension || "plaintext";
  const lineCount = fileContent ? fileContent.split("\n").length : 0;
  const fileSize = useMemo(() => formatBytes(new Blob([fileContent]).size), [fileContent]);
  const showPreview = view === "preview" && hasPreview;
  const isMultiFile = files.length > 1;
  const isProjectArtifact = artifact?.type === "Project";

  // Reset the panel whenever a different artifact (or file) is opened. Keyed on
  // files.length rather than the array so streaming re-renders do not reset it.
  /* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */
  useEffect(() => {
    const requested = files.some((file) => file.name === activeArtifactFileName);
    setActiveFileName(requested ? activeArtifactFileName : firstFileName);
    setCollapsed(!hasArtifactContent);
    setView(!requested && hasPreview ? "preview" : "code");
  }, [artifact?.id, firstFileName, files.length, activeArtifactFileName, artifactOpenRequest, hasPreview, hasArtifactContent]);
  /* eslint-enable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */

  const downloadFile = () => {
    if (!activeFile) return;
    saveBlob(new Blob([fileContent], { type: "text/plain;charset=utf-8" }), getBaseName(activeFile.name) || "artifact.txt");
  };

  const downloadProject = () => {
    if (!isMultiFile && !isProjectArtifact) {
      downloadFile();
      return;
    }
    saveBlob(createZipBlob(files), "Archive.zip");
  };

  const handleTabKeyDown = (event) => {
    const current = files.findIndex((file) => file.name === activeFile?.name);
    let next;
    if (event.key === "ArrowRight") next = (current + 1) % files.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + files.length) % files.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = files.length - 1;
    else return;
    event.preventDefault();
    setActiveFileName(files[next].name);
    tabRefs.current[next]?.focus();
  };

  const clampToParent = (value) => {
    const parentWidth = asideRef.current?.parentElement?.getBoundingClientRect().width || window.innerWidth;
    const { min, max } = getLimits(parentWidth);
    return Math.round(Math.min(max, Math.max(min, value)));
  };

  const handleResizeStart = (event) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const handleResizeMove = (event) => {
    if (!dragging) return;
    const parent = asideRef.current?.parentElement;
    if (!parent) return;
    setWidth(clampToParent(parent.getBoundingClientRect().right - event.clientX));
  };

  const handleResizeEnd = () => setDragging(false);

  const handleResizeKey = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const current = asideRef.current?.getBoundingClientRect().width || MIN_WIDTH;
    setWidth(clampToParent(current + (event.key === "ArrowLeft" ? KEY_STEP : -KEY_STEP)));
  };

  return (
    <>
    {!collapsed && <button type="button" aria-label="Close artifact preview" onClick={() => setCollapsed(true)} className="fixed inset-0 z-30 cursor-default bg-black/60 lg:hidden" />}
    <aside
      ref={asideRef}
      style={!collapsed && width ? { width: `min(${width}px, 100vw)` } : undefined}
      className={`fixed inset-y-0 right-0 z-40 flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-l border-white/8 bg-[#0d0f14] ${
        dragging ? "select-none" : "transition-[width] duration-200 motion-reduce:transition-none"
      } ${collapsed ? "hidden w-14 lg:static lg:flex" : "w-full shadow-2xl lg:static lg:w-[clamp(380px,42%,720px)] lg:min-w-95 lg:max-w-[70%]"}`}
    >
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize artifacts panel"
          tabIndex={0}
          onPointerDown={handleResizeStart}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
          onDoubleClick={() => setWidth(null)}
          onKeyDown={handleResizeKey}
          className={`absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-indigo-500/40 focus:outline-none focus-visible:bg-indigo-500/60 ${
            dragging ? "bg-indigo-500/60" : ""
          }`}
        />
      )}

      <header className={`flex h-14 shrink-0 items-center border-b border-white/6 ${collapsed ? "justify-center px-2" : "gap-3 px-3"}`}>
        <IconButton
          label={collapsed ? "Expand artifacts panel" : "Collapse artifacts panel"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
          {collapsed && files.length > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-500 px-1 text-[10px] font-semibold text-white">
              {files.length}
            </span>
          )}
        </IconButton>

        {!collapsed && (
          <>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[13px] font-medium text-slate-100">{artifact?.title || "Artifacts"}</h2>
              <p className="text-[11px] text-slate-500">
                {isPdfArtifact ? "PDF document" : isPptArtifact ? "PowerPoint presentation" : files.length ? `${files.length} ${files.length === 1 ? "file" : "files"}` : "Project files"}
              </p>
            </div>

            {hasPreview && <ViewToggle view={view} onChange={setView} />}

            {isDocumentArtifact ? (
              <a
                href={getAttachmentUrl(artifact.url, artifact.title, isPdfArtifact ? "pdf" : "pptx")}
                download
                aria-label={`Download ${artifact.title || "document"}`}
                title={`Download ${artifact.title || "document"}`}
                className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/5 hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <Download size={15} />
              </a>
            ) : activeFile && (
              <IconButton
                label={isMultiFile || isProjectArtifact ? "Download project (.zip)" : `Download ${getBaseName(activeFile.name)}`}
                onClick={downloadProject}
              >
                {isMultiFile || isProjectArtifact ? <Archive size={15} /> : <Download size={15} />}
              </IconButton>
            )}
          </>
        )}
      </header>

      {!collapsed &&
        (!hasArtifactContent ? (
          <EmptyState />
        ) : isPdfArtifact ? (
          <PdfPreview url={artifact.url} title={artifact.title} page={artifact.page} />
        ) : isPptArtifact ? (
          <PptPreview url={artifact.url} title={artifact.title} />
        ) : showPreview ? (
          <PreviewPane doc={previewDoc} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-end border-b border-white/6 pl-3 pr-2">
              <div
                role="tablist"
                aria-label="Artifact files"
                onKeyDown={handleTabKeyDown}
                className="flex min-w-0 flex-1 gap-1 overflow-x-auto pt-2 scrollbar-none"
              >
                {files.map((file, index) => {
                  const isActive = activeFile?.name === file.name;
                  const iconColor = iconColorByExtension[getExtension(file.name)] || "text-slate-400";
                  return (
                    <button
                      key={file.name}
                      ref={(node) => {
                        tabRefs.current[index] = node;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      title={file.name}
                      onClick={() => setActiveFileName(file.name)}
                      className={`flex max-w-48 shrink-0 cursor-pointer items-center gap-2 rounded-t-md border-b-2 px-3 py-2 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400 ${
                        isActive
                          ? "border-indigo-400 bg-white/4 text-slate-100"
                          : "border-transparent text-slate-500 hover:bg-white/3 hover:text-slate-300"
                      }`}
                    >
                      <FileCode2 size={14} className={`shrink-0 ${iconColor}`} />
                      <span className="truncate">{getBaseName(file.name)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex shrink-0 items-center gap-0.5 pb-1 pl-2">
                <CopyButton text={fileContent} label="Copy file" />
                {isMultiFile && (
                  <IconButton label={`Download ${getBaseName(activeFile?.name)}`} onClick={downloadFile}>
                    <Download size={15} />
                  </IconButton>
                )}
              </div>
            </div>

            <div role="tabpanel" aria-label={activeFile?.name} className="min-h-0 flex-1">
              <CodeViewer code={fileContent} language={language} />
            </div>

            <div className="flex shrink-0 items-center justify-between gap-4 border-t border-white/6 px-4 py-2 text-[11px] text-slate-500">
              <span className="shrink-0">
                {language} · {lineCount} {lineCount === 1 ? "line" : "lines"} · {fileSize}
              </span>
              <span className="truncate" title={activeFile?.name}>
                {activeFile?.name}
              </span>
            </div>
          </div>
        ))}
    </aside>
    </>
  );
}

export default Artifact;
