import fs from "node:fs";
import { resolveConnectionsPath, resolveRegistryPath } from "./paths.js";
import {
  type CanonicalTechnology,
  type TechConnection,
  TechConnectionsFileSchema,
  TechRegistryFileSchema,
} from "./schemas.js";

export interface TechRegistryIndex {
  technologies: Map<string, CanonicalTechnology>;
  adjacency: Map<string, TechConnection[]>;
  list: CanonicalTechnology[];
}

export function loadTechRegistry(homeDir: string): TechRegistryIndex | null {
  const regPath = resolveRegistryPath(homeDir);
  if (!fs.existsSync(regPath)) return null;

  const parsedReg = TechRegistryFileSchema.parse(JSON.parse(fs.readFileSync(regPath, "utf8")));
  const technologies = new Map<string, CanonicalTechnology>();
  for (const tech of parsedReg.technologies) {
    technologies.set(tech.id, tech);
  }

  const adjacency = new Map<string, TechConnection[]>();
  const connPath = resolveConnectionsPath(homeDir);
  if (fs.existsSync(connPath)) {
    const parsedConn = TechConnectionsFileSchema.parse(
      JSON.parse(fs.readFileSync(connPath, "utf8")),
    );
    for (const edge of parsedConn.connections) {
      const list = adjacency.get(edge.source_tech_id) ?? [];
      list.push(edge);
      adjacency.set(edge.source_tech_id, list);
    }
  }

  return { technologies, adjacency, list: parsedReg.technologies };
}

/**
 * Built-in minimal fallback registry for offline mock tests when no CMS export exists yet.
 */
export function createSampleRegistry(): TechRegistryIndex {
  const list: CanonicalTechnology[] = [
    {
      id: "tech:post-quantum-cryptography",
      title: "Post-Quantum Cryptography",
      summary: "Cryptographic algorithms resistant to attacks by quantum computers.",
      collection_label: "Cybersecurity",
    },
    {
      id: "tech:digital-product-passports",
      title: "Digital Product Passports",
      summary: "Traceable lifecycle records for physical goods, materials, and circularity.",
      collection_label: "Materials & Supply Chain",
    },
    {
      id: "tech:automated-textile-sorting",
      title: "Automated Textile Sorting",
      summary: "Optical and hyperspectral sorting of post-consumer fibers for closed-loop recycling.",
      collection_label: "Materials & Supply Chain",
    },
    {
      id: "tech:clinical-foundation-models",
      title: "Clinical Foundation Models",
      summary: "Multimodal AI models trained on clinical notes, imaging, and genomics.",
      collection_label: "Healthcare AI",
    },
    {
      id: "tech:confidential-computing",
      title: "Confidential Computing",
      summary: "Hardware-enforced trusted execution environments protecting data in use.",
      collection_label: "Cybersecurity",
    },
  ];
  const technologies = new Map(list.map((t) => [t.id, t]));
  const adjacency = new Map<string, TechConnection[]>([
    [
      "tech:post-quantum-cryptography",
      [
        {
          source_tech_id: "tech:post-quantum-cryptography",
          target_tech_id: "tech:confidential-computing",
          score: 0.84,
        },
      ],
    ],
    [
      "tech:digital-product-passports",
      [
        {
          source_tech_id: "tech:digital-product-passports",
          target_tech_id: "tech:automated-textile-sorting",
          score: 0.88,
        },
      ],
    ],
  ]);
  return { technologies, adjacency, list };
}

export function searchRegistry(
  index: TechRegistryIndex,
  query: string,
  options: { limit?: number; includeAdjacent?: boolean } = {},
): { direct: CanonicalTechnology[]; adjacent: CanonicalTechnology[] } {
  const limit = options.limit ?? 10;
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  const scored = index.list
    .map((tech) => {
      const haystack = `${tech.id} ${tech.title} ${tech.summary ?? ""} ${tech.collection_label ?? ""}`.toLowerCase();
      let score = 0;
      for (const token of tokens) {
        if (tech.title.toLowerCase().includes(token)) score += 3;
        else if (haystack.includes(token)) score += 1;
      }
      return { tech, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const direct = scored.map((s) => s.tech);
  const directIds = new Set(direct.map((t) => t.id));
  const adjacent: CanonicalTechnology[] = [];

  if (options.includeAdjacent) {
    const seenAdj = new Set<string>();
    for (const tech of direct) {
      const edges = index.adjacency.get(tech.id) ?? [];
      for (const edge of edges.slice(0, 3)) {
        if (directIds.has(edge.target_tech_id) || seenAdj.has(edge.target_tech_id)) continue;
        const target = index.technologies.get(edge.target_tech_id);
        if (target) {
          seenAdj.add(target.id);
          adjacent.push(target);
        }
      }
    }
  }

  return { direct, adjacent };
}
