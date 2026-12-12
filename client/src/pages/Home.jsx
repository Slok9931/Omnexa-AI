import { useEffect, useRef, useState } from "react";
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
  const conversationTitle = useSelector((state) => state.conversation.selectedConversation?.title);
  const { paletteOpen, settingsOpen } = useSelector((state) => state.ui);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const signInInProgress = useRef(false);

  useEffect(() => {
    document.title = conversationTitle ? `${conversationTitle} | Omnexa AI` : "Omnexa AI";
  }, [conversationTitle]);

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
    // The first /me round trip decides whether there is a session, so nothing real
    // can render yet. Showing the frame the app settles into keeps a cold start
    // reading as loading rather than as a blank screen.
    return (
      <div className="flex h-dvh overflow-hidden bg-[#0d0f14] text-white">
        <aside aria-hidden="true" className="hidden w-64 shrink-0 border-r border-white/6 p-4 md:block">
          <div className="h-9 w-36 rounded-lg bg-white/5" />
          <div className="mt-5 h-9 w-full rounded-lg bg-white/5" />
          <div className="mt-5 space-y-2">
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="h-8 w-full rounded-lg bg-white/4" />
            ))}
          </div>
        </aside>
        <main className="flex min-w-0 flex-1 items-center justify-center">
          <InfinityLoader label="Preparing your workspace…" centered size="lg" />
        </main>
      </div>
    );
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
