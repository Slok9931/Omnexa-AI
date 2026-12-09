import api from "../utils/axios";

export const createConversation = async () => (await api.get("/chat/create-conversation")).data;

export const getConversations = async (query) =>
  (await api.get("/chat/get-conversations", { params: query ? { q: query } : undefined })).data;

/** `changes` may contain `title` and/or `pinned`. */
export const updateConversation = async (id, changes) =>
  (await api.post("/chat/update-conversation", { id, ...changes })).data;

export const deleteConversation = async (id) => (await api.post("/chat/delete-conversation", { id })).data;

export const exportConversation = async (id) => {
  const response = await api.get("/chat/export-conversation", { params: { id }, responseType: "blob" });
  const fileName = /filename="([^"]+)"/.exec(response.headers["content-disposition"] ?? "")?.[1] ?? "conversation.md";
  return { blob: response.data, fileName };
};
