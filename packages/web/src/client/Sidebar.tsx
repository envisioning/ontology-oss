import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DocsList } from "./DocsList";
import { EntryPanel, GuestRow } from "./EntryPanel";
import { Guard } from "./Guard";
import { t } from "./i18n";
import { LoadError } from "./LoadError";
import { Overview } from "./Overview";
import { type Expansion, MapList, SavedList, SignalList, VerifyList } from "./SidebarLists";
import { Feedback } from "./Tour";
import { mapUrl } from "./CopyLink";
import { MOVE_MS, springAt, useThumb, wantsStill } from "./motion";
import { useSaved } from "./saved";
import { useSeen } from "./seen";
import type { Model } from "./model";
import {
  GUEST,
  type Nav,
  atTop,
  claim,
  closeNode,
  goIn,
  openLayer,
  openList,
  openPlace,
  pickPeriod, pickSubject,
  placeKey,
  reveal,
  unfoldedPlace,
} from "./nav";
import { UnfoldingProvider } from "./unfolding";
import { bookingHref, fixMapHref, publicOnly } from "./welcome-tour";

/** The list scrolls under the tabs. On a phone the whole screen of cards scrolls. */
const scrollerOf = (body: HTMLElement): HTMLElement =>
  getComputedStyle(body).overflowY === "auto"
    ? body
    : (body.closest<HTMLElement>("[data-page]") ?? body);

/** An opened row is never lower than this part of the screen, so what unfolds under it is in view. */
const HIGHEST = 0.35;

const topIn = (el: Element, scroller: HTMLElement) =>
  el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

/**
 * Keeps `el` under the reader's eyes while cards around it fold and unfold: it glides from where it
 * was pressed to its place and nothing jumps. Scrolling by hand ends it.
 */
function hold(
  el: HTMLElement,
  scroller: HTMLElement,
  from: number,
  to: number,
  ms: number,
): () => void {
  let frame = 0;
  // Counted from the first frame: a tab that loads in the background draws none until it is looked at.
  let start: number | null = null;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of ["wheel", "touchmove"]) scroller.removeEventListener(type, stop);
  };
  const step = (at?: number) => {
    if (at !== undefined) start ??= at;
    const gone = at === undefined || start === null ? 0 : at - start;
    const done = gone >= ms;
    const want = from + (to - from) * (done ? 1 : springAt(gone));
    scroller.scrollTop += topIn(el, scroller) - want;
    if (!done) frame = requestAnimationFrame(step);
    else stop();
  };
  for (const type of ["wheel", "touchmove"])
    scroller.addEventListener(type, stop, { passive: true });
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
  /** Plays the welcome again; absent when the map has none */
  onWelcome?: () => void;
  onlySaved: boolean;
  onOnlySaved: (value: boolean) => void;
  /** What the local app can do; absent on the published site, which only reads */
  local?: {
    onLogMeasure: (metric: string) => void;
  };
}

/**
 * The reader beside the canvas: the overview, the layers and the signals. Everything in them unfolds in
 * place, as deep as the links go. Opening anything goes through `nav`, so each state has a URL and Back always works.
 */
