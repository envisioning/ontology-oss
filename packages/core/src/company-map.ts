import fs from "node:fs";
import path from "node:path";
import { loadOrgRepo } from "./repo.js";

export const MAP_CLASSES = {
  offering: {
    label: "Offering",
    summary: "What the organization sells or provides: products, services, plans, formats",
    noRelay: false,
  },
  customer: {
    label: "Customer & occasion",
    summary: "Buyer segments, stakeholders, and use occasions driving demand",
    noRelay: false,
  },
  channel: {
    label: "Channel",
    summary: "Routes to the buyer or beneficiary",
    noRelay: false,
  },
  capability: {
    label: "Capability",
    summary: "What the organization does well, independent of sequence",
    noRelay: false,
  },
  process: {
    label: "Process",
    summary: "How work runs step by step: sales, delivery, permitting, operations",
    noRelay: false,
  },
  resource: {
    label: "Resource",
    summary: "Inputs held or bought: people, agents, areas, data, tools, land, power, money",
    noRelay: false,
  },
  context: {
    label: "Context",
    summary: "Outside forces constraining the system: regulation, markets, environment",
    noRelay: true,
  },
  player: {
    label: "Market player",
    summary: "Named external organizations, competitors, or substitutes",
    noRelay: true,
  },
} as const;

export const MAP_LINK_TYPES: Record<string, [string[], string[]]> = {
  serves: [["offering"], ["customer"]],
  sells_through: [["offering"], ["channel"]],
  made_with: [
    ["offering", "capability", "process"],
    ["capability", "process"],
  ],
  uses: [["offering", "capability", "process"], ["resource"]],
  constrained_by: [
    ["offering", "capability", "process", "resource", "channel", "customer"],
    ["context", "player"],
  ],
  feeds: [["process"], ["process"]],
  performed_by: [["process", "capability"], ["resource"]],
  competes_with: [["offering"], ["player"]],
  /** An idea or a publication carries a theme of the organization. `part_of` says where it stands, this says what it is about. */
  expresses: [["offering"], ["offering"]],
};

export const DEPENDS_ON_FROM = new Set(["feeds"]);
export const MAP_STATUSES = ["draft", "certified", "retired"] as const;
export const ASSERTION_STATUSES = ["observed", "inferred", "assumption", "unknown"] as const;

export { canonicalEdgeId, indexCompanyMap, rankBottlenecksIn, traverseCompanyMapIn } from "./company-map-graph.js";
import { canonicalEdgeId, indexCompanyMap, rankBottlenecksIn, traverseCompanyMapIn } from "./company-map-graph.js";

export interface CompanyMapNode {
  id: string;
  class: string;
  type: string;
  type_title?: string;
  part_of?: string | null;
  partOf?: string | null;
  title: string;
  summary?: string;
  description?: string;
  internal?: string | null;
  weight?: number;
  visibility?: "public" | "client" | "internal";
  status?: "draft" | "certified" | "retired";
  assertion_status?: string;
  verified_date?: string;
  url?: string | null;
  refs?: string[];
  sources?: Array<{ url?: string; title?: string; [k: string]: unknown }>;
  responsible?: string | null;
  responsible_name?: string | null;
  people?: unknown[];
  records?: unknown;
  signed?: unknown;
  pipeline?: unknown;
  [k: string]: unknown;
}

export interface CompanyMapLink {
  id?: string;
  from: string;
  to: string;
  type?: string;
  kind?: string;
  weight?: number;
  note?: string | null;
  monitored?: boolean;
  assertion_status?: string;
}

export interface NormalizedLink {
  id: string;
  from: string;
  to: string;
  type: string;
  weight: number;
  note: string | null;
}

export interface CompanyMapDocument {
  company?: { id?: string; name?: string; topic?: string; date?: string };
  version?: number;
  as_of?: string;
  nodes: CompanyMapNode[];
  links: CompanyMapLink[];
  types?: Array<{ id: string; class: string; title: string; summary?: string; status?: string }>;
}

/** The reader a map is cut for. "internal" is the whole map. */
export type MapLayer = "public" | "client" | "internal";

export interface LoadedCompanyMap {
  layer: MapLayer;
  sensitivityPolicy: "public_only" | "internal_allowed";
  version: number;
  asOf: string | null;
  companyName: string | null;
  nodes: CompanyMapNode[];
  links: NormalizedLink[];
  nodeById: Map<string, CompanyMapNode>;
  outgoingById: Map<string, NormalizedLink[]>;
  incomingById: Map<string, NormalizedLink[]>;
  childrenById: Map<string, string[]>;
}

import { parentOf } from "./company-map-graph.js";

