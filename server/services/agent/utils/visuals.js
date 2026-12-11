import axios from 'axios';
import { generateImageBuffer } from './imageGen.js';
import { truncate } from './text.js';

/**
 * Pictures for generated documents.
 *
 * The PDF and PPT agents can put three kinds of pictures into a document:
 *   - a diagram drawn earlier (Mermaid text, rendered here to a PNG)
 *   - an image generated earlier in the conversation
 *   - a new illustration generated on the spot
 *
 * The model never handles image bytes or URLs. It is shown a short list of ids
 * ("diagram-1", "image-1") and refers to them; this module turns ids into bytes.
 * That keeps the model's output small and means it cannot make the server fetch
 * an arbitrary address.
 */

const MAX_NEW_IMAGES = 2;
const MAX_PICTURES = 4;
const CAPTION_CHARS = 160;
const MAX_DIAGRAM_CHARS = 20_000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Image bytes                                                         */
/* ------------------------------------------------------------------ */

/** 'png' | 'jpeg' | null, judged by the file's first bytes (PDF and PPT support only these). */
export const detectImageType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  return null;
};

/** { width, height } read from a PNG or JPEG header, or null. */
export const imageSize = (buffer) => {
  const type = detectImageType(buffer);
  if (type === 'png') return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (type === 'jpeg') {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) return null;
      const marker = buffer[offset + 1];
      const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isFrame) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      offset += 2 + buffer.readUInt16BE(offset + 2);
    }
  }
  return null;
};

const usable = (buffer) => (detectImageType(buffer) ? buffer : null);

/* ------------------------------------------------------------------ */
/* Rendering and fetching (replaceable in tests)                       */
/* ------------------------------------------------------------------ */

let mermaidRenderer;
let imageFetcher;

/** Test seam: replace diagram rendering. Pass null to restore. */
export const setMermaidRenderer = (fn) => {
  mermaidRenderer = fn ?? undefined;
};
/** Test seam: replace downloading of stored images. Pass null to restore. */
export const setImageFetcher = (fn) => {
  imageFetcher = fn ?? undefined;
};

/**
 * Renders Mermaid text to a PNG through a mermaid.ink-compatible service.
 * Point MERMAID_RENDER_URL at a self-hosted instance to keep diagrams private.
 */
export const renderMermaid = async (code, { signal } = {}) => {
  if (mermaidRenderer) return mermaidRenderer(code, { signal });
  const base = (process.env.MERMAID_RENDER_URL || 'https://mermaid.ink').replace(/\/$/, '');
  const encoded = Buffer.from(code, 'utf8').toString('base64url');
  const { data } = await axios.get(`${base}/img/${encoded}`, {
    params: { type: 'png', bgColor: 'FFFFFF', width: 1400 },
    responseType: 'arraybuffer',
    timeout: 30_000,
    maxContentLength: MAX_IMAGE_BYTES,
    signal,
  });
  return Buffer.from(data);
};

export const fetchImageBuffer = async (url, { signal } = {}) => {
  if (imageFetcher) return imageFetcher(url, { signal });
  const { data } = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 20_000,
    maxContentLength: MAX_IMAGE_BYTES,
    signal,
  });
  return Buffer.from(data);
};

/* ------------------------------------------------------------------ */
/* What the model may use                                              */
/* ------------------------------------------------------------------ */

const diagramKind = (code) =>
  code
    .trim()
    .split(/\s+/)[0]
    ?.replace(/[:;].*$/, '') || 'diagram';

/** Pictures the model may embed, from earlier work. Diagrams first, newest first within each kind. */
export const buildInventory = (work) => [
  ...work.diagrams.slice(0, 3).map((diagram, index) => ({
    id: `diagram-${index + 1}`,
    kind: 'diagram',
    code: truncate(diagram.code, MAX_DIAGRAM_CHARS),
    caption: `Mermaid ${diagramKind(diagram.code)}${diagram.request ? `, drawn for "${truncate(diagram.request, 100)}"` : ''}`,
  })),
  ...work.images.slice(0, 3).map((image, index) => ({
    id: `image-${index + 1}`,
    kind: 'image',
    url: image.url,
    caption: `Generated image${image.request ? `, asked as "${truncate(image.request, 100)}"` : ''}`,
  })),
];

const ASKS_FOR_VISUAL =
  /\b(?:images?|pictures?|photos?|diagrams?|flow ?charts?|figures?|illustrations?|visuals?|graphics?)\b/i;
const ASKS_FOR_DIAGRAM = /\b(?:diagrams?|flow ?charts?|flow)\b/i;
const ASKS_FOR_PICTURE = /\b(?:images?|pictures?|photos?|illustrations?)\b/i;
const ASKS_FOR_NEW_IMAGE =
  /\b(?:with|add|include|including|insert|plus)\b[^.?!]{0,30}\b(?:images?|pictures?|photos?|illustrations?)\b/i;

export const wantsVisual = (prompt = '') => ASKS_FOR_VISUAL.test(prompt);

