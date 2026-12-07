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
    <div className="h-screen flex bg-[#0d0f14] text-white overflow-hidden">
      {user && <Sidebar />}
      {user && <Chat />}
      {user && <Artifact />}
      {!user && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-85 bg-[#13151c] border border-white/8 rounded-2xl p-7 flex flex-col gap-5">
            <div className="flex flex-col gap-1 text-center">
              <img
                src="/Logo.png"
                alt="Omnexa AI Logo"
                className="h-12 mx-auto"
              />
              <img
                src="/Name.png"
                alt="Omnexa AI Logo"
                className="h-12 mx-auto"
              />
              <p className="text-[13px] text-slate-100">
                Sign in to get started
              </p>
            </div>
            <button
              onClick={handleGoogleSignIn}
              disabled={isSigningIn}
              className="w-full flex items-center justify-center gap-3 py-2.75 rounded-xl text-sm font-medium text-white bg-white/10 hover:bg-white/20 transition-all duration-150 cursor-pointer disabled:cursor-wait disabled:opacity-60"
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
