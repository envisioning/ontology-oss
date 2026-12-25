import fs from "node:fs";
import path from "node:path";
import { loadDocLinks } from "../doc-links.js";
import { loadOrgRepo } from "../repo.js";

export interface GapFinding {
  kind:
    | "unlinked_challenge"
    | "stale_high_relevance_tech"
    | "unverified_signal"
    | "unreviewed_hypothesis_challenge"
    | "pending_proposals"
    | "needs_baseline_measure"
    | "stale_measure"
    | "stale_company_map"
    | "unlinked_high_weight_node";
  severity: "high" | "medium" | "low";
  entity_id: string;
  message: string;
}

export interface GapReport {
  org_id: string | null;
  checked_at: string;
  gaps: GapFinding[];
}

/**
 * Deterministic /detect-gaps skill: inspects the org repo graph for missing links,
 * stale high-relevance technologies (>30d), unverified signals, and pending triage.
 */
export function runDetectGapsSkill(repoDir: string, staleDays = 30): GapReport {
  const snapshot = loadOrgRepo(repoDir);
  const nowMs = Date.now();
  const staleMs = staleDays * 24 * 60 * 60 * 1000;
  const gaps: GapFinding[] = [];

  const linkedChallengeIds = new Set(
    snapshot.implications.filter((i) => i.status !== "dismissed").map((i) => i.challenge_id),
  );

  for (const chg of snapshot.challenges) {
    if (chg.status === "dismissed") continue;
    if (!linkedChallengeIds.has(chg.id)) {
      gaps.push({
        kind: "unlinked_challenge",
        severity: chg.priority === "high" ? "high" : "medium",
        entity_id: chg.id,
        message: `Challenge '${chg.title}' (${chg.id}) has zero linked implications.`,
      });
    }
    if (chg.status === "hypothesis") {
      gaps.push({
        kind: "unreviewed_hypothesis_challenge",
        severity: "low",
        entity_id: chg.id,
        message: `Challenge '${chg.title}' (${chg.id}) is still in 'hypothesis' status awaiting human validation.`,
      });
    }
  }

  for (const tech of snapshot.technologies) {
    if (tech.status !== "active" || tech.relevance !== "high") continue;
    if (!tech.last_scanned_at) {
      gaps.push({
        kind: "stale_high_relevance_tech",
        severity: "high",
        entity_id: tech.tech_id,
        message: `High-relevance technology '${tech.tech_id}' has never been scanned for signals.`,
      });
    } else {
      const ageMs = nowMs - Date.parse(tech.last_scanned_at);
      if (Number.isFinite(ageMs) && ageMs > staleMs) {
        gaps.push({
          kind: "stale_high_relevance_tech",
          severity: "medium",
          entity_id: tech.tech_id,
          message: `High-relevance technology '${tech.tech_id}' has stale evidence (> ${staleDays} days).`,
        });
      }
    }
  }

  for (const sig of snapshot.signals) {
    if (sig.grounding === "pending" && !sig.grounding_override) {
      gaps.push({
        kind: "unverified_signal",
        severity: "medium",
        entity_id: sig.id,
        message: `Signal '${sig.title}' (${sig.id}) is pending grounding without a manual override.`,
      });
    }
  }

  const pendingProposals = snapshot.proposals.filter((p) => p.status !== "completed");
  if (pendingProposals.length > 0) {
    gaps.push({
      kind: "pending_proposals",
      severity: "low",
      entity_id: pendingProposals.map((p) => p.id).join(","),
      message: `${pendingProposals.length} proposal(s) awaiting human triage.`,
    });
  }

  // Check measures.jsonl for needs_baseline and stale (> 14 days) latest measures
  const measureStaleDays = 14;
  const measureStaleMs = measureStaleDays * 24 * 60 * 60 * 1000;
  const measuresPath = path.join(repoDir, "measures.jsonl");
  if (fs.existsSync(measuresPath)) {
    const latestByMetric = new Map<string, Record<string, unknown>>();
    const lines = fs.readFileSync(measuresPath, "utf8").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const row = JSON.parse(trimmed) as Record<string, unknown>;
        const metric = String(row.metric ?? "");
        if (metric) latestByMetric.set(metric, row);
      } catch {
        // Malformed rows are caught by validateOrgRepo
      }
    }
    for (const [metric, row] of latestByMetric) {
      const label = String(row.label ?? metric);
      if (row.value === null || row.status === "needs_baseline") {
        gaps.push({
          kind: "needs_baseline_measure",
          severity: "medium",
          entity_id: metric,
          message: `Measure '${label}' (${metric}) needs a baseline value.`,
        });
      } else if (typeof row.as_of === "string") {
        const ageMs = nowMs - Date.parse(row.as_of);
        if (Number.isFinite(ageMs) && ageMs > measureStaleMs) {
          gaps.push({
            kind: "stale_measure",
            severity: "medium",
            entity_id: metric,
            message: `Measure '${label}' (${metric}) is stale (> ${measureStaleDays} days since ${row.as_of}).`,
          });
        }
      }
    }
  }

  // Check company-map.json freshness (> 14 days) when present
  const companyMapPath = path.join(repoDir, "company-map.json");
  if (fs.existsSync(companyMapPath)) {
    let mapTimestampMs = fs.statSync(companyMapPath).mtimeMs;
    try {
      const rawMap = JSON.parse(fs.readFileSync(companyMapPath, "utf8")) as Record<string, unknown>;
      const asOfCandidate = rawMap.as_of ?? rawMap.updated_at ?? rawMap.exported_at;
      if (typeof asOfCandidate === "string") {
        const parsedMs = Date.parse(asOfCandidate);
        if (Number.isFinite(parsedMs)) mapTimestampMs = parsedMs;
      }
    } catch {
      // Fall back to file mtime
    }
    if (nowMs - mapTimestampMs > measureStaleMs) {
      gaps.push({
        kind: "stale_company_map",
        severity: "low",
        entity_id: "company-map.json",
        message: `company-map.json is stale (> ${measureStaleDays} days old).`,
      });
    }

    // When doc-links.json is in use, surface high-weight (weight >= 5) active nodes with no linked docs
    const docLinksPath = path.join(repoDir, "doc-links.json");
    if (fs.existsSync(docLinksPath)) {
      const linkedNodeIds = new Set(loadDocLinks(repoDir).map((l) => l.node_id));
      try {
        const rawMap = JSON.parse(fs.readFileSync(companyMapPath, "utf8")) as {
          nodes?: Array<{ id?: string; title?: string; weight?: number; status?: string }>;
        };
        for (const node of rawMap.nodes ?? []) {
          if (!node.id || node.status === "retired") continue;
          if (typeof node.weight === "number" && node.weight >= 5 && !linkedNodeIds.has(node.id)) {
            gaps.push({
              kind: "unlinked_high_weight_node",
              severity: "low",
              entity_id: node.id,
              message: `High-weight node '${node.title ?? node.id}' (${node.id}, weight ${node.weight}) has no linked docs in doc-links.json.`,
            });
          }
        }
      } catch {
        // Ignore malformed company-map.json here; validateOrgRepo reports it
      }
    }
  }

  return {
    org_id: snapshot.org?.id ?? null,
    checked_at: new Date().toISOString(),
    gaps,
  };
}
