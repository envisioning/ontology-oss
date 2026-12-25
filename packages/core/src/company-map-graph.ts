/**
 * The company map as a graph, without Node: the CLI and the local MCP server
 * load it from an org repo, the ontology Worker from a deployed data.json.
 */
import type { CompanyMapDocument, CompanyMapNode, LoadedCompanyMap, MapLayer, NormalizedLink, TraverseStep } from "./company-map.js";

export function canonicalEdgeId(from: string, type: string, to: string): string {
  return `${from}--${type}--${to}`;
}

export function parentOf(n: CompanyMapNode): string | null {
  return (n.part_of ?? n.partOf ?? null) || null;
}

export function indexCompanyMap(
  raw: CompanyMapDocument,
  effectiveLayer: MapLayer,
  sensitivityPolicy: "public_only" | "internal_allowed",
  fallback: { asOf?: string | null; name?: string | null } = {},
): LoadedCompanyMap {
  const whole = effectiveLayer === "internal";
  const readable = new Set(effectiveLayer === "client" ? ["public", "client"] : ["public"]);
  const rawById = new Map((raw.nodes ?? []).map((n) => [n.id, n]));
  const visible = (n: CompanyMapNode) => whole || readable.has(n.visibility ?? "public");

  const nodes: CompanyMapNode[] = (raw.nodes ?? []).filter(visible).map((n) => {
    if (whole) return { ...n, visibility: n.visibility ?? "public" };
    const {
      internal: _i,
      refs: _r,
      records: _rec,
      signed: _sig,
      pipeline: _pip,
      ...rest
    } = n;
    return { ...rest, visibility: n.visibility ?? "public" };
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
    asOf: raw.as_of ?? raw.company?.date ?? fallback.asOf ?? null,
    companyName: raw.company?.name ?? fallback.name ?? null,
    nodes,
    links,
    nodeById,
    outgoingById,
    incomingById,
    childrenById,
  };
}


export function traverseCompanyMapIn(
  map: LoadedCompanyMap,
  opts: {
    startId: string;
    linkTypes?: string[];
    direction?: "in" | "out" | "both";
    maxHops?: number;
    minWeight?: number;
    includePartOf?: boolean;
    filterClass?: string;
  },
) {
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

export function rankBottlenecksIn(
  map: LoadedCompanyMap,
  opts: {
    class?: string;
    type?: string;
    linkTypes?: string[];
    direction?: "in" | "out" | "both";
    minWeight?: number;
    limit?: number;
  } = {},
) {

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