/** Prompt section that teaches the PDF / PPT agent how to ask for pictures. '' when it would not help. */
export const visualsGuide = ({ inventory, prompt, target }) => {
  const canGenerate = ASKS_FOR_NEW_IMAGE.test(prompt) || ASKS_FOR_PICTURE.test(prompt);
  if (!inventory.length && !canGenerate) return '';
  const container = target === 'slide' ? 'slide' : 'section';
  const list = inventory.length
    ? inventory.map((item) => `- ${item.id}: ${item.caption}`).join('\n')
    : '(none yet)';
  return `# Pictures

A ${container} may carry a "visuals" list. Each item is one of:
- {"id":"diagram-1","caption":"..."} puts an existing picture from the list below into that ${container}
- {"generate":"a detailed description of the picture to draw","caption":"..."} creates a NEW illustration. Use it only when the user asked for images, pictures or illustrations that do not exist yet, at most ${MAX_NEW_IMAGES} in total, and describe a concrete scene without any text in it.

Existing pictures you can use:
${list}

Rules:
- If the user asks for the diagram, image or picture in the ${target === 'slide' ? 'deck' : 'document'}, include the matching existing picture in the most relevant ${container}.
- Only use ids from the list. Never invent ids or URLs. Do not add a picture that the user did not ask for or that does not help.
- A caption is one short sentence saying what the picture shows. Put "visuals" on the ${container}, never inside the text.${target === 'slide' ? '\n- At most one picture per slide.' : ''}
`;
};

/* ------------------------------------------------------------------ */
/* Turning requests into pictures                                      */
/* ------------------------------------------------------------------ */

const loadExisting = async (item, signal) => {
  if (item.kind === 'diagram') {
    try {
      const png = usable(await renderMermaid(item.code, { signal }));
      if (png) return { buffer: png };
    } catch {
      /* fall through to the text fallback */
    }
    // The diagram could not be drawn: keep its source so the information is not lost.
    return { code: item.code };
  }
  try {
    const buffer = usable(await fetchImageBuffer(item.url, { signal }));
    return buffer ? { buffer } : null;
  } catch {
    return null;
  }
};

const loadNew = async (description, signal) => {
  try {
    const buffer = usable(await generateImageBuffer(description, { signal }));
    return buffer ? { buffer } : null;
  } catch {
    return null;
  }
};

const isObject = (value) => Boolean(value) && typeof value === 'object';

const cleanCaption = (value) =>
  typeof value === 'string' ? truncate(value.replace(/\s+/g, ' ').trim(), CAPTION_CHARS) : '';

/**
 * If the user asked for a diagram or image and the model left them out, add
 * them anyway: an explicit request should not depend on the model remembering.
 * `addContainer(visuals)` appends a new section or slide holding them.
 */
export const ensureRequestedVisuals = ({
  containers: all,
  inventory,
  prompt,
  title,
  addContainer,
}) => {
  if (!wantsVisual(prompt)) return;
  const containers = all.filter(isObject);
  const hasVisual = containers.some((container) =>
    (Array.isArray(container.visuals) ? container.visuals : []).some(
      (visual) => inventory.some((item) => item.id === visual?.id) || visual?.generate,
    ),
  );
  if (hasVisual) return;

  if (inventory.length) {
    const diagram = inventory.find((item) => item.kind === 'diagram');
    const image = inventory.find((item) => item.kind === 'image');
    const wantsDiagram = ASKS_FOR_DIAGRAM.test(prompt);
    const wantsPicture = ASKS_FOR_PICTURE.test(prompt);
    const preferred =
      wantsDiagram && !wantsPicture
        ? [diagram]
        : wantsPicture && !wantsDiagram
          ? [image]
          : [diagram, image];
    // "the image" often means the diagram that exists: if the preferred kind is missing, use what there is.
    const picked = preferred.filter(Boolean).length ? preferred : [diagram, image];
    const visuals = picked.filter(Boolean).map((item) => ({ id: item.id, caption: item.caption }));
    if (visuals.length)
      addContainer(visuals, diagram && visuals[0].id === diagram.id ? 'Diagram' : 'Image');
  } else if (ASKS_FOR_NEW_IMAGE.test(prompt)) {
    addContainer(
      [
        {
          generate: `A clean, professional illustration for a document titled "${title}"`,
          caption: '',
        },
      ],
      'Illustration',
    );
  }
};

/**
 * Resolves each container's `visuals` requests into `images`:
 *   [{ buffer, caption }]  a picture, or  [{ code, caption }]  a diagram that
 * could not be drawn (its source is kept). Requests that cannot be honoured are
 * skipped; the document is still produced. Returns how many pictures were attached.
 */
export const resolveVisuals = async ({ containers: all, inventory, signal }) => {
  const containers = all.filter(isObject);
  const byId = new Map(inventory.map((item) => [item.id, item]));
  const jobs = new Map();
  const wanted = [];
  let newCount = 0;

  for (const container of containers) {
    const requests = Array.isArray(container.visuals) ? container.visuals.slice(0, 2) : [];
    delete container.visuals;
    container.images = [];
    for (const request of requests) {
      let key;
      if (typeof request?.id === 'string' && byId.has(request.id)) {
        key = request.id;
        if (!jobs.has(key)) jobs.set(key, loadExisting(byId.get(key), signal));
      } else if (
        typeof request?.generate === 'string' &&
        request.generate.trim().length >= 8 &&
        newCount < MAX_NEW_IMAGES
      ) {
        newCount += 1;
        key = `new-${newCount}`;
        jobs.set(key, loadNew(request.generate, signal));
      } else {
        continue;
      }
      wanted.push({ container, key, caption: cleanCaption(request.caption) });
    }
  }

  let attached = 0;
  for (const { container, key, caption } of wanted.slice(0, MAX_PICTURES)) {
    const loaded = await jobs.get(key);
    if (!loaded) continue;
    container.images.push({ ...loaded, caption });
    attached += 1;
  }
  return attached;
};

/** Every section (and nested subsection) of a PDF spec, flattened. */
export const flattenSections = (sections = []) =>
  (Array.isArray(sections) ? sections : []).flatMap((section) => [
    section,
    ...flattenSections(section?.subsections ?? section?.children),
  ]);
