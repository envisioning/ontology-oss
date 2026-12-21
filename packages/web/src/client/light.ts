import { type FocusEvent, type MouseEvent, useSyncExternalStore } from "react";

/** What the pointer is on in the sidebar, for the canvas to light up. */
export interface Light {
  ids: readonly string[];
  layerId?: string;
  shelf?: string;
}

const OFF: Light = { ids: [] };
let current = OFF;
let currentKey = "";
const listeners = new Set<() => void>();

// Kept outside React state so a hover re-renders the open view, not the whole app.
function setLight(key: string) {
  if (key === currentKey) return;
  currentKey = key;
  current = key ? (JSON.parse(key) as Light) : OFF;
  for (const l of listeners) l();
}

export function useLight(): Light {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => OFF,
  );
}

/** Spread on a sidebar element to say what it stands for on the canvas. */
export const lights = (light: Light) => ({ "data-light": JSON.stringify(light) });

const read = (e: MouseEvent | FocusEvent) =>
  setLight((e.target as Element).closest<HTMLElement>("[data-light]")?.dataset.light ?? "");
const clear = () => setLight("");

/** Spread once on the container that holds the `lights()` elements. */
export const lightHandlers = {
  onMouseOver: read,
  onFocus: read,
  onMouseLeave: clear,
  onBlur: clear,
  // A click often swaps the list under the cursor, which fires no mouse event.
  onClickCapture: clear,
};
