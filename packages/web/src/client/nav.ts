import { type Period, parsePeriod, periodText } from "./time";

/**
 * Where the reader is. One object, so the sidebar, every view and the URL cannot disagree.
 * Pure functions, no React: every move is `Nav -> Nav`.
 */

export type ViewMode = "radial" | "layers" | "stack";

export interface Nav {
  org: string | null;
  view: ViewMode;
  /** Which list the sidebar shows when no item is open */
  list: "overview" | "map" | "signals" | "docs" | "verify" | "saved";
  /** On a phone the map is a screen of its own. Wider screens always show it and ignore this. */
  onMap: boolean;
  layer: string | null;
  shelf: string | null;
  /** Open arc of the radial view. An arc is a layer. */
  group: string | null;
  /** The open cards, outermost first: each one unfolded inside the one before it */
  trail: Step[];
  /** The innermost open card, always the last of `trail`. It is what the canvas selects. */
  node: string | null;
  /** The months that are chosen in the strip under the map. It stays while cards open and close. */
  period: Period | null;
  /** The section of the page of this map whose signals the list shows: the same part, seen from the map */
  subject: string | null;
  archived: boolean;
  chat: boolean;
}

export interface Place {
  layer: string;
  shelf: string | null;
}

/** One open card: an item, also a signal, a KPI, a watchlist or a link type */
export interface Step {
  id: string;
  /** The section whose row unfolds, as one item can be in several. Null until the sidebar has found one. */
  at: string | null;
  /** Where it sits on the map: null for a signal or a link type, undefined until the data is there */
  home?: Place | null;
}

/** The section of a card that no list on the page holds. It shows where reading starts. */
export const GUEST = "guest";

/** Arcs used to be one per class. Old links still name those. */
const OLD_GROUPS: Record<string, Place> = {
  team_and_areas: { layer: "human", shelf: null },
  offering: { layer: "capabilities", shelf: "OFFERINGS" },
  capability: { layer: "capabilities", shelf: "CAPABILITIES" },
  process: { layer: "capabilities", shelf: "PROCESSES" },
  resource: { layer: "resources", shelf: null },
  customer: { layer: "customers", shelf: null },
  channel: { layer: "ecosystem", shelf: "CHANNELS" },
  player: { layer: "ecosystem", shelf: "COMPETITORS & PLAYERS" },
  context: { layer: "ecosystem", shelf: "MACRO CONTEXT" },
};

/** Shelves that were renamed, and the few that links once named in the language of the map. */
const OLD_SHELVES: Record<string, string> = {
  "OM / KPIS": "KPIS",
  "NEEDS BASELINE": "KPIS WITHOUT A VALUE",
  DESAFIOS: "CHALLENGES",
  "PERGUNTAS ESTRATÉGICAS": "STRATEGIC QUESTIONS",
  "KPIS SEM VALOR AINDA": "KPIS WITHOUT A VALUE",
  VÄLJAKUTSED: "CHALLENGES",
  "STRATEEGILISED KÜSIMUSED": "STRATEGIC QUESTIONS",
  TULEMUSNÄITAJAD: "KPIS",
  "VÄÄRTUSETA TULEMUSNÄITAJAD": "KPIS WITHOUT A VALUE",
};

const scope = (nav: Nav, layer: string | null, shelf: string | null): Nav => ({
  ...nav,
  // Closing a layer that was not open, as a tap beside the map does, does not leave the overview.
  list: layer || nav.list !== "overview" ? "map" : "overview",
  layer,
  shelf,
  group: layer,
  trail: [],
  node: null,
});

export const openLayer = (nav: Nav, layer: string | null): Nav => scope(nav, layer, null);

export const openShelf = (nav: Nav, shelf: string | null): Nav => scope(nav, nav.layer, shelf);

export const openPlace = (nav: Nav, place: Place): Nav => scope(nav, place.layer, place.shelf);

export const openList = (nav: Nav, list: Nav["list"]): Nav => ({ ...scope(nav, null, null), list });

/** Unfolds a chain of cards in the list that shows now. */
export function openTrail(nav: Nav, trail: Step[]): Nav {
  const last = trail[trail.length - 1];
  if (!last) return nav;
  // The canvas keeps a layer open when one is, and moves to the one the innermost item is in.
  // The radial view closes its own arc when it jumps to an item, so `group` is left to it.
  const layer = nav.view !== "radial" && nav.layer && last.home ? last.home.layer : null;
  const shelf = layer && layer === nav.layer && nav.shelf === last.home?.shelf ? nav.shelf : null;
  return { ...nav, trail, node: last.id, layer, shelf };
}

/** Shows an item where it lives: for the canvas, the search and a link, which have no row to unfold. */
export const reveal = (nav: Nav, id: string, home: Place | null, list: Nav["list"]): Nav =>
  openTrail({ ...nav, list }, [{ id, at: null, home }]);

