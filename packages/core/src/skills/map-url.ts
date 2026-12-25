import { parseModelSpec, runModelAdapter } from "../adapters/index.js";
import { slugify } from "../paths.js";
import { stageProposal } from "../proposal.js";
import { probeUrlReachability } from "../reachability.js";
import { type TechRegistryIndex, searchRegistry } from "../registry.js";
import { initOrgRepo, loadOrgRepo } from "../repo.js";
import {
  ChallengeSchema,
  ImplicationSchema,
  OrganizationSchema,
  type Proposal,
  type ProposalItem,
  SignalSchema,
  TechnologyRefSchema,
} from "../schemas.js";

export interface MapUrlOptions {
  url: string;
  orgSlug?: string;
  orgName?: string;
  locale?: string;
  sensitivityPolicy?: "public_only" | "internal_allowed";
  modelSpec: string;
  repoDir: string;
  registry: TechRegistryIndex;
  skipReachabilityProbe?: boolean;
}

export interface MapUrlResult {
  proposal: Proposal;
  proposalPath: string;
  resolvedModel: string;
  latencyMs: number;
  webSearchRequests: number | null;
}

function inferSlugFromUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.replace(/^www\./, "");
  const base = host.split(".")[0] ?? host;
  return slugify(base || "org");
}

export async function runMapUrlSkill(options: MapUrlOptions): Promise<MapUrlResult> {
  const orgSlug = slugify(options.orgSlug ?? inferSlugFromUrl(options.url));
  const orgName = options.orgName ?? orgSlug;
  const locale = options.locale ?? "en";
  const sensitivityPolicy = options.sensitivityPolicy ?? "internal_allowed";

  initOrgRepo(options.repoDir);
  const existing = loadOrgRepo(options.repoDir);

  // Retrieve candidate canonical technologies + 2-hop neighbors to anchor the prompt
  const queryHint = `${orgName} ${new URL(options.url).hostname}`;
  const retrieved = searchRegistry(options.registry, queryHint, {
    limit: 12,
    includeAdjacent: true,
  });
  const candidateTechs =
    retrieved.direct.length > 0
      ? [...retrieved.direct, ...retrieved.adjacent]
      : options.registry.list.slice(0, 20);

  const rejectionsBlock =
    existing.rejections.length > 0
      ? `\nPreviously dismissed items (DO NOT re-propose):\n${existing.rejections
          .slice(-20)
          .map((r) => `- [${r.entity_type}] ${r.title_or_summary} (reason: ${r.reason})`)
          .join("\n")}\n`
      : "";

  const techCatalogSummary = candidateTechs
    .slice(0, 30)
    .map((t) => `- ${t.id}: ${t.title} — ${t.summary ?? ""}`)
    .join("\n");

  const systemPrompt = [
    "You are an ontology-oriented foresight analyst for Envisioning.",
    "Return ONLY a single valid JSON object matching the exact schema requested.",
    "Never invent technology IDs outside the provided Envisioning tech catalog.",
    "Separate factual observation (signals) from strategic judgment (implications).",
    "Mark outside-in challenges as status='hypothesis' and surface uncertain inferences in inferred_assumptions.",
  ].join(" ");

  const prompt = `Map the organization at ${options.url} (slug: ${orgSlug}, name: ${orgName}, locale: ${locale}, sensitivity_policy: ${sensitivityPolicy}).

Allowed Envisioning Canonical Technologies (use ONLY these tech_id values):
${techCatalogSummary}
${rejectionsBlock}
Return JSON with keys:
- organization: { id: "org:${orgSlug}", name, url, locale, sector, summary (1-2 short sentences on what the organization is, still true in some years: no year, figure or event), latest_read: { sentences: [{ text (one sentence on what moves it now), signal_ids (the signals below that say so, at least one) }] (2-4), as_of: "${new Date().toISOString().slice(0, 10)}" }, inferred_assumptions: [{ id, statement, confidence, status: "unverified", evidence_urls }], sensitivity_policy: "${sensitivityPolicy}", updated_at }
- challenges: array of 1-5 { id: "chg-001", title, scope: "org-wide"|"unit", description, priority, status: "hypothesis", origin: "outside_in", human_override: null }
- technologies: array of 2-8 { tech_id, relevance: "high"|"medium"|"watch", discovery_hop: "direct"|"adjacent_2hop", org_context, status: "proposed", last_scanned_at }
- signals: array of 1-5 { id: "sig-001", title, summary, observed_at, tech_ids: [...], sources: [{ url, title, excerpt?, reachability: "inconclusive", evidence_seen: true, verdict: "supports" }], grounding: "verified"|"pending", grounding_rationale, grounding_override: null }
- implications: array of 1-5 { id: "imp-001", signal_id, tech_id? (only when the signal is about that technology), challenge_id, direction: "opportunity"|"threat"|"compliance_risk"|"operational_shift", impact_summary, time_horizon: "0-12m"|"1-3y"|"3-5y"|"5y+", confidence: "high"|"medium"|"low", status: "proposed" }`;

  const spec = parseModelSpec(options.modelSpec);
  const res = await runModelAdapter({
    spec,
    systemPrompt,
    prompt,
    allowWeb: true,
    mockKind: "map-url",
    mockContext: {
      orgSlug,
      orgName,
      url: options.url,
      locale,
      sensitivityPolicy,
      candidateTechIds: candidateTechs.map((t) => t.id),
    },
  });

  if (!res.ok || !res.json) {
    throw new Error(
      `map-url adapter failed (${res.resolvedModel}): ${res.error ?? "No valid JSON returned"}`,
    );
  }

  const org = OrganizationSchema.parse(res.json.organization);
  const challenges = (Array.isArray(res.json.challenges) ? res.json.challenges : []).map((c) =>
    ChallengeSchema.parse(c),
  );
  const technologies = (Array.isArray(res.json.technologies) ? res.json.technologies : []).map(
    (t) => TechnologyRefSchema.parse(t),
  );
  const signals = (Array.isArray(res.json.signals) ? res.json.signals : []).map((s) =>
    SignalSchema.parse(s),
  );
  const implications = (Array.isArray(res.json.implications) ? res.json.implications : []).map(
    (i) => ImplicationSchema.parse(i),
  );

  // Run ADR-0050 reachability probe on non-mock runs unless skipped
  if (!options.skipReachabilityProbe && spec.provider !== "mock") {
    for (const sig of signals) {
      for (const src of sig.sources) {
        const probe = await probeUrlReachability(src.url, { evidenceSeen: src.evidence_seen });
        src.http_status = probe.httpStatus ?? undefined;
        src.reachability = probe.reachability;
        src.checked_at = probe.checkedAt;
        if (probe.reachability === "unreachable") {
          src.verdict = "unreachable";
        }
      }
      const hasSupports = sig.sources.some((s) => s.verdict === "supports");
      if (sig.grounding === "verified" && !hasSupports) {
        sig.grounding = "pending";
        sig.grounding_rationale =
          `${sig.grounding_rationale} [downgraded to pending: no supporting reachable source]`.trim();
      }
    }
  }

  const items: ProposalItem[] = [];
  let idx = 1;

  const orgItemId = `item-${idx++}`;
  items.push({
    item_id: orgItemId,
    op: existing.org ? "update" : "add",
    entity_type: "organization",
    path: "org.json",
    value: org as unknown as Record<string, unknown>,
    depends_on: [],
    triage: { status: "pending" },
  });

  const challengeItemIds = new Map<string, string>();
  for (const chg of challenges) {
    const id = `item-${idx++}`;
    challengeItemIds.set(chg.id, id);
    items.push({
      item_id: id,
      op: "add",
      entity_type: "challenge",
      path: `challenges/${chg.id}.json`,
      value: chg as unknown as Record<string, unknown>,
      depends_on: [orgItemId],
      triage: { status: "pending" },
    });
  }

  const techItemIds = new Map<string, string>();
  for (const tech of technologies) {
    const id = `item-${idx++}`;
    techItemIds.set(tech.tech_id, id);
    items.push({
      item_id: id,
      op: "add",
      entity_type: "technology",
      path: `technologies/${slugify(tech.tech_id)}.json`,
      value: tech as unknown as Record<string, unknown>,
      depends_on: [orgItemId],
      triage: { status: "pending" },
    });
  }

  const signalItemIds = new Map<string, string>();
  for (const sig of signals) {
    const id = `item-${idx++}`;
    signalItemIds.set(sig.id, id);
    const deps = sig.tech_ids
      .map((tid) => techItemIds.get(tid))
      .filter((d): d is string => Boolean(d));
    items.push({
      item_id: id,
      op: "add",
      entity_type: "signal",
      path: `signals/${sig.id}.json`,
      value: sig as unknown as Record<string, unknown>,
      depends_on: deps,
      triage: { status: "pending" },
    });
  }

  for (const imp of implications) {
    const id = `item-${idx++}`;
    const deps = [
      signalItemIds.get(imp.signal_id ?? ""),
      techItemIds.get(imp.tech_id ?? ""),
      challengeItemIds.get(imp.challenge_id ?? ""),
    ].filter((d): d is string => Boolean(d));
    items.push({
      item_id: id,
      op: "add",
      entity_type: "implication",
      path: `implications/${imp.id}.json`,
      value: imp as unknown as Record<string, unknown>,
      depends_on: deps,
      triage: { status: "pending" },
    });
  }

  const stamp = new Date()
    .toISOString()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 19);
  const proposal: Proposal = {
    id: `prop-${stamp}`,
    skill: "map-url@v0.3",
    model: res.resolvedModel,
    origin: "outside_in",
    created_at: new Date().toISOString(),
    rationale: `Outside-in ontology mapping for ${orgName} (${options.url}).`,
    items,
    status: "pending",
  };

  const staged = stageProposal(options.repoDir, proposal, options.registry);
  return {
    proposal: staged.proposal,
    proposalPath: staged.path,
    resolvedModel: res.resolvedModel,
    latencyMs: res.latencyMs,
    webSearchRequests: res.webSearchRequests,
  };
}
