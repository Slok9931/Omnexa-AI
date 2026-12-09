import { Router } from 'express';
import { validate } from '../../../shared/http/validate.js';
import { createUpload, schemas } from '../controllers/documents.controller.js';

export const createDocumentsRouter = (controller, { maxMb }) =>
  Router()
    .get('/documents', validate({ query: schemas.conversation }), controller.list)
    .post(
      '/documents',
      createUpload({ maxMb }),
      validate({ body: schemas.conversation }),
      controller.upload,
    )
    .delete('/documents/:id', validate({ params: schemas.documentParams }), controller.remove)
    .delete('/documents', validate({ query: schemas.conversation }), controller.removeConversation);
