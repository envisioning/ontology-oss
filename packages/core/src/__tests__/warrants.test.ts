import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { addSigner, revokeSigner, verifyAuditLog } from "../audit-log.js";
import { InvariantRefusal, stageProposal, triageProposalItem } from "../proposal.js";
import { initOrgRepo, writeJsonFile } from "../repo.js";
import type { Proposal, StateInvariant } from "../schemas.js";
import { createSignerKey, keysDirOf, setPassphraseReader } from "../signer-keys.js";
import { issueWarrant, listWarrants } from "../warrants.js";

function makeWorkspace(): { home: string; repo: string; keysDir: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "so-warrant-test-"));
  const repo = path.join(home, "orgs", "org-test");
  initOrgRepo(repo);
  return { home, repo, keysDir: keysDirOf(repo) };
}

function writeRule(repo: string, id: string, enforcement: StateInvariant["enforcement"]) {
  const rule: StateInvariant = {
    id,
    title: `Rule ${id}`,
    summary: "Test invariant",
    severity: "high",
    enforcement,
    target_node_ids: [],
    status: "active",
  };
  writeJsonFile(path.join(repo, "invariants", `${id}.json`), rule);
}

function vendorProposal(repos: string[], signals: string[] = ["SUPABASE_SERVICE_ROLE_KEY"]): Proposal {
  return {
    id: "prop-vendor-warrant",
    created_at: "2026-12-25T10:00:00Z",
    skill: "audit-bot",
    model: "mock:claude",
    origin: "outside_in",
    rationale: "Audit vendor dependency",
    status: "pending",
    items: [
      {
        item_id: "item-supabase",
        op: "add",
        entity_type: "vendor_dependency",
        path: "dependencies/supabase.json",
        value: {
          id: "vendor-supabase",
          title: "Supabase",
          class: "resource",
          type: "third_party_vendor",
          repo_count: repos.length,
          repos,
          signals,
          blast_radius: "high",
          status: "proposed",
        },
        depends_on: [],
        triage: { status: "pending" },
      },
    ],
  };
}

