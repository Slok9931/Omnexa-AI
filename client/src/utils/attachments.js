export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 100_000;

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "xml", "yml", "yaml", "toml", "ini", "log", "env",
  "js", "jsx", "mjs", "cjs", "ts", "tsx", "py", "java", "c", "h", "cpp", "hpp", "cs", "go", "rs", "rb", "php",
  "swift", "kt", "sql", "sh", "bash", "html", "htm", "css", "scss", "vue", "svelte",
]);

export const ATTACHMENT_ACCEPT = [
  ...Array.from(TEXT_EXTENSIONS, (extension) => `.${extension}`),
  "text/*",
  "application/json",
  ".pdf",
  "application/pdf",
].join(",");

const extensionOf = (name = "") => name.split(".").pop().toLowerCase();

export const isTextFile = (file) =>
  file.type.startsWith("text/") || file.type === "application/json" || TEXT_EXTENSIONS.has(extensionOf(file.name));

/**
 * Splits picked files into accepted and rejected (with a reason the UI can show).
 * `existing` is the list already attached, to enforce the overall cap and avoid duplicates.
 */
export const validateFiles = (existing, incoming) => {
  const accepted = [];
  const rejected = [];
  const names = new Set(existing.map((file) => file.name));

  for (const file of incoming) {
    if (existing.length + accepted.length >= MAX_FILES) rejected.push({ name: file.name, reason: `Up to ${MAX_FILES} files per message` });
    else if (names.has(file.name)) rejected.push({ name: file.name, reason: "Already attached" });
    else if (!isTextFile(file)) rejected.push({ name: file.name, reason: "Only text and code files are supported" });
    else if (file.size > MAX_FILE_BYTES) rejected.push({ name: file.name, reason: `Larger than ${MAX_FILE_BYTES / 1000} KB` });
    else {
      accepted.push(file);
      names.add(file.name);
    }
  }
  return { accepted, rejected };
};

/** Reads a file as an attachment; null if it turns out to be binary. */
export const readAttachment = async (file) => {
  const content = await file.text();
  if (content.includes("\u0000")) return null;
  return { name: file.name, size: file.size, content };
};

/** PDFs are not read in the browser: they are uploaded for indexing (PDF Q&A). */
export const isPdfFile = (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

export const DEFAULT_PDF_LIMIT_MB = 15;

/**
 * A message for a PDF that cannot be uploaded, or null if it looks fine.
 *
 * Emptiness is not judged here. A picker can hand over a file whose reported
 * size has not caught up with the bytes yet, so a good PDF can look empty for a
 * moment; the server decides once it has the actual bytes. The size cap is a
 * best-effort early answer, and the server enforces the real limit.
 */
export const pdfProblem = (file, { maxMb = DEFAULT_PDF_LIMIT_MB, maxDocuments, current = 0 } = {}) => {
  if (file.size > maxMb * 1024 * 1024) return `${file.name}: larger than ${maxMb} MB`;
  if (maxDocuments && current >= maxDocuments) return `A conversation can hold up to ${maxDocuments} PDFs`;
  return null;
};
