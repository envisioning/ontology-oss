import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  initOrgRepo,
  resolveOrgRepoDir,
  runOnboardSkill,
  runRefreshAllSkill,
} from "../index.js";

function makeTempHome(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "signals-factory-test-"));
}

describe("Org Factory CLI skills (onboard & refresh-all)", () => {
  it("onboards an organization with mock:claude and returns a structured summary", async () => {
    const homeDir = makeTempHome();

    const result = await runOnboardSkill({
      url: "https://acme-energy.example.com",
      slug: "acme-energy",
      model: "mock:claude",
      homeDir,
      publicOnly: true,
      skipReachabilityProbe: true,
    });

    assert.equal(result.org_slug, "acme-energy");
    assert.equal(result.repo_dir, resolveOrgRepoDir(homeDir, "acme-energy"));
    assert.equal(result.url, "https://acme-energy.example.com");
    assert.ok(result.proposal_id.length > 0);
    assert.ok(fs.existsSync(result.proposal_path));
    assert.equal(result.staged_proposals, 1);
    assert.ok(result.staged_items > 0);
    assert.equal(result.validation.ok, true);
    assert.equal(result.validation.errors, 0);
    assert.ok(result.gaps.total >= 1);
    assert.equal(result.gaps.by_kind.pending_proposals, 1);
  });

  it("refresh-all scans all org-* directories and aggregates portfolio health", async () => {
    const homeDir = makeTempHome();

    // Org 1: freshly onboarded with a pending proposal
    await runOnboardSkill({
      url: "https://alpha-bio.example.com",
      slug: "alpha-bio",
      model: "mock:claude",
      homeDir,
      skipReachabilityProbe: true,
    });

    // Org 2: initialized repo with a needs_baseline measure and a stale measure
    const betaDir = resolveOrgRepoDir(homeDir, "beta-grid");
    initOrgRepo(betaDir);
    const staleDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    const measuresLines = [
      JSON.stringify({
        metric: "ai_readiness_score",
        label: "AI Readiness Score",
        value: null,
        unit: "score",
        as_of: new Date().toISOString(),
        status: "needs_baseline",
      }),
      JSON.stringify({
        metric: "grid_latency_ms",
        label: "Grid Latency",
        value: 42,
        unit: "ms",
        as_of: staleDate,
        status: "actual",
      }),
    ];
    fs.writeFileSync(path.join(betaDir, "measures.jsonl"), `${measuresLines.join("\n")}\n`, "utf8");

    const portfolio = runRefreshAllSkill({ homeDir });

    assert.equal(portfolio.orgs_count, 2);
    assert.deepEqual(
      portfolio.orgs.map((o) => o.slug),
      ["alpha-bio", "beta-grid"],
    );

    const alpha = portfolio.orgs.find((o) => o.slug === "alpha-bio");
    assert.ok(alpha);
    assert.equal(alpha.ok, true);
    assert.equal(alpha.errors, 0);
    assert.equal(alpha.pending_proposals, 1);
    assert.equal(alpha.needs_baseline, 0);

    const beta = portfolio.orgs.find((o) => o.slug === "beta-grid");
    assert.ok(beta);
    assert.equal(beta.ok, true);
    assert.equal(beta.errors, 0);
    assert.equal(beta.pending_proposals, 0);
    assert.equal(beta.needs_baseline, 1);
    assert.equal(beta.stale_items, 1);

    assert.equal(portfolio.totals.errors, 0);
    assert.equal(portfolio.totals.pending_proposals, 1);
    assert.equal(portfolio.totals.needs_baseline, 1);
    assert.equal(portfolio.totals.stale_items, 1);
  });
});
