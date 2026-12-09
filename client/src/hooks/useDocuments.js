import { useCallback } from "react";
import { useDispatch, useStore } from "react-redux";
import { deleteDocument, uploadDocument } from "../features/documents";
import { addDocument, removeDocument, setUploading } from "../redux/documentSlice";
import { pushToast } from "../redux/uiSlice";
import { toApiError } from "../utils/apiError";
import { pdfProblem } from "../utils/attachments";
import { useChatStream } from "./useChatStream";

/** Uploading and removing the PDFs attached to the open conversation. */
export function useDocuments() {
  const dispatch = useDispatch();
  const store = useStore();
  const { ensureConversation } = useChatStream();

  const fail = useCallback(
    (message) => dispatch(pushToast({ type: "error", message })),
    [dispatch],
  );

  /** Resolves to the stored document, or null if it was rejected or failed (a toast explains why). */
  const upload = useCallback(
    async (file) => {
      const { items, limits, uploading } = store.getState().document;
      if (uploading) {
        fail("Wait for the current PDF to finish processing.");
        return null;
      }
      const problem = pdfProblem(file, {
        maxMb: limits?.maxMb,
        maxDocuments: limits?.maxDocuments,
        current: items.length,
      });
      if (problem) {
        fail(problem);
        return null;
      }

      const conversation = await ensureConversation();
      if (!conversation) return null;

      dispatch(setUploading({ name: file.name }));
      try {
        const document = await uploadDocument(conversation._id, file);
        dispatch(addDocument(document));
        dispatch(
          pushToast({
            type: "success",
            message: `${document.filename} is ready (${document.pages} ${document.pages === 1 ? "page" : "pages"}). Ask me anything about it.`,
          }),
        );
        return document;
      } catch (error) {
        fail(toApiError(error).message);
        return null;
      } finally {
        dispatch(setUploading(null));
      }
    },
    [dispatch, ensureConversation, fail, store],
  );

  const remove = useCallback(
    async (document) => {
      try {
        await deleteDocument(document.id);
        dispatch(removeDocument(document.id));
      } catch (error) {
        fail(toApiError(error).message);
      }
    },
    [dispatch, fail],
  );

  return { upload, remove };
}
