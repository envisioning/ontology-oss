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
};

export const DEPENDS_ON_FROM = new Set(["feeds"]);
export const MAP_STATUSES = ["draft", "certified", "retired"] as const;
export const ASSERTION_STATUSES = ["observed", "inferred", "assumption", "unknown"] as const;

export function canonicalEdgeId(from: string, type: string, to: string): string {
  return `${from}--${type}--${to}`;
}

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
  visibility?: "public" | "internal";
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

export interface LoadedCompanyMap {
  layer: "public" | "internal";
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

function parentOf(n: CompanyMapNode): string | null {
  return (n.part_of ?? n.partOf ?? null) || null;
}

export function loadCompanyMap(
  repoDir: string,
  opts: { layer?: "public" | "internal" } = {},
): LoadedCompanyMap | null {
  const cmPath = path.join(repoDir, "company-map.json");
  if (!fs.existsSync(cmPath)) return null;

  const snap = loadOrgRepo(repoDir);
  const sensitivityPolicy = snap.org?.sensitivity_policy ?? "internal_allowed";
  const effectiveLayer: "public" | "internal" =
    sensitivityPolicy === "public_only" ? "public" : (opts.layer ?? "internal");
  const isPublic = effectiveLayer === "public";

  const raw = JSON.parse(fs.readFileSync(cmPath, "utf8")) as CompanyMapDocument;
  const rawById = new Map((raw.nodes ?? []).map((n) => [n.id, n]));
  const visible = (n: CompanyMapNode) => !isPublic || (n.visibility ?? "public") === "public";

  const nodes: CompanyMapNode[] = (raw.nodes ?? []).filter(visible).map((n) => {
    if (!isPublic) return { ...n, visibility: n.visibility ?? "public" };
    const {
      internal: _i,
      refs: _r,
      records: _rec,
      signed: _sig,
      pipeline: _pip,
      ...rest
    } = n;
    return { ...rest, visibility: "public" };
  });

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const links: NormalizedLink[] = (raw.links ?? [])
    .filter((l) => {
      const a = rawById.get(l.from);
      const b = rawById.get(l.to);
      return Boolean(a && b && visible(a) && visible(b));
    })
    .map((l) => {
      const linkType = l.type ?? l.kind ?? "related_to";
      return {
        id: l.id ?? canonicalEdgeId(l.from, linkType, l.to),
        from: l.from,
        to: l.to,
        type: linkType,
        weight: typeof l.weight === "number" ? l.weight : 2,
        note: l.note ?? null,
      };
    });

  const outgoingById = new Map<string, NormalizedLink[]>(nodes.map((n) => [n.id, []]));
  const incomingById = new Map<string, NormalizedLink[]>(nodes.map((n) => [n.id, []]));
  const childrenById = new Map<string, string[]>(nodes.map((n) => [n.id, []]));

  for (const l of links) {
    outgoingById.get(l.from)?.push(l);
    incomingById.get(l.to)?.push(l);
  }
  for (const n of nodes) {
    const p = parentOf(n);
    if (p && childrenById.has(p)) childrenById.get(p)?.push(n.id);
  }

  return {
    layer: effectiveLayer,
    sensitivityPolicy,
    version: raw.version ?? 1,
    asOf: raw.as_of ?? raw.company?.date ?? snap.org?.updated_at ?? null,
    companyName: raw.company?.name ?? snap.org?.name ?? null,
    nodes,
    links,
    nodeById,
    outgoingById,
    incomingById,
    childrenById,
  };
}

export function getOntologySchema(repoDir: string, opts: { layer?: "public" | "internal" } = {}) {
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
  opts: { layer?: "public" | "internal" } = {},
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
    layer?: "public" | "internal";
  },
) {
  const map = loadCompanyMap(repoDir, { layer: opts.layer });
  if (!map) return { error: "company-map.json not found for this org" };
  if (!map.nodeById.has(opts.startId)) {
    return { error: `node "${opts.startId}" not found in ${map.layer} layer` };
  }

  const direction = opts.direction ?? "both";
  const maxHops = opts.maxHops ?? 2;
  const minWeight = opts.minWeight ?? 1;
  const allowedTypes = opts.linkTypes?.length ? new Set(opts.linkTypes) : null;

  const visited = new Map<string, { hops: number; path: TraverseStep[] }>([
    [opts.startId, { hops: 0, path: [] }],
  ]);
  let frontier = [opts.startId];

  for (let hop = 1; hop <= maxHops; hop++) {
    const next: string[] = [];
    for (const curId of frontier) {
      const curState = visited.get(curId)!;
      const candidates: Array<{ target: string; step: TraverseStep }> = [];

      if (direction === "out" || direction === "both") {
        for (const l of map.outgoingById.get(curId) ?? []) {
          if (l.weight < minWeight) continue;
          if (allowedTypes && !allowedTypes.has(l.type)) continue;
          candidates.push({
            target: l.to,
            step: { from: l.from, type: l.type, to: l.to, weight: l.weight, note: l.note, direction: "out" },
          });
        }
      }
      if (direction === "in" || direction === "both") {
        for (const l of map.incomingById.get(curId) ?? []) {
          if (l.weight < minWeight) continue;
          if (allowedTypes && !allowedTypes.has(l.type)) continue;
          candidates.push({
            target: l.from,
            step: { from: l.from, type: l.type, to: l.to, weight: l.weight, note: l.note, direction: "in" },
          });
        }
      }
      if (opts.includePartOf) {
        const curNode = map.nodeById.get(curId);
        const p = curNode ? parentOf(curNode) : null;
        if (p && map.nodeById.has(p)) {
          candidates.push({
            target: p,
            step: { from: curId, type: "part_of", to: p, weight: 3, note: "hierarchy parent", direction: "out" },
          });
        }
        for (const cid of map.childrenById.get(curId) ?? []) {
          candidates.push({
            target: cid,
            step: { from: cid, type: "part_of", to: curId, weight: 3, note: "hierarchy child", direction: "in" },
          });
        }
      }

      for (const c of candidates) {
        if (visited.has(c.target)) continue;
        visited.set(c.target, { hops: hop, path: [...curState.path, c.step] });
        next.push(c.target);
      }
    }
    frontier = next;
  }

  const reached = [];
  for (const [id, info] of visited) {
    if (id === opts.startId) continue;
    const n = map.nodeById.get(id)!;
    if (opts.filterClass && n.class !== opts.filterClass) continue;
    reached.push({
      hops: info.hops,
      node: {
        id: n.id,
        title: n.title,
        class: n.class,
        type: n.type,
        status: n.status ?? "draft",
        weight: n.weight ?? 3,
      },
      path: info.path,
    });
  }
  reached.sort((a, b) => a.hops - b.hops || b.node.weight - a.node.weight || a.node.id.localeCompare(b.node.id));

  const start = map.nodeById.get(opts.startId)!;
  return {
    start: { id: start.id, title: start.title, class: start.class, type: start.type },
    layer: map.layer,
    maxHops,
    totalReached: reached.length,
    reached,
  };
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
    layer?: "public" | "internal";
  } = {},
) {
  const map = loadCompanyMap(repoDir, { layer: opts.layer });
  if (!map) return { error: "company-map.json not found for this org" };

  const direction = opts.direction ?? "in";
  const minWeight = opts.minWeight ?? 1;
  const limit = opts.limit ?? 15;
  const allowedTypes = opts.linkTypes?.length ? new Set(opts.linkTypes) : null;

  const rows = [];
  for (const n of map.nodes) {
    if (opts.class && n.class !== opts.class) continue;
    if (opts.type && n.type !== opts.type) continue;

    const incident: Array<{ link: NormalizedLink; peerId: string }> = [];
    if (direction === "in" || direction === "both") {
      for (const l of map.incomingById.get(n.id) ?? []) {
        if (l.weight >= minWeight && (!allowedTypes || allowedTypes.has(l.type))) {
          incident.push({ link: l, peerId: l.from });
        }
      }
    }
    if (direction === "out" || direction === "both") {
      for (const l of map.outgoingById.get(n.id) ?? []) {
        if (l.weight >= minWeight && (!allowedTypes || allowedTypes.has(l.type))) {
          incident.push({ link: l, peerId: l.to });
        }
      }
    }
    if (incident.length === 0) continue;

    const weightedDegree = incident.reduce((s, x) => s + x.link.weight, 0);
    const criticalLinks = incident.filter((x) => x.link.weight === 3).length;
    const byLinkType: Record<string, number> = {};
    for (const x of incident) {
      byLinkType[x.link.type] = (byLinkType[x.link.type] ?? 0) + 1;
    }

    rows.push({
      node: {
        id: n.id,
        title: n.title,
        class: n.class,
        type: n.type,
        status: n.status ?? "draft",
        weight: n.weight ?? 3,
      },
      degree: incident.length,
      weightedDegree,
      criticalLinks,
      byLinkType,
      samplePeers: incident.slice(0, 5).map((x) => ({
        id: x.peerId,
        title: map.nodeById.get(x.peerId)?.title ?? x.peerId,
        class: map.nodeById.get(x.peerId)?.class ?? null,
        linkType: x.link.type,
        weight: x.link.weight,
      })),
    });
  }

  rows.sort(
    (a, b) =>
      b.weightedDegree - a.weightedDegree ||
      b.criticalLinks - a.criticalLinks ||
      b.degree - a.degree,
  );

  return {
    layer: map.layer,
    direction,
    total: rows.length,
    top: rows.slice(0, limit),
  };
}

export function auditCompanyMap(
  repoDir: string,
  opts: { layer?: "public" | "internal"; certificationQueueLimit?: number } = {},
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
    if (snap.org?.sensitivity_policy === "public_only" && val.visibility === "internal") {
      errors.push("sensitivity violation: cannot propose internal visibility on a public_only org");
    }
  }
  return { ok: errors.length === 0, errors };
}
