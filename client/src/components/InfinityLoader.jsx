function InfinityLoader({ label = "Loading…", size = "md", centered = false, className = "" }) {
  const dimensions = size === "xs" ? "h-4 w-4" : size === "sm" ? "h-6 w-6" : "h-12 w-12";

  return (
    <div
      role="status"
      aria-label={label}
      className={`flex items-center gap-3 text-sm text-slate-300 ${centered ? "flex-col justify-center text-center" : ""} ${className}`}
    >
      <svg className={`${dimensions} shrink-0 overflow-visible text-violet-500`} viewBox="0 0 100 50" fill="none" aria-hidden="true">
        <path
          className="infinity-loader-path"
          d="M50 25C39 40 30 46 20 42C8 37 8 13 20 8C31 4 40 12 50 25C60 38 69 46 80 42C92 37 92 13 80 8C69 4 60 12 50 25Z"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>{label}</span>
      <style>{`
        .infinity-loader-path {
          stroke-dasharray: 220;
          stroke-dashoffset: 220;
          animation: infinity-draw 1.8s ease-in-out infinite;
        }
        @keyframes infinity-draw {
          0% { stroke-dashoffset: 220; opacity: .45; }
          50% { stroke-dashoffset: 0; opacity: 1; }
          100% { stroke-dashoffset: -220; opacity: .45; }
        }
        @media (prefers-reduced-motion: reduce) {
          .infinity-loader-path { animation: none; stroke-dashoffset: 0; }
        }
      `}</style>
    </div>
  );
}

export default InfinityLoader;
