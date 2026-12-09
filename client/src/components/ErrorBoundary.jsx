import { Component } from "react";

/** Last line of defence: a render error shows a recovery screen instead of a blank page. */
class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Unhandled UI error:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="flex h-dvh flex-col items-center justify-center gap-4 bg-[#0d0f14] px-6 text-center text-slate-200">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="max-w-md text-sm text-slate-400">The app hit an unexpected error. Your conversations are safe; reloading usually fixes it.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="cursor-pointer rounded-xl bg-linear-to-br from-indigo-500 to-violet-700 px-5 py-2.5 text-sm font-medium text-white hover:opacity-90"
        >
          Reload
        </button>
      </div>
    );
  }
}

export default ErrorBoundary;
