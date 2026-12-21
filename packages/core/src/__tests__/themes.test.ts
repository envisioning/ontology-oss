import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { stageProposal, triageProposalItem } from "../proposal.js";
import { initOrgRepo, loadOrgRepo } from "../repo.js";
import { ProposalSchema } from "../schemas.js";
import { runCompetencyTestsSkill } from "../skills/run-tests.js";
import { validateOrgRepo } from "../validate.js";

const item = (item_id: string, entity_type: string, path: string, value: object) => ({
  item_id,
  op: "add",
  entity_type,
  path,
  value,
});

const proposal = (items: object[]) =>
  ProposalSchema.parse({
    id: "prop-themes",
    skill: "test",
    model: "none",
    created_at: new Date().toISOString(),
    rationale: "test",
    items,
  });

test("an accepted theme groups signals and carries an implication without a signal", async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "themes-"));
  initOrgRepo(repo);
  const items = [
    item("s", "signal", "signals/sig-1.json", {
      id: "sig-1",
      title: "s",
      summary: "s",
      observed_at: new Date().toISOString(),
      grounding: "verified",
      sources: [{ url: "https://www.who.int", verdict: "supports" }],
    }),
    item("t", "theme", "themes/thm-1.json", {
      id: "thm-1",
      title: "t",
      summary: "t",
      signal_ids: ["sig-1", "sig-9"],
    }),
    item("c", "challenge", "challenges/chg-1.json", {
      id: "chg-1",
      title: "c",
      scope: "org-wide",
      description: "c",
    }),
    item("i", "implication", "implications/imp-1.json", {
      id: "imp-1",
      theme_id: "thm-1",
      challenge_id: "chg-1",
      direction: "threat",
      impact_summary: "i",
      time_horizon: "5y+",
      confidence: "low",
    }),
  ];
  stageProposal(repo, proposal(items));
  for (const id of ["s", "t", "c", "i"]) {
    triageProposalItem(repo, "prop-themes", { itemId: id, action: "accept", actor: "test" });
  }
  assert.equal(loadOrgRepo(repo).themes[0]?.status, "active");
  const check = validateOrgRepo(repo);
  assert.deepEqual(check.issues.filter((x) => x.severity === "error"), []);
  assert.ok(check.issues.some((x) => x.code === "theme_missing_signal"));
  // The check needs a technology too, so it still fails, but it must see the implication.
  const report = await runCompetencyTestsSkill(repo, { structuralOnly: true });
  assert.match(report.results[0]?.gaps[0] ?? "", /and 1 linked implications/);
});

test("an implication needs a signal or a theme", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "themes-"));
  initOrgRepo(repo);
  const bare = item("i", "implication", "implications/imp-1.json", {
    id: "imp-1",
    challenge_id: "chg-1",
    direction: "threat",
    impact_summary: "i",
    time_horizon: "5y+",
    confidence: "low",
  });
  assert.throws(() => stageProposal(repo, proposal([bare])), /implication_without_basis/);
});
