import { useRef, useState } from "react";
import { signInWithPopup } from "firebase/auth";
import { useDispatch, useSelector, useStore } from "react-redux";
import { auth, googleProvider } from "../utils/firebase";
import { loginWithToken } from "../features/session";
import { setUser } from "../redux/userSlice";
import { setSelectedConversation } from "../redux/conversationSlice";
import { pushToast, setPaletteOpen, setSidebarOpen } from "../redux/uiSlice";
import { stopStreaming } from "../hooks/useChatStream";
import { useHotkeys } from "../hooks/useHotkeys";
import { toApiError } from "../utils/apiError";
import Sidebar from "../components/Sidebar";
import Chat from "../components/Chat";
import Artifact from "../components/Artifact";
import CommandPalette from "../components/CommandPalette";
import SettingsModal from "../components/SettingsModal";
import LoginPage from "./LoginPage";
import InfinityLoader from "../components/InfinityLoader";

const IGNORED_SIGN_IN_ERRORS = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request"]);

function Home() {
  const dispatch = useDispatch();
  const store = useStore();
  const { user, checked } = useSelector((state) => state.user);
  const { paletteOpen, settingsOpen } = useSelector((state) => state.ui);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const signInInProgress = useRef(false);

  useHotkeys({
    "mod+k": () => user && dispatch(setPaletteOpen(!store.getState().ui.paletteOpen)),
    "mod+shift+o": () => {
      if (!user) return;
      dispatch(setSelectedConversation(null));
      dispatch(setSidebarOpen(false));
    },
    escape: () => store.getState().message.stream.active && stopStreaming(),
  });

  const handleGoogleSignIn = async () => {
    if (signInInProgress.current) return;
    signInInProgress.current = true;
    setIsSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      dispatch(setUser(await loginWithToken(await result.user.getIdToken())));
    } catch (error) {
      // Closing the popup is a choice, not a failure.
      if (!IGNORED_SIGN_IN_ERRORS.has(error.code)) {
        const message = error.code?.startsWith("auth/") ? "Google sign-in failed. Please try again." : toApiError(error).message;
        dispatch(pushToast({ type: "error", message }));
      }
    } finally {
      signInInProgress.current = false;
      setIsSigningIn(false);
    }
  };

  if (!checked) {
    return <div className="flex h-dvh items-center justify-center bg-[#0d0f14]"><InfinityLoader label="Preparing your workspace…" centered size="lg" /></div>;
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-[#0d0f14] text-white">
      {user && (
        <>
          <Sidebar />
          <main className="flex min-w-0 flex-1 *:min-w-0 *:flex-1">
            <Chat />
          </main>
          <Artifact />
          {paletteOpen && <CommandPalette />}
          {settingsOpen && <SettingsModal />}
        </>
      )}
      {!user && <LoginPage onSignIn={handleGoogleSignIn} isSigningIn={isSigningIn} />}
    </div>
  );
}

export default Home;
