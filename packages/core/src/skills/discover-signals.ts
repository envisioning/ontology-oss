import fs from "node:fs";
import path from "node:path";
import { parseModelSpec, runModelAdapter } from "../adapters/index.js";
import { stageProposal } from "../proposal.js";
import { probeUrlReachability } from "../reachability.js";
import type { TechRegistryIndex } from "../registry.js";
import { loadOrgRepo } from "../repo.js";
import {
  ImplicationSchema,
  type Proposal,
  type ProposalItem,
  type SignalPocket,
  SignalSchema,
} from "../schemas.js";

export interface DiscoverSignalsOptions {
  repoDir: string;
  pocket: SignalPocket;
  modelSpec: string;
  registry: TechRegistryIndex;
  skipReachabilityProbe?: boolean;
}

export interface DiscoverSignalsResult {
  proposal: Proposal;
  proposalPath: string;
  pocket: SignalPocket;
  resolvedModel: string;
  latencyMs: number;
}

const POCKET_GUIDANCE: Record<SignalPocket, string> = {
  events:
    "Find concrete upcoming conferences, workshops, summits, or co-hosting opportunities relevant to this organization's channels and ICPs.",
  legislation:
    "Find concrete regulatory, policy, compliance, or macro-economic developments affecting this organization's context and customers.",
  competition:
    "Find concrete product launches, pricing shifts, partnerships, or strategic moves by this organization's competing players.",
  tech: "Find concrete recent breakthroughs, deployments, or standards milestones across this organization's tracked emerging technologies.",
  "association-moments":
    "Find dated association and chamber moments (congresses, anniversaries, member reports, 2030/2040 strategy cycles) and existing-client leadership or strategy shifts.",
  culture:
    "Find named practices, words, dishes, dances, games or rituals that people have started, changed or pushed back against, each with the place or group where a dated page saw it.",
};

