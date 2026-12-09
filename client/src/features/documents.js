import api from "../utils/axios";

/** `{ enabled, limits: { maxMb, maxPages, maxDocuments }, documents }` for one conversation. */
export const listDocuments = async (conversationId) =>
  (await api.get("/agent/documents", { params: { conversationId } })).data;

/**
 * Uploads a PDF for indexing. Parsing and embedding happen on the server, so
 * this can take a while for long documents; `onProgress` reports the upload
 * itself (0..1), after which the request stays open until indexing finishes.
 */
export const uploadDocument = async (conversationId, file, { onProgress } = {}) => {
  const form = new FormData();
  form.append("conversationId", conversationId);
  form.append("file", file);
  const { data } = await api.post("/agent/documents", form, {
    timeout: 5 * 60 * 1000,
    onUploadProgress: (event) => event.total && onProgress?.(event.loaded / event.total),
  });
  return data.document;
};

export const deleteDocument = async (id) => (await api.delete(`/agent/documents/${id}`)).data;
