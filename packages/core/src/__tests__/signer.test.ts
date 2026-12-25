import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  acceptAuditLines,
  addSigner,
  appendAudit,
  listSigners,
  readChain,
  revokeSigner,
  verifyAuditLog,
} from "../audit-log.js";
import { stageProposal, triageProposalItem } from "../proposal.js";
import { initOrgRepo } from "../repo.js";
import type { Proposal } from "../schemas.js";
import {
  createSignerKey,
  keysDirOf,
  localPublicKey,
  openSignerKey,
  setPassphraseReader,
  signText,
} from "../signer-keys.js";
import { withSignature } from "../signer-register.js";

function makeWorkspace(): { home: string; repo: string; keysDir: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "so-signer-test-"));
  const repo = path.join(home, "orgs", "org-test");
  initOrgRepo(repo);
  return { home, repo, keysDir: keysDirOf(repo) };
}

/** Appends a raw signed line directly to audit.jsonl, bypassing appendAudit's pre-write checks (simulates another machine or rogue script). */
function writeRawSignedLine(
  repoDir: string,
  keysDir: string,
  signerId: string,
  entry: Record<string, unknown>,
): void {
  const chain = readChain(repoDir);
  const key = openSignerKey(keysDir, signerId);
  const body = JSON.stringify({ ...entry, prev: chain.heads, signer: signerId });
  const line = withSignature(body, signText(key, body));
  fs.appendFileSync(path.join(repoDir, "audit.jsonl"), `${line}\n`, "utf8");
}

function sampleProposal(): Proposal {
  return {
    id: "prop-signer-1",
    created_at: "2026-12-25T10:00:00Z",
    skill: "weekly-bot",
    model: "mock:claude",
    origin: "outside_in",
    rationale: "Test proposal",
    status: "pending",
    items: [
      {
        item_id: "item-1",
        entity_type: "challenge",
        op: "add",
        path: "challenges/chg-test.json",
        value: {
          id: "chg-test",
          title: "Test challenge",
          scope: "org-wide",
          description: "Testing preflight signer checks",
          priority: "medium",
          status: "hypothesis",
        },
        depends_on: [],
        triage: { status: "pending" },
      },
    ],
  };
}

