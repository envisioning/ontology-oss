import { CLASS_COLORS, LAYER, NEUTRAL } from "./palette";
import type {
  RadialAtlasExtraEdge,
  RadialAtlasGroup,
  RadialAtlasLens,
  RadialAtlasNode,
  RadialAtlasRing,
} from "../radial-atlas/types";
import type { LayerCard, OntologyLayerDef } from "./LayersView";
import type { MapNode, OrgGraphPayload } from "./payload";
import type { Relations } from "./relations";
import { t } from "./i18n";
import { sentenceCase } from "./search-index";
import { shelvesOf } from "./shelves";

/** A node of the company map that the views draw. */
export interface DrawnNode {
  id: string;
  title: string;
  /** Class, or team_and_areas for people and areas */
  group: string;
  typeLabel: string;
  color: string;
  /** 1 = no parent on the map */
  depth: number;
  active: boolean;
  raw: MapNode;
}

export const TEAM_TYPES = new Set(["person", "area", "people"]);

/** Which nodes of the company map are drawn. `buildLayers` puts them on the layers. */
export function drawnNodes(payload: OrgGraphPayload | null, showArchived = false): DrawnNode[] {
  const all = payload?.company_map?.nodes ?? [];
  const byId = new Map(all.map((n) => [n.id, n]));
  const depthOf = (id: string, visited = new Set<string>()): number => {
    const n = byId.get(id);
    if (!n?.part_of || !byId.has(n.part_of) || visited.has(id)) return 1;
    visited.add(id);
    return Math.min(3, 1 + depthOf(n.part_of, visited));
  };
  const hasNamedPeople = all.some((n) => n.type === "person");

  return [...byId.values()].flatMap((n) => {
    const cls = n.class || "resource";
    const type = n.type || cls;
    if (hasNamedPeople && type === "people") return [];
    // Steps show on the page of their process. Dormant clients have their own shelf.
    if (type === "process-step" || isDormantClient(n)) return [];
    const isArchivedOrTest =
      n.status === "archived" ||
      (n.summary ?? "").toLowerCase() === "archived" ||
      (n.title ?? "").toLowerCase().includes("delete me") ||
      type === "client-engagement";
    if (!showArchived && isArchivedOrTest) return [];
    const group = TEAM_TYPES.has(type) ? "team_and_areas" : cls;
    return {
      id: n.id,
      title: n.title || n.id,
      group,
      typeLabel: type.replaceAll("-", " "),
      color: CLASS_COLORS[group] ?? NEUTRAL,
      depth: depthOf(n.id),
      active: (n.signed ?? 0) > 0 || (n.pipeline ?? 0) > 0 || n.status === "active",
      raw: n,
    };
  });
}

export const isDormantClient = (n: MapNode) =>
  n.type === "client-organization" && (n.signed ?? 0) === 0 && (n.pipeline ?? 0) === 0;

/**
 * Distance from the centre says who controls it: us, shared, or the outside world. All three stay
 * on the outer part of the disc, so the links have the middle.
 */
const RADII = { internal: [0.56, 0.63], transversal: [0.71, 0.78], external: [0.86, 0.92] } as const;

const SHARED_SHELVES = new Set(["Channels", "Implications"]);

function boundaryOf(layerId: string, card: LayerCard): keyof typeof RADII {
  if (layerId === "ecosystem") return SHARED_SHELVES.has(card.shelf ?? "") ? "transversal" : "external";
  return layerId === "intent" || layerId === "customers" ? "transversal" : "internal";
}

/** Parents sit in the middle of their children, so branches fan outward and do not cross. */
function treeOrder(cards: LayerCard[], parentOf: (id: string) => string | null): LayerCard[] {
  const here = new Set(cards.map((c) => c.id));
  const roots: LayerCard[] = [];
  const children = new Map<string, LayerCard[]>();
  for (const c of cards) {
    const parent = parentOf(c.id);
    if (parent && here.has(parent)) children.set(parent, [...(children.get(parent) ?? []), c]);
    else roots.push(c);
  }
  const out = new Set<LayerCard>();
  const visited = new Set<string>();
  const walk = (c: LayerCard) => {
    if (visited.has(c.id)) return;
    visited.add(c.id);
    const kids = children.get(c.id) ?? [];
    const half = Math.floor(kids.length / 2);
    kids.slice(0, half).forEach(walk);
    out.add(c);
    kids.slice(half).forEach(walk);
  };
  roots.forEach(walk);
  // Two items that are each other's parent have no root.
  cards.forEach(walk);
  return [...out];
}

/** "challenge · high · hypothesis" in the language on screen */
const saying = (subtitle = "") =>
  subtitle
    .split(" · ")
    .map((part) => t(sentenceCase(part)).toLowerCase())
    .join(" · ");

/**
 * The radial view of the layers: one arc per layer, one dot per card, one line per link. It reads
 * nothing but the layers, so it cannot show more or less than the isometric and stack views.
 */
