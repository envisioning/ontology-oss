import { type ReactNode, createContext, useContext, useEffect, useState } from "react";

/**
 * When this reader last had the map open. A signed-in reader of a gated map keeps it in the Worker
 * (`/<slug>/seen`, per email); everyone else in this browser (`ontology:seen:<slug>`).
 * The first visit marks nothing. The new time is written after the page has been open a while.
 */
export interface Seen {
  /** ISO time of the last visit, null on the first */
  since: string | null;
  /** The reader's email, when a gated map knows it: then an invitation can be sent */
  email: string | null;
  /** True on a public map: anyone can leave an address for its updates */
  subscribe: boolean;
  /** Who invited this reader, when a colleague did */
  invitedBy: string | null;
  /** Anyone who signs in may open this map: its link is enough, there is nobody to invite */
  anyone: boolean;
  /** False until the last visit is known */
  ready: boolean;
  /** True for one of us: only then there is a list of every map to go back to */
  team: boolean;
  /** True for something dated on or after the last visit, in data built after it */
  isNew: (date?: string | null) => boolean;
}

const NONE: Seen = { since: null, email: null, subscribe: false, invitedBy: null, anyone: false, ready: false, team: false, isNew: () => false };
const SeenContext = createContext<Seen>(NONE);
export const useSeen = () => useContext(SeenContext);
export const SeenProvider = ({ value, children }: { value: Seen; children: ReactNode }) => (
  <SeenContext.Provider value={value}>{children}</SeenContext.Provider>
);

/** How long the page is open before this visit counts as seen */
const WRITE_AFTER_MS = 5000;
const keyOf = (slug: string) => `ontology:seen:${slug}`;

const readLocal = (slug: string): string | null => {
  try {
    return window.localStorage.getItem(keyOf(slug));
  } catch {
    return null;
  }
};
const writeLocal = (slug: string) => {
  try {
    window.localStorage.setItem(keyOf(slug), new Date().toISOString());
  } catch {}
};

/** `base` is where the Worker answers (`/<slug>/`); null in the local dashboard. */
export function useLastSeen(slug: string | null, builtAt: string | undefined, base: string | null): Seen {
  const [state, setState] = useState<{ since: string | null; email: string | null; subscribe: boolean; invitedBy: string | null; anyone: boolean; team: boolean; ready: boolean }>({
    since: null,
    email: null,
    subscribe: false,
    invitedBy: null,
    anyone: false,
    team: false,
    ready: false,
  });

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    let server = false;
    const load = async () => {
      let subscribe = false;
      if (base) {
        try {
          const res = await fetch(`${base}seen`, { headers: { accept: "application/json" } });
          if (res.ok) {
            const body = (await res.json()) as { seen?: string | null; email?: string | null; invited_by?: string | null; anyone?: boolean; team?: boolean; subscribe?: boolean };
            if (body.email) {
              server = true;
              return { since: body.seen ?? null, email: body.email, subscribe: false, invitedBy: body.invited_by ?? null, anyone: body.anyone === true, team: body.team === true };
            }
            subscribe = body.subscribe === true;
          }
        } catch {}
      }
      return { since: readLocal(slug), email: null, subscribe, invitedBy: null, anyone: false, team: false };
    };
    load().then((got) => {
      if (!cancelled) setState({ ...got, ready: true });
    });
    const timer = window.setTimeout(() => {
      if (server && base) {
        fetch(`${base}seen`, { method: "POST" }).catch(() => {});
      } else {
        writeLocal(slug);
      }
    }, WRITE_AFTER_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slug, base]);

  const { since, email, subscribe, invitedBy, anyone, team, ready } = state;
  return {
    since,
    email,
    subscribe,
    invitedBy,
    anyone,
    team,
    ready,
    isNew: (date) =>
      Boolean(since && builtAt && date && builtAt > since && date.slice(0, 10) >= since.slice(0, 10)),
  };
}
