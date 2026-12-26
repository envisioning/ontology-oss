# Envisioning Ontology

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-map.envisioning.com-D6F249?labelColor=111111)](https://map.envisioning.com)

**One governed memory for your organization.**  
An open-source, Git-backed organizational ontology engine and 3-view visualization tool (**Isometric**, **Radial**, **Stack**) that connects your internal operational model to canonical technologies and live external signals.

![Envisioning Ontology — Isometric View](docs/screenshots/isometric.png)

- **Own your data:** Plain-text JSON/YAML in a Git repository you control. Zero vendor lock-in.
- **Model-agnostic:** Plug in Claude, Gemini, Codex, or your own API keys via `ModelAdapter`.
- **Human-in-the-loop & verifiable:** Agents stage diffs in `proposals/`, deterministic rules enforce hard boundaries, every approval is Ed25519-signed in a hash-chained `audit.jsonl`, and GitHub Actions verifies the full chain on every push.
- **Live demo:** [map.envisioning.com](https://map.envisioning.com)

---

## Verifiable Governance (No Black-Box Trust)

AI agents can research, map, and propose — they cannot silently rewrite your organization's truth:

1. **Deterministic rule gates:** LLM-free invariants (`advisory` | `gate` | `hard_reject`) run at staging and acceptance; active rules cannot be edited by proposals.
2. **Tamper-evident audit log:** Every event is SHA-256 hash-chained in `audit.jsonl` and anchored to Git `Audit-Head` trailers.
3. **Per-actor Ed25519 keys:** Zero-dependency `node:crypto` keys keep humans (passphrase-protected via `/dev/tty`) and agents cryptographically separate, with reserved human names.
4. **Scoped human warrants:** Temporary exceptions for `gate` rules require a person-signed warrant bound to the exact item payload hash (`hard_reject` has no override).
5. **Independent outside check:** Drop [`.github/workflows/verify-org-repo.yml`](.github/workflows/verify-org-repo.yml) into any org repo to verify the entire chain and signatures on every push.

Read more: **[Why Verifiable Ontologies](docs/why-verifiable-ontologies.md)** (executive overview & comparison) · **[Integrity & Cryptographic Audit Architecture](docs/integrity.md)** (technical spec & operator runbook).

---

Full documentation: **[envisioning.com/docs/ontology](https://www.envisioning.com/docs/ontology)**

---

## Three Views, One Model

| Radial View | Stack View |
|---|---|
| ![Radial View](docs/screenshots/radial.png) | ![Stack View](docs/screenshots/stack.png) |
| 2-level zoom (`Overview → Group Arc`) with invariant radial distance (`Internal → External`). | Horizontal operational swimlanes for dense scanning across all 6 layers. |

---

## Get Started with Your Coding Agent

Paste this into Claude Code, Codex, Cursor, or any agent that can run commands:

```text
Set up Envisioning Ontology on this computer. Clone https://github.com/envisioning/ontology-oss.git, run `pnpm install && pnpm build && pnpm demo`, and open http://127.0.0.1:4310 so I can explore the sample org across the Isometric, Radial, and Stack views. Then ask me for my organization's URL and help me scaffold `orgs/org-<slug>/` and wire the local MCP server.
```

---

## Quick Start (30-Second Demo)

```bash
pnpm install
pnpm build
pnpm demo
```

Open [http://127.0.0.1:4310](http://127.0.0.1:4310) to explore the included sample organization (`examples/orgs/org-envisioning`) across all three views.

---

## Run Against Your Own Org Data

Point `SIGNALS_HOME` at any directory containing your `registry/` and `orgs/org-<slug>/` repositories:

```bash
SIGNALS_HOME=/path/to/your-workspace pnpm web
```

Expected workspace layout:

```text
your-workspace/
├── registry/
│   ├── tech-registry.json        # Canonical technology catalog
│   └── tech-connections.json     # Optional 2-hop similarity edges
└── orgs/
    └── org-my-company/           # Plain-text Git repo for your org
        ├── org.json              # Org profile & sensitivity_policy
        ├── company-map.json      # Optional operational graph (nodes + typed links)
        ├── competency-questions.yaml
        ├── measures.jsonl        # Append-only KPI time-series
        ├── watchlists.yaml       # External signal collection mandates
        ├── challenges/*.json     # Strategic challenges (human_override protected)
        ├── technologies/*.json   # Bound canonical tech_ids + rationale
        ├── signals/*.json        # Verified external signals
        ├── implications/*.json   # Directed links: signal/tech -> target_node_ids
        ├── proposals/*.json      # Agent-staged diffs awaiting human triage
        ├── rejections.jsonl      # Dismissal reasons (feeds future scans)
        ├── invariants/*.json     # Rules a change may not break (advisory, gate, hard_reject)
        └── audit.jsonl           # Append-only actor/change log, hash-chained and Ed25519-signed when signers are enrolled
```

You can copy `examples/` as a starting template and edit the JSON/YAML files directly.

---

## The 6 Ontology Layers (Internal → External)

| Layer | Name | Question |
|---|---|---|
| **L1** | **Strategic Intent** | *The "Why"* — objectives (`competency-questions.yaml`) & KPIs (`measures.jsonl`) |
| **L2** | **Human & Governance** | *The "Who"* — people, areas, agents, process load |
| **L3** | **Capabilities & Offerings** | *The "What & How"* — offerings, services, capabilities, processes |
| **L4** | **Resources, Systems & Tech** | *The "With What"* — internal stack, data assets |
| **L5** | **Customers & Revenue** | *The "For Whom"* — segments, client orgs, engagements |
| **L6** | **Market & Ecosystem** | *The "Outside World"* — channels, other players, tracked technologies, macro context |

---

## CLI & MCP Server

```bash
# Build, typecheck, and test all packages (core, cli, mcp, web)
pnpm build && pnpm check && pnpm test

# Validate an org repo and verify its audit log & signatures
SIGNALS_HOME=./examples pnpm cli validate envisioning
SIGNALS_HOME=./examples pnpm cli audit-log envisioning

# Enroll per-actor Ed25519 signing keys (optional per map)
SIGNALS_HOME=./examples pnpm cli signer keygen alice --kind person
SIGNALS_HOME=./examples pnpm cli signer add envisioning alice --names "Alice Example"

# Issue a person-signed warrant to allow a gated proposal item through
SIGNALS_HOME=./examples pnpm cli warrant issue envisioning --proposal prop-1 --item item-1 --reason "Temporary migration" --by alice

# Detect gaps (missing baselines, stale measures, unanchored nodes)
SIGNALS_HOME=./examples pnpm cli detect-gaps envisioning

# Start the local stdio MCP server for Claude / Cursor / internal agents
# (--silent keeps pnpm's own output out of the protocol)
SIGNALS_HOME=./examples pnpm --silent mcp
```

### MCP Tools (`packages/mcp`)
- **Read & Traverse:** `list_orgs`, `get_org_model`, `search_tech_registry`, `query_implications`, `get_gaps`, `get_measures`, `list_proposals`, `validate_org`, `run_monday_brief`
- **Write (validated & audited):** `record_measure`, `propose_diff` (always stages to `proposals/`)

---

## Commercial Support

Want a calibrated 6-layer ontology anchored to Envisioning's full **1,600+ emerging technology canon** (dated since 2010), continuous verified perimeter monitoring, or on-prem / hosted deployment?

Learn more at **[envisioning.com/map](https://www.envisioning.com/map)**.