export function buildAtlas(
  layers: OntologyLayerDef[],
  drawn: DrawnNode[],
  { neighborsOf, dependent }: Pick<Relations, "neighborsOf" | "dependent">,
): {
  nodes: RadialAtlasNode[];
  rings: RadialAtlasRing[];
  groups: RadialAtlasGroup[];
  extraEdges: RadialAtlasExtraEdge[];
  lenses: RadialAtlasLens[];
} {
  const drawnById = new Map(drawn.map((n) => [n.id, n]));
  const parentOf = (id: string) => drawnById.get(id)?.raw.part_of ?? null;
  const filled = layers.filter((l) => l.cards.length > 0);
  const total = filled.reduce((sum, l) => sum + l.cards.length, 0);

  const PAD = 0.05;
  const MIN_SHARE = 0.06;
  const shares = filled.map((l) => Math.max(MIN_SHARE, l.cards.length / total));
  const unit = (Math.PI * 2 - filled.length * PAD) / shares.reduce((sum, s) => sum + s, 0);
  let cursor = -Math.PI / 2;

  const nodes: RadialAtlasNode[] = [];
  const groups: RadialAtlasGroup[] = [];
  filled.forEach((layer, li) => {
    const start = cursor;
    const span = shares[li]! * unit;
    cursor = start + span + PAD;
    groups.push({
      code: layer.id,
      label: layer.title,
      count: layer.cards.length,
      color: layer.accent,
      compassAngle: start + span / 2,
      span: { start, end: start + span },
    });
    const ordered = shelvesOf(layer).flatMap((s) => treeOrder(s.cards, parentOf));
    ordered.forEach((card, idx) => {
      const node = drawnById.get(card.id);
      const depth = node?.depth ?? 1;
      const [inner, outer] = RADII[boundaryOf(layer.id, card)];
      nodes.push({
        i: nodes.length,
        s: card.id,
        t: card.title,
        r: depth === 1 ? inner : outer + ((idx % 3) - 1) * 0.012,
        // Keeps this order when the arc opens
        metric: ordered.length - idx,
        metricLabel: saying(card.subtitle),
        weight: card.hub ?? 0,
        p: -1,
        a: start + (ordered.length === 1 ? 0.5 : idx / (ordered.length - 1)) * span,
        sz: 1,
        tr: node?.active ? 75 : 0,
        color: card.color,
        groups: [layer.id],
        d: card.summary ?? "",
        anchorRing: depth === 1,
        hollow: card.unproven,
      });
    });
  });

  const indexOf = new Map(nodes.map((n) => [n.s, n.i]));
  for (const n of nodes) n.p = indexOf.get(parentOf(n.s) ?? "") ?? -1;
  for (const n of nodes) {
    const seen = new Set([n.i]);
    for (let at = n.p; at >= 0 && !seen.has(at); at = nodes[at]!.p) {
      seen.add(at);
      nodes[at]!.sz++;
    }
  }

  const extraEdges = nodes.flatMap((n) =>
    neighborsOf(n.s).flatMap((id): RadialAtlasExtraEdge[] => {
      const to = indexOf.get(id);
      return to !== undefined && n.i < to ? [[n.i, to, dependent(n.s, id) ? 0.9 : 0.5]] : [];
    }),
  );

  const rings: RadialAtlasRing[] = [
    { r: 0.665, label: t("Internal"), zone: t("Team, Offerings, Capabilities & Processes") },
    { r: 0.82, label: t("Transversal"), zone: t("Intent, Customers & Channels") },
    { r: 0.96, label: t("External"), zone: t("Players, Technologies & Context"), solid: true },
  ];

  const lens = (id: string, label: string, banner: string): RadialAtlasLens[] => {
    const group = groups.find((g) => g.code === id);
    if (!group) return [];
    return [
      {
        id,
        label,
        count: group.count,
        color: group.color ?? NEUTRAL,
        banner,
        match: (n) => n.groups?.includes(id) ?? false,
      },
    ];
  };
  const techIds = new Set(
    (layers.find((l) => l.id === "ecosystem")?.cards ?? [])
      .filter((c) => c.shelf === "Emerging Technologies")
      .map((c) => c.id),
  );
  const internalGroupIds = new Set(["human", "capabilities", "resources"]);
  const overlapIds = new Set<string>(techIds);
  for (const tid of techIds) {
    for (const nid of neighborsOf(tid)) {
      const node = nodes.find((n) => n.s === nid);
      if (node && node.groups?.some((g) => internalGroupIds.has(g))) {
        overlapIds.add(nid);
      }
    }
  }
  const techOverlapLens: RadialAtlasLens[] =
    techIds.size > 0
      ? [
          {
            id: "tech_overlap",
            label: t("Tech Overlap"),
            count: overlapIds.size,
            color: LAYER.ecosystem,
            banner: t("Tracked real-world technologies, their internal stack overlap and owners."),
            match: (n) => overlapIds.has(n.s),
          },
        ]
      : [];
  const lenses = [
    ...techOverlapLens,
    ...lens("human", t("Team & Areas"), t("People, roles and the areas they own.")),
    ...lens("customers", t("Customers (Revenue)"), t("Segments, clients and the accounts that bring revenue.")),
  ];

  return { nodes, rings, groups, extraEdges, lenses };
}
