import { auth, googleProvider } from './utils/firebase';
import { signInWithPopup } from 'firebase/auth';
import api from './utils/axios';

function App() {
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
    <div>
      <button className="bg-blue-500 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded" onClick={handleGoogleSignIn}>
        Continue with Google
      </button>
    </div>
  )
}

export default App
