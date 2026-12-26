# Why Verifiable Ontologies

> **AI agents can research, map, and propose. They cannot silently rewrite your organization's truth.**

Most enterprise AI knowledge tools ask you to trust a black box: a prompt tells the model to behave, a database stores whatever it outputs, and when something drifts, nobody can prove *what* changed, *who* approved it, or *whether* a rule was bypassed.

Signals Ontology takes the opposite approach. Every organization's model lives in a portable, plain-text Git repository protected by **deterministic rules, cryptographic identity, scoped human warrants, and independent CI verification** — with zero vendor lock-in and zero black-box trust.

For the full engineering specification and operator runbook, see [Integrity, Governance & Cryptographic Audit Architecture](./integrity.md).

---

## Four Guarantees (In Plain Language)

### 1. Hard boundaries, not polite prompts
Critical governance rules are not buried in an LLM system prompt where a model can talk itself around them. They are deterministic, code-checked invariants evaluated **twice** — when an agent stages a proposal and again when anyone tries to accept it. Active rules are locked against agent edits, and `hard_reject` rules have no override.

### 2. An audit trail that proves it wasn't rewritten
Every staged proposal, acceptance, dismissal, refusal, and rule exception is written to a hash-chained `audit.jsonl` log where every line cryptographically fingerprints the line before it. The latest fingerprints are anchored into Git commit trailers (`Audit-Head`) and verified independently in GitHub Actions on every push — so editing or deleting a single past line breaks the build.

### 3. Cryptographic proof of who approved what
In ordinary software, `"approved_by": "CEO"` is just a string any script can type. In Signals Ontology, every person and every agent has its own **Ed25519 signing key** stored locally and never committed to Git. Human keys are passphrase-encrypted and unlocked only from a real terminal (`/dev/tty`), and human names are reserved — so an automated agent physically cannot sign an approval under an executive's name.

### 4. Exceptions that leave a permanent paper trail
Real organizations need controlled exceptions without disabling governance globally. When a `gate` rule pauses a change, a human signer can issue a **signed warrant** bound to the exact proposal, item, and SHA-256 hash of its payload (with an optional expiration date). If the payload is edited by even a single character — or the warrant expires, or the signer's key is revoked — the warrant stops working immediately.

---

## How It Compares

| Capability | Typical AI Knowledge Base | Signals Ontology |
|---|---|---|
| **Where org truth lives** | Proprietary SaaS database | Plain-text Git repo you own |
| **How guardrails are enforced** | System prompt instructions | Deterministic, LLM-free rules checked at stage + accept |
| **Can an agent edit its own rules?** | Often yes, or unclear | Hard-rejected by the engine |
| **Audit log integrity** | Mutable rows / app logs | SHA-256 hash-chained log + Git commit trailers + GitHub CI |
| **Actor attribution** | Plain-text username string | Per-actor Ed25519 signatures + reserved human names |
| **Handling exceptions** | Turn off the rule or bypass manually | Scoped, payload-hashed, person-signed warrants |
| **External verification** | Trust the vendor's dashboard | Independent `git` + GitHub Actions check on every push |

---

## Ready-to-Use Messaging (Decks, Website & Security Reviews)

### One-liner
*Signals Ontology is a Git-backed intelligence map where AI agents propose changes, deterministic rules enforce hard boundaries, and every human approval is cryptographically signed and verifiable.*

### Three-sentence executive pitch
*As AI agents take on continuous scanning and mapping, the hard problem isn't generating insights — it's proving your operational model hasn't silently drifted. Signals Ontology separates agent proposals from canonical truth with deterministic rule gates, a hash-chained audit log, per-actor Ed25519 signing keys, and scoped human warrants. Every change, refusal, and exception is verified independently in GitHub on every push, with zero black-box lock-in.*

### Five-bullet technical proof (for CTO & security reviews)
- **Zero-LLM rule enforcement:** Deterministic invariants (`advisory` | `gate` | `hard_reject`) run at both staging and acceptance, with folder confinement and active-rule tamper protection.
- **Tamper-evident history:** Hash-chained `audit.jsonl` (supporting concurrent multi-machine writes) anchored to Git `Audit-Head` trailers and a machine-local ledger.
- **Zero-dependency Ed25519 identity:** Built on Node's `node:crypto`; private keys stay off Git (`0600`), person keys require `/dev/tty` passphrases, and `audit.jsonl` itself is the causal-order signer register.
- **Payload-bound human warrants:** Temporary `gate` exceptions require a person-signed `warrant_issued` entry bound to exact `proposal_id`, `item_id`, canonical SHA-256 `value_hash`, and waived rule IDs (`hard_reject` is never overridable).
- **Independent CI verification:** Reusable `.github/workflows/verify-org-repo.yml` (`fetch-depth: 0`) verifies the full chain, trailers, signatures, and schema on every push and pull request.