export async function runDiscoverSignalsSkill(
  options: DiscoverSignalsOptions,
): Promise<DiscoverSignalsResult> {
  const snapshot = loadOrgRepo(options.repoDir);
  if (!snapshot.org) {
    throw new Error(`No org.json found in ${options.repoDir}`);
  }

  const cmPath = path.join(options.repoDir, "company-map.json");
  const companyMap = fs.existsSync(cmPath)
    ? (JSON.parse(fs.readFileSync(cmPath, "utf8")) as {
        nodes?: Array<{ id: string; class?: string; type?: string; title?: string }>;
      })
    : null;

  const relevantClass =
    options.pocket === "events"
      ? "channel"
      : options.pocket === "legislation"
        ? "context"
        : options.pocket === "competition"
          ? "player"
          : "offering";

  const facetNodes = (companyMap?.nodes ?? [])
    .filter((n) => n.class === relevantClass || n.class === "offering")
    .slice(0, 25)
    .map((n) => `- ${n.id} [${n.class}/${n.type ?? ""}]: ${n.title ?? n.id}`)
    .join("\n");

  const rejectionsBlock =
    snapshot.rejections.length > 0
      ? `\nPreviously dismissed items (DO NOT re-propose):\n${snapshot.rejections
          .slice(-15)
          .map((r) => `- [${r.entity_type}] ${r.title_or_summary} (reason: ${r.reason})`)
          .join("\n")}\n`
      : "";

  const trackedTechs = snapshot.technologies
    .filter((t) => t.status !== "dismissed")
    .map((t) => `- ${t.tech_id} (${t.relevance}): ${t.org_context}`)
    .join("\n");

  const nextSigNum = snapshot.signals.length + 1;
  const nextImpNum = snapshot.implications.length + 1;
  const sigId = `sig-${String(nextSigNum).padStart(3, "0")}`;
  const impId = `imp-${String(nextImpNum).padStart(3, "0")}`;
  const defaultChallengeId = snapshot.challenges[0]?.id ?? "chg-001";
  const defaultTechId = snapshot.technologies[0]?.tech_id ?? options.registry.list[0]?.id ?? "";

  const spec = parseModelSpec(options.modelSpec);
  const now = new Date().toISOString();

  let signalsRaw: unknown[];
  let implicationsRaw: unknown[];
  let resolvedModel = spec.raw;
  let latencyMs = 1;

  if (spec.provider === "mock") {
    const mockTargetId =
      (companyMap?.nodes ?? []).find((n) => n.class === relevantClass)?.id ?? undefined;
    signalsRaw = [
      {
        id: sigId,
        pocket: options.pocket,
        title: `[${options.pocket}] Fresh reactive signal for ${snapshot.org.name}`,
        summary: `Simulated ${options.pocket} pocket signal grounded in ${snapshot.org.url} to test reactive ontology updates.`,
        observed_at: now.slice(0, 10),
        tech_ids: defaultTechId ? [defaultTechId] : [],
        target_node_ids: mockTargetId ? [mockTargetId] : [],
        sources: [
          {
            url: snapshot.org.url,
            title: `${snapshot.org.name} (${options.pocket} pocket)`,
            reachability: "reachable",
            evidence_seen: true,
            verdict: "supports",
            checked_at: now,
          },
        ],
        grounding: "verified",
        grounding_rationale: "Mock verified signal for reactive pocket testing.",
        grounding_override: null,
      },
    ];
    implicationsRaw = [
      {
        id: impId,
        signal_id: sigId,
        tech_id: defaultTechId || undefined,
        challenge_id: defaultChallengeId,
        target_node_ids: mockTargetId ? [mockTargetId] : [],
        direction: options.pocket === "competition" ? "threat" : "opportunity",
        impact_summary: `Directly informs ${snapshot.org.name}'s ${options.pocket} facet and Monday bets.`,
        time_horizon: "0-12m",
        confidence: "medium",
        status: "proposed",
      },
    ];
  } else {
    const prompt = `Scan the "${options.pocket}" signal pocket for ${snapshot.org.name} (${snapshot.org.url}).
Goal: ${POCKET_GUIDANCE[options.pocket]}

Relevant ontology facet nodes (use their IDs in target_node_ids):
${facetNodes || "(none)"}

Tracked technologies:
${trackedTechs || "(none)"}

Active challenges:
${snapshot.challenges.map((c) => `- ${c.id}: ${c.title}`).join("\n")}
${rejectionsBlock}
Return ONLY valid JSON: { "signals": [...], "implications": [...] } with 1-3 concrete, recent, grounded signals (pocket: "${options.pocket}", ids starting at "${sigId}") and 1-3 implications (ids starting at "${impId}", referencing a valid signal_id, at least one target_node_id or challenge_id, and a tech_id only when the signal is about that technology). A signal does not need a technology: leave tech_ids empty when it is not about one.`;

    const res = await runModelAdapter({
      spec,
      allowWeb: true,
      systemPrompt:
        "You are Envisioning's reactive signals scanner. Return ONLY valid JSON with grounded sources. Never invent tech_ids or node IDs.",
      prompt,
    });
    resolvedModel = res.resolvedModel;
    latencyMs = res.latencyMs;

    if (!res.ok || !res.json) {
      throw new Error(
        `discover-signals (${options.pocket}) failed: ${res.error ?? "No valid JSON returned"}`,
      );
    }
    signalsRaw = Array.isArray(res.json.signals) ? res.json.signals : [];
    implicationsRaw = Array.isArray(res.json.implications) ? res.json.implications : [];
  }

  const signals = signalsRaw.map((s) =>
    SignalSchema.parse({ ...(s as object), pocket: options.pocket }),
  );
  const implications = implicationsRaw.map((i) => ImplicationSchema.parse(i));

  if (!options.skipReachabilityProbe && spec.provider !== "mock") {
    for (const sig of signals) {
      for (const src of sig.sources) {
        const probe = await probeUrlReachability(src.url, { evidenceSeen: src.evidence_seen });
        src.http_status = probe.httpStatus ?? undefined;
        src.reachability = probe.reachability;
        src.checked_at = probe.checkedAt;
        if (probe.reachability === "unreachable") src.verdict = "unreachable";
      }
    }
  }

  const items: ProposalItem[] = [];
  let idx = 1;
  const sigItemIds = new Map<string, string>();
  for (const sig of signals) {
    const itemId = `item-${idx++}`;
    sigItemIds.set(sig.id, itemId);
    items.push({
      item_id: itemId,
      op: "add",
      entity_type: "signal",
      path: `signals/${sig.id}.json`,
      value: sig as unknown as Record<string, unknown>,
      depends_on: [],
      triage: { status: "pending" },
    });
  }
  for (const imp of implications) {
    const itemId = `item-${idx++}`;
    const dep = sigItemIds.get(imp.signal_id ?? "");
    items.push({
      item_id: itemId,
      op: "add",
      entity_type: "implication",
      path: `implications/${imp.id}.json`,
      value: imp as unknown as Record<string, unknown>,
      depends_on: dep ? [dep] : [],
      triage: { status: "pending" },
    });
  }

  if (items.length === 0) {
    throw new Error(`discover-signals (${options.pocket}) returned 0 candidate items.`);
  }

  const stamp = now
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 19);
  const proposal: Proposal = {
    id: `prop-${options.pocket}-${stamp}`,
    skill: `discover-signals:${options.pocket}@v0.3`,
    model: resolvedModel,
    origin: "recurring_scan",
    created_at: now,
    rationale: `Reactive ${options.pocket} pocket scan for ${snapshot.org.name}.`,
    items,
    status: "pending",
  };

  const staged = stageProposal(options.repoDir, proposal, options.registry);
  return {
    proposal: staged.proposal,
    proposalPath: staged.path,
    pocket: options.pocket,
    resolvedModel,
    latencyMs,
  };
}
