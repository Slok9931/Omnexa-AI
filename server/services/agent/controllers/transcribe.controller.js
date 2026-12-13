import multer from 'multer';
import { badRequest } from '../../../shared/errors.js';

/** A dictation clip is seconds long; this ceiling only stops a runaway upload. */
export const MAX_AUDIO_MB = 12;

/** Memory storage: the clip goes to Gemini straight from the buffer, no temp file. */
export const createAudioUpload = () =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_AUDIO_MB * 1024 * 1024, files: 1 },
  }).single('audio');

export const createTranscribeController = ({ transcribe }) => ({
  transcribe: async (req, res) => {
    if (!req.file) {
      throw badRequest('Attach a recording in the "audio" field.', { code: 'AUDIO_REQUIRED' });
    }
    const text = await transcribe.transcribe({
      audio: req.file.buffer,
      mimeType: req.file.mimetype,
    });
    res.json({ text, model: transcribe.model });
  },
});
