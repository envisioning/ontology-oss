import { useSyncExternalStore } from "react";

/**
 * How the reader divides the screen: the cards on the left, the map, and the local review on the right.
 * It is a taste of the reader and not a place on the map, so it is kept in this browser for every map and
 * stays out of `nav` and the URL. The page itself carries it (`data-panels`, `--side-want`, `--review-want`
 * on <html>), so the script in index.html can set it before the first paint. A phone ignores all of it.
 */
export type Panels = "both" | "map" | "cards";

export interface Division {
  show: Panels;
  /** Width in pixels as the reader left it. Null follows the window. */
  side: number | null;
  review: number | null;
  /** The strip of time under the map */
  time: boolean;
}

/** The same in index.html and in styles.css */
const KEY = "ontology-panels";
export const MIN_SIDE = 260;
export const MIN_MAP = 320;
export const MIN_REVIEW = 240;
/** One press of an arrow key */
export const STEP = 32;

const REST: Division = { show: "both", side: null, review: null, time: true };

const width = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

const load = (): Division => {
  if (typeof window === "undefined") return REST;
  try {
    const kept = (JSON.parse(window.localStorage.getItem(KEY) ?? "{}") ?? {}) as Partial<Record<keyof Division, unknown>>;
    return {
      show: kept.show === "map" || kept.show === "cards" ? kept.show : "both",
      side: width(kept.side),
      review: width(kept.review),
      time: kept.time !== false,
    };
  } catch {
    return REST;
  }
};

let now = load();
const listeners = new Set<() => void>();

const listen = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

/** Sets the widths on the page at once, without a pass through the app, so a drag stays under the finger. */
export function divide(change: Partial<Division>) {
  const next = { ...now, ...change };
  if (next.show === now.show && next.side === now.side && next.review === now.review && next.time === now.time) return;
  now = next;
  const { style } = document.documentElement;
  for (const [name, px] of [["--side-want", now.side], ["--review-want", now.review]] as const) {
    if (px === null) style.removeProperty(name);
    else style.setProperty(name, `${px}px`);
  }
  for (const changed of listeners) changed();
}

/** Remembers the division for the next visit. */
export function keepDivision() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(now));
  } catch {
    // Private windows may refuse. It holds until the page closes.
  }
}

export const usePanels = (): Panels => useSyncExternalStore(listen, () => now.show, () => REST.show);
export const useDivision = (): Division => useSyncExternalStore(listen, () => now, () => REST);

export function showPanels(show: Panels) {
  divide({ show });
  keepDivision();
}

export function showTime(time: boolean) {
  divide({ time });
  keepDivision();
}

/** Hides or shows one side. The last one never goes: hiding it brings the other one back. */
export const togglePanel = (show: Panels, side: "cards" | "map"): Panels => {
  const other = side === "cards" ? "map" : "cards";
  return show === "both" || show === side ? other : "both";
};

/** The division when its edge is at `x` of `total`. Pushed well past the smallest width, a side goes away. */
export function divisionAt(x: number, total: number): Partial<Division> {
  if (x < MIN_SIDE / 2) return { show: "map" };
  if (total - x < MIN_MAP / 2) return { show: "cards" };
  return { show: "both", side: Math.round(Math.max(MIN_SIDE, Math.min(x, total - MIN_MAP))) };
}

/** One press of an arrow key: past the smallest width a side goes away, and the way back brings it again. */
export function divisionBeside(show: Panels, side: number, total: number, way: -1 | 1): Partial<Division> {
  if (show !== "both") return (show === "map") === (way === 1) ? { show: "both" } : {};
  const next = side + way * STEP;
  if (way === -1 && side <= MIN_SIDE) return { show: "map" };
  if (way === 1 && side >= total - MIN_MAP) return { show: "cards" };
  return { side: Math.round(Math.max(MIN_SIDE, Math.min(next, total - MIN_MAP))) };
}
