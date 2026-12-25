import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { buzz } from "./haptics";

/**
 * Items bookmarked by a signed-in reader on a gated map (`/<slug>/saved`, per email),
 * or in localStorage when running the local dev dashboard (`base === null`).
 * Disabled on public / signed-out maps (`canSave === false`).
 */
export interface Saved {
  /** Saved item IDs, ordered most-recently-saved first */
  items: readonly string[];
  /** Fast membership lookup */
  ids: ReadonlySet<string>;
  /** True when saving is available for this reader */
  canSave: boolean;
  /** Optimistically toggle saved state for an item */
  toggle: (itemId: string) => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set();
const NONE: Saved = { items: [], ids: EMPTY_SET, canSave: false, toggle: () => {} };
const SavedContext = createContext<Saved>(NONE);
export const useSaved = () => useContext(SavedContext);
export const SavedProvider = ({ value, children }: { value: Saved; children: ReactNode }) => (
  <SavedContext.Provider value={value}>{children}</SavedContext.Provider>
);

const keyOf = (slug: string) => `ontology:saved:${slug}`;

const readLocal = (slug: string): string[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(keyOf(slug));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

const writeLocal = (slug: string, items: readonly string[]) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(keyOf(slug), JSON.stringify(items));
  } catch {}
};

/** `base` is where the Worker answers (`/<slug>/`); null in the local dashboard. */
export function useSavedItems(slug: string | null, email: string | null, base: string | null): Saved {
  const canSave = Boolean(slug && (email || !base));
  const [items, setItems] = useState<string[]>([]);
  const itemsRef = useRef<string[]>(items);
  itemsRef.current = items;

  useEffect(() => {
    if (!slug || !canSave) {
      setItems([]);
      return;
    }
    if (!base) {
      setItems(readLocal(slug));
      return;
    }
    let cancelled = false;
    fetch(`${base}saved`, { headers: { accept: "application/json" } })
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: unknown }>) : null))
      .then((body) => {
        if (cancelled || !body || !Array.isArray(body.items)) return;
        setItems(body.items.filter((x): x is string => typeof x === "string"));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [slug, canSave, base]);

  const toggle = useCallback(
    (itemId: string) => {
      if (!slug || !canSave || !itemId) return;
      const prev = itemsRef.current;
      const wasSaved = prev.includes(itemId);
      const next = wasSaved ? prev.filter((id) => id !== itemId) : [itemId, ...prev];
      setItems(next);
      buzz(wasSaved ? "select" : "done");

      if (!base) {
        writeLocal(slug, next);
        return;
      }

      fetch(`${base}saved`, {
        method: wasSaved ? "DELETE" : "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ item_id: itemId }),
      })
        .then((res) => {
          if (!res.ok) throw new Error(`saved ${res.status}`);
        })
        .catch(() => {
          setItems(prev);
          buzz("failed");
        });
    },
    [slug, canSave, base],
  );

  const ids = useMemo(() => new Set(items), [items]);
  return useMemo(() => ({ items, ids, canSave, toggle }), [items, ids, canSave, toggle]);
}
