import { useState, useEffect, useCallback } from "react";
import { Download, FileText, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";
import Markdown from "./Markdown";
import CopyButton from "./CopyButton";
import SourceList from "./SourceList";
import { getAgent } from "../utils/agents";
import InfinityLoader from "./InfinityLoader";
import { useDispatch, useSelector } from "react-redux";
import { showPdfArtifact } from "../utils/pdfArtifact";

function Avatar() {
  return (
    <div
      aria-hidden="true"
    >
      <img src="/Logo.png" alt="Omnexa AI" className="h-8 w-8" />
    </div>
  );
}

function ImageGrid({ images, isUser, hasText, onOpen, onError }) {
  if (images.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-2.5 ${hasText ? "mb-3" : ""}`}>
      {images.map((image) => {
        const downloadUrl = image.replace("/upload/", "/upload/fl_attachment/");
        return (
          <div key={image} className="flex flex-col items-start gap-1">
            <button
              type="button"
              onClick={() => onOpen(image)}
              aria-label="View image full size"
              className="overflow-hidden rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
            >
              <img
                src={image}
                loading="lazy"
                alt={isUser ? "Uploaded image" : "Generated image"}
                onError={() => onError(image)}
                className="h-28 w-40 cursor-zoom-in rounded-xl border border-white/10 object-cover transition duration-200 hover:scale-[1.03] hover:opacity-90 motion-reduce:transition-none motion-reduce:hover:scale-100"
              />
            </button>
            {!isUser && (
              <a
                href={downloadUrl}
                download
                aria-label="Download generated image"
                className="inline-flex items-center gap-1.5 px-1 py-1 text-xs text-slate-400 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
              >
                <Download size={14} aria-hidden="true" />
                Download
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Lightbox({ src, onClose }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
      onClick={onClose}
      className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image preview"
        className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="h-5 w-5">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
      <img src={src} alt="Full size preview" className="max-h-full max-w-full rounded-xl shadow-2xl" />
    </div>
  );
}

const actionButton =
  "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";

function MessageActions({ content, feedback, canRegenerate, onRegenerate, onFeedback }) {
  const toggle = (value) => onFeedback(feedback === value ? null : value);
  return (
    <div className="-ml-2 mt-2 flex items-center gap-0.5 opacity-100 transition-opacity md:opacity-0 md:focus-within:opacity-100 md:group-hover:opacity-100">
      <CopyButton text={content} label="Copy response" />
      {canRegenerate && (
        <button type="button" onClick={onRegenerate} aria-label="Regenerate response" className={`${actionButton} text-slate-400 hover:text-slate-100`}>
          <RefreshCw size={13} aria-hidden="true" /> Retry
        </button>
      )}
      {onFeedback && (
        <>
          <button type="button" onClick={() => toggle("up")} aria-pressed={feedback === "up"} aria-label="Good response" className={`${actionButton} ${feedback === "up" ? "text-emerald-400" : "text-slate-400 hover:text-slate-100"}`}>
            <ThumbsUp size={13} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => toggle("down")} aria-pressed={feedback === "down"} aria-label="Bad response" className={`${actionButton} ${feedback === "down" ? "text-red-400" : "text-slate-400 hover:text-slate-100"}`}>
            <ThumbsDown size={13} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}

function AttachmentChips({ attachments }) {
  if (!attachments?.length) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-1.5">
      {attachments.map((file) => (
        <li key={file.name} className="flex max-w-full items-center gap-1.5 rounded-md bg-black/20 px-2 py-1 text-xs text-indigo-50">
          <FileText size={12} aria-hidden="true" className="shrink-0" />
          <span className="truncate">{file.name}</span>
        </li>
      ))}
    </ul>
  );
}

function MessageBubble({
  role,
  content = "",
  images = [],
  sources = [],
  attachments = [],
  feedback = null,
  agent,
  partial = false,
  isStreaming = false,
  canRegenerate = false,
  onRegenerate,
  onFeedback,
}) {
  const dispatch = useDispatch();
  const artifacts = useSelector((state) => state.message.artifacts);
  const documents = useSelector((state) => state.document.items);
  const isUser = role === "user";
  const [lightBox, setLightBox] = useState(null);
  const [failedImages, setFailedImages] = useState(() => new Set());

  const closeLightBox = useCallback(() => setLightBox(null), []);

  useEffect(() => {
    if (!lightBox) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") closeLightBox();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightBox, closeLightBox]);

  const handleImageError = useCallback((src) => {
    setFailedImages((prev) => new Set(prev).add(src));
  }, []);

  const visibleImages = (images || []).filter((src) => !failedImages.has(src));
  const hasText = Boolean(content);

  if (isUser) {
    return (
      <div className="mb-5 flex justify-end">
        <div className="w-fit min-w-0 max-w-[88vw] overflow-hidden wrap-break-word rounded-2xl rounded-tr-sm bg-linear-to-br from-indigo-500 to-violet-700 px-4 py-2.5 text-[15px] leading-relaxed text-white shadow-lg shadow-indigo-950/30 md:max-w-[70%]">
          <ImageGrid
            images={visibleImages}
            isUser
            hasText={hasText}
            onOpen={setLightBox}
            onError={handleImageError}
          />
          <AttachmentChips attachments={attachments} />
          {hasText && <p className="whitespace-pre-wrap">{content}</p>}
        </div>
        {lightBox && <Lightbox src={lightBox} onClose={closeLightBox} />}
      </div>
    );
  }

  const showTyping = isStreaming && !hasText && visibleImages.length === 0;

  return (
    <div className="mb-6 flex items-start gap-3">
      <Avatar />
      <div className="group min-w-0 flex-1 md:max-w-[85%]">
        <ImageGrid
          images={visibleImages}
          isUser={false}
          hasText={hasText}
          onOpen={setLightBox}
          onError={handleImageError}
        />
        {showTyping ? <InfinityLoader label="Working on your request…" size="sm" className="py-2" /> : hasText && (
          <Markdown
            content={content}
            sources={sources}
            onCitation={(source) => {
              if (!source?.documentId) return;
              const document = documents.find((item) => item.id === source.documentId);
              const title = document?.filename || source.title?.replace(/\s*·\s*p\.\s*\d+\s*$/, "") || "Uploaded PDF";
              showPdfArtifact({ id: source.documentId, filename: title, page: source.page || 1, artifacts, dispatch });
            }}
          />
        )}
        <SourceList sources={sources} />
        {partial && !isStreaming && <p className="mt-2 text-xs text-slate-500">Response stopped.</p>}
        {hasText && !isStreaming && (
          <MessageActions
            content={content}
            feedback={feedback}
            canRegenerate={canRegenerate}
            onRegenerate={onRegenerate}
            onFeedback={onFeedback}
          />
        )}
        {agent && !isStreaming && getAgent(agent) && agent !== "chat" && (
          <p className="mt-1 text-[10.5px] uppercase tracking-widest text-slate-600">{getAgent(agent).label} agent</p>
        )}
      </div>
      {lightBox && <Lightbox src={lightBox} onClose={closeLightBox} />}
    </div>
  );
}

export default MessageBubble;