export function loadCompanyMap(
  repoDir: string,
  opts: { layer?: MapLayer } = {},
): LoadedCompanyMap | null {
  const cmPath = path.join(repoDir, "company-map.json");
  if (!fs.existsSync(cmPath)) return null;

  const snap = loadOrgRepo(repoDir);
  const sensitivityPolicy = snap.org?.sensitivity_policy ?? "internal_allowed";
  const effectiveLayer: MapLayer =
    sensitivityPolicy === "public_only" ? "public" : (opts.layer ?? "internal");

  const raw = JSON.parse(fs.readFileSync(cmPath, "utf8")) as CompanyMapDocument;
  return indexCompanyMap(raw, effectiveLayer, sensitivityPolicy, { asOf: snap.org?.updated_at ?? null, name: snap.org?.name ?? null });
}

export function getOntologySchema(repoDir: string, opts: { layer?: MapLayer } = {}) {
  const map = loadCompanyMap(repoDir, opts);
  const snap = loadOrgRepo(repoDir);
  const discoveredTypes: Record<string, string[]> = {};
  for (const n of map?.nodes ?? []) {
    const list = discoveredTypes[n.class] ?? [];
    if (!list.includes(n.type)) list.push(n.type);
    discoveredTypes[n.class] = list;
  }
  return {
    method: "signals-ontology+v4",
    org: snap.org
      ? {
          id: snap.org.id,
          name: snap.org.name,
          sector: snap.org.sector,
          sensitivity_policy: snap.org.sensitivity_policy,
        }
      : null,
    layer: map?.layer ?? "public",
    stats: {
      company_map_nodes: map?.nodes.length ?? 0,
      company_map_links: map?.links.length ?? 0,
      certified_nodes: (map?.nodes ?? []).filter((n) => n.status === "certified").length,
      challenges: snap.challenges.length,
      technologies: snap.technologies.length,
      signals: snap.signals.length,
      implications: snap.implications.length,
      proposals: snap.proposals.length,
    },
    classes: MAP_CLASSES,
    link_types: Object.fromEntries(
      Object.entries(MAP_LINK_TYPES).map(([k, [from, to]]) => [
        k,
        {
          from,
          to,
          semantics:
            k === "competes_with"
              ? "competitive_overlap"
              : DEPENDS_ON_FROM.has(k)
                ? "target_depends_on_source"
                : "source_depends_on_target",
        },
      ]),
    ),
    discovered_types_by_class: discoveredTypes,
    statuses: MAP_STATUSES,
    assertion_statuses: ASSERTION_STATUSES,
    governance: {
      agents_can_self_certify: false,
      direct_writes_to_main: false,
      public_only_enforced: snap.org?.sensitivity_policy === "public_only",
    },
  };
}

export function getMapNode(
  repoDir: string,
  nodeId: string,
  opts: { layer?: MapLayer } = {},
) {
  const map = loadCompanyMap(repoDir, opts);
  if (!map) return { error: "company-map.json not found for this org" };
  const n = map.nodeById.get(nodeId);
  if (!n) return { error: `node "${nodeId}" not found in ${map.layer} layer` };

  const snap = loadOrgRepo(repoDir);
  const ancestors: Array<{ id: string; title: string; class: string; type: string }> = [];
  const seen = new Set([nodeId]);
  for (let cur = parentOf(n); cur; cur = map.nodeById.get(cur) ? parentOf(map.nodeById.get(cur)!) : null) {
    if (seen.has(cur)) break;
    seen.add(cur);
    const p = map.nodeById.get(cur);
    if (p) ancestors.push({ id: p.id, title: p.title, class: p.class, type: p.type });
  }

  return {
    node: n,
    layer: map.layer,
    hierarchy: {
      ancestors,
      children: (map.childrenById.get(nodeId) ?? []).map((cid) => {
        const c = map.nodeById.get(cid)!;
        return { id: c.id, title: c.title, class: c.class, type: c.type, status: c.status ?? "draft" };
      }),
    },
    links: {
      outgoing: (map.outgoingById.get(nodeId) ?? []).map((l) => ({
        ...l,
        toTitle: map.nodeById.get(l.to)?.title ?? l.to,
        toClass: map.nodeById.get(l.to)?.class ?? null,
      })),
      incoming: (map.incomingById.get(nodeId) ?? []).map((l) => ({
        ...l,
        fromTitle: map.nodeById.get(l.from)?.title ?? l.from,
        fromClass: map.nodeById.get(l.from)?.class ?? null,
      })),
    },
    linked_signals: snap.signals
      .filter((s) => (s.target_node_ids ?? []).includes(nodeId))
      .map((s) => ({ id: s.id, title: s.title, observed_at: s.observed_at, grounding: s.grounding })),
    linked_implications: snap.implications
      .filter((imp) => (imp.target_node_ids ?? []).includes(nodeId))
      .map((imp) => ({
        id: imp.id,
        direction: imp.direction,
        confidence: imp.confidence,
        impact_summary: imp.impact_summary,
        signal_id: imp.signal_id,
        theme_id: imp.theme_id,
      })),
  };
}

