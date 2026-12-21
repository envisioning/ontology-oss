import fs from "node:fs";
import path from "node:path";
import type { CompanyMapDocument } from "./company-map.js";
import { writeJsonFile } from "./repo.js";
import { MapNodeProposalSchema } from "./schemas.js";

const mapPath = (repoDir: string) => path.join(repoDir, "company-map.json");

function readMap(repoDir: string): CompanyMapDocument {
  const file = mapPath(repoDir);
  if (!fs.existsSync(file)) return { nodes: [], links: [] };
  return JSON.parse(fs.readFileSync(file, "utf8")) as CompanyMapDocument;
}

/** Why this map item cannot go into the map. `alsoKnown`: ids that arrive in the same proposal. */
export function mapNodeIssues(repoDir: string, value: unknown, alsoKnown: string[] = []): string[] {
  // Starlings owns a synced map: the next sync would drop the change.
  if (fs.existsSync(path.join(repoDir, "starlings-live.json"))) {
    return ["This map is synced from Starlings. Change it there."];
  }
  const node = MapNodeProposalSchema.parse(value);
  const map = readMap(repoDir);
  const known = new Set([...map.nodes.map((n) => n.id), ...alsoKnown, node.id]);
  const issues: string[] = [];
  if (!map.nodes.some((n) => n.id === node.id)) {
    const missing = (["class", "type", "title", "summary"] as const).filter((k) => !node[k]);
    if (missing.length > 0) issues.push(`New map item '${node.id}' needs ${missing.join(", ")}.`);
  }
  if (node.part_of && !known.has(node.part_of)) {
    issues.push(`'${node.id}' is part of '${node.part_of}', which is not in the map.`);
  }
  for (const l of node.links ?? []) {
    for (const end of [l.from ?? node.id, l.to ?? node.id]) {
      if (!known.has(end)) issues.push(`'${node.id}' links to '${end}', which is not in the map.`);
    }
    if ((l.from ?? node.id) === (l.to ?? node.id)) issues.push(`'${node.id}' links to itself.`);
  }
  return issues;
}

/** Adds the item to company-map.json, or updates only the fields that the proposal names. */
export function applyMapNode(repoDir: string, value: unknown): void {
  const issues = mapNodeIssues(repoDir, value);
  if (issues.length > 0) throw new Error(issues.join(" "));
  const { links = [], ...node } = MapNodeProposalSchema.parse(value);
  const map = readMap(repoDir);
  const at = map.nodes.findIndex((n) => n.id === node.id);
  const next = { ...(at >= 0 ? map.nodes[at] : { status: "active" }), ...node };
  if (at >= 0) map.nodes[at] = next as CompanyMapDocument["nodes"][number];
  else map.nodes.push(next as CompanyMapDocument["nodes"][number]);
  map.links ??= [];
  for (const l of links) {
    const link = { ...l, from: l.from ?? node.id, to: l.to ?? node.id };
    const exists = map.links.some(
      (x) => x.from === link.from && x.to === link.to && (x.kind ?? x.type) === link.kind,
    );
    if (!exists) map.links.push(link);
  }
  writeJsonFile(mapPath(repoDir), map);
}
