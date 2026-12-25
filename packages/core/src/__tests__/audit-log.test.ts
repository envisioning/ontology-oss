import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { appendAudit, verifyAuditLog } from "../audit-log.js";
import { InvariantRefusal, stageProposal, triageProposalItem } from "../proposal.js";
import { commitRepoChanges, initOrgRepo } from "../repo.js";
import type { AuditEntry, Proposal, StateInvariant } from "../schemas.js";
import { validateOrgRepo } from "../validate.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** An org repo inside a home folder, so the ledger beside `orgs/` is in play */
function makeOrg(): { repo: string; log: string; home: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "so-audit-"));
  const repo = path.join(home, "orgs", "org-envisioning");
  initOrgRepo(repo);
  git(repo, "config", "user.email", "test@example.invalid");
  git(repo, "config", "user.name", "Test");
  return { repo, log: path.join(repo, "audit.jsonl"), home };
}

const entry = (n: number) => ({
  at: `2026-12-25T12:00:0${n}.000Z`,
  event: "proposal_staged" as const,
  actor: "test",
  proposal_id: `prop-${n}`,
  detail: {},
});

const readLog = (log: string) => fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
const writeLog = (log: string, lines: string[]) => fs.writeFileSync(log, `${lines.join("\n")}\n`);
const readAudit = (repo: string): AuditEntry[] =>
  readLog(path.join(repo, "audit.jsonl")).map((l) => JSON.parse(l) as AuditEntry);
const codes = (repo: string) => [...new Set(verifyAuditLog(repo).map((i) => i.code))];

function rule(repo: string, enforcement: StateInvariant["enforcement"]): void {
  const dir = path.join(repo, "invariants");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "inv-service-role-blast-radius.json"),
    JSON.stringify({
      id: "inv-service-role-blast-radius",
      title: "Service role key",
      severity: "high",
      summary: "At most two repos hold the service role key",
      enforcement,
      target_node_ids: [],
      status: "active",
    }),
  );
}

const vendor = (repos: string[]) => ({
  id: "vendor-supabase",
  title: "Supabase",
  class: "resource",
  type: "third_party_vendor",
  repo_count: repos.length,
  repos,
  signals: ["env:SUPABASE_SERVICE_ROLE_KEY"],
  status: "proposed",
});

const proposal = (repos: string[]): Proposal => ({
  id: "prop-vendor",
  skill: "audit-topology",
  model: "deterministic-scanner-v0",
  origin: "internal_context",
  created_at: "2026-12-25T12:00:00Z",
  rationale: "Vendors found in the workspace",
  status: "pending",
  items: [
    {
      item_id: "item-1",
      op: "add",
      entity_type: "vendor_dependency",
      path: "dependencies/supabase.json",
      depends_on: [],
      triage: { status: "pending" },
      value: vendor(repos),
    },
  ],
});

const WIDE = ["www", "core-web", "research"];
const accept = { itemId: "item-1", action: "accept" as const, actor: "test" };

