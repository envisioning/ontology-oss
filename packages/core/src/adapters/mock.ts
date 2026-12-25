import type { AdapterRequest, AdapterResult } from "./index.js";

/**
 * Deterministic offline simulator for fast unit tests, CI, and UI development.
 */
export async function runMockAdapter(request: AdapterRequest): Promise<AdapterResult> {
  const start = Date.now();
  const ctx = request.mockContext ?? {};

  if (request.mockKind === "map-url") {
    const orgSlug = String(ctx.orgSlug ?? "sample-org");
    const orgUrl = String(ctx.url ?? "https://example.org");
    const orgName = String(ctx.orgName ?? orgSlug);
    const locale = String(ctx.locale ?? "en");
    const sensitivityPolicy =
      ctx.sensitivityPolicy === "public_only" ? "public_only" : "internal_allowed";
    const techIds = Array.isArray(ctx.candidateTechIds) && ctx.candidateTechIds.length >= 2
      ? ctx.candidateTechIds.map(String)
      : ["tech:digital-product-passports", "tech:automated-textile-sorting"];
    const now = new Date().toISOString();

    const json = {
      organization: {
        id: `org:${orgSlug}`,
        name: orgName,
        url: orgUrl,
        locale,
        sector: "apparel",
        summary: `${orgName} operates in an evolving technology landscape modeled outside-in from ${orgUrl}.`,
        inferred_assumptions: [
          {
            id: "asm-001",
            statement: `${orgName} relies on verifiable supply-chain data for commercial differentiation.`,
            confidence: "medium",
            status: "unverified",
            evidence_urls: [orgUrl],
          },
        ],
        sensitivity_policy: sensitivityPolicy,
        updated_at: now,
      },
      challenges: [
        {
          id: "chg-001",
          title: "Supply-chain traceability and regulatory readiness",
          scope: "org-wide",
          description:
            "Preparing product and material data pipelines for upcoming traceability mandates.",
          priority: "high",
          status: "hypothesis",
          origin: "outside_in",
          human_override: null,
        },
      ],
      technologies: [
        {
          tech_id: techIds[0],
          relevance: "high",
          discovery_hop: "direct",
          org_context: `Directly affects ${orgName}'s compliance and data-asset defensibility.`,
          status: "proposed",
          last_scanned_at: now,
        },
        {
          tech_id: techIds[1],
          relevance: "medium",
          discovery_hop: "adjacent_2hop",
          org_context: `2-hop adjacent technology complementing ${techIds[0]} in circular workflows.`,
          status: "proposed",
          last_scanned_at: now,
        },
      ],
      signals: [
        {
          id: "sig-001",
          title: "EU Digital Product Passport delegated act milestones advance",
          summary:
            "European regulators published updated timeline milestones for textile product passport compliance.",
          observed_at: now.slice(0, 10),
          tech_ids: [techIds[0]],
          sources: [
            {
              url: orgUrl,
              title: "Primary organization reference",
              reachability: "reachable",
              evidence_seen: true,
              verdict: "supports",
              checked_at: now,
            },
          ],
          grounding: "verified",
          grounding_rationale: "Backed by reachable supporting source (mock simulation).",
          grounding_override: null,
        },
      ],
      implications: [
        {
          id: "imp-001",
          signal_id: "sig-001",
          tech_id: techIds[0],
          challenge_id: "chg-001",
          direction: "compliance_risk",
          impact_summary:
            "Accelerates need for structured material provenance schemas ahead of enforcement.",
          time_horizon: "1-3y",
          confidence: "high",
          status: "proposed",
        },
      ],
    };

    return {
      ok: true,
      rawText: JSON.stringify(json, null, 2),
      json,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion: "deterministic-v1",
      webSearchRequests: request.allowWeb ? 1 : 0,
    };
  }

  // The caller of a collection step knows the shape of its answer, so it brings the answer.
  if (request.mockKind === "collect") {
    const json = ctx.answer as Record<string, unknown>;
    return {
      ok: true,
      rawText: JSON.stringify(json),
      json,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion: "deterministic-v1",
      webSearchRequests: 0,
      tokens: 100,
    };
  }

  if (request.mockKind === "run-tests") {
    const json = {
      score: 85,
      answer:
        "Based strictly on the org ontology, sig-001 and imp-001 identify a 1-3y compliance_risk tied to chg-001.",
      cited_entities: ["chg-001", "sig-001", "imp-001"],
      gaps: ["Add at least one more independent verified signal for resilience."],
    };
    return {
      ok: true,
      rawText: JSON.stringify(json, null, 2),
      json,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion: "deterministic-v1",
      webSearchRequests: 0,
    };
  }

  return {
    ok: true,
    rawText: JSON.stringify({ status: "ok" }),
    json: { status: "ok" },
    latencyMs: Date.now() - start,
    resolvedModel: request.spec.raw,
    cliVersion: "deterministic-v1",
    webSearchRequests: 0,
  };
}
