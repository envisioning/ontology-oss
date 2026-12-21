import { type ReactNode, createContext, useContext } from "react";
import { Unfold } from "./Unfold";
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
  const { trail, go, placeOf } = useSidebar();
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
        return isOpen ? foldTo(n, path.length) : openTrail(n, [...path, step]);
      }),
  };
}

/** Opens an item by its name: in the card that names it, or where it lives when no card does. */
export function useOpenName() {
  const sidebar = useContext(SidebarContext);
  const path = useContext(PathContext);
  return (id: string) => {
    if (!sidebar) return;
    const { go, placeOf, listOf } = sidebar;
    go((n) => {
      const home = placeOf(id);
      if (path.length === 0) return reveal(n, id, home, listOf(id));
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
export const useBody = () => useSidebar().body;

export const useDepth = () => useContext(PathContext).length;

/** The id of the card that opened here from a name or a link, if any */
export function useGuest() {
  const { trail } = useSidebar();
  const path = useContext(PathContext);
  const step = trail[path.length];
  return step?.at === GUEST && path.every((s, i) => same(trail[i], s)) ? step.id : null;
}

/** Levels deeper than this stay at the same indent, so text keeps its width. */
const INDENTS = 3;

/** A row and what unfolds under it. The row of the innermost open card stays in view while you read it. */
export function Card({ card, children }: { card: ReturnType<typeof useCard>; children: ReactNode }) {
  const { body } = useSidebar();
  const inner = [...card.path, card.step];
  return (
    <div data-key={card.key} data-at={card.step.at}>
      <PathContext.Provider value={inner}>
        <div className={card.isInnermost ? "sticky top-0 z-20 bg-[#16171d]" : ""}>{children}</div>
        <Unfold open={card.isOpen}>
          {card.isOpen && (
            <div
              className={`pt-3 pb-4 ${
                card.path.length < INDENTS ? "ml-1.5 pl-3 border-l border-white/15" : "border-b border-white/15"
              }`}
            >
              {body(card.step.id)}
            </div>
          )}
        </Unfold>
      </PathContext.Provider>
    </div>
  );
}
