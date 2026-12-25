import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateInvariants } from "../invariants.js";
import type { Proposal, StateInvariant } from "../schemas.js";

function makeProposal(signals: string[], repos: string[]): Proposal {
  return {
    id: "prop-test-inv",
    skill: "audit-topology",
    model: "deterministic-scanner-v0",
    origin: "internal_context",
    created_at: "2026-12-25T12:00:00Z",
    rationale: "Test vendor dependency proposal",
    status: "pending",
    items: [
      {
        item_id: "item-1",
        op: "add",
        entity_type: "vendor_dependency",
        path: "dependencies/openrouter.json",
        depends_on: [],
        triage: { status: "pending" },
        value: {
          id: "vendor-openrouter",
          title: "OpenRouter",
          class: "resource",
          type: "third_party_vendor",
          repo_count: repos.length,
          repos,
          signals,
          status: "proposed",
        },
      },
    ],
  };
}

describe("State Invariant Gate", () => {
  it("hard-rejects direct LLM keys when inv-llm-spend-containment is hard_reject", () => {
    const inv: StateInvariant = {
      id: "inv-llm-spend-containment",
      title: "LLM Spend Containment",
      severity: "high",
      summary: "Route all LLM calls through AI_GATEWAY",
      enforcement: "hard_reject",
      target_node_ids: [],
      status: "active",
    };

    const res = evaluateInvariants(
      makeProposal(["env:OPENROUTER_API_KEY"], ["www", "core-web"]),
      [inv],
    );
    assert.equal(res.ok, false);
    assert.equal(res.hard_rejected.length, 1);
    assert.equal(res.hard_rejected[0]?.invariant_id, "inv-llm-spend-containment");
  });

  it("allows proposal with advisory warning when enforcement is advisory", () => {
    const inv: StateInvariant = {
      id: "inv-llm-spend-containment",
      title: "LLM Spend Containment",
      severity: "high",
      summary: "Route all LLM calls through AI_GATEWAY",
      enforcement: "advisory",
      target_node_ids: [],
      status: "active",
    };

    const res = evaluateInvariants(
      makeProposal(["env:OPENAI_API_KEY"], ["research"]),
      [inv],
    );
    assert.equal(res.ok, true);
    assert.equal(res.advisories.length, 1);
    assert.equal(res.hard_rejected.length, 0);
  });

  it("gates SUPABASE_SERVICE_ROLE_KEY when fan-out exceeds 2 repos", () => {
    const inv: StateInvariant = {
      id: "inv-service-role-blast-radius",
      title: "Service Role Blast Radius",
      severity: "high",
      summary: "Limit service role key fan-out",
      enforcement: "gate",
      target_node_ids: [],
      status: "active",
    };

    const res = evaluateInvariants(
      makeProposal(["env:SUPABASE_SERVICE_ROLE_KEY"], ["www", "core-web", "research"]),
      [inv],
    );
    assert.equal(res.ok, true);
    assert.equal(res.gated.length, 1);
  });
});
