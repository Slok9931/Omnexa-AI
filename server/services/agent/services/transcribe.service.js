import { badGateway, badRequest } from '../../../shared/errors.js';

/**
 * Dictation: the browser records a short clip and posts it here, and Gemini
 * turns it into text. Nothing is stored; the audio is transcribed and dropped.
 */
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-4-hydrogen';
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * A recorder's own MIME type can carry a codec (`audio/webm;codecs=opus`).
 * Gemini only cares about the container, so the codec is dropped first.
 */
const AUDIO_TYPES = new Map([
  ['audio/webm', 'audio/webm'],
  ['audio/ogg', 'audio/ogg'],
  ['audio/opus', 'audio/opus'],
  ['audio/mp4', 'audio/mp4'],
  ['audio/m4a', 'audio/m4a'],
  ['audio/mpeg', 'audio/mpeg'],
  ['audio/mp3', 'audio/mp3'],
  ['audio/wav', 'audio/wav'],
  ['audio/x-wav', 'audio/wav'],
  ['audio/aac', 'audio/aac'],
  ['audio/flac', 'audio/flac'],
]);

/** The container Gemini is told about, or null when the browser sent something else. */
export const audioMimeType = (value) => {
  const base = String(value || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return AUDIO_TYPES.get(base) ?? null;
};

const PROMPT = [
  'Transcribe the speech in this audio exactly as spoken.',
  'Reply with the transcript only: no preamble, labels, quotation marks or commentary.',
  "Keep the speaker's own wording, spelling of names and punctuation.",
  'If the audio holds no speech at all, reply with an empty string.',
].join(' ');

const readTranscript = (body) => {
  const parts = body?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
    .trim();
};

export const createTranscribeService = ({
  apiKey,
  logger,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  model = process.env.TRANSCRIBE_MODEL || DEFAULT_MODEL,
}) => ({
  enabled: Boolean(apiKey),
  model,

  transcribe: async ({ audio, mimeType }) => {
    if (!apiKey) {
      throw badRequest('Voice input is not configured on this server.', {
        code: 'TRANSCRIBE_DISABLED',
      });
    }
    const type = audioMimeType(mimeType);
    if (!type) {
      throw badRequest(`Unsupported audio format: ${mimeType || 'unknown'}.`, {
        code: 'AUDIO_TYPE_UNSUPPORTED',
      });
    }
    if (!audio?.length) {
      throw badRequest('The recording was empty.', { code: 'AUDIO_EMPTY' });
    }

    let response;
    try {
      response = await fetchImpl(`${ENDPOINT}/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: PROMPT },
                { inline_data: { mime_type: type, data: audio.toString('base64') } },
              ],
            },
          ],
          generationConfig: { temperature: 0, maxOutputTokens: 1024 },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      logger?.error({ err: error, model }, 'transcription request failed');
      throw badGateway('The transcription service could not be reached. Try again.', {
        code: 'TRANSCRIBE_UNREACHABLE',
      });
    }

    const body = await response.json().catch(() => null);
    if (!response.ok) {
      // The provider's own sentence belongs in the logs, not in the composer.
      logger?.error(
        { status: response.status, body, model },
        'transcription rejected by the provider',
      );
      throw badGateway('The transcription service refused that recording. Try again.', {
        code: 'TRANSCRIBE_UPSTREAM',
      });
    }
    if (body?.promptFeedback?.blockReason) {
      logger?.warn({ blockReason: body.promptFeedback.blockReason }, 'transcription blocked');
      throw badGateway('That recording could not be transcribed.', { code: 'TRANSCRIBE_BLOCKED' });
    }
    return readTranscript(body);
  },
});
