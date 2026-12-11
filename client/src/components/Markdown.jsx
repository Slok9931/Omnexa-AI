import { memo, Children, isValidElement, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import CopyButton from "./CopyButton";
import MermaidDiagram from "./MermaidDiagram";
import "./highlight.css";

const getText = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getText).join("");
  if (isValidElement(node)) return getText(node.props.children);
  return "";
};

const cx = (...parts) => parts.filter(Boolean).join(" ");

function CodeBlock({ children }) {
  const codeEl = Children.toArray(children).find(isValidElement);
  const className = codeEl?.props?.className || "";
  const language = /language-([\w-]+)/.exec(className)?.[1];
  const raw = getText(codeEl?.props?.children).replace(/\n$/, "");

  if (language === "mermaid") return <MermaidDiagram code={raw} />;

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-white/10 bg-[#0b0d12] shadow-sm">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/4 py-1 pl-4 pr-2">
        <span className="text-xs font-medium text-slate-400">{language || "text"}</span>
        <CopyButton text={raw} label="Copy code" />
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-6 text-slate-200 scrollbar-thin">
        <code className={cx("font-mono", className)}>{codeEl?.props?.children}</code>
      </pre>
    </div>
  );
}

// Models sometimes write image markdown with a made-up URL (a placeholder image
// host, for example). Only assets this app hosts can render, so anything else
// shows its alt text instead of a broken image.
const ALLOWED_IMAGE_HOSTS = ["res.cloudinary.com"];

const isRenderableImage = (src) => {
  if (!src) return false;
  if (src.startsWith("data:image/") || src.startsWith("blob:")) return true;
  try {
    const { origin, hostname } = new URL(src, window.location.origin);
    return origin === window.location.origin || ALLOWED_IMAGE_HOSTS.includes(hostname);
  } catch {
    return false;
  }
};

