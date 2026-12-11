import hljs from "highlight.js/lib/common";

export const languageByExtension = {
  css: "css",
  html: "html",
  htm: "html",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  json: "json",
  md: "markdown",
  py: "python",
  sh: "bash",
  ts: "typescript",
  tsx: "typescript",
  vue: "xml",
  svg: "xml",
  xml: "xml",
  yml: "yaml",
  yaml: "yaml",
  txt: "plaintext",
};

export const iconColorByExtension = {
  html: "text-orange-400",
  htm: "text-orange-400",
  css: "text-sky-400",
  js: "text-yellow-300",
  mjs: "text-yellow-300",
  jsx: "text-cyan-300",
  ts: "text-blue-400",
  tsx: "text-blue-400",
  json: "text-amber-300",
  md: "text-slate-300",
  py: "text-emerald-300",
  vue: "text-emerald-400",
};

export const getExtension = (name = "") => name.split(".").pop()?.toLowerCase() || "";

export const getBaseName = (name = "") => name.split("/").pop() || name;

export const formatBytes = (bytes) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

const escapeHtml = (value) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");

const highlight = (code, language) => {
  if (language && hljs.getLanguage(language)) {
    try {
      return hljs.highlight(code, { language, ignoreIllegals: true }).value;
    } catch {
      return escapeHtml(code);
    }
  }
  return escapeHtml(code);
};

export const highlightLines = (code, language) => {
  const html = highlight(code, language);
  const lines = [];
  const open = [];
  let current = "";

  for (const token of html.split(/(<span[^>]*>|<\/span>|\n)/)) {
    if (token === "\n") {
      lines.push(current + "</span>".repeat(open.length));
      current = open.join("");
    } else if (token.startsWith("<span")) {
      open.push(token);
      current += token;
    } else if (token === "</span>") {
      open.pop();
      current += token;
    } else {
      current += token;
    }
  }

  lines.push(current + "</span>".repeat(open.length));
  return lines;
};

const normalizePath = (path) => path.replace(/^\.?\//, "");

const storageShim =
  '<script>(function(){function create(){var data={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(data,k)?data[k]:null},setItem:function(k,v){data[k]=String(v)},removeItem:function(k){delete data[k]},clear:function(){data={}},key:function(i){var keys=Object.keys(data);return i<keys.length?keys[i]:null},get length(){return Object.keys(data).length}}}["localStorage","sessionStorage"].forEach(function(name){try{window[name].getItem("__probe")}catch(e){try{Object.defineProperty(window,name,{configurable:true,value:create()})}catch(e2){}}})})();</script>';

const injectShim = (doc) => {
  if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (tag) => tag + storageShim);
  if (/<html[^>]*>/i.test(doc)) return doc.replace(/<html[^>]*>/i, (tag) => tag + storageShim);
  return storageShim + doc;
};

export const buildPreviewDocument = (files) => {
  const entry =
    files.find((file) => /(^|\/)index\.html?$/i.test(file.name)) ||
    files.find((file) => /\.html?$/i.test(file.name));

  if (!entry || typeof entry.content !== "string") return null;

  const dir = entry.name.includes("/") ? entry.name.slice(0, entry.name.lastIndexOf("/") + 1) : "";
  const lookup = new Map(files.map((file) => [normalizePath(file.name), file.content]));

  const resolve = (ref) => {
    if (/^(https?:)?\/\//i.test(ref) || ref.startsWith("data:")) return null;
    const clean = normalizePath(ref);
    return lookup.get(dir + clean) ?? lookup.get(clean) ?? null;
  };

  const scripts = [];

  let doc = entry.content.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel=["']?stylesheet/i.test(tag)) return tag;
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    const css = href ? resolve(href) : null;
    return css == null ? tag : `<style>${css}</style>`;
  });

  doc = doc.replace(/<script\b([^>]*)>\s*<\/script>/gi, (tag, attrs) => {
    const src = /src=["']([^"']+)["']/i.exec(attrs)?.[1];
    const js = src ? resolve(src) : null;
    if (js == null) return tag;
    scripts.push(`<script>${js.replace(/<\/script/gi, "<\\/script")}</script>`);
    return "";
  });

  if (scripts.length) {
    const block = scripts.join("\n");
    doc = /<\/body>/i.test(doc)
      ? doc.replace(/<\/body>/i, () => `${block}\n</body>`)
      : doc + block;
  }

  return injectShim(doc);
};

export const slugify = (value = "") =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

export const getAttachmentUrl = (url, title, format) => {
  if (!url?.includes("/upload/")) return url;

  const extension = String(format || "pdf").replace(/^\./, "").toLowerCase();
  const safeTitle = String(title || "document")
    .replace(new RegExp(`\\.${extension}$`, "i"), "")
    // Control characters are illegal in file names, so they are stripped on purpose.
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "document";
  // Cloudinary appends the extension from the asset itself. Putting it in the flag
  // makes the transform invalid ("Invalid flag in transformation: pdf"), so the
  // flag carries only the title.
  const fileName = encodeURIComponent(safeTitle);

  return url.replace("/upload/", `/upload/fl_attachment:${fileName}/`);
};

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes) => {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

export const createZipBlob = (files) => {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(normalizePath(file.name));
    const data = encoder.encode(typeof file.content === "string" ? file.content : "");
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, dosTime, true);
    entry.setUint16(14, dosDate, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint16(30, 0, true);
    entry.setUint16(32, 0, true);
    entry.setUint16(34, 0, true);
    entry.setUint16(36, 0, true);
    entry.setUint32(38, 0, true);
    entry.setUint32(42, offset, true);

    parts.push(new Uint8Array(local.buffer), name, data);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + data.length;
  }

  const centralSize = central.reduce((total, chunk) => total + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(4, 0, true);
  end.setUint16(6, 0, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  end.setUint16(20, 0, true);

  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
};
