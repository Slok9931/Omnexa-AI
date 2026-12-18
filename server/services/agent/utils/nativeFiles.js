import { AppError } from '../../../shared/errors.js';
import { PROVIDER_LABELS } from '../../../shared/llm.js';
import { addUsage } from './usage.js';

/**
 * Lets the user's own model make the file itself.
 *
 *   image  OpenAI (Images API), Google (Gemini image models / Imagen), OpenRouter
 *   pdf    Anthropic (Skills + code execution -> Files API), OpenAI (code interpreter)
 *   ppt    the same two providers
 *
 * Every call goes to a fixed provider host with the user's key in a header. Provider error
 * text is kept out of anything shown to the user, and the key is scrubbed from it.
 */

const HOSTS = {
  openai: 'https://api.openai.com',
  anthropic: 'https://api.anthropic.com',
  google: 'https://generativelanguage.googleapis.com',
  openrouter: 'https://openrouter.ai',
};

// Current code-execution tool version for Anthropic (override if your account uses another).
const anthropicCodeTool = () =>
  process.env.ANTHROPIC_CODE_EXECUTION_TOOL || 'code_execution_20260521';

const IMAGE_TIMEOUT_MS = 180_000;
const DOCUMENT_TIMEOUT_MS = 420_000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_PAUSE_ROUNDS = 4;
const SAFE_ID = /^[A-Za-z0-9_-]{1,160}$/;

let fetchImpl = null;
/** Test seam: replace the network. Pass null to restore. */
export const setNativeFetch = (fn) => {
  fetchImpl = fn ?? null;
};
const send = (url, options) => (fetchImpl ?? fetch)(url, options);

const withTimeout = (signal, ms) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

const summarise = (text) => {
  try {
    const body = JSON.parse(text);
    const message = body?.error?.message ?? body?.error ?? body?.message;
    if (typeof message === 'string') return message.slice(0, 300);
  } catch {
    /* not JSON */
  }
  return String(text).slice(0, 300);
};

const httpFailure = async (response, apiKey) => {
  const text = await response.text().catch(() => '');
  const message = `HTTP ${response.status}: ${summarise(text)}`.replaceAll(apiKey, '[key]');
  return Object.assign(new Error(message), { status: response.status });
};

const timedOut = (error, provider, what) => {
  if (error?.name === 'TimeoutError') {
    return new AppError(
      504,
      `${PROVIDER_LABELS[provider]} took too long to create the ${what}. Please try again, or try a simpler request.`,
      { code: 'PROVIDER_TIMEOUT', cause: error },
    );
  }
  return error;
};

/** Token use as each provider reports it, handed to the usage meter. Providers that say nothing add nothing. */
const meter = (model, data) => {
  const usage = data?.usage ?? {};
  const google = data?.usageMetadata ?? {};
  addUsage({
    model,
    input: usage.input_tokens ?? usage.prompt_tokens ?? google.promptTokenCount,
    output: usage.output_tokens ?? usage.completion_tokens ?? google.candidatesTokenCount,
  });
};

const postJson = async (url, { headers, body, signal, apiKey }) => {
  const response = await send(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw await httpFailure(response, apiKey);
  return response.json();
};

const getJson = async (url, { headers, signal, apiKey }) => {
  const response = await send(url, { headers, signal });
  if (!response.ok) throw await httpFailure(response, apiKey);
  return response.json();
};

const getBuffer = async (url, { headers, signal, apiKey }) => {
  const response = await send(url, { headers, signal });
  if (!response.ok) throw await httpFailure(response, apiKey);
  const size = Number(response.headers?.get?.('content-length'));
  if (size > MAX_FILE_BYTES)
    throw new AppError(502, 'The file is too large to deliver.', { code: 'FILE_TOO_LARGE' });
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_FILE_BYTES) {
    throw new AppError(502, 'The file is too large to deliver.', { code: 'FILE_TOO_LARGE' });
  }
  return buffer;
};

const fromDataUrl = (url) => {
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(String(url ?? ''));
  return match ? Buffer.from(match[2], 'base64') : null;
};

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

const openaiImage = async ({ model, apiKey, prompt, signal }) => {
  // GPT image models always answer with base64; `response_format` is not accepted by them.
  const data = await postJson(`${HOSTS.openai}/v1/images/generations`, {
    headers: { authorization: `Bearer ${apiKey}` },
    body: { model, prompt: prompt.slice(0, 30_000), n: 1 },
    signal,
    apiKey,
  });
  meter(model, data);
  const b64 = data?.data?.[0]?.b64_json;
  return b64 ? Buffer.from(b64, 'base64') : null;
};

