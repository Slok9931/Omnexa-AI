import { auth, googleProvider } from '../utils/firebase';
import { signInWithPopup } from 'firebase/auth';
import api from '../utils/axios';
import { FcGoogle } from 'react-icons/fc';
import { useSelector } from 'react-redux';

function Home() {
  const {user} = useSelector((state) => state.user);
  const googleLogin = async (token) => {
    try {
      const {data} = await api.post('/auth/login', { token });
      console.log(data)
    } catch (error) {
      console.log(`Error logging in with Google: ${error.message}`);
    }
  }
  const handleGoogleSignIn = async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await googleLogin(await result.user.getIdToken());
    } catch (error) {
      console.error('Error signing in with Google:', error);
    }
  }
  return (
    <div className="h-screen flex bg-[#0d0f14] text-white overflow-hidden">
        {!user && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="w-85 bg-[#13151c] border border-white/8 rounded-2xl p-7 flex flex-col gap-5">
                <div className="flex flex-col gap-1 text-center">
                    <h2 className="text-[17px] font-semibold text-slate-100 tracking-tight">Welcome to Omnexa AI</h2>
                    <p className="text-[13px] text-slate-500">Sign in to get started</p>
                </div>
                <button onClick={handleGoogleSignIn} className="w-full flex items-center justify-center gap-3 py-2.75 rounded-xl text-sm font-medium text-white bg-white/10 hover:bg-white/20 transition-all duration-150 cursor-pointer">
                    <FcGoogle size={15} />
                    Sign in with Google
                </button>
            </div>
        </div>}
    </div>
  )
}

export default Home
