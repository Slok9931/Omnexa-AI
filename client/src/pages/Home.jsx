import { useRef, useState } from "react";
import { signInWithPopup } from "firebase/auth";
import { FcGoogle } from "react-icons/fc";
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
    return <div role="status" aria-label="Loading" className="flex h-dvh items-center justify-center bg-[#0d0f14]"><img src="/Logo.png" alt="" className="h-12 animate-pulse motion-reduce:animate-none" /></div>;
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
      {!user && (
        <div role="dialog" aria-modal="true" aria-label="Sign in" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="flex w-85 max-w-[calc(100vw-2rem)] flex-col gap-5 rounded-2xl border border-white/8 bg-[#13151c] p-7">
            <div className="flex flex-col gap-1 text-center">
              <img src="/Logo.png" alt="" className="mx-auto h-12" />
              <img src="/Name.png" alt="Omnexa AI" className="mx-auto h-12" />
              <p className="text-[13px] text-slate-100">Sign in to get started</p>
            </div>
            <button
              onClick={handleGoogleSignIn}
              disabled={isSigningIn}
              className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-white/10 py-2.75 text-sm font-medium text-white transition-all duration-150 hover:bg-white/20 disabled:cursor-wait disabled:opacity-60"
            >
              <FcGoogle size={15} />
              {isSigningIn ? "Signing in..." : "Sign in with Google"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default Home;