const googleImage = async ({ model, apiKey, prompt, signal }) => {
  const headers = { 'x-goog-api-key': apiKey };
  const name = encodeURIComponent(model);
  if (/^imagen/i.test(model)) {
    const data = await postJson(`${HOSTS.google}/v1beta/models/${name}:predict`, {
      headers,
      body: { instances: [{ prompt }], parameters: { sampleCount: 1 } },
      signal,
      apiKey,
    });
    meter(model, data);
    const b64 = data?.predictions?.[0]?.bytesBase64Encoded;
    return b64 ? Buffer.from(b64, 'base64') : null;
  }
  const data = await postJson(`${HOSTS.google}/v1beta/models/${name}:generateContent`, {
    headers,
    body: {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    },
    signal,
    apiKey,
  });
  meter(model, data);
  for (const part of data?.candidates?.[0]?.content?.parts ?? []) {
    const inline = part.inlineData ?? part.inline_data;
    if (inline?.data) return Buffer.from(inline.data, 'base64');
  }
  return null;
};

const openrouterImage = async ({ model, apiKey, prompt, signal }) => {
  const headers = { authorization: `Bearer ${apiKey}` };
  try {
    const data = await postJson(`${HOSTS.openrouter}/api/v1/chat/completions`, {
      headers,
      body: { model, messages: [{ role: 'user', content: prompt }], modalities: ['image', 'text'] },
      signal,
      apiKey,
    });
    meter(model, data);
    for (const image of data?.choices?.[0]?.message?.images ?? []) {
      const buffer = fromDataUrl(image?.image_url?.url ?? image?.image_url);
      if (buffer) return buffer;
    }
    return null;
  } catch (error) {
    // Image-only models are not served by chat completions; they have their own endpoint.
    if (![400, 404, 422].includes(error?.status)) throw error;
    try {
      const data = await postJson(`${HOSTS.openrouter}/api/v1/images`, {
        headers,
        body: { model, prompt },
        signal,
        apiKey,
      });
      meter(model, data);
      const b64 = data?.data?.[0]?.b64_json;
      return b64 ? Buffer.from(b64, 'base64') : null;
    } catch {
      throw error;
    }
  }
};

const IMAGE_PROVIDERS = { openai: openaiImage, google: googleImage, openrouter: openrouterImage };

/** Asks the user's own image model for one picture and returns its bytes. */
export const generateNativeImage = async ({ choice, prompt, signal }) => {
  const make = IMAGE_PROVIDERS[choice.provider];
  if (!make) {
    throw new AppError(422, `${PROVIDER_LABELS[choice.provider]} cannot create images.`, {
      code: 'PROVIDER_CANNOT_CREATE',
    });
  }
  let image;
  try {
    image = await make({
      model: choice.model,
      apiKey: choice.apiKey,
      prompt,
      signal: withTimeout(signal, IMAGE_TIMEOUT_MS),
    });
  } catch (error) {
    throw timedOut(error, choice.provider, 'image');
  }
  if (!image?.length) {
    throw new AppError(
      502,
      `${PROVIDER_LABELS[choice.provider]} did not return an image for "${choice.model}". Check that it is an image model, or pick another in Settings > Models.`,
      { code: 'NATIVE_IMAGE_EMPTY' },
    );
  }
  return image;
};

// ---------------------------------------------------------------------------
// Documents (PDF, PowerPoint)
// ---------------------------------------------------------------------------

const EXTENSIONS = { pdf: '.pdf', ppt: '.pptx' };
const NAMES = { pdf: 'PDF', ppt: 'presentation' };

/** Checks the bytes really are the kind of file asked for, whatever the file is called. */
export const looksLike = (kind, buffer) => {
  if (!buffer?.length) return false;
  if (kind === 'pdf') return buffer.subarray(0, 5).toString('latin1') === '%PDF-';
  return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer.includes('ppt/');
};

const collectFileIds = (node, found = []) => {
  if (Array.isArray(node)) node.forEach((item) => collectFileIds(item, found));
  else if (node && typeof node === 'object') {
    if (typeof node.file_id === 'string') found.push(node.file_id);
    Object.values(node).forEach((value) => collectFileIds(value, found));
  }
  return found;
};