/** Folds every card from `depth` on. With none left, the list stays as it was around them. */
export function foldTo(nav: Nav, depth: number): Nav {
  if (depth > 0) return openTrail(nav, nav.trail.slice(0, depth));
  const home = nav.trail[0]?.home;
  return nav.list === "map" && home ? openPlace(nav, home) : openList(nav, nav.list);
}

/** The sidebar found the row of a card that was opened by its id alone. */
export const claim = (nav: Nav, depth: number, at: string): Nav => ({
  ...nav,
  trail: nav.trail.map((s, i) => (i === depth ? { ...s, at } : s)),
});

/** The layer and shelf the sidebar unfolds: around the outermost open card, or the focused ones. */
export const unfoldedPlace = (nav: Nav): { layer: string | null; shelf: string | null } =>
  nav.trail[0]?.home ?? { layer: nav.layer, shelf: nav.shelf };

export const openView = (nav: Nav, view: ViewMode): Nav => ({
  ...nav,
  view,
  group: nav.node ? nav.group : nav.layer,
});

/** A chosen period takes the light of the map, so an open card closes. */
export const pickPeriod = (nav: Nav, period: Period | null): Nav => ({ ...(period && nav.node ? closeNode(nav) : nav), period });

/** The signals of one section, as a list. Null shows all of them. */
export const pickSubject = (nav: Nav, subject: string | null): Nav => ({ ...openList(nav, "signals"), subject });

/** Between the cards and the map, on a phone. What is open stays open. */
export const showMap = (nav: Nav, onMap: boolean): Nav => (nav.onMap === onMap ? nav : { ...nav, onMap });

/** Nothing selected, as a tap beside the items does. In the radial view that is the layer of the open arc. */
export const closeNode = (nav: Nav): Nav => {
  if (nav.list !== "map") return openList(nav, nav.list);
  return { ...nav, trail: [], node: null, layer: nav.layer ?? (nav.view === "radial" ? nav.group : null) };
};

/**
 * The radial view reports its own arc; an echo of what we set changes nothing. It opens the arc of
 * an item it jumps to, so a drawn item stays open: the view says itself when that one closes.
 */
export function pickGroup(nav: Nav, group: string | null, isDrawn: (id: string) => boolean): Nav {
  if (group === nav.group) return nav;
  // The radial view also follows along while hidden. It must not move the open view.
  if (nav.view !== "radial") return { ...nav, group };
  const keep = !group || (nav.node !== null && isDrawn(nav.node));
  return {
    ...nav,
    group,
    layer: group,
    shelf: null,
    trail: keep ? nav.trail : [],
    node: keep ? nav.node : null,
    list: group && !keep ? "map" : nav.list,
  };
}

/** One step out: the innermost card, the one around it, shelf, layer, period, list. The same object when already at the top. */
export function up(nav: Nav): Nav {
  if (nav.trail.length > 0) return foldTo(nav, nav.trail.length - 1);
  if (nav.shelf) return openShelf(nav, null);
  if (nav.layer || nav.group) return openLayer(nav, null);
  if (nav.period) return pickPeriod(nav, null);
  if (nav.list === "signals" && nav.subject) return pickSubject(nav, null);
  if (nav.list !== "overview") return openList(nav, "overview");
  return nav;
}

interface Contents {
  shelvesIn: (layer: string) => string[];
  idsIn: (p: Place) => string[];
}

const only = (list: string[]) => (list.length === 1 ? list[0]! : null);

/** After a layer or shelf opened: when it holds one thing, that opens too, so no press shows a list of one. */
export function goIn(nav: Nav, { shelvesIn, idsIn }: Contents): Nav {
  if (!nav.layer || nav.node) return nav;
  const shelf = nav.shelf ?? only(shelvesIn(nav.layer));
  if (!shelf) return nav;
  const home = { layer: nav.layer, shelf };
  const id = only(idsIn(home));
  const open = nav.shelf ? nav : openShelf(nav, shelf);
  return id ? openTrail(open, [{ id, at: null, home }]) : open;
}

/** One step out, past every level that `goIn` opened on the way in. */
export function goOut(nav: Nav, { shelvesIn, idsIn }: Contents): Nav {
  let next = up(nav);
  if (next.layer && next.shelf && !next.node && only(idsIn({ layer: next.layer, shelf: next.shelf }))) next = up(next);
  if (next.layer && !next.shelf && !next.node && only(shelvesIn(next.layer))) next = up(next);
  return next;
}

export const atTop = (nav: Nav) => up(nav) === nav;

interface Known {
  hasLayer: (id: string) => boolean;
  hasShelf: (p: Place) => boolean;
  placeOf: (id: string) => Place | null;
  listOf: (id: string) => Nav["list"];
}

