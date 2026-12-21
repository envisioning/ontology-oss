import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir, resolveOrgRepoDir, resolveOrgsDir, slugify } from "../paths.js";
import { createSampleRegistry, loadTechRegistry } from "../registry.js";
import { loadOrgRepo } from "../repo.js";
import { type ValidationIssue, validateOrgRepo } from "../validate.js";
import { type GapFinding, runDetectGapsSkill } from "./detect-gaps.js";
import { runMapUrlSkill } from "./map-url.js";

export interface OnboardOptions {
  url: string;
  slug?: string;
  orgName?: string;
  locale?: string;
  model?: string;
  homeDir?: string;
  publicOnly?: boolean;
  skipReachabilityProbe?: boolean;
}

export interface OnboardResult {
  org_slug: string;
  repo_dir: string;
  url: string;
  proposal_id: string;
  proposal_path: string;
  staged_proposals: number;
  staged_items: number;
  resolved_model: string;
  latency_ms: number;
  validation: {
    ok: boolean;
    errors: number;
    warnings: number;
    issues: ValidationIssue[];
  };
  gaps: {
    total: number;
    by_kind: Record<string, number>;
    by_severity: {
      high: number;
      medium: number;
      low: number;
    };
    items: GapFinding[];
  };
}

export interface RefreshAllOptions {
  homeDir?: string;
  staleDays?: number;
}

export interface OrgHealthRow {
  slug: string;
  repo_dir: string;
  ok: boolean;
  errors: number;
  warnings: number;
  pending_proposals: number;
  needs_baseline: number;
  stale_items: number;
  total_gaps: number;
}

export interface RefreshAllResult {
  checked_at: string;
  home_dir: string;
  orgs_count: number;
  totals: {
    errors: number;
    warnings: number;
    pending_proposals: number;
    needs_baseline: number;
    stale_items: number;
    total_gaps: number;
  };
  orgs: OrgHealthRow[];
}

function inferSlugFromUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.replace(/^www\./, "");
  const base = host.split(".")[0] ?? host;
  return slugify(base || "org");
}

function isStaleGapKind(kind: GapFinding["kind"]): boolean {
  return (
    kind === "stale_high_relevance_tech" ||
    kind === "stale_measure" ||
    kind === "stale_company_map"
  );
}

/**
 * Org Factory `onboard` skill: chains `runMapUrlSkill` → `validateOrgRepo` → `runDetectGapsSkill`
 * and returns a structured onboarding summary.
 */
export async function runOnboardSkill(options: OnboardOptions): Promise<OnboardResult> {
  const homeDir = resolveHomeDir(options.homeDir);
  const orgSlug = slugify(options.slug ?? inferSlugFromUrl(options.url));
  const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
  const registry = loadTechRegistry(homeDir) ?? createSampleRegistry();

  const mapResult = await runMapUrlSkill({
    url: options.url,
    orgSlug,
    orgName: options.orgName,
    locale: options.locale ?? "en",
    sensitivityPolicy: options.publicOnly ? "public_only" : "internal_allowed",
    modelSpec: options.model ?? "claude",
    repoDir,
    registry,
    skipReachabilityProbe: options.skipReachabilityProbe,
  });

  const validation = validateOrgRepo(repoDir, registry);
  const gapReport = runDetectGapsSkill(repoDir);
  const snapshot = loadOrgRepo(repoDir);

  const errors = validation.issues.filter((i) => i.severity === "error").length;
  const warnings = validation.issues.filter((i) => i.severity === "warning").length;

  const byKind: Record<string, number> = {};
  const bySeverity = { high: 0, medium: 0, low: 0 };
  for (const gap of gapReport.gaps) {
    byKind[gap.kind] = (byKind[gap.kind] ?? 0) + 1;
    bySeverity[gap.severity] += 1;
  }

  const pendingProposalsCount = snapshot.proposals.filter((p) => p.status !== "completed").length;

  return {
    org_slug: orgSlug,
    repo_dir: repoDir,
    url: options.url,
    proposal_id: mapResult.proposal.id,
    proposal_path: mapResult.proposalPath,
    staged_proposals: pendingProposalsCount,
    staged_items: mapResult.proposal.items.length,
    resolved_model: mapResult.resolvedModel,
    latency_ms: mapResult.latencyMs,
    validation: {
      ok: validation.ok,
      errors,
      warnings,
      issues: validation.issues,
    },
    gaps: {
      total: gapReport.gaps.length,
      by_kind: byKind,
      by_severity: bySeverity,
      items: gapReport.gaps,
    },
  };
}

/**
 * Org Factory `refresh-all` skill: iterates over all `org-*` directories in `$SIGNALS_HOME/orgs/`,
 * runs `validateOrgRepo` + `runDetectGapsSkill` on each, and returns a portfolio health table.
 */
export function runRefreshAllSkill(options: RefreshAllOptions = {}): RefreshAllResult {
  const homeDir = resolveHomeDir(options.homeDir);
  const orgsDir = resolveOrgsDir(homeDir);
  const registry = loadTechRegistry(homeDir);
  const staleDays = options.staleDays ?? 30;

  const orgDirs: string[] = [];
  if (fs.existsSync(orgsDir)) {
    for (const entry of fs.readdirSync(orgsDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith("org-")) {
        orgDirs.push(entry.name);
      }
    }
  }
  orgDirs.sort();

  const orgs: OrgHealthRow[] = [];
  const totals = {
    errors: 0,
    warnings: 0,
    pending_proposals: 0,
    needs_baseline: 0,
    stale_items: 0,
    total_gaps: 0,
  };

  for (const dirName of orgDirs) {
    const slug = dirName.replace(/^org-/, "");
    const repoDir = path.join(orgsDir, dirName);
    const validation = validateOrgRepo(repoDir, registry);
    const errors = validation.issues.filter((i) => i.severity === "error").length;
    const warnings = validation.issues.filter((i) => i.severity === "warning").length;

    let pendingProposals = 0;
    let needsBaseline = 0;
    let staleItems = 0;
    let totalGaps = 0;

    try {
      const snapshot = loadOrgRepo(repoDir);
      pendingProposals = snapshot.proposals.filter((p) => p.status !== "completed").length;
      const gapReport = runDetectGapsSkill(repoDir, staleDays);
      totalGaps = gapReport.gaps.length;
      needsBaseline = gapReport.gaps.filter((g) => g.kind === "needs_baseline_measure").length;
      staleItems = gapReport.gaps.filter((g) => isStaleGapKind(g.kind)).length;
    } catch {
      // Schema parse errors are already captured in validation.issues
    }

    orgs.push({
      slug,
      repo_dir: repoDir,
      ok: validation.ok,
      errors,
      warnings,
      pending_proposals: pendingProposals,
      needs_baseline: needsBaseline,
      stale_items: staleItems,
      total_gaps: totalGaps,
    });

    totals.errors += errors;
    totals.warnings += warnings;
    totals.pending_proposals += pendingProposals;
    totals.needs_baseline += needsBaseline;
    totals.stale_items += staleItems;
    totals.total_gaps += totalGaps;
  }

  return {
    checked_at: new Date().toISOString(),
    home_dir: homeDir,
    orgs_count: orgs.length,
    totals,
    orgs,
  };
}
