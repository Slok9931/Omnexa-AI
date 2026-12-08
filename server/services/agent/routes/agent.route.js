import { Router } from 'express';
import { validate } from '../../../shared/http/validate.js';
import { chatBodySchema } from '../controllers/agent.controller.js';

export const createAgentRouter = (controller) =>
  Router()
    .post('/chat', validate({ body: chatBodySchema }), controller.chat)
    .post('/chat/stream', validate({ body: chatBodySchema }), controller.stream);