const anthropicDocument = async ({ kind, model, apiKey, prompt, signal }) => {
  const headers = { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  const skills = [
    { type: 'anthropic', skill_id: kind === 'pdf' ? 'pdf' : 'pptx', version: 'latest' },
  ];
  let container = { skills };
  let messages = [{ role: 'user', content: prompt }];
  const fileIds = [];
  let text = '';

  for (let round = 0; round < MAX_PAUSE_ROUNDS; round += 1) {
    const data = await postJson(`${HOSTS.anthropic}/v1/messages`, {
      headers,
      body: {
        model,
        max_tokens: 16_000,
        container,
        tools: [{ type: anthropicCodeTool(), name: 'code_execution' }],
        messages,
      },
      signal,
      apiKey,
    });
    meter(model, data);
    for (const block of data?.content ?? []) {
      if (block.type === 'text') text += `${block.text}\n`;
      else if (/code_execution_tool_result$/.test(String(block.type)))
        collectFileIds(block.content, fileIds);
    }
    // A long run can be paused by the provider; handing the answer back lets it carry on.
    if (data?.stop_reason !== 'pause_turn') break;
    messages = [...messages, { role: 'assistant', content: data.content }];
    if (data.container?.id) container = { id: data.container.id, skills };
  }

  for (const id of [...new Set(fileIds)].reverse().filter((fileId) => SAFE_ID.test(fileId))) {
    const buffer = await getBuffer(`${HOSTS.anthropic}/v1/files/${id}/content`, {
      headers,
      signal,
      apiKey,
    });
    if (looksLike(kind, buffer)) return { buffer, text };
  }
  return { buffer: null, text };
};

const openaiDocument = async ({ kind, model, apiKey, prompt, signal }) => {
  const headers = { authorization: `Bearer ${apiKey}` };
  const data = await postJson(`${HOSTS.openai}/v1/responses`, {
    headers,
    body: {
      model,
      input: prompt,
      tools: [{ type: 'code_interpreter', container: { type: 'auto' } }],
      tool_choice: 'required',
    },
    signal,
    apiKey,
  });

  meter(model, data);
  let text = '';
  let containerId = null;
  const cited = [];
  for (const item of data?.output ?? []) {
    if (item.type === 'code_interpreter_call' && item.container_id) containerId = item.container_id;
    if (item.type !== 'message') continue;
    for (const part of item.content ?? []) {
      if (part.type !== 'output_text') continue;
      text += `${part.text}\n`;
      for (const note of part.annotations ?? []) {
        if (note.type === 'container_file_citation') cited.push(note);
      }
    }
  }

  const wanted = EXTENSIONS[kind];
  let candidates = cited
    .filter((note) =>
      String(note.filename ?? '')
        .toLowerCase()
        .endsWith(wanted),
    )
    .map((note) => ({ container: note.container_id, file: note.file_id }))
    .reverse();

  // The file is sometimes made without being cited; the container's own listing has it.
  if (!candidates.length && containerId && SAFE_ID.test(containerId)) {
    const listing = await getJson(`${HOSTS.openai}/v1/containers/${containerId}/files`, {
      headers,
      signal,
      apiKey,
    }).catch(() => null);
    candidates = (listing?.data ?? [])
      .filter((file) =>
        String(file.path ?? file.filename ?? '')
          .toLowerCase()
          .endsWith(wanted),
      )
      .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))
      .map((file) => ({ container: containerId, file: file.id }));
  }

  for (const { container, file } of candidates) {
    if (!SAFE_ID.test(container ?? '') || !SAFE_ID.test(file ?? '')) continue;
    const buffer = await getBuffer(
      `${HOSTS.openai}/v1/containers/${container}/files/${file}/content`,
      {
        headers,
        signal,
        apiKey,
      },
    );
    if (looksLike(kind, buffer)) return { buffer, text };
  }
  return { buffer: null, text };
};

const DOCUMENT_PROVIDERS = { anthropic: anthropicDocument, openai: openaiDocument };

/**
 * Asks the user's own model to create a PDF (`kind: 'pdf'`) or a PowerPoint (`kind: 'ppt'`) and
 * returns `{ buffer, text }`, where `text` is whatever the model said about it.
 */
export const generateNativeDocument = async ({ choice, kind, prompt, signal }) => {
  const make = DOCUMENT_PROVIDERS[choice.provider];
  if (!make) {
    throw new AppError(422, `${PROVIDER_LABELS[choice.provider]} cannot create files itself.`, {
      code: 'PROVIDER_CANNOT_CREATE',
    });
  }
  let result;
  try {
    result = await make({
      kind,
      model: choice.model,
      apiKey: choice.apiKey,
      prompt,
      signal: withTimeout(signal, DOCUMENT_TIMEOUT_MS),
    });
  } catch (error) {
    throw timedOut(error, choice.provider, NAMES[kind]);
  }
  if (!result.buffer) {
    throw new AppError(
      502,
      `${PROVIDER_LABELS[choice.provider]} did not return a ${NAMES[kind]} file for "${choice.model}". Try again, or pick a model that can create files in Settings > Models.`,
      { code: 'NATIVE_FILE_MISSING' },
    );
  }
  return result;
};
