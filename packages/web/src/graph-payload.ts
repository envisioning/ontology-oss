import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import {
  createSampleRegistry,
  loadOrgRepo,
  loadTechRegistry,
  resolveOrgRepoDir,
  runDetectGapsSkill,
  validateOrgRepo,
} from "@signals-ontology/core";
import { loadSymbol } from "./org-symbol.js";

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

  return {
    slug,
    repo_dir: repoDir,
    registry_count: registry.list.length,
    org: snap.org,
    symbol: loadSymbol(repoDir),
    company_map: companyMap,
    starlings_live: starlingsLive,
    watchlists,
    competency_questions: snap.competencyQuestions.questions,
    measures,
    challenges: snap.challenges,
    technologies: enrichedTechnologies,
    signals: snap.signals,
    themes: snap.themes,
    implications: snap.implications,
    proposals: snap.proposals,
    rejections: snap.rejections,
    audit: snap.audit.slice(-25).reverse(),
    gaps,
    validation,
  };
}
