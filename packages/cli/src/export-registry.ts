import fs from "node:fs";
import path from "node:path";
import {
  type CanonicalTechnology,
  type TechConnection,
  TechConnectionsFileSchema,
  TechRegistryFileSchema,
  resolveConnectionsPath,
  resolveRegistryPath,
  slugify,
} from "@signals-ontology/core";

export interface ExportRegistryOptions {
  homeDir: string;
  cmsWorkerUrl?: string;
  cmsWorkerToken?: string;
}

async function fetchPaginated(
  baseUrl: string,
  table: string,
  select: string,
  token: string,
  extraQuery = "",
): Promise<Array<Record<string, unknown>>> {
  const pageSize = 500;
  let offset = 0;
  const rows: Array<Record<string, unknown>> = [];

  while (true) {
    const query = `select=${encodeURIComponent(select)}&limit=${pageSize}&offset=${offset}${extraQuery}`;
    const url = `${baseUrl.replace(/\/$/, "")}/v1/rest/${table}?${query}`;
    const res = await fetch(url, {
      headers: {
        authorization: `Bearer ${token}`,
        "x-cms-role": "anon",
        accept: "application/json",
      },
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      throw new Error(`CMS Worker GET ${table} failed: HTTP ${res.status}`);
    }

    const batch = (await res.json()) as Array<Record<string, unknown>>;
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return rows;
}

export async function exportTechRegistryFromCms(
  options: ExportRegistryOptions,
): Promise<{ techCount: number; connectionCount: number; registryPath: string; connectionsPath: string }> {
  const token = options.cmsWorkerToken ?? process.env.CMS_WORKER_TOKEN;
  if (!token) {
    throw new Error(
      "Missing CMS_WORKER_TOKEN. Pass --token or set CMS_WORKER_TOKEN in your environment.",
    );
  }
  const baseUrl =
    options.cmsWorkerUrl ?? process.env.CMS_WORKER_URL ?? "https://cms.envisioning.workers.dev";

  const rawTechs = await fetchPaginated(
    baseUrl,
    "technologies",
    "id,original_id,title,summary,description,collection_id,collection_label,metric1,metric2,metric3,published",
    token,
    "&published=eq.true",
  );

  const technologies: CanonicalTechnology[] = rawTechs
    .filter((r) => typeof r.title === "string" && r.title.trim().length > 0)
    .map((r) => ({
      id: `tech:${slugify(String(r.title))}-${String(r.id)}`,
      original_id:
        typeof r.original_id === "string" || typeof r.original_id === "number"
          ? r.original_id
          : (typeof r.id === "string" || typeof r.id === "number" ? r.id : null),
      title: String(r.title),
      summary: typeof r.summary === "string" ? r.summary : null,
      description: typeof r.description === "string" ? r.description : null,
      collection_id: typeof r.collection_id === "string" ? r.collection_id : null,
      collection_label: typeof r.collection_label === "string" ? r.collection_label : null,
      metric1: typeof r.metric1 === "number" ? r.metric1 : null,
      metric2: typeof r.metric2 === "number" ? r.metric2 : null,
      metric3: typeof r.metric3 === "number" ? r.metric3 : null,
    }));

  const idByRawId = new Map<string, string>();
  for (let i = 0; i < rawTechs.length; i++) {
    const raw = rawTechs[i];
    const tech = technologies[i];
    if (raw && tech && raw.id !== undefined) {
      idByRawId.set(String(raw.id), tech.id);
    }
  }

  let connections: TechConnection[] = [];
  try {
    const rawConns = await fetchPaginated(
      baseUrl,
      "technology_connections",
      "technology_id,related_id,similarity",
      token,
    );
    connections = rawConns
      .map((c) => {
        const src = idByRawId.get(String(c.technology_id ?? ""));
        const dst = idByRawId.get(String(c.related_id ?? ""));
        if (!src || !dst) return null;
        return {
          source_tech_id: src,
          target_tech_id: dst,
          score: typeof c.similarity === "number" ? c.similarity : undefined,
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null);
  } catch {
    // Connections table is optional if permissions differ
  }

  const now = new Date().toISOString();
  const registryPayload = TechRegistryFileSchema.parse({
    exported_at: now,
    source: baseUrl,
    count: technologies.length,
    technologies,
  });
  const connectionsPayload = TechConnectionsFileSchema.parse({
    exported_at: now,
    count: connections.length,
    connections,
  });

  const registryPath = resolveRegistryPath(options.homeDir);
  const connectionsPath = resolveConnectionsPath(options.homeDir);
  fs.mkdirSync(path.dirname(registryPath), { recursive: true });
  fs.writeFileSync(registryPath, `${JSON.stringify(registryPayload, null, 2)}\n`, "utf8");
  fs.writeFileSync(connectionsPath, `${JSON.stringify(connectionsPayload, null, 2)}\n`, "utf8");

  return {
    techCount: technologies.length,
    connectionCount: connections.length,
    registryPath,
    connectionsPath,
  };
}
