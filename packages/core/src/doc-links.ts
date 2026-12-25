import fs from "node:fs";
import path from "node:path";

export type DocLinkRole = "rule" | "evidence" | "brief";

export interface DocLink {
  node_id: string;
  role: DocLinkRole;
  door: string;
  path?: string | null;
  title: string;
  url: string;
  note?: string;
}

export interface DocLinksFile {
  schema_version?: number;
  org?: string;
  home?: string;
  updated_at?: string;
  description?: string;
  links: DocLink[];
}

export function loadDocLinks(repoDir: string): DocLink[] {
  const filePath = path.join(repoDir, "doc-links.json");
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<DocLinksFile>;
    if (!Array.isArray(parsed.links)) return [];
    return parsed.links.filter(
      (item): item is DocLink =>
        Boolean(item) &&
        typeof item.node_id === "string" &&
        typeof item.title === "string" &&
        typeof item.url === "string",
    );
  } catch {
    return [];
  }
}

export function getNodeDocs(
  repoDir: string,
  options?: { nodeId?: string; role?: DocLinkRole },
): DocLink[] {
  let links = loadDocLinks(repoDir);
  if (options?.nodeId) {
    links = links.filter((l) => l.node_id === options.nodeId);
  }
  if (options?.role) {
    links = links.filter((l) => l.role === options.role);
  }
  return links;
}
