import { MapItemDetail } from "./MapItemDetail";
import { ChartNoAxesColumn, Maximize2, MessageCircle, Minimize2, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Search } from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { CommandPalette, SHORTCUT_LABEL } from "./CommandPalette";
import { Guard } from "./Guard";
import { INTRO_MS, LayersView } from "./LayersView";
import { useSize } from "./layers-fit";
import { LitAtlas } from "./LitAtlas";
import { MapPeek, PhoneBar } from "./PhoneBar";
import { Arrival } from "./Arrival";
import { AskPane } from "./AskPane";
import { LangContext, LangSwitch } from "./LangSwitch";
import { ThemeSwitch } from "./ThemeSwitch";
import { MapSwitch } from "./MapSwitch";
import { type UiLang, chooseLang, detectLang, inLang, langsOf, setUiLang, t } from "./i18n";
import { hostOf } from "./node-facts";
import { ReviewDivider, SideDivider } from "./Divider";
import { showPanels, showTime, togglePanel, useDivision, usePanels } from "./panels";
import { AWAY_DAYS, buildWelcome, fromTalks, markPlayed, markTourSeen, pagesBehind, playedChanges, shouldTour, tourSeen } from "./welcome-tour";
import { RadialLegend } from "./RadialLegend";
import { Sidebar } from "./Sidebar";
import { OrgSymbol } from "./Symbol";
import { StackView } from "./StackView";
import { TimeStrip } from "./TimeStrip";
import { Updates, askedForUpdates } from "./Updates";
import type { RadialAtlasNode } from "../radial-atlas/types";
import { Tick, useNavHaptics } from "./haptics";
import { lightHandlers } from "./light";
import { usePresence, useThumb } from "./motion";
import { useFullscreen } from "./use-fullscreen";
import { useMedia } from "./use-media";
import { buildModel } from "./model";
import {
  type Nav,
  type ViewMode,
  atTop,
  closeNode,
  goIn,
  goOut,
  openLayer,
  openList,
  openShelf,
  openView,
  pickGroup,
  pickPeriod,
  placeKey,
  reveal,
  settle,
  showMap,
} from "./nav";
import { latestMeasures, measureTitle } from "./measures";
import type { OrgGraphPayload, OrgSummary } from "./payload";
import { Count } from "./Count";
import type { SearchDoc } from "./search-index";
import { shelvesOf } from "./shelves";
import { MAP } from "./address";
import { hrefFor, useNav } from "./use-nav";
import { SeenProvider, useLastSeen } from "./seen";
import { SavedProvider, useSavedItems } from "./saved";
import { noteCardOpen, trackEvent } from "./telemetry";

const IS_STATIC = import.meta.env.VITE_STATIC_MODE === "1";


