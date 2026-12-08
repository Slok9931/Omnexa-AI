import { auth, googleProvider } from "../utils/firebase";
import { signInWithPopup } from "firebase/auth";
import api from "../utils/axios";
import { FcGoogle } from "react-icons/fc";
import { useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { setUser } from "../redux/userSlice";
import Sidebar from "../components/Sidebar";
import Chat from "../components/Chat";
import Artifact from "../components/Artifact";

function Home() {
  const { user } = useSelector((state) => state.user);
  const dispatch = useDispatch();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const signInInProgress = useRef(false);

  const googleLogin = async (token) => {
    const { data } = await api.post("/auth/login", { token });
    dispatch(setUser(data.user));
  };

  const handleGoogleSignIn = async () => {
    if (signInInProgress.current) return;

    signInInProgress.current = true;
    setIsSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await googleLogin(await result.user.getIdToken());
    } catch (error) {
      console.error("Error signing in with Google:", error);
    } finally {
      signInInProgress.current = false;
      setIsSigningIn(false);
    }
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-[#0d0f14] text-white">
      {user && (
        <>
          <Sidebar />
          <div className="flex min-w-0 flex-1 *:min-w-0 *:flex-1">
            <Chat />
          </div>
          <Artifact />
        </>
      )}
      {!user && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sign in"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
        >
          <div className="flex w-85 flex-col gap-5 rounded-2xl border border-white/8 bg-[#13151c] p-7">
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