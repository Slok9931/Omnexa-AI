import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import Home from "./pages/Home";
import getCurrentUser from "./features/getCurrentUser";
import { getPreferences } from "./features/preferences";
import { setUnauthorizedHandler } from "./utils/axios";
import { clearUser, setPreferences, setUser } from "./redux/userSlice";
import { pushToast } from "./redux/uiSlice";
import { getLlmSettings } from "./features/llmSettings";
import { setLlmSettings } from "./redux/llmSlice";

const DEFAULT_PAGE_TITLE = "Omnexa AI: one chat box, every specialist agent";

function App() {
  const dispatch = useDispatch();
  const userId = useSelector((state) => state.user.user?._id);
  const selectedConversationTitle = useSelector((state) => state.conversation.selectedConversation?.title);

  useEffect(() => {
    const title = selectedConversationTitle?.trim();
    document.title = title ? `${title} | Omnexa AI` : DEFAULT_PAGE_TITLE;
  }, [selectedConversationTitle]);

  // Any API call that answers 401 means the session is gone: return to sign-in.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      dispatch(clearUser());
      dispatch(pushToast({ type: "info", message: "Your session has expired. Please sign in again." }));
    });
  }, [dispatch]);

  useEffect(() => {
    getCurrentUser()
      .then((user) => dispatch(user ? setUser(user) : clearUser()))
      .catch(() => dispatch(clearUser()));
  }, [dispatch]);

  useEffect(() => {
    if (!userId) return;
    getPreferences()
      .then((preferences) => dispatch(setPreferences(preferences)))
      .catch(() => {
        /* defaults are fine; preferences are optional */
      });
    getLlmSettings()
      .then((settings) => dispatch(setLlmSettings(settings)))
      .catch(() => {
        /* without them the free models simply stay in use */
      });
  }, [userId, dispatch]);

  return <Home />;
}

export default App;