export function Sidebar({ model, loading, loadFailed, nav, go, popped, onWelcome, onlySaved, onOnlySaved, local }: SidebarProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [topic, setTopic] = useState<string | null>(null);
  const seen = useSeen();
  const saved = useSaved();
  const savedCount = saved.items.filter((id) => model.has(id)).length;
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
  const tabs = useThumb<HTMLElement>();
  const scrolls = useRef(new Map<string, number>());
  const key = placeKey(nav);
  const shown = useRef<{ key: string; nav: Nav } | null>(null);
  const pressedAt = useRef<number | null>(null);
  const release = useRef<() => void>(() => {});
  const usingKeyboard = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" || e.key === "Enter" || e.key === " " || e.key === "Escape" || e.key.startsWith("Arrow")) {
        usingKeyboard.current = true;
      }
    };
    const onPointer = () => {
      usingKeyboard.current = false;
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);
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
      return [...body.querySelectorAll<HTMLElement>("[data-key]")].filter(
        (el) => el.dataset.key === name,
      );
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
      sameList &&
      from.nav.trail.length > nav.trail.length &&
      nav.trail.every((s, i) => s.id === from.nav.trail[i]?.id)
        ? openCard(from.nav.trail.slice(0, nav.trail.length + 1))
        : null;
    const closedPlace =
      sameList && nav.trail.length === 0 && from.nav.trail.length === 0 && !nav.shelf;
    const target =
      folded ??
      (nav.trail.length > 0
        ? openCard(nav.trail)
        : nav.list === "map"
          ? ((closedPlace && !nav.layer
              ? placeRow({ layer: from.nav.layer, shelf: null })
              : null) ??
            (closedPlace && from.nav.layer === nav.layer ? placeRow(from.nav) : null) ??
            placeRow(unfolded))
          : null);

    if (!sameList && (popped.current || nav.trail.length === 0)) {
      const wentUp = from?.nav.list === "verify" && nav.list === "overview";
      scroller.scrollTop = popped.current || wentUp ? (scrolls.current.get(key) ?? 0) : 0;
    }
    if (target) {
      const height = scroller.clientHeight;
      const now = (sameList ? pressed : null) ?? topIn(target, scroller);
      const lowest = folded ? height * 0.8 : height * HIGHEST;
      // In a new list the layers still unfold, so where the row is now says nothing: it goes straight
      // to its place and is held there until they are open.
      const to = sameList ? Math.max(0, Math.min(now, lowest)) : lowest;
      release.current = hold(
        target,
        scroller,
        sameList ? Math.max(0, Math.min(now, height)) : to,
        to,
        sameList && wantsStill() ? 0 : MOVE_MS + 60,
      );
    }
    // Focus that went with a row or sits in what folds moves to where reading goes on (keyboard only, so mouse clicks never show a second green selection box).
    const active = document.activeElement;
    const lost = !active || active === document.body || active.closest("[inert]");
    if (from && lost && usingKeyboard.current) {
      const next = target?.matches("button, a")
        ? target
        : (target?.querySelector<HTMLElement>("[data-row]") ??
          body.querySelector<HTMLElement>("[data-heading]"));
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
          go((n) => pickSubject(n, null));
        }}
        action={
          local &&
          entry.id.startsWith("measure:") && (
            <button
              type="button"
              onClick={() => local.onLogMeasure(entry.id.slice("measure:".length))}
              className="w-full rounded bg-ink text-xs font-semibold text-on-ink"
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
      <div className="space-y-2 text-xs text-ink/85">
        <h2 tabIndex={-1} data-heading="" className="text-base font-semibold text-ink">
          {t("Not on this map")}
        </h2>
        <p className="break-words">{t("Nothing here has the id {id}.", { id: nav.trail[0].id })}</p>
      </div>
    );
  } else if (loading && !atTop(nav)) {
    // A permalink opens on another page than the overview, so do not flash the overview first.
    page = null;
  } else if (nav.list === "verify") {
    page = <VerifyList model={model} />;
  } else if (nav.list === "saved") {
    page = <SavedList model={model} />;
  } else if (nav.list === "signals") {
    page = (
      <SignalList
        model={model}
        topic={topic}
        onTopic={setTopic}
        subject={nav.subject}
        onSubject={(subject) => go((n) => pickSubject(n, subject))}
        period={nav.period}
        onPeriod={(period) => go((n) => pickPeriod(n, period))}
        expansion={expansion}
      />
    );
  } else if (nav.list === "docs") {
    page = (
      <DocsList
        model={model}
        onSelectNode={(nodeId) =>
          go((n) => reveal(n, nodeId, model.placeOf(nodeId), "map"))
        }
      />
    );
  } else if (nav.list === "overview") {
    page = (
      <Overview
        model={model}
        loading={loading}
        expansion={expansion}
        onList={(list) => go((n) => openList(n, list))}
        onWelcome={onWelcome}
        feedback={
          // Our own map is not a view from outside, so it has nobody to make the offer to.
          model.business ? null : (
            <Feedback
 publicOnly={publicOnly(model.payload)}
              orgName={model.payload?.org?.name ?? ""}
              fixHref={fixMapHref(model.payload?.org?.name ?? "")}
              bookHref={bookingHref(model.payload?.org?.name ?? "")}
              share={
                import.meta.env.VITE_STATIC_MODE === "1" && model.payload
                  ? {
                      mapUrl: mapUrl(model.payload),
                      inviteUrl: seen.email && !seen.anyone ? `${import.meta.env.BASE_URL}invite` : null,
                    }
                  : undefined
              }
            />
          )
        }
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
        onlySaved={onlySaved}
        onOnlySaved={onOnlySaved}
        onLayer={(id) => go((n) => goIn(openLayer(n, id), model))}
        onShelf={(shelf) => go((n) => {
          if (!layer) return n;
          const next = openPlace(n, { layer: layer.id, shelf });
          return shelf ? goIn(next, model) : next;
        })}
      />
    );
  }

  return (
    <>
      <div className="shrink-0 sticky top-0 z-20 bg-ground md:static">
        <nav
          ref={tabs}
          aria-label={t("Sidebar")}
          className="segments relative shrink-0 hidden md:flex gap-1 px-[max(0.75rem,calc(50%-24rem))] py-2 short:!py-0.5 border-b border-ink/10"
        >
          {(
            [
              ["overview", t("Overview"), null],
              ["map", t("Layers"), null],
              ["signals", t("Signals"), loading ? null : model.signalsByDate.length],
              ...((!loading && savedCount > 0) || nav.list === "saved"
                ? ([["saved", t("Saved"), savedCount]] as const)
                : []),
              ...((!loading && (model.payload?.doc_links?.length ?? 0) > 0)
                ? ([["docs", t("Docs"), model.payload?.doc_links?.length ?? 0]] as const)
                : []),
            ] as ReadonlyArray<readonly [Nav["list"], string, number | null]>
          ).map(([list, label, count]) => (
            <button
              key={list}
              type="button"
              aria-pressed={nav.list === list}
              onClick={() => go((n) => openList(n, list))}
              className={`still relative flex-1 rounded-md text-sm dense:text-xs font-medium transition-colors ${
                nav.list === list ? "text-ink" : "text-ink/75 hover:bg-ink/5 hover:text-ink"
              }`}
            >
              {nav.list === list && <span aria-hidden="true" className="thumb bg-ink/10" />}
              {label}
              {count !== null && (
                <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ink/10 px-1.5 font-mono text-[11px] font-medium text-ink">{count}</span>
              )}
            </button>
          ))}
        </nav>
        {nav.list === "verify" && (
          <nav aria-label={t("Path")} className="shrink-0 px-2 py-1 border-b border-ink/10">
            <button
              type="button"
              onClick={() => go((n) => openList(n, "overview"))}
              className="px-1.5 rounded text-left text-[11px] text-ink/75 hover:bg-ink/5 hover:text-ink"
            >
              {t("← Overview")}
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
        className="relative px-[max(0.75rem,calc(50%-24rem))] max-md:pt-[calc(env(safe-area-inset-top)+1.25rem)] md:pt-3 pb-8 md:pb-3 space-y-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain"
      >
        <Guard resetKey={key} onReset={() => go((n) => openList(closeNode(n), "map"))}>
          <UnfoldingProvider
            value={{
              trail: nav.trail,
              go,
              placeOf: model.placeOf,
              listOf: model.listOf,
              body: bodyOf,
            }}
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