export interface TraverseStep {
  from: string;
  type: string;
  to: string;
  weight: number;
  note: string | null;
  direction: "in" | "out";
}

export function traverseCompanyMap(
  repoDir: string,
  opts: {
    startId: string;
    linkTypes?: string[];
    direction?: "in" | "out" | "both";
    maxHops?: number;
    minWeight?: number;
    includePartOf?: boolean;
    filterClass?: string;
    layer?: MapLayer;
  },
) {
  const map = loadCompanyMap(repoDir, { layer: opts.layer });
  if (!map) return { error: "company-map.json not found for this org" };
  return traverseCompanyMapIn(map, opts);
}

export function rankBottlenecks(
  repoDir: string,
  opts: {
    class?: string;
    type?: string;
    linkTypes?: string[];
    direction?: "in" | "out" | "both";
    minWeight?: number;
    limit?: number;
    layer?: MapLayer;
  } = {},
) {
  const map = loadCompanyMap(repoDir, { layer: opts.layer });
  if (!map) return { error: "company-map.json not found for this org" };
  return rankBottlenecksIn(map, opts);
}

export function auditCompanyMap(
  repoDir: string,
  opts: { layer?: MapLayer; certificationQueueLimit?: number } = {},
) {
  const map = loadCompanyMap(repoDir, { layer: opts.layer });
  if (!map) return { error: "company-map.json not found for this org" };

  const titleMap = new Map<string, Array<{ id: string; class: string; type: string }>>();
  for (const n of map.nodes) {
    const k = n.title.trim().toLowerCase();
    const list = titleMap.get(k) ?? [];
    list.push({ id: n.id, class: n.class, type: n.type });
    titleMap.set(k, list);
  }
  const duplicateTitles = [...titleMap.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([title, nodes]) => ({ title, nodes }));

  const parents = new Set(map.nodes.map(parentOf).filter((p): p is string => Boolean(p)));
  const unlinkedNonParents = map.nodes
    .filter(
      (n) =>
        !parents.has(n.id) &&
        (map.outgoingById.get(n.id)?.length ?? 0) === 0 &&
        (map.incomingById.get(n.id)?.length ?? 0) === 0,
    )
    .map((n) => n.id);

  const certifiedNodes = map.nodes.filter((n) => n.status === "certified").length;

  // Prioritized certification queue for draft nodes
  const bn = rankBottlenecks(repoDir, { direction: "both", limit: 1000, layer: map.layer });
  const degById = new Map<string, number>();
  if ("top" in bn && Array.isArray(bn.top)) {
    for (const row of bn.top) degById.set(row.node.id, row.weightedDegree);
  }

  const queueLimit = opts.certificationQueueLimit ?? 15;
  const certificationQueue = map.nodes
    .filter((n) => (n.status ?? "draft") === "draft")
    .map((n) => {
      const w = n.weight ?? 3;
      const wd = degById.get(n.id) ?? 0;
      const score = +(w * 10 + Math.min(wd, 60) * 0.8 + (n.type === "person" || n.type === "agent" ? 8 : 0)).toFixed(1);
      return {
        id: n.id,
        title: n.title,
        class: n.class,
        type: n.type,
        weight: w,
        weightedDegree: wd,
        priorityScore: score,
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore || a.id.localeCompare(b.id))
    .slice(0, queueLimit);

  return {
    company: map.companyName,
    layer: map.layer,
    sensitivityPolicy: map.sensitivityPolicy,
    asOf: map.asOf,
    totals: {
      nodes: map.nodes.length,
      links: map.links.length,
      avgDegree: +((map.links.length * 2) / Math.max(map.nodes.length, 1)).toFixed(2),
    },
    certification: {
      certifiedNodes,
      totalNodes: map.nodes.length,
    },
    findings: {
      duplicateTitles,
      unlinkedNonParents,
    },
    certificationQueue,
  };
}

export function validateMapGovernance(
  repoDir: string,
  proposal: {
    actor: { id: string; kind: "agent" | "human" };
    items: Array<{ value?: Record<string, unknown> }>;
  },
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const snap = loadOrgRepo(repoDir);
  const isAgent = proposal.actor.kind === "agent";

  for (const item of proposal.items) {
    const val = item.value ?? {};
    if (isAgent && (val.status === "certified" || val.status === "validated")) {
      errors.push(
        `governance violation: agent "${proposal.actor.id}" cannot self-certify (status: "${String(val.status)}")`,
      );
    }
    if (snap.org?.sensitivity_policy === "public_only" && (val.visibility === "internal" || val.visibility === "client")) {
      errors.push(
        `sensitivity violation: cannot propose ${String(val.visibility)} visibility on a public_only org`,
      );
    }
  }
  return { ok: errors.length === 0, errors };
}
