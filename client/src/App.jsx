import { useEffect } from "react"
import Home from "./pages/Home"
import getCurrentUser from "./features/getCurrentUser"

function App() {
  useEffect(() => {
    getCurrentUser()
  }, [])
  return (
    <>
      <Home />
    </>
  )
}

export default App
