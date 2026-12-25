import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import {
  briefPath,
  photosOf,
  viewPagesOf,
  createSampleRegistry,
  loadOrgRepo,
  loadTechRegistry,
  resolveOrgRepoDir,
  runDetectGapsSkill,
  validateOrgRepo,
} from "@signals-ontology/core";
import { SLICES } from "./client/palette.js";
import { loadSymbol } from "./org-symbol.js";
import { loadTranslations } from "./org-translations.js";

export function buildOrgGraphPayload(homeDir: string, slug: string) {
  const repoDir = resolveOrgRepoDir(homeDir, slug);
  if (!fs.existsSync(repoDir)) return null;
  const registry = loadTechRegistry(homeDir) ?? createSampleRegistry();
  const snap = loadOrgRepo(repoDir);
  const gaps = runDetectGapsSkill(repoDir);
  const validation = validateOrgRepo(repoDir, registry);

  const enrichedTechnologies = snap.technologies.map((t) => {
    const canonical = registry.technologies.get(t.tech_id);
    const neighbors = (registry.adjacency.get(t.tech_id) ?? [])
      .slice(0, 3)
      .map((edge) => {
        const target = registry.technologies.get(edge.target_tech_id);
        return target
          ? {
              tech_id: target.id,
              title: target.title,
              summary: target.summary ?? "",
              score: edge.score ?? null,
            }
          : null;
      })
      .filter((n): n is NonNullable<typeof n> => n !== null);

    return {
      ...t,
      canonical_title: canonical?.title ?? t.tech_id,
      canonical_summary: canonical?.summary ?? "",
      collection_label: canonical?.collection_label ?? null,
      metric1: canonical?.metric1 ?? null,
      adjacent_neighbors: neighbors,
    };
  });

  const companyMapPath = path.join(repoDir, "company-map.json");
  const companyMap = fs.existsSync(companyMapPath)
    ? (JSON.parse(fs.readFileSync(companyMapPath, "utf8")) as {
        nodes: Array<Record<string, unknown>>;
        links: Array<Record<string, unknown>>;
        as_of?: string;
      })
    : null;

  const docLinksPath = path.join(repoDir, "doc-links.json");
  const docLinks = (() => {
    if (!fs.existsSync(docLinksPath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(docLinksPath, "utf8")) as {
        links?: Array<Record<string, unknown>>;
      };
      return Array.isArray(parsed.links) ? parsed.links : [];
    } catch {
      return [];
    }
  })();

  if (companyMap && docLinks.length > 0) {
    const byNode = new Map<string, Array<Record<string, unknown>>>();
    for (const link of docLinks) {
      const nodeId = typeof link.node_id === "string" ? link.node_id : null;
      if (!nodeId) continue;
      const list = byNode.get(nodeId) ?? [];
      list.push(link);
      byNode.set(nodeId, list);
    }
    for (const node of companyMap.nodes) {
      const nodeId = typeof node.id === "string" ? node.id : null;
      const linked = nodeId ? byNode.get(nodeId) : undefined;
      if (!linked?.length) continue;
      node.docs = linked;
      const existingSources = Array.isArray(node.sources)
        ? (node.sources as Array<{ url?: string; title?: string }>)
        : [];
      const seenUrls = new Set(existingSources.map((s) => s.url).filter(Boolean));
      const merged = [...existingSources];
      for (const d of linked) {
        const url = typeof d.url === "string" ? d.url : undefined;
        if (!url || seenUrls.has(url)) continue;
        seenUrls.add(url);
        const role = typeof d.role === "string" ? `[${d.role}] ` : "";
        const title = typeof d.title === "string" ? `${role}${d.title}` : url;
        merged.push({ url, title });
      }
      node.sources = merged;
    }
  }

  const measuresPath = path.join(repoDir, "measures.jsonl");
  const measures = fs.existsSync(measuresPath)
    ? fs
        .readFileSync(measuresPath, "utf8")
        .split("\n")
        .filter((l) => l.trim().length > 0)
        .map((l) => JSON.parse(l) as Record<string, unknown>)
    : [];

  const starlingsLivePath = path.join(repoDir, "starlings-live.json");
  const starlingsLive = fs.existsSync(starlingsLivePath)
    ? (JSON.parse(fs.readFileSync(starlingsLivePath, "utf8")) as Record<string, unknown>)
    : null;

  const watchlistsPath = path.join(repoDir, "watchlists.yaml");
  const watchlists = (() => {
    if (!fs.existsSync(watchlistsPath)) return [];
    try {
      const parsed = YAML.parse(fs.readFileSync(watchlistsPath, "utf8")) as
        | { watchlists?: Array<Record<string, unknown>> }
        | Array<Record<string, unknown>>
        | null;
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.watchlists)) return parsed.watchlists;
      return [];
    } catch {
      return [];
    }
  })();

  const photos = photosOf(snap);
  return {
    slug,
    repo_dir: repoDir,
    registry_count: registry.list.length,
    org: snap.org,
    symbol: loadSymbol(repoDir),
    logo: loadSymbol(repoDir, "logo"),
    translations: loadTranslations(repoDir),
    company_map: companyMap,
    doc_links: docLinks,
    starlings_live: starlingsLive,
    watchlists,
    competency_questions: snap.competencyQuestions.questions,
    measures,
    challenges: snap.challenges,
    technologies: enrichedTechnologies,
    signals: snap.signals.map((s) => (photos.has(s.id) ? { ...s, photo: photos.get(s.id) } : s)),
    themes: snap.themes,
    upcoming: snap.upcoming,
    /** When this payload was made: the day "Coming up" counts from, never the reader's clock */
    built_at: new Date().toISOString(),
    implications: snap.implications,
    briefs: snap.briefs.map((b) => ({ ...b, path: briefPath(b.id) })),
    /** Pages for people who may not open the map, already cut to what they show */
    views: viewPagesOf(repoDir, SLICES),
    proposals: snap.proposals,
    rejections: snap.rejections,
    audit: snap.audit.slice(-25).reverse(),
    gaps,
    validation,
  };
}