describe("Signed warrants for gated invariants (decision 0015)", () => {
  afterEach(() => {
    setPassphraseReader(null);
  });

  it("lets a person-signed warrant unlock a gated item and logs warrant_hash", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    const botPub = createSignerKey(keysDir, "audit-bot", "agent");
    addSigner(repo, { signer: "mz", kind: "person", publicKey: mzPub, names: ["Michell Zappa"] });
    addSigner(repo, { signer: "audit-bot", kind: "agent", publicKey: botPub, bySigner: "mz" });
    writeRule(repo, "inv-service-role-blast-radius", "gate");

    stageProposal(repo, vendorProposal(["api", "worker", "web"]), null, { signer: "audit-bot" });

    // Without a warrant, acceptance is refused
    assert.throws(
      () =>
        triageProposalItem(repo, "prop-vendor-warrant", {
          itemId: "item-supabase",
          action: "accept",
          actor: "audit-bot",
          signer: "audit-bot",
        }),
      InvariantRefusal,
    );

    // An agent cannot issue a warrant
    assert.throws(
      () =>
        issueWarrant(repo, {
          proposalId: "prop-vendor-warrant",
          itemId: "item-supabase",
          reason: "Agent trying to self-approve",
          bySigner: "audit-bot",
        }),
      /only a person may do/,
    );

    // A person issues a warrant for the exact gated item
    const issued = issueWarrant(repo, {
      proposalId: "prop-vendor-warrant",
      itemId: "item-supabase",
      reason: "Temporary migration window until worker split lands",
      bySigner: "mz",
    });
    assert.deepEqual(issued.warrant.invariants, ["inv-service-role-blast-radius"]);
    assert.equal(listWarrants(repo).length, 1);

    // Now acceptance succeeds and records warrant_hash in audit.jsonl
    triageProposalItem(repo, "prop-vendor-warrant", {
      itemId: "item-supabase",
      action: "accept",
      actor: "audit-bot",
      signer: "audit-bot",
    });
    assert.equal(fs.existsSync(path.join(repo, "dependencies", "supabase.json")), true);

    const lines = fs
      .readFileSync(path.join(repo, "audit.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { event: string; detail: Record<string, unknown> });
    const accepted = lines.find((l) => l.event === "proposal_accepted");
    assert.equal(accepted?.detail.warrant_hash, issued.hash);
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("never overrides hard_reject rules", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    addSigner(repo, { signer: "mz", kind: "person", publicKey: mzPub });

    // Stage before the hard_reject rule exists, then add the hard_reject rule
    stageProposal(repo, vendorProposal(["api", "worker", "web"]), null, { signer: "mz" });
    writeRule(repo, "inv-service-role-blast-radius", "hard_reject");

    assert.throws(
      () =>
        issueWarrant(repo, {
          proposalId: "prop-vendor-warrant",
          itemId: "item-supabase",
          reason: "Trying to override hard_reject",
          bySigner: "mz",
        }),
      /hard_reject/,
    );

    assert.throws(
      () =>
        triageProposalItem(repo, "prop-vendor-warrant", {
          itemId: "item-supabase",
          action: "accept",
          actor: "mz",
          signer: "mz",
        }),
      InvariantRefusal,
    );
  });

  it("rejects a warrant when the item is edited, expired, missing a rule, or the issuer is revoked", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    const mz2Pub = createSignerKey(keysDir, "mz-2", "person");
    addSigner(repo, { signer: "mz", kind: "person", publicKey: mzPub });
    addSigner(repo, { signer: "mz-2", kind: "person", publicKey: mz2Pub, bySigner: "mz" });
    writeRule(repo, "inv-service-role-blast-radius", "gate");

    stageProposal(
      repo,
      vendorProposal(["api", "worker", "web"], ["SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY"]),
      null,
      { signer: "mz" },
    );

    // 1. Expired warrant does not pass
    issueWarrant(repo, {
      proposalId: "prop-vendor-warrant",
      itemId: "item-supabase",
      reason: "Already expired",
      bySigner: "mz",
      expiresAt: "2020-01-01T00:00:00Z",
    });
    assert.throws(
      () =>
        triageProposalItem(repo, "prop-vendor-warrant", {
          itemId: "item-supabase",
          action: "accept",
          actor: "mz",
          signer: "mz",
        }),
      InvariantRefusal,
    );

    // 2. Live warrant does not survive an edit to the payload
    issueWarrant(repo, {
      proposalId: "prop-vendor-warrant",
      itemId: "item-supabase",
      reason: "Valid for 3 repos only",
      bySigner: "mz",
    });
    assert.throws(
      () =>
        triageProposalItem(repo, "prop-vendor-warrant", {
          itemId: "item-supabase",
          action: "edit",
          actor: "mz",
          signer: "mz",
          editedValue: {
            ...vendorProposal(["api", "worker", "web", "admin"]).items[0]!.value,
          },
        }),
      InvariantRefusal,
    );

    // 3. Adding a second gated rule that the warrant did not waive still blocks acceptance
    writeRule(repo, "inv-llm-spend-containment", "gate");
    assert.throws(
      () =>
        triageProposalItem(repo, "prop-vendor-warrant", {
          itemId: "item-supabase",
          action: "accept",
          actor: "mz",
          signer: "mz",
        }),
      InvariantRefusal,
    );

    // 4. Issuing a fresh warrant covering both rules, then revoking the issuer, invalidates it
    issueWarrant(repo, {
      proposalId: "prop-vendor-warrant",
      itemId: "item-supabase",
      reason: "Covering both rules",
      bySigner: "mz",
    });
    revokeSigner(repo, { signer: "mz", reason: "Rotated key", bySigner: "mz-2" });
    assert.throws(
      () =>
        triageProposalItem(repo, "prop-vendor-warrant", {
          itemId: "item-supabase",
          action: "accept",
          actor: "mz-2",
          signer: "mz-2",
        }),
      InvariantRefusal,
    );

    assert.deepEqual(verifyAuditLog(repo), []);
  });
});
