import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { EntryPanel, GuestRow } from "./EntryPanel";
import { Guard } from "./Guard";
import { type Expansion, MapList, SignalList, VerifyList } from "./SidebarLists";
import { Overview } from "./Overview";
import { LoadError } from "./LoadError";
import type { Model } from "./model";
import { GUEST, type Nav, atTop, claim, closeNode, openLayer, openList, openPlace, placeKey, unfoldedPlace } from "./nav";
import { UnfoldingProvider } from "./unfolding";

/** The list scrolls under the tabs. On a phone the whole screen of cards scrolls. */
const scrollerOf = (body: HTMLElement): HTMLElement =>
  getComputedStyle(body).overflowY === "auto" ? body : (body.closest<HTMLElement>("[data-page]") ?? body);

/** As long as a card takes to unfold (`.unfold` in styles.css) */
const UNFOLD_MS = 380;
/** An opened row is never lower than this part of the screen, so what unfolds under it is in view. */
const HIGHEST = 0.35;

const topIn = (el: Element, scroller: HTMLElement) =>
  el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

/**
 * Keeps `el` under the reader's eyes while cards around it fold and unfold: it glides from where it
 * was pressed to its place and nothing jumps. Scrolling by hand ends it.
 */
function hold(el: HTMLElement, scroller: HTMLElement, from: number, to: number, ms: number): () => void {
  let frame = 0;
  const start = performance.now();
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of ["wheel", "touchmove"]) scroller.removeEventListener(type, stop);
  };
  const step = () => {
    const t = ms === 0 ? 1 : Math.min(1, (performance.now() - start) / ms);
    const want = from + (to - from) * (1 - (1 - t) ** 3);
    scroller.scrollTop += topIn(el, scroller) - want;
    if (t < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  for (const type of ["wheel", "touchmove"]) scroller.addEventListener(type, stop, { passive: true });
  step();
  return stop;
}

interface SidebarProps {
  model: Model;
  loading: boolean;
  loadFailed: boolean;
  nav: Nav;
  go: (move: (nav: Nav) => Nav) => void;
  /** True while a browser Back or Forward is being drawn */
  popped: { readonly current: boolean };
  /** What the local app can do; absent on the published site, which only reads */
  local?: {
    onLogMeasure: (metric: string) => void;
  };
}

/**
 * The reader beside the canvas: the overview, the layers and the signals. Everything in them unfolds in
 * place, as deep as the links go. Opening anything goes through `nav`, so each state has a URL and Back always works.
 */
export function Sidebar({ model, loading, loadFailed, nav, go, popped, local }: SidebarProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [topic, setTopic] = useState<string | null>(null);
  const expansion: Expansion = {
    isOpen: (key) => expanded.has(key),
    toggle: (key) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
  };

  // A new list starts at the top, and going back to one returns to the same scroll position.
  // Within a list nothing is replaced: the row that was pressed stays where the reader looks.
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrolls = useRef(new Map<string, number>());
  const key = placeKey(nav);
  const shown = useRef<{ key: string; nav: Nav } | null>(null);
  const pressedAt = useRef<number | null>(null);
  const release = useRef<() => void>(() => {});
  useEffect(() => {
    const body = bodyRef.current;
    const page = body?.closest<HTMLElement>("[data-page]");
    if (!body || !page) return;
    const onScroll = (e: Event) => {
      if (shown.current && e.currentTarget === scrollerOf(body)) {
        scrolls.current.set(shown.current.key, (e.currentTarget as HTMLElement).scrollTop);
      }
    };
    for (const el of [body, page]) el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      release.current();
      for (const el of [body, page]) el.removeEventListener("scroll", onScroll);
    };
  }, []);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || loading) return;
    const cardOf = (trail: Nav["trail"]) => {
      const name = trail.map((s) => s.id).join("\n");
      return [...body.querySelectorAll<HTMLElement>("[data-key]")].filter((el) => el.dataset.key === name);
    };
    // A card that was opened by its id alone takes the first row that stands for it.
    const loose = nav.trail.findIndex((s) => s.at === null);
    if (loose >= 0) {
      if (nav.trail.some((s) => s.home === undefined)) return;
      const at = cardOf(nav.trail.slice(0, loose + 1))[0]?.dataset.at ?? GUEST;
      go((n) => (n.trail[loose]?.at === null ? claim(n, loose, at) : n));
      return;
    }
    const from = shown.current;
    if (from?.key === key) return;
    shown.current = { key, nav };
    const pressed = pressedAt.current;
    pressedAt.current = null;
    release.current();

    const scroller = scrollerOf(body);
    const rowOf = (id: string) => body.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);
    const openCard = (trail: Nav["trail"]) => {
      const at = trail[trail.length - 1]?.at;
      const found = cardOf(trail);
      return found.find((el) => el.dataset.at === at) ?? found[0] ?? null;
    };
    const unfolded = unfoldedPlace(nav);
    const placeRow = (p: { layer: string | null; shelf: string | null }) =>
      (p.shelf && rowOf(`shelf:${p.shelf}`)) || (p.layer && rowOf(`layer:${p.layer}`)) || null;

    const sameList = from !== null && from.nav.org === nav.org && from.nav.list === nav.list;
    // What was just folded, as that is the row the reader pressed or stepped out of
    const folded =
      sameList && from.nav.trail.length > nav.trail.length && nav.trail.every((s, i) => s.id === from.nav.trail[i]?.id)
        ? openCard(from.nav.trail.slice(0, nav.trail.length + 1))
        : null;
    const closedPlace = sameList && nav.trail.length === 0 && from.nav.trail.length === 0 && !nav.shelf;
    const target =
      folded ??
      (nav.trail.length > 0
        ? openCard(nav.trail)
        : nav.list === "map"
          ? (closedPlace && !nav.layer ? placeRow({ layer: from.nav.layer, shelf: null }) : null) ??
            (closedPlace && from.nav.layer === nav.layer ? placeRow(from.nav) : null) ??
            placeRow(unfolded)
          : null);

    if (!sameList && (popped.current || nav.trail.length === 0)) {
      const wentUp = from?.nav.list === "verify" && nav.list === "overview";
      scroller.scrollTop = popped.current || wentUp ? (scrolls.current.get(key) ?? 0) : 0;
    }
    if (target) {
      const still = !sameList || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const height = scroller.clientHeight;
      const now = sameList ? (pressed ?? topIn(target, scroller)) : topIn(target, scroller);
      const lowest = folded ? height * 0.8 : height * HIGHEST;
      const to = Math.max(0, Math.min(now, lowest));
      release.current = hold(target, scroller, Math.max(0, Math.min(now, height)), to, still ? 0 : UNFOLD_MS + 60);
    }
    // Focus that went with a row or sits in what folds moves to where reading goes on.
    const active = document.activeElement;
    const lost = !active || active === document.body || active.closest("[inert]");
    if (from && lost) {
      const next =
        target?.matches("button, a") ? target : target?.querySelector<HTMLElement>("[data-row]") ?? body.querySelector<HTMLElement>("[data-heading]");
      next?.focus({ preventScroll: true });
    }
  }, [go, key, loading, nav, popped]);

  const unfolded = unfoldedPlace(nav);
  const layer = model.layers.find((l) => l.id === unfolded.layer);
  const guest = nav.trail[0]?.at === GUEST ? nav.trail[0].id : null;

  /** What unfolds under the row of an item */
  const bodyOf = (id: string) => {
    const entry = model.entry(id);
    if (!entry) return null;
    const depth = nav.trail.findIndex((s) => s.id === id);
    return (
      <EntryPanel
        entry={entry}
        model={model}
        expansion={expansion}
        openId={nav.trail[depth + 1]?.id ?? null}
        onTopic={(to) => {
          setTopic(to);
          go((n) => openList(n, "signals"));
        }}
        action={
          local &&
          entry.id.startsWith("measure:") && (
            <button
              type="button"
              onClick={() => local.onLogMeasure(entry.id.slice("measure:".length))}
              className="w-full rounded bg-white text-xs font-semibold text-black"
            >
              Log a value
            </button>
          )
        }
      />
    );
  };

  let page: ReactNode;
  if (loadFailed && loading) page = <LoadError />;
  else if (nav.trail[0] && !loading && !model.entry(nav.trail[0].id)) {
    page = (
      <div className="space-y-2 text-xs text-white/85">
        <h2 tabIndex={-1} data-heading="" className="text-base font-semibold text-white">
          Not on this map
        </h2>
        <p className="break-words">Nothing here has the id {nav.trail[0].id}.</p>
      </div>
    );
  } else if (loading && !atTop(nav)) {
    // A permalink opens on another page than the overview, so do not flash the overview first.
    page = null;
  } else if (nav.list === "verify") {
    page = <VerifyList model={model} />;
  } else if (nav.list === "signals") {
    page = (
      <SignalList
        model={model}
        topic={topic}
        onTopic={setTopic}
        expansion={expansion}
      />
    );
  } else if (nav.list === "overview") {
    page = (
      <Overview
        model={model}
        loading={loading}
        expansion={expansion}
        onList={(list) => go((n) => openList(n, list))}
      />
    );
  } else {
    page = (
      <MapList
        model={model}
        loading={loading}
        openLayerId={layer?.id ?? null}
        openShelf={unfolded.shelf}
        expansion={expansion}
        onLayer={(id) => go((n) => openLayer(n, id))}
        onShelf={(shelf) => go((n) => (layer ? openPlace(n, { layer: layer.id, shelf }) : n))}
      />
    );
  }

  return (
    <>
      <div className="shrink-0 sticky top-0 z-20 bg-[#16171d] md:static">
      <nav aria-label="Sidebar" className="shrink-0 hidden md:flex gap-1 px-3 py-2 border-b border-white/10">
        {(
          [
            ["overview", "Overview", null],
            ["map", "Layers", null],
            ["signals", "Signals", loading ? null : model.signalsByDate.length],
          ] as const
        ).map(([list, label, count]) => (
          <button
            key={list}
            type="button"
            aria-pressed={nav.list === list}
            onClick={() => go((n) => openList(n, list))}
            className={`flex-1 rounded-md text-sm md:text-xs font-medium ${
              nav.list === list ? "bg-white/10 text-white" : "text-white/75 hover:bg-white/5 hover:text-white"
            }`}
          >
            {label}
            {count !== null && <span className="ml-1.5 font-mono text-[11px] text-white/65">{count}</span>}
          </button>
        ))}
      </nav>
      {nav.list === "verify" && (
        <nav aria-label="Path" className="shrink-0 px-2 py-1 border-b border-white/10">
          <button
            type="button"
            onClick={() => go((n) => openList(n, "overview"))}
            className="px-1.5 rounded text-left text-[11px] text-white/75 hover:bg-white/5 hover:text-white"
          >
            ← Overview
          </button>
        </nav>
      )}
      </div>
      <div
        ref={bodyRef}
        onClickCapture={(e) => {
          const control = (e.target as Element).closest("button");
          if (!control || !bodyRef.current) return;
          pressedAt.current = topIn(control, scrollerOf(bodyRef.current));
          // A press that moves nothing must not count for the next move, such as Escape.
          window.setTimeout(() => {
            pressedAt.current = null;
          }, 100);
        }}
        className="relative p-3 pb-8 md:pb-3 space-y-4 md:flex-1 md:overflow-y-auto md:overscroll-contain"
      >
        <Guard resetKey={key} onReset={() => go((n) => openList(closeNode(n), "map"))}>
          <UnfoldingProvider
            value={{ trail: nav.trail, go, placeOf: model.placeOf, listOf: model.listOf, body: bodyOf }}
          >
            <div key={nav.list} className={`space-y-4 ${nav.list === "verify" ? "page-in" : ""}`}>
              {guest && !loading && model.entry(guest) && <GuestRow id={guest} model={model} />}
              {page}
            </div>
          </UnfoldingProvider>
        </Guard>
      </div>
    </>
  );
}
