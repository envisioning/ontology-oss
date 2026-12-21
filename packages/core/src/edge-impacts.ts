// Validation, conflict detection, and deterministic scenario spread for
// generative edge impacts (modify / add / retire / no_material_effect).
//
// Core invariant: generative edge impacts NEVER mutate baseline company-map.json
// nodes, links, or baseline pressure metrics. Scenario calculation always clones
// the baseline graph in memory.

import {
  canonicalEdgeId,
  DEPENDS_ON_FROM,
  type LoadedCompanyMap,
  MAP_CLASSES,
  MAP_LINK_TYPES,
} from "./company-map.js";
import type { Signal } from "./schemas.js";

export const EDGE_IMPACT_OPERATIONS = [
  "modify",
  "add",
  "retire",
  "no_material_effect",
] as const;
export type EdgeImpactOperation = (typeof EDGE_IMPACT_OPERATIONS)[number];

export const EDGE_IMPACT_STATUSES = [
  "proposed",
  "accepted-for-scenario",
  "rejected",
  "superseded",
] as const;
export type EdgeImpactStatus = (typeof EDGE_IMPACT_STATUSES)[number];

export interface ProposedNode {
  id: string;
  class: string;
  type?: string;
  title: string;
  summary: string;
  description?: string;
  sources?: Array<{ url?: string; title?: string }>;
}

export interface EdgeImpact {
  id: string;
  signalId?: string;
  signal_id?: string;
  operation: EdgeImpactOperation;
  status?: EdgeImpactStatus;
  targetEdgeId?: string;
  from?: string;
  to?: string;
  type?: string;
  proposedWeight?: number;
  weight?: number;
  rationale?: string;
  proposedNodes?: ProposedNode[];
}

export interface EdgeImpactsArtifact {
  schemaVersion?: number;
  ontologyVersion?: number;
  proposedNodes?: ProposedNode[];
  impacts: EdgeImpact[];
}

const CONF_WEIGHT = 0.85;
const HOP = 0.5;
const MAX_HOPS = 2;
const NO_RELAY = new Set(
  Object.entries(MAP_CLASSES)
    .filter(([, v]) => v.noRelay)
    .map(([k]) => k),
);

export function validateEdgeImpacts(
  map: LoadedCompanyMap,
  artifact: EdgeImpactsArtifact,
): {
  valid: boolean;
  errors: string[];
  activeImpacts: EdgeImpact[];
  proposedNodes: ProposedNode[];
  counts: {
    total: number;
    active: number;
    proposed: number;
    acceptedForScenario: number;
    rejected: number;
    noMaterialEffect: number;
  };
} {
  const errors: string[] = [];
  const baselineLinks = new Map(map.links.map((l) => [l.id, l]));
  const proposedNodesMap = new Map<string, ProposedNode>();

  for (const pn of artifact.proposedNodes ?? []) {
    if (!pn.id || !pn.class || !pn.title) {
      errors.push(`proposedNode missing required fields (id/class/title): ${JSON.stringify(pn)}`);
      continue;
    }
    if (map.nodeById.has(pn.id)) {
      errors.push(`proposedNode "${pn.id}" collides with baseline node`);
      continue;
    }
    proposedNodesMap.set(pn.id, pn);
  }

  const activeImpacts: EdgeImpact[] = [];
  let proposedCount = 0;
  let acceptedCount = 0;
  let rejectedCount = 0;
  let noEffectCount = 0;

  for (const imp of artifact.impacts ?? []) {
    const status = imp.status ?? "proposed";
    if (!EDGE_IMPACT_OPERATIONS.includes(imp.operation)) {
      errors.push(`impact "${imp.id}": unknown operation "${String(imp.operation)}"`);
      continue;
    }
    if (!EDGE_IMPACT_STATUSES.includes(status)) {
      errors.push(`impact "${imp.id}": unknown status "${String(status)}"`);
      continue;
    }

    for (const pn of imp.proposedNodes ?? []) {
      if (pn.id && !map.nodeById.has(pn.id)) proposedNodesMap.set(pn.id, pn);
    }

    if (status === "rejected" || status === "superseded") {
      rejectedCount++;
      continue;
    }
    if (imp.operation === "no_material_effect") {
      noEffectCount++;
      continue;
    }

    if (imp.operation === "modify" || imp.operation === "retire") {
      const targetId =
        imp.targetEdgeId ??
        (imp.from && imp.type && imp.to ? canonicalEdgeId(imp.from, imp.type, imp.to) : null);
      if (!targetId || !baselineLinks.has(targetId)) {
        errors.push(`impact "${imp.id}": target edge "${String(targetId)}" not found in baseline`);
        continue;
      }
    } else if (imp.operation === "add") {
      if (!imp.from || !imp.to || !imp.type) {
        errors.push(`impact "${imp.id}": add operation requires from, to, and type`);
        continue;
      }
      const fromNode = map.nodeById.get(imp.from) ?? proposedNodesMap.get(imp.from);
      const toNode = map.nodeById.get(imp.to) ?? proposedNodesMap.get(imp.to);
      if (!fromNode || !toNode) {
        errors.push(`impact "${imp.id}": unresolved endpoint(s) ${imp.from} -> ${imp.to}`);
        continue;
      }
      const rule = MAP_LINK_TYPES[imp.type];
      if (rule && (!rule[0].includes(fromNode.class) || !rule[1].includes(toNode.class))) {
        errors.push(
          `impact "${imp.id}": invalid class pair for ${imp.type}: ${fromNode.class} -> ${toNode.class}`,
        );
        continue;
      }
    }

    if (status === "accepted-for-scenario") acceptedCount++;
    else proposedCount++;
    activeImpacts.push(imp);
  }

  return {
    valid: errors.length === 0,
    errors,
    activeImpacts,
    proposedNodes: [...proposedNodesMap.values()],
    counts: {
      total: (artifact.impacts ?? []).length,
      active: activeImpacts.length,
      proposed: proposedCount,
      acceptedForScenario: acceptedCount,
      rejected: rejectedCount,
      noMaterialEffect: noEffectCount,
    },
  };
}

