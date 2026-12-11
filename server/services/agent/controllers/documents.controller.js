import multer from 'multer';
import { z } from 'zod';
import { badRequest } from '../../../shared/errors.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'must be a valid id');

export const schemas = {
  conversation: z.object({ conversationId: objectId }),
  documentParams: z.object({ id: z.string().uuid('must be a valid document id') }),
};

/** Memory storage: the PDF is parsed straight from the buffer, no temp file to clean up. */
export const createUpload = ({ maxMb }) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1 },
  }).single('file');

export const createDocumentsController = ({ documents }) => ({
  list: async (req, res) => {
    const { conversationId } = req.valid.query;
    res.json({
      enabled: documents.enabled,
      limits: documents.limits,
      documents: await documents.list({ userId: req.userId, conversationId }),
    });
  },

  upload: async (req, res) => {
    if (!req.file) throw badRequest('Attach a PDF in the "file" field.', { code: 'FILE_REQUIRED' });
    const { conversationId } = req.valid.body;
    const document = await documents.upload({ userId: req.userId, conversationId, file: req.file });
    res.status(201).json({ document });
  },

  pdf: async (req, res) => {
    const file = await documents.getPdf({ userId: req.userId, documentId: req.valid.params.id });
    if (!file) return res.status(404).json({ message: 'PDF not found', code: 'PDF_NOT_FOUND' });
    const filename = String(file.filename || 'document.pdf').replace(/[\r\n"\\]/g, '_');
    const binaryData = file.data?.value?.(true);
    const data = Buffer.isBuffer(file.data)
      ? file.data
      : Buffer.isBuffer(binaryData)
        ? binaryData
        : Buffer.from(file.data?.buffer ?? file.data);
    res.set({
      'Content-Type': file.contentType || 'application/pdf',
      'Content-Length': String(data.length),
      'Content-Disposition': `inline; filename="${filename}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return res.send(data);
  },

  remove: async (req, res) => {
    await documents.remove({ userId: req.userId, documentId: req.valid.params.id });
    res.json({ deleted: true, id: req.valid.params.id });
  },

  /** Used by the chat service when a conversation is deleted. */
  removeConversation: async (req, res) => {
    const { conversationId } = req.valid.query;
    await documents.removeConversation({ userId: req.userId, conversationId });
    res.json({ deleted: true });
  },
});
