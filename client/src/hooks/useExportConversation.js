import { useCallback } from "react";
import { useDispatch } from "react-redux";
import { exportConversation } from "../features/conversations";
import { pushToast } from "../redux/uiSlice";
import { toApiError } from "../utils/apiError";

/** Returns a function that downloads a conversation as a Markdown file. */
export function useExportConversation() {
  const dispatch = useDispatch();
  return useCallback(
    async (conversationId) => {
      try {
        const { blob, fileName } = await exportConversation(conversationId);
        const url = URL.createObjectURL(blob);
        const link = Object.assign(document.createElement("a"), { href: url, download: fileName });
        document.body.append(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } catch (error) {
        dispatch(pushToast({ type: "error", message: toApiError(error).message }));
      }
    },
    [dispatch],
  );
}