describe("Audit log chain", () => {
  it("accepts a log that only grew", () => {
    const { repo } = makeOrg();
    for (const n of [1, 2, 3]) appendAudit(repo, entry(n));
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("finds an edited line and a removed line", () => {
    const { repo, log } = makeOrg();
    for (const n of [1, 2, 3]) appendAudit(repo, entry(n));
    const lines = readLog(log);
    writeLog(
      log,
      lines.map((l, i) => (i === lines.length - 2 ? l.replace('"test"', '"other"') : l)),
    );
    assert.deepEqual(codes(repo), ["audit_log_broken"]);
    writeLog(
      log,
      lines.filter((_, i) => i !== lines.length - 2),
    );
    assert.deepEqual(codes(repo), ["audit_log_broken"]);
  });

  it("finds a cut end through the commit, and through the ledger when the history is rewritten", () => {
    const { repo, log, home } = makeOrg();
    for (const n of [1, 2]) appendAudit(repo, entry(n));
    commitRepoChanges(repo, "Two lines");
    writeLog(log, readLog(log).slice(0, -1));
    assert.match(verifyAuditLog(repo)[0]?.message ?? "", /a commit names/);

    git(repo, "add", "-A");
    git(repo, "commit", "--amend", "-m", "Nothing to see");
    const issues = verifyAuditLog(repo);
    assert.equal(issues.length, 1);
    assert.match(issues[0]?.message ?? "", /this machine saw/);

    fs.rmSync(path.join(home, "audit-heads.jsonl"));
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("does not let a cut log replace what the ledger knows", () => {
    const { repo, log } = makeOrg();
    for (const n of [1, 2]) appendAudit(repo, entry(n));
    commitRepoChanges(repo, "Two lines");
    writeLog(log, readLog(log).slice(0, -1));
    appendAudit(repo, entry(3));
    commitRepoChanges(repo, "Another line");
    assert.match(
      verifyAuditLog(repo)
        .map((i) => i.message)
        .join("\n"),
      /this machine saw/,
    );
  });

  it("takes lines from before the chain as they are, then protects them", () => {
    const { repo, log } = makeOrg();
    writeLog(log, [1, 2].map((n) => JSON.stringify(entry(n))));
    assert.deepEqual(verifyAuditLog(repo), []);
    appendAudit(repo, entry(3));
    assert.deepEqual(verifyAuditLog(repo), []);
    writeLog(
      log,
      readLog(log).map((l, i) => (i === 0 ? l.replace('"test"', '"other"') : l)),
    );
    assert.deepEqual(codes(repo), ["audit_log_broken"]);
  });

  it("warns about a line from an old version, and covers it with the next line", () => {
    const { repo, log } = makeOrg();
    appendAudit(repo, entry(1));
    fs.appendFileSync(log, `${JSON.stringify(entry(2))}\n`);
    assert.deepEqual(codes(repo), ["audit_log_unchained"]);
    appendAudit(repo, entry(3));
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("holds when two machines write at the same time", () => {
    const { repo, home } = makeOrg();
    fs.writeFileSync(path.join(repo, ".gitattributes"), "*.jsonl merge=union\n");
    appendAudit(repo, entry(1));
    commitRepoChanges(repo, "Start");
    const other = path.join(home, "other");
    git(home, "clone", "-q", repo, other);
    git(other, "config", "user.email", "test@example.invalid");
    git(other, "config", "user.name", "Test");

    appendAudit(repo, entry(2));
    commitRepoChanges(repo, "Here");
    appendAudit(other, entry(3));
    commitRepoChanges(other, "There");
    git(other, "pull", "-q", "--rebase");
    assert.deepEqual(verifyAuditLog(other), []);

    appendAudit(other, entry(4));
    const lines = readLog(path.join(other, "audit.jsonl"));
    assert.equal(JSON.parse(lines.at(-1) ?? "{}").prev.length, 2);
    assert.deepEqual(verifyAuditLog(other), []);
  });
});

describe("State invariants in the pipeline", () => {
  it("refuses a hard reject at staging, and commits the refusal alone", () => {
    const { repo } = makeOrg();
    rule(repo, "hard_reject");
    commitRepoChanges(repo, "Rule");
    fs.writeFileSync(path.join(repo, "unrelated.txt"), "not part of the refusal");
    assert.throws(() => stageProposal(repo, proposal(WIDE)), InvariantRefusal);
    assert.equal(fs.existsSync(path.join(repo, "proposals", "prop-vendor.json")), false);
    assert.equal(git(repo, "show", "--name-only", "--format=", "HEAD"), "audit.jsonl");
    const last = readAudit(repo).at(-1);
    assert.equal(last?.event, "proposal_refused");
    assert.equal(last?.detail?.stage, "staging");
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("stages a gated change but does not accept it as it is", () => {
    const { repo } = makeOrg();
    rule(repo, "gate");
    stageProposal(repo, proposal(WIDE));
    assert.throws(() => triageProposalItem(repo, "prop-vendor", accept), InvariantRefusal);
    assert.equal(fs.existsSync(path.join(repo, "dependencies", "supabase.json")), false);
    const last = readAudit(repo).at(-1);
    assert.equal(last?.event, "proposal_refused");
    assert.equal(last?.entity_id, "item-1");

    triageProposalItem(repo, "prop-vendor", {
      ...accept,
      action: "edit",
      editedValue: vendor(["www", "research"]),
    });
    assert.equal(fs.existsSync(path.join(repo, "dependencies", "supabase.json")), true);
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("lets a gated change be dismissed", () => {
    const { repo } = makeOrg();
    rule(repo, "gate");
    stageProposal(repo, proposal(WIDE));
    const { proposal: after } = triageProposalItem(repo, "prop-vendor", {
      ...accept,
      action: "dismiss",
      reason: "Too wide",
    });
    assert.equal(after.items[0]?.triage.status, "dismissed");
  });

  it("checks again at acceptance: an edit or a new rule can break it after staging", () => {
    const { repo } = makeOrg();
    stageProposal(repo, proposal(WIDE));
    rule(repo, "hard_reject");
    assert.throws(() => triageProposalItem(repo, "prop-vendor", accept), InvariantRefusal);

    const second = makeOrg().repo;
    rule(second, "hard_reject");
    stageProposal(second, proposal(["www"]));
    assert.throws(
      () =>
        triageProposalItem(second, "prop-vendor", {
          ...accept,
          action: "edit",
          editedValue: vendor(WIDE),
        }),
      InvariantRefusal,
    );
  });

  it("keeps an item in its own folder, at staging and at acceptance", () => {
    const { repo } = makeOrg();
    const at = (file: string) => {
      const p = proposal(["www"]);
      return { ...p, items: p.items.map((i) => ({ ...i, path: file })) } as typeof p;
    };
    for (const file of ["invariants/x.json", "dependencies/../org.json", "/tmp/x.json", "audit.jsonl"])
      assert.throws(() => stageProposal(repo, at(file)), /invalid_proposal_item_path/, file);

    // A staged file can change on disk after staging.
    const { path: staged } = stageProposal(repo, at("dependencies/x.json"));
    fs.writeFileSync(staged, JSON.stringify(at("../escaped.json")));
    assert.throws(() => triageProposalItem(repo, "prop-vendor", accept), /must have a path like/);
    assert.equal(fs.existsSync(path.join(repo, "..", "escaped.json")), false);
  });

  it("does not let a proposal switch off an active rule", () => {
    const { repo } = makeOrg();
    rule(repo, "gate");
    const file = "invariants/inv-service-role-blast-radius.json";
    const before = fs.readFileSync(path.join(repo, file), "utf8");
    const p = proposal(["www"]);
    const change = (target: string, id: string) =>
      ({
        ...p,
        items: p.items.map((i) => ({
          ...i,
          entity_type: "invariant",
          path: target,
          value: { ...JSON.parse(before), id, status: "dismissed" },
        })),
      }) as typeof p;
    const id = "inv-service-role-blast-radius";
    const attempts = [
      change(file, "inv-other"),
      change("invariants/INV-Service-Role-Blast-Radius.json", "inv-other"),
      change("invariants/copy.json", id),
    ];
    for (const c of attempts) {
      assert.throws(() => stageProposal(repo, c), InvariantRefusal);
      assert.equal(readAudit(repo).at(-1)?.event, "proposal_refused");
    }
    assert.equal(fs.readFileSync(path.join(repo, file), "utf8"), before);
  });

  it("reports an active rule that has no check", () => {
    const { repo } = makeOrg();
    rule(repo, "gate");
    const dir = path.join(repo, "invariants");
    const own = JSON.parse(fs.readFileSync(path.join(dir, "inv-service-role-blast-radius.json"), "utf8"));
    const found = () =>
      validateOrgRepo(repo).issues.filter((i) => i.code === "invariant_without_check");
    assert.deepEqual(found(), []);
    const add = (enforcement: string) =>
      fs.writeFileSync(
        path.join(dir, "other.json"),
        JSON.stringify({ ...own, id: "inv-other", enforcement }),
      );
    add("gate");
    assert.deepEqual(found().map((i) => i.severity), ["error"]);
    add("advisory");
    assert.deepEqual(found().map((i) => i.severity), ["warning"]);
  });

  it("goes on when a line of the ledger is damaged", () => {
    const { repo, home } = makeOrg();
    stageProposal(repo, proposal(["www"]));
    fs.appendFileSync(path.join(home, "audit-heads.jsonl"), "{half a li\n");
    triageProposalItem(repo, "prop-vendor", accept);
    assert.deepEqual(verifyAuditLog(repo).map((i) => i.code), ["audit_ledger_damaged"]);
  });
});
