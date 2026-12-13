import { Router } from 'express';
import { validate } from '../../../shared/http/validate.js';
import { chatBodySchema } from '../controllers/agent.controller.js';
import { createAudioUpload } from '../controllers/transcribe.controller.js';

export const createAgentRouter = (controller) =>
  Router()
    .post('/chat', validate({ body: chatBodySchema }), controller.chat)
    .post('/chat/stream', validate({ body: chatBodySchema }), controller.stream);

/** Dictation: the composer posts a recorded clip and gets the words back. */
export const createTranscribeRouter = (controller) =>
  Router().post('/transcribe', createAudioUpload(), controller.transcribe);
