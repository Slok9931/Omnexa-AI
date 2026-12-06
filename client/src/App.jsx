import { useEffect } from "react"
import Home from "./pages/Home"
import getCurrentUser from "./features/getCurrentUser"
import { useDispatch } from "react-redux"
import { setUser } from "./redux/userSlice"

function App() {
  const dispatch = useDispatch();
  useEffect(() => {
    const getUser = async () => {
      const user = await getCurrentUser();
      if (user) {
        dispatch(setUser(user));
      }
    };
    getUser();
  }, [])
  return (
    <>
      <Home />
    </>
  )
}

export default App
