import { useEffect, useRef } from "react";

/**
 * Registers global keyboard shortcuts. `bindings` maps a combo such as
 * "mod+k" or "mod+shift+o" (mod = Cmd on macOS, Ctrl elsewhere) to a handler.
 */
export function useHotkeys(bindings) {
  const ref = useRef(bindings);
  // Keep the latest handlers without re-subscribing the listener on every render.
  useEffect(() => {
    ref.current = bindings;
  });

  useEffect(() => {
    const onKeyDown = (event) => {
      const parts = [];
      if (event.metaKey || event.ctrlKey) parts.push("mod");
      if (event.shiftKey) parts.push("shift");
      if (event.altKey) parts.push("alt");
      parts.push(event.key.toLowerCase());
      const handler = ref.current[parts.join("+")];
      if (handler) {
        event.preventDefault();
        handler(event);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
