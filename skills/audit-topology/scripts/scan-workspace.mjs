#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const VENDOR_RULES = {
  Cloudflare: ["CLOUDFLARE", "TURNSTILE", "CF_", "R2_"],
  Vercel: ["VERCEL"],
  Supabase: ["SUPABASE"],
  OpenRouter: ["OPENROUTER"],
  OpenAI: ["OPENAI"],
  Anthropic: ["ANTHROPIC", "CLAUDE"],
  "Google / Gemini": ["GEMINI", "GOOGLE_"],
  "AI Gateway": ["AI_GATEWAY"],
  Cloudinary: ["CLOUDINARY"],
  Slack: ["SLACK"],
  Postmark: ["POSTMARK"],
  Resend: ["RESEND"],
  DatoCMS: ["DATOCMS"],
  Stripe: ["STRIPE"],
  GitHub: ["GITHUB"],
  PostHog: ["POSTHOG"],
  Sentry: ["SENTRY"],
  "Upstash / Redis": ["UPSTASH", "REDIS"],
  Aisa: ["AISA_"],
};

const INFRA_FILES = [
  { file: "wrangler.toml", vendor: "Cloudflare" },
  { file: "wrangler.jsonc", vendor: "Cloudflare" },
  { file: "wrangler.json", vendor: "Cloudflare" },
  { file: "vercel.json", vendor: "Vercel" },
  { file: "fly.toml", vendor: "Fly.io" },
  { file: "netlify.toml", vendor: "Netlify" },
  { file: "railway.json", vendor: "Railway" },
  { file: "render.yaml", vendor: "Render" },
];

const KEY_RE = /^([A-Z][A-Z0-9_]{2,})=/;

function parseArgs(argv) {
  const args = { workspace: process.cwd(), out: null, json: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" && argv[i + 1]) {
      args.out = argv[++i];
    } else if (a === "--json") {
      args.json = true;
    } else if (!a.startsWith("-")) {
      args.workspace = path.resolve(a);
    }
  }
  return args;
}

function scanWorkspace(workspaceDir) {
  const entries = fs.readdirSync(workspaceDir, { withFileTypes: true });
  const repos = entries
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(workspaceDir, e.name, ".git")))
    .map((e) => e.name)
    .sort();

  const vendors = new Map();
  const addVendor = (vendor, repo, signal) => {
    if (!vendors.has(vendor)) {
      vendors.set(vendor, { vendor, repos: new Set(), signals: new Set() });
    }
    const entry = vendors.get(vendor);
    entry.repos.add(repo);
    entry.signals.add(signal);
  };

  for (const repo of repos) {
    const repoPath = path.join(workspaceDir, repo);

    for (const { file, vendor } of INFRA_FILES) {
      if (fs.existsSync(path.join(repoPath, file))) {
        addVendor(vendor, repo, `config:${file}`);
      }
    }

    const files = fs.readdirSync(repoPath);
    for (const f of files) {
      if (!f.startsWith(".env")) continue;
      const full = path.join(repoPath, f);
      if (!fs.statSync(full).isFile()) continue;
      const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
      for (const line of lines) {
        const m = KEY_RE.exec(line.trim());
        if (!m) continue;
        const keyName = m[1]; // strictly name only, never value
        for (const [vendor, hints] of Object.entries(VENDOR_RULES)) {
          if (hints.some((h) => keyName.includes(h))) {
            addVendor(vendor, repo, `env:${keyName}`);
          }
        }
      }
    }
  }

  const vendorList = [...vendors.values()]
    .map((v) => ({
      vendor: v.vendor,
      repo_count: v.repos.size,
      repos: [...v.repos].sort(),
      signals: [...v.signals].sort(),
    }))
    .sort((a, b) => b.repo_count - a.repo_count || a.vendor.localeCompare(b.vendor));

  const flags = [];
  const supabase = vendorList.find((v) => v.vendor === "Supabase");
  if (supabase && supabase.signals.some((s) => s.includes("SERVICE_ROLE"))) {
    flags.push({
      invariant: "service-role-blast-radius",
      severity: "high",
      summary: `SUPABASE_SERVICE_ROLE_KEY referenced across ${supabase.repo_count} repos (${supabase.repos.join(", ")}). Restrict to server-side BFF/worker repos.`,
    });
  }
  const directLlm = vendorList.filter((v) =>
    ["OpenRouter", "OpenAI", "Anthropic"].includes(v.vendor)
  );
  if (directLlm.length > 0) {
    const totalRepos = new Set(directLlm.flatMap((v) => v.repos)).size;
    flags.push({
      invariant: "llm-spend-containment",
      severity: "high",
      summary: `Direct LLM provider keys (${directLlm.map((v) => v.vendor).join(", ")}) present across ${totalRepos} repos. Route through a single metered AI Gateway with per-repo spend caps.`,
    });
  }

  return {
    scanned_at: new Date().toISOString(),
    workspace: workspaceDir,
    repos_scanned: repos.length,
    vendors: vendorList,
    candidate_invariants: flags,
  };
}

function buildProposal(report) {
  const date = report.scanned_at.slice(0, 10);
  const vendorItems = report.vendors.map((v, idx) => {
    const slug = v.vendor.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return {
      item_id: `item-${idx + 1}`,
      op: "add",
      entity_type: "vendor_dependency",
      path: `dependencies/${slug}.json`,
      depends_on: [],
      triage: { status: "pending" },
      value: {
        id: `vendor-${slug}`,
        title: v.vendor,
        class: "resource",
        type: "third_party_vendor",
        repo_count: v.repo_count,
        repos: v.repos,
        signals: v.signals,
        verified_date: date,
        status: "proposed",
      },
    };
  });

  const invariantItems = report.candidate_invariants.map((inv, idx) => ({
    item_id: `item-${vendorItems.length + idx + 1}`,
    op: "add",
    entity_type: "invariant",
    path: `invariants/${inv.invariant}.json`,
    depends_on: [],
    triage: { status: "pending" },
    value: {
      id: `inv-${inv.invariant}`,
      title: inv.invariant,
      severity: inv.severity,
      summary: inv.summary,
      enforcement: "advisory",
      target_node_ids: [],
      status: "proposed",
    },
  }));

  return {
    id: `prop-audit-topology-${date}`,
    skill: "audit-topology",
    model: "deterministic-scanner-v0",
    origin: "internal_context",
    created_at: report.scanned_at,
    rationale: `Discovered ${report.vendors.length} third-party vendors and ${report.candidate_invariants.length} candidate invariants across ${report.repos_scanned} local repositories (env var names & deploy configs only; no secret values read).`,
    status: "pending",
    items: [...vendorItems, ...invariantItems],
  };
}

const args = parseArgs(process.argv);
const report = scanWorkspace(args.workspace);

if (args.out) {
  const proposal = buildProposal(report);
  fs.mkdirSync(path.dirname(args.out), { recursive: true });
  fs.writeFileSync(args.out, JSON.stringify(proposal, null, 2) + "\n", "utf8");
  console.log(`Wrote proposal (${report.vendors.length} vendors, ${report.candidate_invariants.length} invariants) to ${args.out}`);
} else if (args.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Scanned ${report.repos_scanned} repos in ${report.workspace}`);
  for (const v of report.vendors) {
    console.log(`- ${v.vendor} (${v.repo_count} repos): ${v.repos.join(", ")}`);
  }
  if (report.candidate_invariants.length) {
    console.log("\nCandidate invariants:");
    for (const f of report.candidate_invariants) {
      console.log(`- [${f.severity}] ${f.invariant}: ${f.summary}`);
    }
  }
}
