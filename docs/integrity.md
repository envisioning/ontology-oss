# Integrity, Governance & Cryptographic Audit Architecture

This document explains **why** Signals Ontology enforces deterministic rules, tamper-evident hash chains, per-actor Ed25519 keys, scoped warrants, and independent GitHub verification, and **how** each layer is implemented in code.

For the executive and buyer-facing narrative, see [Why Verifiable Ontologies](./why-verifiable-ontologies.md).

---

## 1. Why This Exists

Signals Ontology stores an organization's living operational model in plain-text Git repositories (`org-<slug>/`). AI agents continuously scan external sources, map vendor dependencies, and stage structured `Proposal` diffs for human review.

That workflow creates four failure modes that ordinary Git history and LLM prompt instructions cannot prevent:

1. **Silent rule drift:** Prompt instructions ("never allow direct LLM keys" or "never expose service-role keys across >2 repos") are probabilistic. An agent can violate a rule, or stage a proposal that quietly edits or disables the rule file itself.
2. **Mutable audit logs:** A plain `audit.jsonl` file is just text. Anyone with write access can edit a past line, delete a refusal, or rewrite local Git history without leaving an obvious trace.
3. **Unverified actor identity:** Writing `"actor": "Alice"` into JSON proves nothing. Any script or agent can claim a human's name.
4. **All-or-nothing exceptions:** Without a scoped exception mechanism, the only way to allow a legitimate temporary exception through a blocking rule is to turn the rule off globally.

