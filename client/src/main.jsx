import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import DocsPage from "./pages/DocsPage.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import Toaster from "./components/Toaster.jsx";
import { Provider } from "react-redux";
import { store } from "./redux/store.js";

const isDocsRoute = window.location.pathname.replace(/\/+$/, "") === "/docs";

createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <Provider store={store}>
      {isDocsRoute ? <DocsPage /> : <App />}
      <Toaster />
    </Provider>
  </ErrorBoundary>,
);
