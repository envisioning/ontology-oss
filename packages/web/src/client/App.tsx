import { MapItemDetail } from "./MapItemDetail";
import { Search } from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommandPalette, SHORTCUT_LABEL } from "./CommandPalette";
import { Guard } from "./Guard";
import { INTRO_MS, LayersView } from "./LayersView";
import { LitAtlas } from "./LitAtlas";
import { MapPeek, PhoneBar } from "./PhoneBar";
import { RadialLegend } from "./RadialLegend";
import { Sidebar } from "./Sidebar";
import { OrgSymbol } from "./Symbol";
import { StackView } from "./StackView";
import type { RadialAtlasNode } from "../radial-atlas/types";
import { lightHandlers } from "./light";
import { buildModel } from "./model";
import {
  type Nav,
  type ViewMode,
  atTop,
  closeNode,
  openLayer,
  openList,
  openShelf,
  openView,
  pickGroup,
  placeKey,
  reveal,
  settle,
  showMap,
  up,
} from "./nav";
import { latestMeasures } from "./ontology-layers";
import type { OrgGraphPayload, OrgSummary } from "./payload";
import type { SearchDoc } from "./search-index";
import { shelvesOf } from "./shelves";
import { hrefFor, useNav } from "./use-nav";

const IS_STATIC = import.meta.env.VITE_STATIC_MODE === "1";

/** Public slug of a static build (`/datacenter/`), which can differ from the org's own slug. */
const STATIC_SLUG = (() => {
  const slug = import.meta.env.BASE_URL.replace(/^\/|\/$/g, "");
  return IS_STATIC && slug && slug !== "ontology" ? slug : null;
})();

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