describe("Actor signing keys & audit register (decision 0014)", () => {
  const prevEnvSigner = process.env.ONTOLOGY_SIGNER;

  afterEach(() => {
    setPassphraseReader(null);
    if (prevEnvSigner === undefined) delete process.env.ONTOLOGY_SIGNER;
    else process.env.ONTOLOGY_SIGNER = prevEnvSigner;
  });

  it("enrolls a root person signer, signs lines, and verifies cleanly", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    // Legacy unsigned line written before enrollment stays valid
    appendAudit(repo, {
      at: "2026-12-25T10:00:00Z",
      event: "proposal_staged",
      actor: "legacy-bot",
      detail: {},
    });

    const mzPub = createSignerKey(keysDir, "mz", "person");
    assert.equal(localPublicKey(keysDir, "mz"), mzPub);

    addSigner(repo, {
      signer: "mz",
      kind: "person",
      publicKey: mzPub,
      names: ["Michell Zappa"],
    });

    appendAudit(repo, {
      at: "2026-12-25T10:05:00Z",
      event: "proposal_accepted",
      actor: "Michell Zappa",
      detail: { item: "1" },
    });

    const issues = verifyAuditLog(repo).filter((i) => i.severity === "error");
    assert.deepEqual(issues, []);
    const reg = listSigners(repo);
    assert.equal(reg.enrolled, true);
    assert.equal(reg.broken, null);
    assert.equal(reg.signers.length, 1);
  });

  it("ignores ONTOLOGY_SIGNER on maps that have no signers yet", () => {
    const { repo } = makeWorkspace();
    process.env.ONTOLOGY_SIGNER = "mz";

    appendAudit(repo, {
      at: "2026-12-25T10:00:00Z",
      event: "proposal_staged",
      actor: "weekly-bot",
      detail: {},
    });

    assert.deepEqual(verifyAuditLog(repo), []);
    assert.equal(listSigners(repo).enrolled, false);
  });

  it("refuses at write time to append lines the register would reject", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    const botPub = createSignerKey(keysDir, "weekly-bot", "agent");
    addSigner(repo, {
      signer: "mz",
      kind: "person",
      publicKey: mzPub,
      names: ["Michell Zappa"],
    });
    addSigner(repo, {
      signer: "weekly-bot",
      kind: "agent",
      publicKey: botPub,
      bySigner: "mz",
    });

    const linesBefore = readChain(repo).lines.length;

    // Agent cannot claim a person's reserved name
    assert.throws(
      () =>
        appendAudit(
          repo,
          {
            at: "2026-12-25T10:10:00Z",
            event: "proposal_accepted",
            actor: "Michell Zappa",
            detail: {},
          },
          { signer: "weekly-bot" },
        ),
      /says "Michell Zappa", but "weekly-bot" signed it/,
    );

    // Agent cannot add or revoke signers once a person exists
    const bot2Pub = createSignerKey(keysDir, "rogue-bot", "agent");
    assert.throws(
      () =>
        addSigner(repo, {
          signer: "rogue-bot",
          kind: "agent",
          publicKey: bot2Pub,
          bySigner: "weekly-bot",
        }),
      /only a person may do/,
    );

    // Log was not polluted by any rejected write
    assert.equal(readChain(repo).lines.length, linesBefore);
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("catches an agent impersonating a person's reserved name and lets a person accept it", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    const botPub = createSignerKey(keysDir, "weekly-bot", "agent");

    addSigner(repo, {
      signer: "mz",
      kind: "person",
      publicKey: mzPub,
      names: ["Michell Zappa"],
    });
    addSigner(repo, {
      signer: "weekly-bot",
      kind: "agent",
      publicKey: botPub,
      bySigner: "mz",
    });

    // Simulate another machine/rogue writer appending an impersonated line
    writeRawSignedLine(repo, keysDir, "weekly-bot", {
      at: "2026-12-25T10:10:00Z",
      event: "proposal_accepted",
      actor: "Michell Zappa",
      detail: {},
    });

    const errors = verifyAuditLog(repo).filter((i) => i.code === "audit_signature_invalid");
    assert.equal(errors.length, 1);
    assert.match(errors[0]!.message, /says "Michell Zappa", but "weekly-bot" signed it/);

    // A person can explicitly accept the flagged line with a reason
    const chain = readChain(repo);
    const badHash = chain.hashes[chain.hashes.length - 1]!;
    acceptAuditLines(repo, {
      lines: [badHash],
      reason: "Reviewed and accepted during incident triage",
      bySigner: "mz",
    });

    const afterAccept = verifyAuditLog(repo).filter((i) => i.severity === "error");
    assert.deepEqual(afterAccept, []);
  });

  it("rejects lines signed after a signer is revoked and prevents revoking the last live person", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    const botPub = createSignerKey(keysDir, "scan-bot", "agent");

    addSigner(repo, { signer: "mz", kind: "person", publicKey: mzPub });
    addSigner(repo, { signer: "scan-bot", kind: "agent", publicKey: botPub, bySigner: "mz" });

    // Cannot revoke the last live person signer (would lock the map)
    assert.throws(
      () => revokeSigner(repo, { signer: "mz", reason: "Accidental self-revoke", bySigner: "mz" }),
      /last live person signer/,
    );

    appendAudit(
      repo,
      { at: "2026-12-25T10:15:00Z", event: "proposal_staged", actor: "scan-bot", detail: {} },
      { signer: "scan-bot" },
    );

    revokeSigner(repo, { signer: "scan-bot", reason: "Rotated key", bySigner: "mz" });

    // appendAudit refuses to sign with the revoked key
    assert.throws(
      () =>
        appendAudit(
          repo,
          { at: "2026-12-25T10:20:00Z", event: "proposal_staged", actor: "scan-bot", detail: {} },
          { signer: "scan-bot" },
        ),
      /after that key was revoked/,
    );

    // And if a revoked key signs on another machine, verifyAuditLog catches it
    writeRawSignedLine(repo, keysDir, "scan-bot", {
      at: "2026-12-25T10:20:00Z",
      event: "proposal_staged",
      actor: "scan-bot",
      detail: {},
    });

    const errors = verifyAuditLog(repo).filter((i) => i.code === "audit_signature_invalid");
    assert.equal(errors.length, 1);
    assert.match(errors[0]!.message, /after that key was revoked/);

    // Rotating a person key works once a second person signer is added first
    const mz2Pub = createSignerKey(keysDir, "mz-2", "person");
    addSigner(repo, { signer: "mz-2", kind: "person", publicKey: mz2Pub, bySigner: "mz" });
    revokeSigner(repo, { signer: "mz", reason: "Rotated to mz-2", bySigner: "mz-2" });
    assert.equal(listSigners(repo).signers.find((s) => s.id === "mz")?.revokedAt.length, 1);
  });

  it("checks the signing key before stageProposal or triageProposalItem writes any files", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    const botPub = createSignerKey(keysDir, "weekly-bot", "agent");
    addSigner(repo, {
      signer: "mz",
      kind: "person",
      publicKey: mzPub,
      names: ["Michell Zappa"],
    });
    addSigner(repo, {
      signer: "weekly-bot",
      kind: "agent",
      publicKey: botPub,
      bySigner: "mz",
    });

    // Staging with an unknown signer fails before writing proposals/prop-signer-1.json
    assert.throws(
      () => stageProposal(repo, sampleProposal(), null, { signer: "missing-bot" }),
      /No private key for "missing-bot"/,
    );
    assert.equal(fs.existsSync(path.join(repo, "proposals", "prop-signer-1.json")), false);

    // Staging with the valid bot key succeeds
    stageProposal(repo, sampleProposal(), null, { signer: "weekly-bot" });
    assert.equal(fs.existsSync(path.join(repo, "proposals", "prop-signer-1.json")), true);

    // Accepting as an agent claiming a person's reserved name fails BEFORE writing the challenge file
    assert.throws(
      () =>
        triageProposalItem(repo, "prop-signer-1", {
          itemId: "item-1",
          action: "accept",
          actor: "Michell Zappa",
          signer: "weekly-bot",
        }),
      /says "Michell Zappa", but "weekly-bot" signed it/,
    );
    assert.equal(fs.existsSync(path.join(repo, "challenges", "chg-test.json")), false);

    // Dismissing with an invalid signer fails BEFORE writing rejections.jsonl
    assert.throws(
      () =>
        triageProposalItem(repo, "prop-signer-1", {
          itemId: "item-1",
          action: "dismiss",
          actor: "Michell Zappa",
          signer: "weekly-bot",
        }),
      /says "Michell Zappa", but "weekly-bot" signed it/,
    );
    assert.equal(fs.readFileSync(path.join(repo, "rejections.jsonl"), "utf8"), "");

    // Accepting with the person's key writes the file and verifies cleanly
    triageProposalItem(repo, "prop-signer-1", {
      itemId: "item-1",
      action: "accept",
      actor: "Michell Zappa",
      signer: "mz",
    });
    assert.equal(fs.existsSync(path.join(repo, "challenges", "chg-test.json")), true);
    assert.deepEqual(verifyAuditLog(repo), []);
  });

  it("detects tampering on a signed line", () => {
    const { repo, keysDir } = makeWorkspace();
    setPassphraseReader(() => "correct-horse-battery");

    const mzPub = createSignerKey(keysDir, "mz", "person");
    addSigner(repo, { signer: "mz", kind: "person", publicKey: mzPub });
    appendAudit(repo, {
      at: "2026-12-25T10:25:00Z",
      event: "proposal_accepted",
      actor: "mz",
      detail: { approved: true },
    });

    const logPath = path.join(repo, "audit.jsonl");
    const tampered = fs.readFileSync(logPath, "utf8").replace('"approved":true', '"approved":false');
    fs.writeFileSync(logPath, tampered, "utf8");

    const errors = verifyAuditLog(repo).filter((i) => i.code === "audit_signature_invalid");
    assert.equal(errors.length, 1);
    assert.match(errors[0]!.message, /has a signature that is not from "mz"/);
  });
});