function runSpread(
  nodes: Map<string, { id: string; class: string }>,
  links: Array<{ from: string; to: string; type: string; weight: number }>,
  signals: Signal[],
): Map<string, number> {
  const adj = new Map<string, Array<{ id: string; f: number }>>();
  for (const id of nodes.keys()) adj.set(id, []);
  for (const l of links) {
    const [a, b] = DEPENDS_ON_FROM.has(l.type) ? [l.to, l.from] : [l.from, l.to];
    adj.get(b)?.push({ id: a, f: l.weight / 3 });
    adj.get(a)?.push({ id: b, f: (0.5 * l.weight) / 3 });
  }

  const pressure = new Map<string, number>();
  for (const id of nodes.keys()) pressure.set(id, 0);

  for (const sig of signals) {
    const targets = (sig.target_node_ids ?? []).filter((id) => nodes.has(id));
    for (const start of targets) {
      const p0 = 3 * CONF_WEIGHT;
      const best = new Map<string, number>([[start, p0]]);
      let frontier = [start];
      for (let hop = 1; hop <= MAX_HOPS; hop++) {
        const next: string[] = [];
        for (const id of frontier) {
          const cls = nodes.get(id)?.class ?? "";
          if (NO_RELAY.has(cls) && id !== start) continue;
          const here = best.get(id) ?? 0;
          for (const nb of adj.get(id) ?? []) {
            const p = here * nb.f * HOP;
            if (p > (best.get(nb.id) ?? 0)) {
              best.set(nb.id, p);
              next.push(nb.id);
            }
          }
        }
        frontier = next;
      }
      for (const [id, val] of best) {
        pressure.set(id, (pressure.get(id) ?? 0) + val);
      }
    }
  }
  return pressure;
}

export function computeScenarioSpread(
  map: LoadedCompanyMap,
  signals: Signal[],
  artifact: EdgeImpactsArtifact,
  opts: { includeProposed?: boolean } = {},
) {
  const validation = validateEdgeImpacts(map, artifact);
  const includeProposed = opts.includeProposed ?? true;

  const baseNodes = new Map(map.nodes.map((n) => [n.id, { id: n.id, class: n.class }]));
  const baseLinks = map.links.map((l) => ({
    id: l.id,
    from: l.from,
    to: l.to,
    type: l.type,
    weight: l.weight,
  }));
  const baselinePressure = runSpread(baseNodes, baseLinks, signals);

  // Clone baseline strictly in memory for scenario calculation
  const scenNodes = new Map(baseNodes);
  for (const pn of validation.proposedNodes) {
    scenNodes.set(pn.id, { id: pn.id, class: pn.class });
  }
  const scenLinksMap = new Map(baseLinks.map((l) => [l.id, { ...l }]));

  const applied: string[] = [];
  for (const imp of validation.activeImpacts) {
    const status = imp.status ?? "proposed";
    if (!includeProposed && status !== "accepted-for-scenario") continue;
    if (imp.operation === "retire") {
      const tid =
        imp.targetEdgeId ??
        (imp.from && imp.type && imp.to ? canonicalEdgeId(imp.from, imp.type, imp.to) : "");
      if (scenLinksMap.delete(tid)) applied.push(imp.id);
    } else if (imp.operation === "modify") {
      const tid =
        imp.targetEdgeId ??
        (imp.from && imp.type && imp.to ? canonicalEdgeId(imp.from, imp.type, imp.to) : "");
      const existing = scenLinksMap.get(tid);
      if (existing) {
        existing.weight = imp.proposedWeight ?? imp.weight ?? existing.weight;
        applied.push(imp.id);
      }
    } else if (imp.operation === "add" && imp.from && imp.to && imp.type) {
      const eid = canonicalEdgeId(imp.from, imp.type, imp.to);
      scenLinksMap.set(eid, {
        id: eid,
        from: imp.from,
        to: imp.to,
        type: imp.type,
        weight: imp.proposedWeight ?? imp.weight ?? 2,
      });
      applied.push(imp.id);
    }
  }

  const scenarioPressure = runSpread(scenNodes, [...scenLinksMap.values()], signals);
  const deltas = [...scenNodes.keys()]
    .map((id) => {
      const base = +(baselinePressure.get(id) ?? 0).toFixed(3);
      const scen = +(scenarioPressure.get(id) ?? 0).toFixed(3);
      return {
        nodeId: id,
        title: map.nodeById.get(id)?.title ?? validation.proposedNodes.find((p) => p.id === id)?.title ?? id,
        baseline: base,
        scenario: scen,
        delta: +(scen - base).toFixed(3),
      };
    })
    .filter((d) => Math.abs(d.delta) > 0.001)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return {
    valid: validation.valid,
    errors: validation.errors,
    counts: validation.counts,
    appliedImpacts: applied,
    baselineMutated: false,
    topDeltas: deltas.slice(0, 15),
  };
}
