import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  classifyReachability,
  createSampleRegistry,
  loadOrgRepo,
  resolveOrgRepoDir,
  runCompetencyTestsSkill,
  runDetectGapsSkill,
  runMapUrlSkill,
  stageProposal,
  triageProposalItem,
  validateOrgRepo,
} from "../index.js";

function makeTempHome(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "signals-ontology-test-"));
}

describe("signals-ontology core", () => {
  it("classifies ADR-0050 reachability states accurately", () => {
    assert.equal(classifyReachability(200, false), "reachable");
    assert.equal(classifyReachability(403, false), "inconclusive");
    assert.equal(classifyReachability(429, false), "inconclusive");
    assert.equal(classifyReachability(404, false), "unreachable");
    assert.equal(classifyReachability(null, false), "unreachable");
    assert.equal(classifyReachability(404, true), "reachable");
  });

  it("maps URL with mock adapter, stages proposal, triages items, validates, and runs CQs", async () => {
    const home = makeTempHome();
    const repoDir = resolveOrgRepoDir(home, "atelier-retail");
    const registry = createSampleRegistry();

    const mapped = await runMapUrlSkill({
      url: "https://apparelsignals.com",
      orgSlug: "atelier-retail",
      orgName: "Apparel Signals",
      modelSpec: "mock:claude",
      repoDir,
      registry,
    });

    assert.equal(mapped.proposal.status, "pending");
    assert.ok(mapped.proposal.items.length >= 5);

    // Before triage, org.json is not yet on main
    const preSnapshot = loadOrgRepo(repoDir);
    assert.equal(preSnapshot.org, null);

    // Accept all items in order
    for (const item of mapped.proposal.items) {
      triageProposalItem(repoDir, mapped.proposal.id, {
        itemId: item.item_id,
        action: "accept",
        actor: "tester",
      });
    }

    const postSnapshot = loadOrgRepo(repoDir);
    assert.equal(postSnapshot.org?.id, "org:atelier-retail");
    assert.equal(postSnapshot.challenges.length, 1);
    assert.equal(postSnapshot.technologies.length, 2);
    assert.equal(postSnapshot.signals.length, 1);
    assert.equal(postSnapshot.implications.length, 1);

    const validation = validateOrgRepo(repoDir, registry);
    assert.equal(validation.ok, true, JSON.stringify(validation.issues));

    const gaps = runDetectGapsSkill(repoDir);
    assert.equal(gaps.org_id, "org:atelier-retail");

    const tests = await runCompetencyTestsSkill(repoDir, { modelSpec: "mock:claude" });
    assert.equal(tests.passed_structural, tests.total);
    assert.equal(tests.results[0]?.judge_score, 85);
  });

  it("cascade-blocks dependent implications when a signal is dismissed and logs rejection memory", async () => {
    const home = makeTempHome();
    const repoDir = resolveOrgRepoDir(home, "cascade-test");
    const registry = createSampleRegistry();

    const mapped = await runMapUrlSkill({
      url: "https://example.org",
      orgSlug: "cascade-test",
      modelSpec: "mock:claude",
      repoDir,
      registry,
    });

    const sigItem = mapped.proposal.items.find((i) => i.entity_type === "signal");
    const impItem = mapped.proposal.items.find((i) => i.entity_type === "implication");
    assert.ok(sigItem && impItem);

    const { proposal } = triageProposalItem(repoDir, mapped.proposal.id, {
      itemId: sigItem.item_id,
      action: "dismiss",
      actor: "mz",
      reason: "Too generic for our roadmap",
    });

    const updatedImp = proposal.items.find((i) => i.item_id === impItem.item_id);
    assert.equal(updatedImp?.triage.status, "blocked_by_dismissal");

    const snapshot = loadOrgRepo(repoDir);
    assert.equal(snapshot.rejections.length, 1);
    assert.equal(snapshot.rejections[0]?.reason, "Too generic for our roadmap");
  });

  it("enforces sensitivity_policy='public_only' against internal_context proposals", async () => {
    const home = makeTempHome();
    const repoDir = resolveOrgRepoDir(home, "northport");
    const registry = createSampleRegistry();

    const mapped = await runMapUrlSkill({
      url: "https://northport.example",
      orgSlug: "northport",
      orgName: "Northport City",
      locale: "nl",
      sensitivityPolicy: "public_only",
      modelSpec: "mock:claude",
      repoDir,
      registry,
    });

    const orgItem = mapped.proposal.items.find((i) => i.entity_type === "organization");
    assert.ok(orgItem);
    triageProposalItem(repoDir, mapped.proposal.id, {
      itemId: orgItem.item_id,
      action: "accept",
      actor: "roy",
    });

    assert.throws(() => {
      stageProposal(
        repoDir,
        {
          id: "prop-internal-01",
          skill: "ingest-context@v0.3",
          model: "mock:claude",
          origin: "internal_context",
          created_at: new Date().toISOString(),
          rationale: "Attempt internal upload on public_only org",
          status: "pending",
          items: [
            {
              item_id: "item-1",
              op: "add",
              entity_type: "challenge",
              path: "challenges/chg-099.json",
              depends_on: [],
              triage: { status: "pending" },
              value: {
                id: "chg-099",
                title: "Internal network topology",
                scope: "unit",
                description: "Should be blocked",
                priority: "high",
                status: "hypothesis",
                origin: "internal_context",
                human_override: null,
              },
            },
          ],
        },
        registry,
      );
    }, /sensitivity_policy_violation/);
  });
});