export function App() {
  const { nav, setNav, popped } = useNav();
  const viewMode = nav.view;
  const activeSlug = nav.org ?? "";
  const showRightPane = nav.chat;
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [payload, setPayload] = useState<OrgGraphPayload | null>(BOOT_PAYLOAD);
  const [loadFailed, setLoadFailed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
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
        setNav((n) => ({ ...n, org: STATIC_SLUG ?? data.slug ?? n.org }));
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
    [nav.archived, orgs, payload],
  );
  const { atlas, layers } = model;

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
      `Log "${m.label}" (${m.unit}):`,
      m.value === null ? "" : String(m.value),
    );
    if (nextVal === null || nextVal.trim() === "" || Number.isNaN(Number(nextVal))) return;
    const res = await getJson(`/api/orgs/${activeSlug}/measures`, {
      metric: m.metric,
      label: m.label,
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
    (group: string | null) => setNav((n) => pickGroup(n, group, model.isDrawn)),
    [model, setNav],
  );

  const connectedSlugs = useMemo(
    () => new Set(selected ? model.neighborsOf(selected) : []),
    [model, selected],
  );
  const entry = useMemo(() => (selected ? model.entry(selected) : null), [model, selected]);
  const suggestedSlugs = useMemo(() => new Set(entry?.suggested ?? []), [entry]);
  // A signal, watchlist or link type is not drawn: the items it is linked to stand for it.
  const standIns = useMemo(
    () => (entry && !model.isDrawn(entry.id) ? connectedSlugs : new Set<string>()),
    [connectedSlugs, entry, model],
  );
  const heldInRadial = useMemo(() => {
    if (entry) return pinned ? [] : [...connectedSlugs];
    const layer = nav.shelf ? layers.find((l) => l.id === nav.layer) : undefined;
    const shelf = layer && shelvesOf(layer).find((s) => s.label === nav.shelf);
    return shelf ? shelf.cards.map((c) => c.id) : [];
  }, [connectedSlugs, entry, layers, nav.layer, nav.shelf, pinned]);

  // Escape goes one step out: item, shelf, layer. The only place that handles it for the selection.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (!atTop(nav)) setNav(up);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nav, setNav]);

  // Where a search result lands. Also the source of its permalink, so both always agree.
  const destination = (doc: SearchDoc, from: Nav): Nav => {
    const t = doc.target;
    if (t.kind === "view") return showMap(openView(from, t.view), true);
    from = showMap(from, false);
    if (t.kind === "org") return { ...openLayer(from, null), org: t.slug };
    if (t.kind === "layer") return openLayer(from, t.layerId);
    return reveal(from, t.slug, model.placeOf(t.slug), model.listOf(t.slug));
  };

  const orgName = payload?.org?.name;
  useEffect(() => {
    if (orgName) document.title = [entry?.title, orgName, "Ontology"].filter(Boolean).join(" · ");
  }, [entry, orgName]);

  const setView = (view: ViewMode) => setNav((n) => openView(n, view));
  const canReview = !IS_STATIC && (pendingCount > 0 || showRightPane);
  const toggleReview = () => setNav((n) => ({ ...n, chat: !n.chat }));

  const viewSwitch = (look: string) => (
    <nav aria-label="View" className={`${look} rounded-full border border-white/15 bg-[#1e1f27] p-0.5 text-xs shrink-0`}>
      {(
        [
          ["layers", "Isometric", ""],
          ["radial", "Radial", ""],
          // On a phone the cards above the map already are the stack.
          ["stack", "Stack", viewMode === "stack" ? "" : "hidden md:block"],
        ] as const
      ).map(([view, label, shown]) => (
        <button
          key={view}
          type="button"
          aria-pressed={viewMode === view}
          onClick={() => setView(view)}
          className={`${shown} px-3 py-0.5 rounded-full transition-colors ${
            viewMode === view ? "bg-white text-black font-semibold" : "text-white/70 hover:text-white"
          }`}
        >
          {label}
        </button>
      ))}
    </nav>
  );

  return (
    <div className="h-screen supports-[height:100dvh]:h-[100dvh] flex flex-col bg-[#16171d] text-white overflow-hidden">
      <h1 className="sr-only">{payload?.org?.name ?? "Ontology"}</h1>
      <p className="sr-only" aria-live="polite">
        {loading && !loadFailed
          ? "Loading"
          : (entry?.title ?? layers.find((l) => l.id === nav.layer)?.title ?? "")}
      </p>
      <CommandPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        orgSlug={activeSlug}
        orgName={orgName ?? "ontology"}
        docs={model.docs}
        onSelect={(doc) => setNav((n) => destination(doc, n))}
        hrefFor={(doc) => hrefFor(destination(doc, nav))}
      />
      {/* Not on a phone: there the name opens the overview and the search is in the bottom bar. */}
      <header className="hidden md:flex items-center gap-3 px-4 py-2 bg-[#16171d] border-b border-white/10 shrink-0 min-w-0">
        {/* As wide as the sidebar, so the view switch starts at the stage and no name can move it */}
        <div className="flex w-[calc(var(--side)-28px)] items-center gap-2 text-xs font-semibold tracking-wide min-w-0">
          <OrgSymbol svg={payload?.symbol} />
          {!IS_STATIC && orgs.length > 0 ? (
            <select
              value={activeSlug}
              onChange={(e) => toOrg(e.target.value)}
              className="bg-[#16171d] border border-transparent hover:border-white/15 focus:border-white/30 rounded-md px-1.5 py-0.5 text-xs font-semibold tracking-wider uppercase text-white cursor-pointer outline-none truncate min-w-0 max-w-full"
              aria-label="Select organization"
            >
              {orgs.map((o) => (
                <option key={o.slug} value={o.slug} className="bg-[#1e1f27] text-white normal-case">
                  {o.name}
                </option>
              ))}
            </select>
          ) : payload || loadFailed ? (
              <span className="truncate arrive">
                {payload?.org?.name || "Ontology"}
              </span>
            ) : (
              <span className="sk h-2.5 w-32 rounded" aria-hidden="true" />
          )}
        </div>

        {viewSwitch("inline-flex")}

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Search"
          aria-keyshortcuts="Meta+K Control+K"
          className={`inline-flex items-center justify-center gap-2 h-8 px-3 rounded-full border border-white/15 bg-[#1e1f27] text-xs text-white/75 hover:border-white/35 hover:text-white shrink-0 ${
            canReview ? "" : "ml-auto w-56 justify-start"
          }`}
        >
          <Search size={14} aria-hidden="true" />
          <span>Search</span>
          <kbd className="ml-auto font-sans text-[11px] text-white/65">
            {SHORTCUT_LABEL}
          </kbd>
        </button>

        {canReview && (
          <div className="flex ml-auto items-center gap-1.5">
            <button
              type="button"
              aria-expanded={showRightPane}
              onClick={toggleReview}
              className={`text-xs px-2.5 py-1 rounded-full transition-colors ${
                pendingCount > 0 && !showRightPane
                  ? "bg-[#1e1f27] border border-white/75 text-white hover:border-white font-medium"
                  : "bg-[#1e1f27] border border-white/15 hover:border-white/35 text-white/80"
              }`}
            >
              {showRightPane ? "Hide review" : `Review proposals (${pendingCount})`}
            </button>
          </div>
        )}
      </header>

      {/* 3-Pane Body: Left Ontology | Center Radial/Isometric/Stack | Optional Right Review */}
      <div
        className={`relative flex-1 min-h-0 md:grid ${
          !IS_STATIC && showRightPane
            ? "md:grid-cols-[var(--side)_1fr_290px]"
            : "md:grid-cols-[var(--side)_1fr]"
        }`}
      >
        {/* The cards: a screen of its own on a phone, the left column from md up */}
        <aside
          aria-label="Ontology explorer"
          data-page=""
          {...lightHandlers}
          className={`bg-[#16171d] flex flex-col max-md:absolute max-md:inset-0 max-md:overflow-y-auto max-md:overscroll-contain md:min-h-0 md:border-r md:border-white/10 ${
            nav.onMap ? "max-md:invisible" : ""
          }`}
        >
          <Sidebar
            model={model}
            loading={loading}
            loadFailed={loadFailed}
            nav={nav}
            go={setNav}
            popped={popped}
            local={
              IS_STATIC ? undefined : { onLogMeasure: handleLogMeasure }
            }
          />
          {canReview && (
            <div className="md:hidden border-t border-white/10 p-3 space-y-2 bg-[#16171d] shrink-0">
              <button
                type="button"
                onClick={toggleReview}
                className={`w-full text-xs px-2.5 py-1.5 rounded-full transition-colors ${
                  pendingCount > 0 && !showRightPane
                    ? "bg-[#1e1f27] border border-white/75 text-white font-medium"
                    : "bg-[#1e1f27] border border-white/15 text-white/80"
                }`}
              >
                {showRightPane ? "Hide review" : `Review proposals (${pendingCount})`}
              </button>
            </div>
          )}
        </aside>

        {/* Center: Smooth Radial <-> Layers transition over the exact same ontology */}
        <main
          aria-label="Map"
          className={`min-w-0 min-h-0 flex flex-col max-md:absolute max-md:inset-0 md:relative md:h-full overflow-hidden bg-[#16171d] ${
            // Hidden, not removed: the canvas keeps its size and its state.
            nav.onMap ? "" : "max-md:invisible"
          }`}
        >
          <div className="md:hidden shrink-0 flex justify-center pt-3">{viewSwitch("inline-flex")}</div>
          <div className="relative flex-1 min-h-0">
          <Guard resetKey={`${viewMode}:${placeKey(nav)}`} onReset={() => setNav((n) => openLayer(n, null))}>
          <div
            inert={viewMode !== "radial"}
            className={`absolute inset-0 transition-all duration-300 ease-out ${
              viewMode === "radial"
                ? "opacity-100 scale-100 pointer-events-auto"
                : "opacity-0 scale-95 pointer-events-none"
            }`}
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
                shortcuts={viewMode === "radial"}
                title={payload?.org?.name ?? activeSlug}
                subtitle="Point at a layer to see its links. Open it to follow them."
                searchPlaceholder="Search ontology…"
                canvasAriaLabel="Organization ontology radial atlas"
                initialSlug={pinned ?? undefined}
                initialGroup={nav.group ?? undefined}
                controlledPinnedSlug={pinned}
                controlledGroup={nav.group}
                onPinnedChange={handlePinned}
                onGroupChange={handleGroup}
                held={heldInRadial}
              />
              <RadialLegend />
              </div>
            ) : (
              <div className="arrive-late h-full flex items-center justify-center text-xs text-white/65">
                {loadFailed ? "" : "Loading…"}
              </div>
            )}
          </div>

          <div
            inert={viewMode !== "layers"}
            className={`absolute inset-0 transition-all duration-300 ease-out ${
              viewMode === "layers"
                ? "opacity-100 translate-y-0 pointer-events-auto"
                : "opacity-0 translate-y-3 pointer-events-none"
            }`}
          >
            <LayersView
              loading={loading}
              layers={layers}
              selectedSlug={selected}
              connectedSlugs={connectedSlugs}
              highlightedNodeIds={standIns}
              focusedLayerId={nav.layer}
              focusedShelf={nav.shelf}
              suggestedSlugs={suggestedSlugs}
              onFocusLayer={(id) => setNav((n) => openLayer(n, id))}
              onFocusShelf={(shelf) => setNav((n) => openShelf(n, shelf))}
              onSelectNode={select}
            />
          </div>

          <div
            inert={viewMode !== "stack"}
            className={`absolute inset-0 transition-all duration-300 ease-out ${
              viewMode === "stack"
                ? "opacity-100 translate-y-0 pointer-events-auto"
                : "opacity-0 translate-y-3 pointer-events-none"
            }`}
          >
            {(viewsReady || viewMode === "stack") && (
            <StackView
              loading={loading}
              layers={layers}
              selectedSlug={selected}
              connectedSlugs={connectedSlugs}
              factsById={model.facts}
              typeOf={(id) => model.row(id).type}
              focusedLayerId={nav.layer}
              onFocusLayer={(id) => setNav((n) => openLayer(n, id))}
              onSelectNode={select}
            />
            )}
          </div>

          </Guard>

          </div>
          <MapPeek model={model} nav={nav} go={setNav} />
        </main>

        {/* Right Sidebar: Agent Proposals (Triage) */}
        {!IS_STATIC && showRightPane && (
        <aside aria-label="Review" className="fixed inset-y-0 right-0 z-40 w-[86vw] max-w-[320px] md:static md:z-auto md:w-auto md:max-w-none border-l border-white/10 bg-[#16171d] flex flex-col min-h-0 shadow-2xl md:shadow-none">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10 text-xs">
            <strong>Review</strong>
            {pendingCount > 0 ? (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-white text-black font-bold">
                {pendingCount} pending
              </span>
            ) : (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-[#1e1f27] border border-white/15 text-white/60">
                All clear
              </span>
            )}
            <button
              type="button"
              onClick={toggleReview}
              aria-label="Close review"
              className="md:hidden w-8 h-8 rounded-md border border-white/15 text-base leading-none"
            >
              ×
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            {pendingCount > 0 && (
              <div className="space-y-2 pb-3 border-b border-white/10">
                <div className="font-mono text-[11px] uppercase tracking-wider text-white/75">
                  Pending Proposals ({pendingCount})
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
                          className="p-2.5 rounded border border-white/15 bg-[#1e1f27] space-y-1.5"
                        >
                          <div className="text-[11px] font-mono text-white/65">
                            {item.entity_type === "node" ? (item.op === "update" ? "Change to map item" : "New map item") : item.entity_type}{" "}
                            · {prop.skill}
                          </div>
                          <div className="text-xs text-white leading-snug">{label}</div>
                          {item.entity_type === "node" && <MapItemDetail value={item.value} />}
                          <div className="flex gap-1.5 pt-0.5">
                            <button
                              type="button"
                              aria-label={`Accept: ${label}`}
                              onClick={() => handleTriage(prop.id, item.item_id, "accept")}
                              className="flex-1 px-2 rounded bg-white text-black text-xs font-semibold"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              aria-label={`Dismiss: ${label}`}
                              onClick={() => handleTriage(prop.id, item.item_id, "dismiss")}
                              className="flex-1 px-2 rounded border border-red-400/40 text-red-300 text-xs"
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
          </div>
        </aside>
        )}
      </div>
      <PhoneBar nav={nav} go={setNav} onSearch={() => setSearchOpen(true)} />
    </div>
  );
}