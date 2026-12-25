import { useSyncExternalStore } from "react";

/**
 * Light or dark: what the reader's system says, until they choose here. It is a taste of the reader, kept in this
 * browser for every map. The page carries it as a class on <html>, set by the script in index.html before the first
 * paint, and styles.css does the rest. The list of maps (`worker/root.js`) reads the same key.
 */
export type Theme = "dark" | "light";
export type Taste = Theme | "system";

/** The same in index.html and in worker/root.js */
const KEY = "ontology-theme";
const BROWSER = { dark: "#1c1d23", light: "#f1f2f4" } as const;

const onServer = typeof window === "undefined";
const system = onServer ? null : window.matchMedia("(prefers-color-scheme: light)");

const load = (): Taste => {
  if (onServer) return "system";
  try {
    const kept = window.localStorage.getItem(KEY);
    return kept === "light" || kept === "dark" ? kept : "system";
  } catch {
    return "system";
  }
};

let taste = load();
const themeNow = (): Theme => (taste === "system" ? (system?.matches ? "light" : "dark") : taste);
const listeners = new Set<() => void>();
/** The numbers behind the variables, read once for each theme */
const numbers = new Map<string, string>();

function show() {
  const now = themeNow();
  const { classList } = document.documentElement;
  classList.toggle("light", now === "light");
  classList.toggle("dark", now === "dark");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BROWSER[now]);
  numbers.clear();
  for (const changed of listeners) changed();
}

if (!onServer) {
  system?.addEventListener("change", () => taste === "system" && show());
  // Chosen in another tab
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    taste = load();
    show();
  });
}

const listen = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

export function chooseTheme(next: Taste) {
  taste = next;
  try {
    if (next === "system") window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, next);
  } catch {
    // Private windows may refuse. It holds until the page closes.
  }
  show();
}

export const useTheme = (): Theme => useSyncExternalStore(listen, themeNow, () => "dark");
export const useTaste = (): Taste => useSyncExternalStore(listen, () => taste, () => "system");

const read = (name: string): string => {
  const known = numbers.get(name);
  if (known !== undefined) return known;
  const value = onServer ? "" : getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  numbers.set(name, value);
  return value;
};

/** A colour as a number, for what cannot read a variable: a canvas, or an address. Draw again when `useTheme` changes. */
export const paint = (color: string): string => {
  const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1];
  return name ? read(name) || "#888888" : color;
};
/** The text and what is lit on a canvas */
export const inkAt = (alpha: number) => `rgb(${read("--ink")} / ${alpha.toFixed(3)})`;
/** The page behind a canvas */
export const groundAt = (alpha: number) => `rgb(${read("--ground")} / ${alpha.toFixed(3)})`;