const getJson = async (url: string, body?: unknown) => {
  const res = await fetch(
    url,
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
};

/** Data that a static build puts in the page itself. Without it the app fetches and shows placeholders. */
const BOOT_PAYLOAD: OrgGraphPayload | null = (() => {
  if (typeof document === "undefined") {
    return (globalThis as { __ONTOLOGY_BOOT__?: OrgGraphPayload }).__ONTOLOGY_BOOT__ ?? null;
  }
  const text = document.getElementById("ontology-data")?.textContent;
  return text ? (JSON.parse(text) as OrgGraphPayload) : null;
})();

/** The build draws the page once without a browser. It draws the welcome too, and index.html decides who sees it first. */
const PRERENDER = typeof document === "undefined";

export function App() {
  const { nav, setNav, popped } = useNav();
  useNavHaptics(nav, popped);
  const viewMode = nav.view;
  const activeSlug = nav.org ?? "";
  const asking = nav.chat;
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [published, setPayload] = useState<OrgGraphPayload | null>(BOOT_PAYLOAD);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const lang = detectLang(published);
  // Before anything below draws, so every `t()` of this pass speaks the same language.
  setUiLang(lang);
  const payload = useMemo(() => inLang(published, lang), [published, lang]);
  const langs = useMemo(
    () => ({
      offered: langsOf(published),
      change: (next: UiLang) => {
        if (published) chooseLang(published.slug, next);
        redraw();
      },
    }),
    [published],
  );
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const mapRef = useRef<HTMLElement>(null);
  const { isFull, toggleFull } = useFullscreen(mapRef);
  // By the width of the map and not of the window, as the cards take a part of that.
  const hasHintRoom = (useSize(mapRef)?.w ?? 1000) >= 680;
  // Views other than the open one mount after the intro, so their work never drops its frames.
  const [viewsReady, setViewsReady] = useState(false);

  const loading = !payload;
  const loadedOrg = useRef<string | null>(null);

  const toOrg = useCallback(
    (org: string) =>
      setNav((n) =>
        n.org === org ? n : { ...(n.org ? openList(n, "overview") : n), org },
      ),
    [setNav],
  );

  const loadOrgs = useCallback(
    async (selectSlug?: string) => {
      if (IS_STATIC) {
        const data: OrgGraphPayload =
          BOOT_PAYLOAD ?? (await getJson(`${import.meta.env.BASE_URL}data.json`));
        setPayload(data);
        setNav((n) => ({ ...n, org: MAP ?? data.slug ?? n.org }));
        return;
      }
      const list: OrgSummary[] = (await getJson("/api/orgs")).orgs ?? [];
      setOrgs(list);
      const has = (slug?: string | null) => list.some((o) => o.slug === slug);
      setNav((n) => {
        const org = has(selectSlug) ? selectSlug : has(n.org) ? n.org : list[0]?.slug;
        return org && org !== n.org ? { ...n, org } : n;
      });
    },
    [setNav],
  );

  useEffect(() => {
    loadOrgs().catch(() => setLoadFailed(true));
  }, [loadOrgs]);

  // A gated map reads its Starlings records again when it opens. Without an answer it keeps those of its build.
  useEffect(() => {
    if (!IS_STATIC || !BOOT_PAYLOAD?.starlings_live) return;
    getJson(`${import.meta.env.BASE_URL}live.json`)
      .then((live: NonNullable<OrgGraphPayload["starlings_live"]>) =>
        setPayload((p) => (p ? { ...p, starlings_live: live } : p)),
      )
      .catch(() => {});
  }, []);

  // Only the newest request counts: a slow answer for the previous org is dropped.
  useEffect(() => {
    if (IS_STATIC || !activeSlug || orgs.length === 0 || loadedOrg.current === activeSlug) return;
    let current = true;
    loadedOrg.current = null;
    setPayload(null);
    setLoadFailed(false);
    getJson(`/api/orgs/${encodeURIComponent(activeSlug)}`)
      .then((data: OrgGraphPayload) => {
        if (!current) return;
        loadedOrg.current = activeSlug;
        setPayload(data);
      })
      .catch(() => current && setLoadFailed(true));
    return () => {
      current = false;
    };
  }, [activeSlug, orgs.length]);

  useEffect(() => {
    if (loading) return;
    const id = setTimeout(() => setViewsReady(true), INTRO_MS);
    return () => clearTimeout(id);
  }, [loading]);

  const model = useMemo(
    () => buildModel(payload, nav.archived, IS_STATIC ? [] : orgs),
    // The model holds words of the interface too.
    // biome-ignore lint/correctness/useExhaustiveDependencies: `lang` is read through the current language
    [nav.archived, orgs, payload, lang],
  );
  const { atlas, layers } = model;
  const seen = useLastSeen(
    payload?.slug ? (MAP ?? payload.slug) : null,
    payload?.built_at,
    IS_STATIC ? import.meta.env.BASE_URL : null,
  );
  const saved = useSavedItems(
    payload?.slug ? (MAP ?? payload.slug) : null,
    seen.email,
    IS_STATIC ? import.meta.env.BASE_URL : null,
  );

  // Measure real card opens and view switches (also feeds the sparing inline-CTA threshold).
  const lastTrackedNode = useRef<string | null>(null);
  useEffect(() => {
    if (!nav.node || nav.node === lastTrackedNode.current) return;
    lastTrackedNode.current = nav.node;
    noteCardOpen(nav.node);
    trackEvent("card_open", nav.list, nav.node);
  }, [nav.node, nav.list]);

  const lastTrackedView = useRef(nav.view);
  useEffect(() => {
    if (nav.view === lastTrackedView.current) return;
    lastTrackedView.current = nav.view;
    trackEvent("view_switch", nav.view);
  }, [nav.view]);

  // The welcome: once per visitor, again with ?tour or on request, and only on the front of the map.
  // After a while away it plays by itself what is new since then.
  const mapKey = MAP ?? payload?.slug ?? "";
  const [arriving, setArriving] = useState(false);
  const [back, setBack] = useState(false);
  /** It is there at the first paint, so nothing of it may fade in over the map */
  const [first, setFirst] = useState(true);
  const welcomeHere = usePresence(arriving);
  // Only the drawing that is in the picture moves. The others are ready where they have to be.
  const wide = useMedia("(min-width: 768px)");
  const panels = usePanels();
  const mapShows = arriving || (wide ? panels !== "cards" : nav.onMap);
  // The welcome plays over the map, so the map is there until it ends.
  useLayoutEffect(() => {
    document.documentElement.dataset.panels = arriving ? "both" : panels;
  }, [arriving, panels]);
  /** Before a move that shows on the map */
  const withMap = () => wide && panels === "cards" && showPanels("both");
  // Fixed while it plays: what it shows is marked as played at once.
  const [played, setPlayed] = useState<string[]>([]);
  const welcome = useMemo(
    () =>
      buildWelcome(
        payload,
        (id) =>
          model.isDrawn(id)
            ? { title: model.row(id).title, color: model.row(id).color, layer: model.placeOf(id)?.layer ?? "" }
            : null,
        hostOf,
        { played, only: back ? (s) => seen.isNew(s.observed_at) : undefined },
      ),
    // biome-ignore lint/correctness/useExhaustiveDependencies: `isNew` changes only with `since`
    [model, payload, played, back, seen.since],
  );
  const hasWelcome = welcome !== null;
  const firstNav = useRef(nav);
  const firstSearch = useRef(typeof window === "undefined" ? "" : window.location.search);
  const decided = useRef(false);
  // Before the first paint of the live app: the map may not show and then go behind the welcome.
  useLayoutEffect(() => {
    const at = firstNav.current;
    // A reader who comes from a mail to change how often gets that, not the welcome.
    if (askedForUpdates || !hasWelcome || decided.current || at.list !== "overview" || !atTop(at)) return;
    if (shouldTour(firstSearch.current, tourSeen(mapKey))) {
      decided.current = true;
      setPlayed(playedChanges(mapKey));
      setArriving(true);
      return;
    }
    if (!seen.ready) return;
    decided.current = true;
    const away = seen.since ? Date.now() - Date.parse(seen.since) : 0;
    const fresh = away >= AWAY_DAYS * 86_400_000 && (payload?.signals ?? []).some((s) => seen.isNew(s.observed_at));
    if (!fresh || nav.list !== "overview" || !atTop(nav)) return;
    setFirst(false);
    setBack(true);
    setArriving(true);
  }, [hasWelcome, mapKey, nav, payload, seen]);
  const endWelcome = useCallback(() => {
    markTourSeen(mapKey);
    setArriving(false);
  }, [mapKey]);
  const replay = useCallback(() => {
    setNav((n) => pickPeriod(openView(openList(n, "overview"), "layers"), null));
    setPlayed(playedChanges(mapKey));
    setFirst(false);
    setBack(false);
    setArriving(true);
  }, [mapKey, setNav]);
  const onPlayed = useCallback((id: string) => markPlayed(mapKey, id), [mapKey]);

  // An old link can name a layer or shelf that is gone: show the nearest place that exists.
  useEffect(() => {
    if (!loading) setNav((n) => settle(n, model));
  }, [loading, model, nav, setNav]);

  const pendingProposals = useMemo(
    () => (payload?.proposals ?? []).filter((p) => p.status !== "completed"),
    [payload],
  );
  const pendingCount = pendingProposals.reduce(
    (sum, p) => sum + p.items.filter((i) => i.triage.status === "pending").length,
    0,
  );

  const handleLogMeasure = async (metric: string) => {
    const m = latestMeasures(payload).find((x) => x.metric === metric);
    if (!m) return;
    const nextVal = window.prompt(
      `Log "${measureTitle(m)}" (${m.unit}):`,
      m.value === null ? "" : String(m.value),
    );
    if (nextVal === null || nextVal.trim() === "" || Number.isNaN(Number(nextVal))) return;
    const res = await getJson(`/api/orgs/${activeSlug}/measures`, {
      metric: m.metric,
      label: m.label,
      group: m.group,
      value: Number(nextVal),
      unit: m.unit,
      node_id: m.node_id,
      note: m.note,
    });
    if (res.graph) setPayload(res.graph);
  };

  const handleTriage = async (proposalId: string, itemId: string, action: "accept" | "dismiss") => {
    let reason: string | undefined;
    if (action === "dismiss") {
      const input = window.prompt("Dismissal reason (saved to rejections.jsonl):", "Not relevant");
      if (input === null) return;
      reason = input;
    }
    const res = await getJson(`/api/orgs/${activeSlug}/triage`, {
      proposalId,
      itemId,
      action,
      reason,
    });
    if (res.graph) setPayload(res.graph);
    await loadOrgs(activeSlug);
  };

  const open = useCallback(
    (id: string) => setNav((n) => reveal(n, id, model.placeOf(id), model.listOf(id))),
    [model, setNav],
  );
  const select = (id: string) => (id ? open(id) : setNav(closeNode));

  // The radial view knows only the nodes it draws, so it has nothing to say about other items.
  const selected = loading ? null : nav.node;
  const pinned = selected && model.isDrawn(selected) ? selected : null;
  const handlePinned = useCallback(
    (node: RadialAtlasNode | null) =>
      setNav((n) => {
        if (n.view !== "radial") return n;
        if (node) {
          return node.s === n.node
            ? n
            : reveal(n, node.s, model.placeOf(node.s), model.listOf(node.s));
        }
        return n.node && model.isDrawn(n.node) ? closeNode(n) : n;
      }),
    [model, setNav],
  );
  const handleGroup = useCallback(
    (group: string | null) => setNav((n) => {
        const next = pickGroup(n, group, model.isDrawn);
        return next !== n && next.view === "radial" ? goIn(next, model) : next;
      }),
    [model, setNav],
  );

  const connectedSlugs = useMemo(
    () => new Set(selected ? model.neighborsOf(selected) : []),
    [model, selected],
  );
  const entry = useMemo(() => (selected ? model.entry(selected) : null), [model, selected]);
  const suggestedSlugs = useMemo(() => new Set(entry?.suggested ?? []), [entry]);
  const [onlySaved, setOnlySaved] = useState(false);
  const savedVizIds = useMemo(() => {
    const out = new Set<string>();
    if (nav.list === "saved") {
      for (const id of saved.items) {
        if (model.isDrawn(id)) out.add(id);
        else for (const n of model.neighborsOf(id)) if (model.isDrawn(n)) out.add(n);
      }
    } else if (nav.list === "map" && onlySaved) {
      for (const id of saved.items) if (model.isDrawn(id)) out.add(id);
    }
    return out;
  }, [model, nav.list, onlySaved, saved.items]);
  // A signal, watchlist or link type is not drawn: the items it is linked to stand for it.
  const standIns = useMemo(
    () => (entry && !model.isDrawn(entry.id) ? connectedSlugs : new Set<string>()),
    [connectedSlugs, entry, model],
  );
  const vizHighlights = entry ? standIns : savedVizIds;
  const openSignal = useMemo(
    () => (entry && [...(payload?.signals ?? []), ...(payload?.upcoming ?? [])].some((s) => s.id === entry.id) ? { id: entry.id, title: entry.title } : null),
    [entry, payload],
  );
  const heldInRadial = useMemo(() => {
    if (entry) return pinned ? [] : [...connectedSlugs];
    if (savedVizIds.size > 0) return [...savedVizIds];
    const layer = nav.shelf ? layers.find((l) => l.id === nav.layer) : undefined;
    const shelf = layer && shelvesOf(layer).find((s) => s.label === nav.shelf);
    return shelf ? shelf.cards.map((c) => c.id) : [];
  }, [connectedSlugs, entry, layers, nav.layer, nav.shelf, pinned, savedVizIds]);

  // Escape goes one step out: item, shelf, layer. The only place that handles it for the selection.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || arriving) return;
      if (!atTop(nav)) setNav((n) => goOut(n, model));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [arriving, model, nav, setNav]);

  // Where a search result lands. Also the source of its permalink, so both always agree.
  const destination = (doc: SearchDoc, from: Nav): Nav => {
    const to = doc.target;
    if (to.kind === "view") return showMap(openView(from, to.view), true);
    from = showMap(from, false);
    if (to.kind === "org") return { ...openLayer(from, null), org: to.slug };
    if (to.kind === "layer") return goIn(openLayer(from, to.layerId), model);
    return reveal(from, to.slug, model.placeOf(to.slug), model.listOf(to.slug));
  };

  const orgName = payload?.org?.name;
  useEffect(() => {
    if (orgName) document.title = [entry?.title, orgName, t("Map")].filter(Boolean).join(" · ");
  }, [entry, orgName, lang]);

  const setView = (view: ViewMode) => {
    withMap();
    setNav((n) => openView(n, view));
  };
  const toggleAsk = () => setNav((n) => ({ ...n, chat: !n.chat }));

  const { time } = useDivision();
  const hasSignals = model.signalsByDate.length > 0;
  /** A closed strip leaves no months chosen that nobody can see. */
  const toggleTime = (show: boolean) => {
    showTime(show);
    if (!show) setNav((n) => (n.period ? pickPeriod(n, null) : n));
  };

  // F is the fullscreen map and / the search, in every view.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (arriving || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (e.key === "/") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key.toLowerCase() === "f" && mapShows) {
        e.preventDefault();
        toggleFull();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [arriving, mapShows, toggleFull]);

  const thumb = useThumb<HTMLElement>();
  const viewSwitch = (
    <nav ref={thumb} aria-label={t("View")} className="segments relative inline-flex rounded-full border border-ink/15 bg-raised p-0.5 text-xs shrink-0">
      {(
        [
          ["layers", t("Isometric"), ""],
          ["radial", t("Radial"), ""],
          ["stack", t("Stack"), ""],
        ] as const
      ).map(([view, label, shown]) => (
        <button
          key={view}
          type="button"
          aria-pressed={viewMode === view}
          onClick={() => setView(view)}
          className={`still relative ${shown} px-3 py-0.5 rounded-full transition-colors ${
            viewMode === view ? "text-on-ink font-semibold" : "text-ink/70 hover:text-ink"
          }`}
        >
          {viewMode === view && <span aria-hidden="true" className="thumb bg-ink" />}
          {label}
          <Tick />
        </button>
      ))}
    </nav>
  );

  const tool = "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ink/15 bg-raised text-ink/75 hover:border-ink/35 hover:text-ink";
  /** What belongs to the drawing, in one row that stays in its place in every view */
  const mapBar = (
    <div className={`shrink-0 flex flex-wrap items-center justify-center gap-2 px-3 pt-3 md:flex-nowrap md:justify-end short:!pt-1 ${arriving ? "max-md:hidden md:invisible" : ""}`}>
      {hasHintRoom && (
        <p className="hidden min-w-0 flex-1 text-xs leading-snug text-ink/75 md:block">
          {viewMode === "radial"
            ? t("Point at a layer to see its links. Open it to follow them.")
            : t("Open a layer, or pick a dot to see what it touches.")}
        </p>
      )}
      {nav.layer && viewMode !== "radial" && (
        <button
          type="button"
          onClick={() => setNav((n) => openLayer(n, null))}
          className="shrink-0 rounded-full border border-ink/25 bg-ink/10 px-2.5 text-xs font-medium text-ink hover:bg-ink/20"
        >
          {t("← All layers")}
        </button>
      )}
      {viewSwitch}
      {hasSignals && (
        <button
          type="button"
          aria-label={t("Signals over time")}
          aria-expanded={time}
          onClick={() => toggleTime(!time)}
          className={`${tool} short:!hidden ${time ? "!border-ink/50 !text-ink" : ""}`}
        >
          <ChartNoAxesColumn size={14} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        aria-label={isFull ? t("Exit fullscreen") : t("Enter fullscreen")}
        aria-pressed={isFull}
        onClick={toggleFull}
        className={`${tool} max-md:hidden`}
      >
        {isFull ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
      </button>
      {/* The search of the header, which fullscreen hides */}
      {isFull && (
        <button type="button" aria-label={t("Search")} onClick={() => setSearchOpen(true)} className={`${tool} max-md:hidden`}>
          <Search size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const panelSwitch = (side: "cards" | "map") => {
    const hidden = panels === (side === "cards" ? "map" : "cards");
    const [Close, Open] = side === "cards" ? [PanelLeftClose, PanelLeftOpen] : [PanelRightClose, PanelRightOpen];
    const Icon = hidden ? Open : Close;
    return (
      <button
        type="button"
        aria-expanded={!hidden}
        aria-controls={side}
        aria-label={side === "cards" ? t("Sidebar") : t("Map")}
        onClick={() => showPanels(togglePanel(panels, side))}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink/75 hover:bg-ink/10 hover:text-ink"
      >
        <Icon size={17} aria-hidden="true" />
      </button>
    );
  };

  return (
    <LangContext.Provider value={langs}>
    <SeenProvider value={seen}>
    <SavedProvider value={saved}>
    {(welcomeHere || PRERENDER) && welcome && (
      <div
        className="leave"
        data-welcome={PRERENDER ? mapKey : undefined}
        data-leaving={arriving || PRERENDER ? undefined : ""}
        inert={!arriving}
      >
      <Arrival
        first={first}
        leaving={!arriving}
        welcome={welcome}
        back={back}
        org={payload?.org?.name ?? ""}
        about={payload?.edition === "public" ? payload.org?.summary : undefined}
        outside={!fromTalks(payload)}
        pages={pagesBehind(payload)}
        onPlayed={onPlayed}
        logo={payload?.logo}
        symbol={payload?.symbol}
        note={payload?.org?.door?.note}
        onDone={endWelcome}
      />
      </div>
    )}
    {/* A new language draws the app again, so no text of the old one stays. */}
    <div key={lang} inert={arriving} className="h-screen supports-[height:100dvh]:h-[100dvh] flex flex-col bg-ground text-ink overflow-hidden">
      <h1 className="sr-only">{payload?.org?.name ?? t("Map")}</h1>
      <p className="sr-only" aria-live="polite">
        {loading && !loadFailed
          ? t("Loading")
          : (entry?.title ?? layers.find((l) => l.id === nav.layer)?.title ?? "")}
      </p>
      <CommandPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        orgSlug={activeSlug}
        orgName={orgName ?? t("Map").toLowerCase()}
        docs={model.docs}
        onSelect={(doc) => {
          if (doc.target.kind === "view") withMap();
          setNav((n) => destination(doc, n));
        }}
        hrefFor={(doc) => hrefFor(destination(doc, nav))}
      />
      {/* Not on a phone: there the name opens the overview and the search is in the bottom bar. */}
      <header className="hidden md:flex items-center gap-3 px-4 py-2 short:!py-0.5 bg-ground border-b border-ink/10 shrink-0 min-w-0">
        {/* As wide as the sidebar, so no name can move what comes after it */}
        <div className="flex w-[var(--head)] items-center gap-3 text-xs font-semibold tracking-wide min-w-0">
          {panelSwitch("cards")}
          {!IS_STATIC && orgs.length > 0 ? (
            <>
            <OrgSymbol svg={payload?.symbol} />
            <select
              value={activeSlug}
              onChange={(e) => toOrg(e.target.value)}
              className="bg-ground border border-transparent hover:border-ink/15 focus:border-ink/30 rounded-md px-1.5 py-0.5 text-xs font-semibold tracking-wider uppercase text-ink cursor-pointer outline-none truncate min-w-0 max-w-full"
              aria-label="Select organization"
            >
              {orgs.map((o) => (
                <option key={o.slug} value={o.slug} className="bg-raised text-ink normal-case">
                  {o.name}
                </option>
              ))}
            </select>
            </>
          ) : payload || loadFailed ? (
            <MapSwitch name={payload?.org?.name || t("Map")} symbol={payload?.symbol} />
          ) : (
            <>
              <OrgSymbol />
              <span className="sk h-2.5 w-32 rounded" aria-hidden="true" />
            </>
          )}
        </div>

        {seen.team && (
          <a
            href="/"
            className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-2.5 text-xs text-ink/75 hover:bg-ink/10 hover:text-ink"
          >
            {t("All maps")}
          </a>
        )}
        {IS_STATIC && <Updates />}

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label={t("Search")}
          aria-keyshortcuts="Meta+K Control+K"
          className={`inline-flex items-center justify-center gap-2 h-8 px-2.5 xl:px-3 rounded-full border border-ink/15 bg-raised text-xs text-ink/75 hover:border-ink/35 hover:text-ink shrink-0 ml-auto xl:w-56 xl:justify-start`}
        >
          <Search size={14} aria-hidden="true" />
          <span className="hidden xl:inline">{t("Search")}</span>
          <kbd className="ml-auto hidden xl:inline font-sans text-[11px] text-ink/65">
            {SHORTCUT_LABEL}
          </kbd>
        </button>

        <LangSwitch />
        <ThemeSwitch />

        <button
          type="button"
          aria-expanded={asking}
          aria-controls="review"
          onClick={toggleAsk}
          className={`inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-xs transition-colors ${
            asking ? "border-ink/50 bg-ink/10 text-ink" : "border-ink/15 bg-raised text-ink/75 hover:border-ink/35 hover:text-ink"
          }`}
        >
          <MessageCircle size={14} aria-hidden="true" />
          {t("Ask")}
          {pendingCount > 0 && <Count n={pendingCount} />}
        </button>

        {panelSwitch("map")}
      </header>

      {/* 3-Pane Body: Left Ontology | Center Radial/Isometric/Stack | Optional Right: Ask */}
      <div
        data-review={asking && !arriving ? "" : undefined}
        className="panes relative flex-1 min-h-0"
      >
        {/* The cards: a screen of its own on a phone, the left column from md up */}
        <aside
          aria-label={t("Map explorer")}
          id="cards"
          data-page=""
          {...lightHandlers}
          className={`pane-cards bg-ground flex flex-col max-md:absolute max-md:inset-0 max-md:overflow-y-auto max-md:overscroll-contain md:min-h-0 md:border-r md:border-ink/10 ${
            nav.onMap || arriving ? "max-md:invisible" : ""
          }`}
        >
          <Sidebar
            model={model}
            loading={loading}
            loadFailed={loadFailed}
            nav={nav}
            go={setNav}
            popped={popped}
            onWelcome={hasWelcome ? replay : undefined}
            onlySaved={onlySaved}
            onOnlySaved={setOnlySaved}
            local={
              IS_STATIC ? undefined : { onLogMeasure: handleLogMeasure }
            }
          />
        </aside>

        {/* Center: Smooth Radial <-> Layers transition over the exact same ontology */}
        <main
          id="map"
          ref={mapRef}
          aria-label={t("Map")}
          className={`pane-map min-w-0 min-h-0 flex flex-col md:relative md:h-full overflow-hidden bg-ground ${
            // In the welcome of a phone it has the room between the bar at the top and the words (Arrival.tsx).
            arriving
              ? "max-md:fixed max-md:inset-x-0 max-md:top-[calc(env(safe-area-inset-top)+4.5rem)] max-md:bottom-[var(--welcome,50%)]"
              : "max-md:absolute max-md:inset-0"
          } ${
            // Hidden, not removed: the canvas keeps its size and its state.
            nav.onMap || arriving ? "" : "max-md:invisible"
          }`}
        >
          {/* It changes the drawing and nothing else, so it stands with the drawing */}
          {mapBar}
          <div className="relative flex-1 min-h-0">
          <Guard resetKey={`${viewMode}:${placeKey(nav)}`} onReset={() => setNav((n) => openLayer(n, null))}>
          <div
            inert={viewMode !== "radial"}
            data-on={viewMode === "radial" ? "" : undefined}
            className="view absolute inset-0"
          >
            {atlas.nodes.length > 0 && (viewsReady || viewMode === "radial") ? (
              <div className="h-full arrive-view">
              <LitAtlas
                key={activeSlug}
                nodes={atlas.nodes}
                rings={atlas.rings}
                groups={atlas.groups}
                extraEdges={atlas.extraEdges}
                lenses={atlas.lenses}
                compassMode="groups"
                overviewLabels="groups"
                groupsMode="select"
                restingEdgeAlpha={0.04}
                zoomOnGroupSelect
                groupLinks
                callouts={model.callouts}
                fullViewport
                hideSidebar
                topBar={false}
                shortcuts={viewMode === "radial"}
                paused={viewMode !== "radial" || !mapShows}
                title={payload?.org?.name ?? activeSlug}
                translate={t}
                groupsTabLabel={t("Layers")}
                subtitle={t("Point at a layer to see its links. Open it to follow them.")}
                searchPlaceholder={t("Search the map…")}
                canvasAriaLabel={t("Radial map of the organization")}
                initialSlug={pinned ?? undefined}
                initialGroup={nav.group ?? undefined}
                controlledPinnedSlug={pinned}
                controlledGroup={nav.group}
                onPinnedChange={handlePinned}
                onGroupChange={handleGroup}
                held={heldInRadial}
                heldFrom={openSignal?.title}
              />
              <RadialLegend />
              </div>
            ) : (
              <div className="arrive-late h-full flex items-center justify-center text-xs text-ink/65">
                {loadFailed ? "" : t("Loading…")}
              </div>
            )}
          </div>

          <div
            inert={viewMode !== "layers"}
            data-on={viewMode === "layers" ? "" : undefined}
            className="view absolute inset-0"
          >
            <LayersView
              visible={viewMode === "layers" && mapShows}
              watched={arriving}
              loading={loading}
              layers={layers}
              selectedSlug={selected}
              connectedSlugs={connectedSlugs}
              highlightedNodeIds={vizHighlights}
              signal={openSignal}
              focusedLayerId={nav.layer}
              focusedShelf={nav.shelf}
              suggestedSlugs={suggestedSlugs}
              onFocusLayer={(id) => setNav((n) => goIn(openLayer(n, id), model))}
              onFocusShelf={(shelf) => setNav((n) => (shelf ? goIn(openShelf(n, shelf), model) : openShelf(n, null)))}
              onSelectNode={select}
            />
          </div>

          <div
            inert={viewMode !== "stack"}
            data-on={viewMode === "stack" ? "" : undefined}
            className="view absolute inset-0"
          >
            {(viewsReady || viewMode === "stack") && (
            <StackView
              loading={loading}
              layers={layers}
              selectedSlug={selected}
              connectedSlugs={connectedSlugs}
              highlightedNodeIds={vizHighlights}
              suggestedSlugs={suggestedSlugs}
              focusedLayerId={nav.layer}
              focusedShelf={nav.shelf}
              onFocusShelf={(id, shelf) => setNav((n) => (shelf ? goIn(openShelf(openLayer(n, id), shelf), model) : openShelf(n, null)))}
              onFocusLayer={(id) => setNav((n) => goIn(openLayer(n, id), model))}
              onSelectNode={select}
            />
            )}
          </div>

          </Guard>
          <MapPeek
            model={model}
            nav={nav}
            onOpen={() => {
              // The cards are outside the fullscreen map.
              if (isFull) toggleFull();
              if (wide) showPanels("both");
              else setNav((n) => showMap(n, false));
            }}
          />
          </div>
          {/* The welcome needs all of the small map on a phone; on a wide screen the strip keeps its place. */}
          <div className={arriving ? "max-md:hidden md:invisible" : ""}>
            {time && <TimeStrip
              model={model}
              period={nav.period}
              quiet={arriving || nav.node !== null}
              onPeriod={(period) => setNav((n) => pickPeriod(n, period))}
              onList={() => {
                if (wide && panels === "map") showPanels("both");
                if (isFull) toggleFull();
                setNav((n) => showMap(openList(n, "signals"), false));
              }}
              onClose={() => toggleTime(false)}
            />}
          </div>
        </main>
        {!arriving && <SideDivider />}

        {/* Right: ask the map. In the local dashboard the proposals of agents wait above it. */}
        {asking && !arriving && (
          <AskPane
            key={payload?.org?.id}
            model={model}
            onOpen={(id) => {
              // On a phone the pane covers the item it opens.
              if (!wide) toggleAsk();
              open(id);
            }}
            onClose={toggleAsk}
          >
            {pendingCount > 0 && (
              <div className="space-y-2 pb-3 border-b border-ink/10">
                <div className="font-mono text-[11px] uppercase tracking-wider text-ink/75">
                  Pending Proposals <Count n={pendingCount} />
                </div>
                {pendingProposals.map((prop) =>
                  prop.items
                    .filter((i) => i.triage.status === "pending")
                    .map((item) => {
                      const label = String(
                        item.value.title ??
                          item.value.impact_summary ??
                          item.value.org_context ??
                          item.path,
                      );
                      return (
                        <div
                          key={`${prop.id}:${item.item_id}`}
                          className="p-2.5 rounded border border-ink/15 bg-raised space-y-1.5"
                        >
                          <div className="text-[11px] font-mono text-ink/65">
                            {item.entity_type === "node" ? (item.op === "update" ? "Change to map item" : "New map item") : item.entity_type}{" "}
                            · {prop.skill}
                          </div>
                          <div className="text-xs text-ink leading-snug">{label}</div>
                          {item.entity_type === "node" && <MapItemDetail value={item.value} />}
                          <div className="flex gap-1.5 pt-0.5">
                            <button
                              type="button"
                              aria-label={`Accept: ${label}`}
                              onClick={() => handleTriage(prop.id, item.item_id, "accept")}
                              className="flex-1 px-2 rounded bg-ink text-on-ink text-xs font-semibold"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              aria-label={`Dismiss: ${label}`}
                              onClick={() => handleTriage(prop.id, item.item_id, "dismiss")}
                              className="flex-1 px-2 rounded border border-stuck/40 text-stuck text-xs"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      );
                    }),
                )}
              </div>
            )}
          </AskPane>
        )}
        {asking && !arriving && <ReviewDivider />}
      </div>
      <PhoneBar nav={nav} go={setNav} onSearch={() => setSearchOpen(true)} onAsk={toggleAsk} />
    </div>
    </SavedProvider>
    </SeenProvider>
    </LangContext.Provider>
  );
}