/** Fits a place from a link to the data: drops a layer or shelf that is gone, and finds where each card lives. */
export function settle(nav: Nav, known: Known): Nav {
  if (nav.layer && !known.hasLayer(nav.layer)) return { ...nav, layer: null, shelf: null, group: null };
  if (nav.shelf && (!nav.layer || !known.hasShelf({ layer: nav.layer, shelf: nav.shelf }))) {
    return { ...nav, shelf: null };
  }
  if (nav.trail.some((s) => s.home === undefined)) {
    const trail = nav.trail.map((s) => ({ ...s, home: known.placeOf(s.id) }));
    const list = nav.list === "map" && !trail[0]!.home ? known.listOf(trail[0]!.id) : nav.list;
    return { ...nav, trail, list };
  }
  return nav;
}

const VIEW_SEGS: Record<string, ViewMode> = {
  radial: "radial",
  stack: "stack",
  isometric: "layers",
  layers: "layers",
};
const KEYS = new Set(["layer", "shelf", "group", "node"]);
const isKeyword = (s: string) => s in VIEW_SEGS || KEYS.has(s) || s === "chat" || s === "overview" || s === "map" || s === "signals" || s === "docs" || s === "verify" || s === "saved";

/** A hand-edited URL may hold a broken escape; show it as it is instead of failing. */
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function parseUrl(pathname: string, search: string, prefix = ""): Nav {
  const params = new URLSearchParams(search);
  const path = prefix && pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname;
  const segs = path.split("/").filter(Boolean).map(decode);
  const nav: Nav = {
    org: params.get("org") || null,
    view: VIEW_SEGS[params.get("view") ?? ""] ?? "layers",
    list: "overview",
    onMap: params.get("map") === "1",
    layer: params.get("layer") || null,
    shelf: params.get("shelf") || null,
    group: params.get("group") || null,
    trail: params.getAll("node").filter(Boolean).map((id) => ({ id, at: null })),
    node: null,
    period: parsePeriod(params.get("period")),
    subject: params.get("subject") || null,
    archived: params.get("archived") === "1",
    chat: params.get("chat") === "1",
  };
  let i = 0;
  let named = false;
  if (segs[0] && !isKeyword(segs[0])) nav.org = segs[i++]!;
  while (i < segs.length) {
    const key = segs[i++]!;
    const value = segs[i];
    if (key in VIEW_SEGS) nav.view = VIEW_SEGS[key]!;
    else if (key === "overview" || key === "map" || key === "signals" || key === "docs" || key === "verify" || key === "saved") {
      nav.list = key;
      named = true;
    }
    else if (key === "chat") nav.chat = true;
    else if (KEYS.has(key) && value) {
      if (key === "node") nav.trail.push({ id: value, at: null });
      else nav[key as "layer" | "shelf" | "group"] = value;
      i++;
    }
  }
  nav.node = nav.trail[nav.trail.length - 1]?.id ?? null;
  if (nav.shelf) nav.shelf = OLD_SHELVES[nav.shelf] ?? nav.shelf;
  if (nav.group && !nav.layer && !nav.node) {
    const place = OLD_GROUPS[nav.group];
    nav.layer = place?.layer ?? nav.group;
    nav.shelf = place?.shelf ?? null;
  }
  if (!named && nav.list === "overview" && (nav.layer || nav.node)) nav.list = "map";
  nav.group = nav.node ? null : nav.layer;
  return nav;
}

export function buildUrl(nav: Nav, prefix = ""): string {
  const segs: string[] = [];
  if (nav.org) segs.push(encodeURIComponent(nav.org));
  if (nav.view !== "layers") segs.push(nav.view);
  // An open layer or item says by itself that this is the map.
  const implied = nav.layer || nav.node ? "map" : "overview";
  if (nav.list !== implied) segs.push(nav.list);
  // The radial view opens the arc of an item by itself, so the item alone names the place.
  const arcIsImplied = nav.view === "radial" && nav.node;
  for (const key of ["layer", "shelf"] as const) {
    const value = nav[key];
    if (value && !arcIsImplied) segs.push(key, encodeURIComponent(value));
  }
  for (const { id } of nav.trail) segs.push("node", encodeURIComponent(id));
  if (nav.chat) segs.push("chat");
  const path = `${prefix}/${segs.join("/")}`.replace(/\/+/g, "/");
  const flags = [nav.period && `period=${periodText(nav.period)}`, nav.list === "signals" && nav.subject && `subject=${encodeURIComponent(nav.subject)}`, nav.archived && "archived=1", nav.onMap && "map=1"].filter(Boolean).join("&");
  return flags ? `${path}?${flags}` : path;
}

/** Names one place in the sidebar, whatever the view. */
export const placeKey = (nav: Nav) =>
  [nav.org, nav.list, nav.layer, nav.shelf, ...nav.trail.map((s) => s.id)].map((x) => x ?? "").join("|");