The five layers below close these gaps using **zero external cryptographic dependencies** (built entirely on Node's `node:crypto` Ed25519 and SHA-256 primitives) and **zero separate config databases** (everything verifiable lives inside the Git repo and `audit.jsonl`).

---

## 2. End-to-End Architecture

```text
  Agent / Human
       │
       ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 1. STAGING GATE  (stageProposal)                                    │
  │    • Schema + folder confinement check (itemPathIssue)              │
  │    • Preflight signer key & authorization check (assertCanAudit)    │
  │    • Deterministic invariant check: hard_reject stops immediately   │
  │    • Refusal logged to audit.jsonl & committed alone                │
  └───────────────────────────────┬─────────────────────────────────────┘
                                  ▼  proposals/prop-*.json
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 2. ACCEPTANCE GATE  (triageProposalItem)                            │
  │    • Re-validates payload, path confinement, and preflight key      │
  │    • Re-evaluates active invariants/*.json (rules may have changed) │
  │    • hard_reject -> ALWAYS refused (no override)                    │
  │    • gate        -> refused UNLESS a live person-signed warrant     │
  │                     matches proposal_id + item_id + value_hash +    │
  │                     every triggered invariant_id                    │
  └───────────────────────────────┬─────────────────────────────────────┘
                                  ▼  canonical entity written + committed
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 3. TAMPER-EVIDENT, SIGNED AUDIT LOG  (audit.jsonl)                  │
  │    • Hash-chained: each line's prev[] names open SHA-256 head(s)    │
  │    • Ed25519-signed: signer + sig (final JSON field) once enrolled  │
  │    • Self-contained signer & warrant register in causal chain order │
  │    • Anchored outside audit.jsonl via Audit-Head Git trailers and   │
  │      local $SIGNALS_HOME/audit-heads.jsonl                          │
  └───────────────────────────────┬─────────────────────────────────────┘
                                  ▼  git push / pull_request
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 4. OUTSIDE VERIFICATION  (.github/workflows/verify-org-repo.yml)    │
  │    • Full-history checkout (fetch-depth: 0)                         │
  │    • Verifies hash chain, Audit-Head trailers, Ed25519 signatures,  │
  │      signer governance, warrants, and full org schema               │
  └─────────────────────────────────────────────────────────────────────┘
```

---

## 3. Layer-by-Layer Technical Details

### Layer 1: Deterministic State Invariants
**Code:** `packages/core/src/invariants.ts`, `packages/core/src/proposal.ts`, `packages/core/src/validate.ts`

- Rules live in `<org-repo>/invariants/*.json` and are validated by `StateInvariantSchema`.
- Evaluation is **100% deterministic and LLM-free** (`checkInvariants`). It runs twice: once at `stageProposal` and again at `triageProposalItem` (so edits during triage or rules added after staging cannot slip through).
- **Enforcement levels:**
  - `advisory`: recorded in audit metadata; does not block.
  - `gate`: allowed to stage in `proposals/`, but blocked at acceptance unless a valid person-signed warrant exists (Layer 4).
  - `hard_reject`: blocked at both staging and acceptance. **There is no override.**
- **Self-protection:**
  - `itemPathIssue` confines every entity type to its own folder (e.g., `signals/*.json`, `dependencies/*.json`) with plain filenames and no `..` traversal, preventing any proposal from overwriting `audit.jsonl`, `invariants/*.json`, or files outside the repo.
  - `activeRuleChanges` treats any proposal item targeting an active rule file (matched case-insensitively for macOS/Windows safety) or active rule `id` as a `hard_reject`. Only a person editing the file directly can change or disable an active rule.
  - Every refusal is written to `audit.jsonl` (`proposal_refused`) and committed alone (`commitAuditLog`) before throwing `InvariantRefusal`.
  - `validateOrgRepo` flags any active rule whose `id` is not implemented in `RULES_WITH_CHECK` (`invariant_without_check`) so typos never fail silently.

### Layer 2: Tamper-Evident Audit Log
**Code:** `packages/core/src/audit-log.ts`, `packages/core/src/repo.ts`

- Every write to `audit.jsonl` goes through `appendAudit`.
- **DAG hash chain:** Each line carries `"prev": ["<sha256>", ...]`, listing the SHA-256 fingerprint of every currently open head (lines not yet named by any later line). On a single machine this is a linear chain of 1 parent; when two machines append concurrently and Git merges both lines, the next line names both heads, joining the branches without conflict.
- **Backwards compatibility:** Pre-chain lines are anchored by a single token `legacy:<count>:<sha256>`.
- **External anchors (stopping silent truncation):**
  - **Git commit trailers:** Every commit written by `commitRepoChanges` or `commitAuditLog` attaches `Audit-Head: <sha256 ...>`. `verifyAuditLog` scans `git log` for every historical `Audit-Head` trailer and fails (`audit_log_broken`) if any referenced line is missing.
  - **Machine-local ledger:** Repos under `$SIGNALS_HOME/orgs/` also append observed heads to `$SIGNALS_HOME/audit-heads.jsonl` (outside the org repo). Even a force-pushed history rewrite on GitHub shows up on any machine that previously saw the log.

### Layer 3: Per-Actor Ed25519 Keys & In-Log Signer Register
**Code:** `packages/core/src/signer-keys.ts`, `packages/core/src/signer-register.ts`, `packages/core/src/audit-log.ts`

- **Key storage:** Private keys live in `$SIGNALS_HOME/keys/<id>.pem` (mode `0600`, directory `0700`) and never enter Git. Public keys (`<id>.pub`, canonical SPKI DER base64) are recorded in `audit.jsonl`.
- **Human vs. agent separation:**
  - `person` keys are encrypted with `aes-256-cbc` using a passphrase read directly from `/dev/tty` (minimum 8 characters). Headless agents without a terminal cannot create or unlock a person's key.
  - `agent` keys are unencrypted for unattended runs and should be scoped one key per agent.
- **Domain-separated signatures:** Signatures are computed over `"signals-ontology audit line v1\n" + body`, where `body` is the exact serialized JSON line without `"sig"`, and `"sig"` is appended as the final JSON field (`withSignature`).
- **The audit log is the only register:** Three audit events manage signers:
  - `signer_added`: registers a `person` or `agent` id, Ed25519 public key, and optional reserved person `names`.
  - `signer_revoked`: revokes a signer with a `reason`. Lines signed causally *before* revocation stay valid; lines signed *after* fail verification.
  - `audit_accepted`: lets a `person` signer explicitly acknowledge a flagged line hash with a `reason`.
- **Causal order, not timestamps:** `readRegister` builds the partial order from `prev` hashes, never trusting wall-clock timestamps or file line order.
- **Governance & safety invariants:**
  - The first `signer_added` line signs itself (self-signed root).
  - Once any `person` holds a key, **only a person** may add/revoke signers, accept flagged lines, or issue warrants.
  - **Reserved person names:** An agent cannot sign a line whose `actor` matches any registered person's `id` or `names` (NFKC-normalized, case-insensitive).
  - **No self-lockout:** Revoking the last live governing signer (the last live person once a person exists, or the last live signer before that) is refused; rotate keys by adding a replacement first.
  - **Pre-write & preflight enforcement:** `appendAudit` simulates the new line through `readRegister` before writing to disk, and `stageProposal` / `triageProposalItem` run `assertCanAudit` before writing any proposal, entity, or rejection file.
  - **Opt-in per map:** Maps with no signer events keep working unchanged and ignore `ONTOLOGY_SIGNER`.

### Layer 4: Scoped Person-Signed Warrants
**Code:** `packages/core/src/warrants.ts`, `packages/core/src/proposal.ts`, `packages/core/src/signer-register.ts`

- A `warrant_issued` entry in `audit.jsonl` grants a narrowly scoped exception for a `gate` invariant (never `hard_reject`).
- **Only a live `person` signer** can issue a warrant. This is enforced in `signer-register.ts` both at write time and during `verifyAuditLog`.
- **Cryptographic binding:** Every warrant records:
  - `proposal_id` and `item_id`
  - `value_hash`: SHA-256 of the canonical sorted-key JSON of the exact item payload
  - `invariants[]`: the exact invariant IDs waived
  - `reason` and optional `expires_at`
- **Automatic invalidation:** Editing the item payload, letting `expires_at` pass, introducing a new unwaived `gate` rule, or revoking the issuing person's key all invalidate the warrant.
- When `triageProposalItem` accepts a gated item under a valid warrant, it logs `warrant_hash` (the SHA-256 of the `warrant_issued` audit line) in the `proposal_accepted` entry.

### Layer 5: Outside Verification in GitHub Actions
**Code:** `.github/workflows/verify-org-repo.yml`, `packages/cli/src/bin.ts` (`--dir`)

- `audit-log --dir <path>` and `validate --dir <path>` verify any standalone org repository directly without requiring a `$SIGNALS_HOME/orgs/org-<slug>` layout.
- The reusable workflow `.github/workflows/verify-org-repo.yml` checks out the org repo with `fetch-depth: 0` (full history so every `Audit-Head` trailer is verified), builds `@signals-ontology/core` and `@signals-ontology/cli`, and runs both `audit-log --dir` and `validate --dir` on every push and pull request.

---

## 4. Threat Model & Honest Boundaries

| Threat | What stops or detects it |
|---|---|
| Agent stages a forbidden dependency (e.g., direct LLM key) | `checkInvariants` at staging (`hard_reject`) or acceptance (`gate`); refusal logged & committed |
| Agent tries to edit/disable an active rule file | `activeRuleChanges` (`hard_reject`) + `itemPathIssue` folder confinement |
| Agent tries to overwrite `audit.jsonl` via a proposal | `itemPathIssue` rejects any path outside the entity's folder |
| Agent signs an approval claiming a human's name | Reserved person names in `signer-register.ts` (blocked at write time & flagged by `verifyAuditLog`) |
| Agent tries to issue a warrant or add a signer | Person-only governance in `signer-register.ts` |
| Payload is modified after a human issued a warrant | Canonical `value_hash` mismatch in `findValidWarrant` |
| Someone edits or deletes a line in `audit.jsonl` | Broken `prev` SHA-256 chain + missing `Audit-Head` commit trailer + local ledger + GitHub CI |
| Someone revokes the last person key by mistake | Last-live-governing-signer check in `signer-register.ts` |

**What this does *not* prove (by design):**
- A signature proves **which key signed a line**, not that an external news claim is true. Source reachability and exact-quote checks handle factual grounding.
- Any process that can read an unencrypted agent `.pem` file on disk can sign as that agent. Give each agent its own key and keep person keys passphrase-encrypted.
- If a single party controls both GitHub (with force-push rights) and every machine with a local ledger, they can rewrite history from scratch. Enable branch protection on `main` and require the `Verify audit log and schema` check.

---

## 5. Operator Runbook

### Enroll keys on a map
```bash
# 1. Create your passphrase-protected person key (prompts via /dev/tty)
pnpm cli signer keygen alice --kind person

# 2. Enroll yourself as the root signer (reserves your display name(s))
pnpm cli signer add <org> alice --kind person --names "Alice Example"

# 3. Create and enroll an unattended agent key
pnpm cli signer keygen weekly-bot --kind agent
pnpm cli signer add <org> weekly-bot --kind agent --by alice

# 4. Inspect signers and verify the log
pnpm cli signer list <org>
pnpm cli audit-log <org>
```

### Add a rule (`invariants/<id>.json`)
```json
{
  "id": "inv-llm-spend-containment",
  "title": "Route LLM calls through AI Gateway",
  "severity": "high",
  "summary": "Vendor dependencies must not introduce direct LLM provider keys without a person-signed warrant.",
  "enforcement": "gate",
  "target_node_ids": [],
  "status": "active"
}
```

### Issue a warrant for a gated item
```bash
pnpm cli warrant issue <org> \
  --proposal prop-123 \
  --item item-1 \
  --reason "Temporary migration window until worker split lands" \
  --expires 2027-01-15T00:00:00Z \
  --by alice

pnpm cli triage <org> --proposal prop-123 --accept item-1 --signer alice
```

### Rotate or revoke a key
```bash
# Always add the replacement person signer BEFORE revoking the old one
pnpm cli signer keygen alice-2 --kind person
pnpm cli signer add <org> alice-2 --kind person --names "Alice Example" --by alice
pnpm cli signer revoke <org> alice --reason "Annual key rotation" --by alice-2
```

### Turn on the outside GitHub check in an org repo
Add `.github/workflows/verify.yml` to your `org-<slug>` repository:
```yaml
name: Verify audit log and schema
on:
  push:
    branches: [main]
  pull_request:
jobs:
  verify:
    uses: envisioning/ontology-oss/.github/workflows/verify-org-repo.yml@main
```
