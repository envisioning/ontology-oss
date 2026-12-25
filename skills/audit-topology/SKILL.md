---
name: audit-topology
description: Institutional Auditing Skill ("The Compiler"). Crawls local repositories (env var names only, never values) and optional email/billing alerts to compile a canonical third-party dependency & blast-radius baseline, and stages a proposal diff for ontology-oss.
---

# Audit Topology (The Compiler)

Compile unstructured institutional exhaust into a verifiable **topological baseline** of third-party vendors, APIs, and blast-radius concentration—without ever reading secret values.

## Security & Privacy Rules
- **NEVER read or log secret values.** Only extract environment variable *names* (`KEY_NAME=...`) and deployment config filenames.
- **Respect user permissions.** Only scan repositories and mailboxes the invoking user already has access to.
- **Stage, never mutate.** Output findings as a `proposals/` diff for human-in-the-loop review.

## Step 1: Scan Local Workspace Repositories

Run the zero-dependency workspace scanner:

```bash
node skills/audit-topology/scripts/scan-workspace.mjs /path/to/workspace \
  --out /path/to/org-slug/proposals/prop-audit-topology.json
```

What it extracts:
- **Infra configs:** `wrangler.toml`, `wrangler.jsonc`, `vercel.json`, `fly.toml`, `Dockerfile`, `netlify.toml`, `railway.json`, `render.yaml`
- **Vendor API surfaces:** Maps `.env*` variable *names* to canonical third-party vendors (Cloudflare, Vercel, Supabase, OpenRouter, OpenAI, Anthropic, Google/Gemini, Cloudinary, Slack, Postmark, Stripe, GitHub, AI Gateway, etc.)
- **Blast-radius flags:** High fan-out vendors, duplicated service-role keys, and direct LLM provider keys bypassing an AI gateway.

## Step 2: Triangulate with Email / Billing (Optional, via Mail MCP)

If a Mail MCP server is connected, search the org mailbox for the last 90 days of operational/billing exhaust:

```text
newer_than:90d (invoice OR billing OR receipt OR "usage" OR "credit" OR "security alert" OR "API key")
```

Triangulate email findings against the Step 1 repo scan to surface:
1. **Shadow APIs / SaaS** (billed or alerting in email, absent from local `.env` files)
2. **Live operational risks** (failed invoices, quota exhaustion, disabled API access)
3. **Cross-entity entanglement** (alerts/invoices from sibling orgs routing into the same mailbox)

## Step 3: Codify Candidate State Invariants

From the triangulated baseline, propose concrete structural invariants (e.g., LLM spend containment via a single metered gateway, service-role key blast-radius limits, org-level billing isolation) and attach them to the staged proposal.
