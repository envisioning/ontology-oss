import { useEffect, useRef, useState } from "react";
import { type Nav, buildUrl, parseUrl, placeKey } from "./nav";

const PREFIX =
  typeof window !== "undefined" && /^\/ontology(\/|$)/.test(window.location.pathname)
    ? "/ontology"
    : "";

const read = (): Nav =>
  typeof window === "undefined"
    ? parseUrl("/", "")
    : parseUrl(window.location.pathname, window.location.search, PREFIX);

export const hrefFor = (nav: Nav) => buildUrl(nav, PREFIX);

/** The reader's place, kept in step with the URL and the browser's history in both directions. */
export function useNav() {
  const [nav, setNav] = useState<Nav>(read);
  const prev = useRef(nav);
  const popped = useRef(false);

  useEffect(() => {
    const before = prev.current;
    prev.current = nav;
    popped.current = false;
    const url = hrefFor(nav);
    if (url === `${window.location.pathname}${window.location.search}`) return;
    const moved =
      before.org !== null &&
      ((["org", "view", "list", "layer", "shelf", "group", "onMap"] as const).some((k) => before[k] !== nav[k]) ||
        placeKey(before) !== placeKey(nav));
    const next = `${url}${window.location.hash}`;
    if (moved) window.history.pushState(null, "", next);
    else window.history.replaceState(window.history.state, "", next);
  }, [nav]);

  useEffect(() => {
    const onPop = () => {
      popped.current = true;
      setNav((now) => {
        const next = read();
        // A card that stays open keeps the row it was opened from.
        next.trail = next.trail.map((s, i) => (now.trail[i]?.id === s.id ? now.trail[i]! : s));
        // The URL of an item in the radial view leaves its arc out. Keep the open one, so the view
        // does not take the missing arc for an order to close everything.
        const same = next.view === "radial" && now.view === "radial" && now.org === next.org;
        return same && next.node && !next.group ? { ...next, group: now.group } : next;
      });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return { nav, setNav, popped };
}
