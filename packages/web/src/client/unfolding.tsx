import { type ReactNode, createContext, useContext } from "react";
import { FoldBody, foldHead } from "./Fold";
import { GUEST, type Nav, type Place, type Step, foldTo, openTrail, reveal } from "./nav";

/**
 * Cards open in place. A card inside an open card opens inside it, and so on: the chain is
 * `nav.trail`. This file is the only place that knows how a row and a step of that chain match.
 */
interface Sidebar {
  trail: Step[];
  go: (move: (nav: Nav) => Nav) => void;
  placeOf: (id: string) => Place | null;
  listOf: (id: string) => Nav["list"];
  /** What an open card shows under its row */
  body: (id: string) => ReactNode;
}

const SidebarContext = createContext<Sidebar | null>(null);
/** The cards around the one that is drawn, outermost first */
const PathContext = createContext<Step[]>([]);

export const UnfoldingProvider = SidebarContext.Provider;

const useSidebar = () => {
  const sidebar = useContext(SidebarContext);
  if (!sidebar) throw new Error("A card needs an UnfoldingProvider around it");
  return sidebar;
};

const same = (a: Step | undefined, b: Step) => a?.id === b.id && a.at === b.at;

/** How one card unfolds. `at` names its section, as the same item can have a row in several. */
export function useCard(id: string, at: string) {
  const { trail, go, placeOf, listOf } = useSidebar();
  const path = useContext(PathContext);
  const step: Step = { id, at, home: placeOf(id) };
  const inOpenCard = path.every((s, i) => same(trail[i], s));
  const isOpen = inOpenCard && same(trail[path.length], step);
  // A card never opens inside itself: pressing its name again goes back up to it.
  const above = path.findIndex((s) => s.id === id);
  return {
    path,
    step,
    isOpen,
    isInnermost: isOpen && trail.length === path.length + 1,
    isAbove: above >= 0,
    key: [...path, step].map((s) => s.id).join("\n"),
    toggle: () =>
      go((n) => {
        if (above >= 0) return foldTo(n, above + 1);
        if (isOpen) return foldTo(n, path.length);
        // Stop nesting past MAX_DEPTH: jump to the item in its own place so cards never recurse indefinitely.
        if (path.length >= MAX_DEPTH) return reveal(n, id, step.home ?? null, listOf(id));
        return openTrail(n, [...path, step]);
      }),
  };
}

/** Opens an item by its name: in the card that names it, or where it lives when no card does or at MAX_DEPTH. */
export function useOpenName() {
  const sidebar = useContext(SidebarContext);
  const path = useContext(PathContext);
  return (id: string) => {
    if (!sidebar) return;
    const { go, placeOf, listOf } = sidebar;
    go((n) => {
      const home = placeOf(id);
      if (path.length === 0 || path.length >= MAX_DEPTH) return reveal(n, id, home, listOf(id));
      const above = path.findIndex((s) => s.id === id);
      return above >= 0 ? foldTo(n, above + 1) : openTrail(n, [...path, { id, at: GUEST, home }]);
    });
  };
}

/** Shows an item in its own place on the map, out of the card that is open around it. */
export function useReveal() {
  const { go, placeOf, listOf } = useSidebar();
  return (id: string) => go((n) => reveal(n, id, placeOf(id), listOf(id)));
}

/** What an open card shows, for a tile that is the item itself and needs no second row for it */
/** True while a card is open. Its row is then the one that stays in view, not the row of its layer. */
export const useCardOpen = () => useSidebar().trail.length > 0;
export const useBody = () => useSidebar().body;

export const useDepth = () => useContext(PathContext).length;

/** The id of the card that opened here from a name or a link, if any */
export function useGuest() {
  const { trail } = useSidebar();
  const path = useContext(PathContext);
  const step = trail[path.length];
  return step?.at === GUEST && path.every((s, i) => same(trail[i], s)) ? step.id : null;
}

/** Maximum in-place nesting depth (root + 1 nested card); deeper clicks jump to the item in its own place. */
const MAX_DEPTH = 2;

/**
 * A row and what unfolds under it. The row gets its look from here, so an open one always joins its body.
 * The row of the innermost open card stays in view while you read it.
 */
export function Card({
  card,
  strong,
  children,
}: {
  card: ReturnType<typeof useCard>;
  /** A brighter border */
  strong?: boolean;
  children: (look: string) => ReactNode;
}) {
  const { body } = useSidebar();
  const inner = [...card.path, card.step];
  return (
    <div data-key={card.key} data-at={card.step.at}>
      <PathContext.Provider value={inner}>
        <div className={card.isInnermost ? "sticky top-0 md:-top-3 z-20 bg-[var(--behind,rgb(var(--ground)))]" : ""}>{children(foldHead(card.isOpen, strong))}</div>
        <FoldBody open={card.isOpen} strong={strong}>
          {card.isOpen && body(card.step.id)}
        </FoldBody>
      </PathContext.Provider>
    </div>
  );
}
