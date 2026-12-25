import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { type Nav, placeKey } from "./nav";

/**
 * What the hand feels on a phone. Two ways, as the systems differ:
 * - Android: `navigator.vibrate`, from any code that runs after a touch.
 * - iPhone: Safari has no such call. It ticks only when a finger lands on a real switch control, so
 *   `Tick` lays one, unseen, over a button. A switch also takes the drags that start on it: use it only
 *   on controls that do not scroll, never on a row of a list.
 * A tick confirms something the reader did, at the moment it happens. Nothing ticks by itself.
 */
const PATTERNS = {
  /** Something opened, closed or was chosen */
  select: 10,
  /** The end of a range, such as the zoom */
  edge: 14,
  done: [10, 70, 18],
  failed: [24, 60, 24],
} as const;

/** One press can move more than one thing. It is felt once. */
const APART_MS = 120;
let last = 0;

const byTouch = () => window.matchMedia("(pointer: coarse)").matches;

export function buzz(kind: keyof typeof PATTERNS) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function" || !byTouch()) return;
  // Before the first touch the browser refuses and logs a warning.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const now = performance.now();
  if (now - last < APART_MS) return;
  last = now;
  const pattern = PATTERNS[kind];
  navigator.vibrate(typeof pattern === "number" ? pattern : [...pattern]);
}

/** A tick when the reader moves: a card, a layer, a screen or a view. Not for Back, which has its own gesture. */
export function useNavHaptics(nav: Nav, popped: { readonly current: boolean }) {
  const place = `${placeKey(nav)}|${nav.view}|${nav.onMap}`;
  const before = useRef({ place, org: nav.org });
  // Layout effect: `popped` is reset in the effects after it.
  useLayoutEffect(() => {
    const from = before.current;
    before.current = { place, org: nav.org };
    if (from.place !== place && from.org === nav.org && !popped.current) buzz("select");
  }, [nav.org, place, popped]);
}

const never = () => () => {};
const hasSwitch = () => "switch" in HTMLInputElement.prototype && byTouch();

/** The tick of a button on an iPhone. The press goes on to the button around it, which needs `relative`. */
export function Tick() {
  const on = useSyncExternalStore(never, hasSwitch, () => false);
  if (!on) return null;
  return (
    <input
      type="checkbox"
      {...{ switch: "" }}
      tabIndex={-1}
      aria-hidden="true"
      className="absolute inset-0 m-0 h-full w-full opacity-0"
    />
  );
}