const components = {
  h1: ({ node, ...props }) => (
    <h1 className="mb-3 mt-6 text-2xl font-semibold leading-tight tracking-tight text-white" {...props} />
  ),
  h2: ({ node, ...props }) => (
    <h2 className="mb-2 mt-6 text-xl font-semibold leading-snug tracking-tight text-white" {...props} />
  ),
  h3: ({ node, ...props }) => (
    <h3 className="mb-2 mt-5 text-lg font-semibold text-slate-50" {...props} />
  ),
  h4: ({ node, ...props }) => (
    <h4 className="mb-1.5 mt-4 text-base font-semibold text-slate-100" {...props} />
  ),
  h5: ({ node, ...props }) => (
    <h5 className="mb-1 mt-4 text-sm font-semibold text-slate-200" {...props} />
  ),
  h6: ({ node, ...props }) => (
    <h6 className="mb-1 mt-4 text-sm font-medium text-slate-400" {...props} />
  ),

  p: ({ node, ...props }) => <p className="my-3" {...props} />,
  strong: ({ node, ...props }) => <strong className="font-semibold text-white" {...props} />,
  em: ({ node, ...props }) => <em className="italic" {...props} />,
  del: ({ node, ...props }) => <del className="text-slate-500" {...props} />,
  hr: ({ node, ...props }) => <hr className="my-6 border-white/10" {...props} />,

  a: ({ node, href = "", ...props }) => {
    const isAnchor = href.startsWith("#");
    return (
      <a
        href={href}
        {...(isAnchor ? {} : { target: "_blank", rel: "noopener noreferrer" })}
        className="wrap-break-word rounded-sm font-medium text-indigo-300 underline decoration-indigo-400/40 underline-offset-4 transition-colors hover:text-indigo-200 hover:decoration-indigo-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        {...props}
      />
    );
  },

  ul: ({ node, className, ...props }) => {
    const isTaskList = className?.includes("contains-task-list");
    return (
      <ul
        className={cx(
          "my-3 space-y-1.5 pl-6 marker:text-indigo-300/60 [&_ol]:my-1.5 [&_ul]:my-1.5",
          isTaskList ? "list-none pl-1" : "list-disc [&_ul]:list-[circle] [&_ul_ul]:list-[square]",
          className
        )}
        {...props}
      />
    );
  },
  ol: ({ node, className, ...props }) => (
    <ol
      className={cx(
        "my-3 list-decimal space-y-1.5 pl-6 marker:font-medium marker:text-indigo-300/60 [&_ol]:my-1.5 [&_ul]:my-1.5",
        className
      )}
      {...props}
    />
  ),
  li: ({ node, className, ...props }) => (
    <li className={cx("pl-1 [&>p]:my-1", className)} {...props} />
  ),
  input: ({ node, type, ...props }) =>
    type === "checkbox" ? (
      <input
        type="checkbox"
        disabled
        className="mr-2 h-4 w-4 translate-y-0.5 accent-indigo-500"
        {...props}
      />
    ) : (
      <input type={type} {...props} />
    ),

  blockquote: ({ node, ...props }) => (
    <blockquote
      className="my-4 rounded-r-lg border-l-2 border-indigo-400/70 bg-indigo-400/5 px-4 py-2 text-slate-300 [&>p]:my-1"
      {...props}
    />
  ),

  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ node, className, children, ...props }) => (
    <code
      className={cx(
        "rounded-md bg-indigo-400/10 px-1.5 py-0.5 font-mono text-[0.85em] text-indigo-200 ring-1 ring-inset ring-indigo-300/15",
        className
      )}
      {...props}
    >
      {children}
    </code>
  ),

  table: ({ node, ...props }) => (
    <div className="my-4 overflow-x-auto rounded-xl border border-white/10 scrollbar-thin">
      <table className="w-full border-collapse text-left text-sm" {...props} />
    </div>
  ),
  thead: ({ node, ...props }) => <thead className="bg-white/5" {...props} />,
  tr: ({ node, ...props }) => (
    <tr className="border-b border-white/10 last:border-b-0" {...props} />
  ),
  th: ({ node, ...props }) => (
    <th className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-100" {...props} />
  ),
  td: ({ node, ...props }) => <td className="px-4 py-2.5 align-top text-slate-300" {...props} />,

  img: ({ node, alt = "", src = "", ...props }) =>
    isRenderableImage(src) ? (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="my-4 h-auto max-w-full rounded-xl border border-white/10"
        {...props}
      />
    ) : (
      <span className="text-slate-400">{alt || "Image"}</span>
    ),
};

const remarkPlugins = [remarkGfm];
const rehypePlugins = [[rehypeHighlight, { ignoreMissing: true }]];

function MarkdownRenderer({ content = "", sources = [], onCitation }) {
  const citationContent = useMemo(
    () => content.replace(/(?<![\w`])\[(\d+)\](?!\s*\()/g, (marker, value) => {
      const source = sources[Number(value) - 1];
      return source?.documentId ? `[${value}](#source-${value})` : marker;
    }),
    [content, sources],
  );
  const markdownComponents = useMemo(() => ({
    ...components,
    a: ({ node, href = "", ...props }) => {
      const citation = /^#source-(\d+)$/.exec(href);
      if (citation) {
        return (
          <button
            type="button"
            onClick={() => onCitation?.(sources[Number(citation[1]) - 1])}
            className="cursor-pointer rounded-sm font-medium text-indigo-300 underline decoration-indigo-400/40 underline-offset-4 hover:text-indigo-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            {props.children}
          </button>
        );
      }
      return components.a({ node, href, ...props });
    },
  }), [onCitation, sources]);

  return (
    <div className="min-w-0 wrap-break-word text-[15px] leading-7 text-slate-200 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={markdownComponents}
      >
        {citationContent}
      </ReactMarkdown>
    </div>
  );
}

export default memo(MarkdownRenderer);
