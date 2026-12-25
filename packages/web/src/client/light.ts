import { type FocusEvent, type MouseEvent, useSyncExternalStore } from "react";

/** What the pointer is on in the sidebar, for the canvas to light up. */
export interface Light {
  ids: readonly string[];
  layerId?: string;
  shelf?: string;
  /** The welcome: a change outside that reaches these items one after the other. Its short name. */
  from?: string;
  /** Everything else steps back, as with a period of time */
  alone?: boolean;
  /** The welcome: the first of these layers that has sublayers stands open */
  open?: readonly string[];
}

const OFF: Light = { ids: [] };
let current = OFF;
let currentKey = "";
/** What stays lit when the pointer is on nothing, such as the step of the welcome tour */
let heldKey = "";
const listeners = new Set<() => void>();

// Kept outside React state so a hover re-renders the open view, not the whole app.
function setLight(next: string) {
  const key = next || heldKey;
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

/** Keeps a light on while nothing else is pointed at. `null` lets it go. */
export function holdLight(light: Light | null) {
  heldKey = light && (light.ids.length > 0 || light.open || light.from || light.alone || light.layerId) ? JSON.stringify(light) : "";
  setLight("");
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
