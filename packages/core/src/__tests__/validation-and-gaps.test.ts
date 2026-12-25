import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { triageProposalItem } from "../proposal.js";
import { initOrgRepo, writeJsonFile } from "../repo.js";
import { MeasureSchema, type Proposal } from "../schemas.js";
import { runDetectGapsSkill } from "../skills/detect-gaps.js";
import { validateOrgRepo, validateProposalAgainstRepo } from "../validate.js";

const tmpDirs: string[] = [];

function makeTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "signals-ontology-val-"));
  tmpDirs.push(dir);
  initOrgRepo(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("MeasureSchema and measures.jsonl validation", () => {
  it("parses valid actual and needs_baseline measures", () => {
    const actual = MeasureSchema.parse({
      metric: "signals_mrr_eur",
      label: "Signals MRR",
      value: 600,
      status: "actual",
      unit: "EUR",
      as_of: "2026-12-18",
      source: "manual",
    });
    assert.equal(actual.value, 600);
    assert.equal(actual.status, "actual");

    const needsBaseline = MeasureSchema.parse({
      metric: "weekly_visits",
      label: "Weekly visits",
      value: null,
      status: "needs_baseline",
      as_of: "2026-12-18",
    });
    assert.equal(needsBaseline.value, null);
    assert.equal(needsBaseline.status, "needs_baseline");
  });

  it("flags malformed measures.jsonl rows in validateOrgRepo", () => {
    const repoDir = makeTempRepo();
    fs.writeFileSync(
      path.join(repoDir, "measures.jsonl"),
      `${[
        JSON.stringify({
          metric: "weekly_visits",
          label: "Weekly visits",
          value: null,
          status: "needs_baseline",
          as_of: "2026-12-18",
        }),
        JSON.stringify({
          metric: "broken_metric",
          label: "Broken",
          value: "not-a-number",
          as_of: "2026-12-18",
        }),
      ].join("\n")}\n`,
      "utf8",
    );

    const res = validateOrgRepo(repoDir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((i) => i.code === "invalid_measure_row"));
  });

  it("warns on dangling Implication.target_node_ids against company-map.json", () => {
    const repoDir = makeTempRepo();
    writeJsonFile(path.join(repoDir, "company-map.json"), {
      nodes: [{ id: "node-1", slug: "offering:signals", title: "Signals" }],
    });
    writeJsonFile(path.join(repoDir, "challenges", "chg-growth.json"), {
      id: "chg-growth",
      title: "Growth",
      scope: "org-wide",
      description: "Grow recurring revenue",
      priority: "high",
      status: "validated",
      origin: "human",
      human_override: null,
    });
    writeJsonFile(path.join(repoDir, "technologies", "tech-ai.json"), {
      tech_id: "tech-ai",
      relevance: "high",
      discovery_hop: "direct",
      org_context: "Core AI",
      status: "active",
      last_scanned_at: "2026-12-18T00:00:00Z",
    });
    writeJsonFile(path.join(repoDir, "signals", "sig-1.json"), {
      id: "sig-1",
      title: "AI shift",
      summary: "Summary",
      observed_at: "2026-12-18",
      tech_ids: ["tech-ai"],
      sources: [{ url: "https://example.com/a", verdict: "supports" }],
      grounding: "verified",
      grounding_rationale: "ok",
      grounding_override: null,
    });
    writeJsonFile(path.join(repoDir, "implications", "imp-1.json"), {
      id: "imp-1",
      signal_id: "sig-1",
      tech_id: "tech-ai",
      challenge_id: "chg-growth",
      target_node_ids: ["node-1", "node-missing"],
      direction: "opportunity",
      impact_summary: "Boosts Signals",
      time_horizon: "0-12m",
      confidence: "high",
      status: "accepted",
    });

    const res = validateOrgRepo(repoDir);
    assert.equal(res.ok, true);
    const dangling = res.issues.filter((i) => i.code === "dangling_target_node_ref");
    assert.equal(dangling.length, 1);
    assert.equal(dangling[0]?.severity, "warning");
    assert.ok(dangling[0]?.message.includes("node-missing"));

    // No technology and no challenge: fine with a map item, an error without one.
    const bare = {
      id: "imp-2",
      signal_id: "sig-1",
      direction: "threat",
      impact_summary: "Changes a price",
      time_horizon: "0-12m",
      confidence: "low",
      status: "accepted",
    };
    const file = path.join(repoDir, "implications", "imp-2.json");
    writeJsonFile(file, { ...bare, target_node_ids: ["node-1"] });
    assert.equal(validateOrgRepo(repoDir).ok, true);
    writeJsonFile(file, bare);
    assert.ok(validateOrgRepo(repoDir).issues.some((i) => i.code === "implication_without_target"));
  });
});

describe("Gap detection for measures and company-map", () => {
  it("detects needs_baseline_measure, stale_measure, and stale_company_map", () => {
    const repoDir = makeTempRepo();
    const oldDate = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const freshDate = new Date().toISOString().slice(0, 10);

    fs.writeFileSync(
      path.join(repoDir, "measures.jsonl"),
      `${[
        JSON.stringify({
          metric: "weekly_visits",
          label: "Weekly visits",
          value: null,
          status: "needs_baseline",
          as_of: freshDate,
        }),
        JSON.stringify({
          metric: "trial_to_paid",
          label: "Trial to paid",
          value: 10,
          status: "actual",
          as_of: oldDate,
        }),
        JSON.stringify({
          metric: "signals_mrr",
          label: "Signals MRR",
          value: 600,
          status: "actual",
          as_of: freshDate,
        }),
      ].join("\n")}\n`,
      "utf8",
    );

    writeJsonFile(path.join(repoDir, "company-map.json"), {
      as_of: oldDate,
      nodes: [],
    });

    const report = runDetectGapsSkill(repoDir);
    const kinds = report.gaps.map((g) => `${g.kind}:${g.entity_id}`);
    assert.ok(kinds.includes("needs_baseline_measure:weekly_visits"));
    assert.ok(kinds.includes("stale_measure:trial_to_paid"));
    assert.ok(kinds.includes("stale_company_map:company-map.json"));
    assert.ok(!kinds.includes("stale_measure:signals_mrr"));
  });
});

describe("Challenge human_override protection", () => {
  it("blocks agent proposals that overwrite human_override-protected fields and preserves them on accept", () => {
    const repoDir = makeTempRepo();
    const protectedChallenge = {
      id: "chg-core",
      title: "Human-locked Challenge Title",
      scope: "org-wide",
      description: "Locked description",
      priority: "high",
      status: "validated",
      origin: "human",
      human_override: {
        actor: "michel",
        reason: "Board-approved priority",
        at: "2026-12-18T10:00:00Z",
      },
    };
    writeJsonFile(path.join(repoDir, "challenges", "chg-core.json"), protectedChallenge);

    const agentProposal: Proposal = {
      id: "prop-agent-override-test",
      skill: "signals-mcp@v0.1",
      model: "test-model",
      origin: "agent_mcp",
      created_at: "2026-12-19T10:00:00Z",
      rationale: "Attempt to downgrade challenge priority",
      status: "pending",
      items: [
        {
          item_id: "item-1",
          op: "update",
          entity_type: "challenge",
          path: "challenges/chg-core.json",
          value: {
            ...protectedChallenge,
            priority: "low",
            title: "Agent Rewritten Title",
            human_override: null,
          },
          depends_on: [],
          triage: { status: "pending" },
        },
      ],
    };

    const val = validateProposalAgainstRepo(repoDir, agentProposal);
    assert.equal(val.ok, false);
    assert.ok(val.issues.some((i) => i.code === "human_override_protected"));

    // Even if a proposal was staged prior to the override being set, triageProposalItem('accept')
    // must preserve the human-overridden fields.
    writeJsonFile(path.join(repoDir, "proposals", `${agentProposal.id}.json`), agentProposal);
    triageProposalItem(repoDir, agentProposal.id, {
      itemId: "item-1",
      action: "accept",
      actor: "reviewer",
    });

    const saved = JSON.parse(
      fs.readFileSync(path.join(repoDir, "challenges", "chg-core.json"), "utf8"),
    ) as typeof protectedChallenge;
    assert.equal(saved.title, "Human-locked Challenge Title");
    assert.equal(saved.priority, "high");
    assert.equal(saved.human_override?.actor, "michel");
  });
});

describe("latest_read", () => {
  const org = (latest_read: unknown) => ({
    id: "org:x",
    name: "X",
    url: "https://www.envisioning.com",
    sector: "research",
    summary: "A research institute.",
    latest_read,
    updated_at: "2026-12-22T00:00:00.000Z",
  });
  const codes = (latest_read: unknown) => {
    const repoDir = makeTempRepo();
    writeJsonFile(path.join(repoDir, "org.json"), org(latest_read));
    writeJsonFile(path.join(repoDir, "signals", "sig-1.json"), {
      id: "sig-1",
      title: "s",
      summary: "s",
      observed_at: "2026-12-01",
      grounding: "pending",
      sources: [],
    });
    return validateOrgRepo(repoDir).issues.map((i) => i.code);
  };

  it("wants a signal behind every sentence", () => {
    const as_of = "2026-12-22";
    assert.deepEqual(codes({ sentences: [{ text: "a", signal_ids: ["sig-1"] }], as_of }), []);
    assert.deepEqual(codes({ sentences: [{ text: "a" }], as_of }), ["read_without_signal"]);
    assert.deepEqual(codes({ sentences: [{ text: "a", signal_ids: ["sig-2"] }], as_of }), ["dangling_signal_ref"]);
    assert.deepEqual(codes({ text: "The older form.", as_of }), ["read_without_signal"]);
  });
});

describe("numbers", () => {
  it("fails on an invented value and warns when the source is not named", () => {
    const repoDir = makeTempRepo();
    const row = (metric: string, value: number | null, source: string) =>
      JSON.stringify({ metric, label: metric, value, as_of: "2026-12-22", source });
    fs.writeFileSync(
      path.join(repoDir, "measures.jsonl"),
      [
        row("a", 1, "simulated"),
        row("b", 1, "public"),
        row("c", 1, "https://www.cbs.nl"),
        row("d", null, "simulated"),
      ].join("\n"),
    );
    const found = validateOrgRepo(repoDir).issues.filter((i) => /^[abcd]$/.test(i.entity_id ?? ""));
    assert.deepEqual(
      found.map((i) => `${i.entity_id} ${i.code}`),
      ["a invented_number", "b measure_without_source"],
    );
  });
});
