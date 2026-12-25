import { type RefObject, useCallback, useEffect, useState } from "react";

/** One element over the whole screen. The browser ends it with Escape. */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const read = () => setIsFull(document.fullscreenElement !== null && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", read);
    return () => document.removeEventListener("fullscreenchange", read);
  }, [ref]);
  const toggleFull = useCallback(() => {
    // A browser may refuse. Then the map stays as it is.
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void ref.current?.requestFullscreen?.().catch(() => {});
  }, [ref]);
  return { isFull, toggleFull };
}
