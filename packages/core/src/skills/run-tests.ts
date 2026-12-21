import { parseModelSpec, runModelAdapter } from "../adapters/index.js";
import { loadOrgRepo } from "../repo.js";

export interface CompetencyQuestionResult {
  id: string;
  question: string;
  structural_pass: boolean;
  verified_signal_count: number;
  judge_score: number | null;
  answer: string | null;
  cited_entities: string[];
  gaps: string[];
}

export interface RunTestsReport {
  org_id: string | null;
  model: string;
  ran_at: string;
  passed_structural: number;
  total: number;
  results: CompetencyQuestionResult[];
}

/**
 * /run-tests skill: evaluates competency-questions.yaml using:
 * 1. Deterministic graph coverage check (verified signals within max_signal_age_days + linked implications).
 * 2. Closed-world LLM-as-judge check (allowWeb: false strictly enforced).
 */
export async function runCompetencyTestsSkill(
  repoDir: string,
  options: { modelSpec?: string; structuralOnly?: boolean } = {},
): Promise<RunTestsReport> {
  const snapshot = loadOrgRepo(repoDir);
  const nowMs = Date.now();
  const modelSpec = options.modelSpec ? parseModelSpec(options.modelSpec) : null;
  const results: CompetencyQuestionResult[] = [];

  for (const cq of snapshot.competencyQuestions.questions) {
    const maxAgeMs = cq.max_signal_age_days * 24 * 60 * 60 * 1000;
    const freshVerifiedSignals = snapshot.signals.filter((s) => {
      if (s.grounding !== "verified") return false;
      const obsMs = Date.parse(s.observed_at);
      return !Number.isFinite(obsMs) || nowMs - obsMs <= maxAgeMs;
    });
    const freshSignalIds = new Set(freshVerifiedSignals.map((s) => s.id));
    const freshThemeIds = new Set(
      snapshot.themes
        .filter((t) => t.status !== "dismissed" && t.signal_ids.some((id) => freshSignalIds.has(id)))
        .map((t) => t.id),
    );
    const linkedImplications = snapshot.implications.filter(
      (i) =>
        i.status !== "dismissed" &&
        (freshSignalIds.has(i.signal_id ?? "") || freshThemeIds.has(i.theme_id ?? "")),
    );

    const hasChallenges = snapshot.challenges.some((c) => c.status !== "dismissed");
    const hasTechs = snapshot.technologies.some((t) => t.status !== "dismissed");
    const structuralPass =
      freshVerifiedSignals.length >= cq.min_verified_signals &&
      linkedImplications.length >= 1 &&
      hasChallenges &&
      hasTechs;

    let judgeScore: number | null = null;
    let answer: string | null = null;
    let citedEntities: string[] = [];
    let gaps: string[] = [];

    if (!structuralPass) {
      gaps.push(
        `Insufficient graph coverage: found ${freshVerifiedSignals.length}/${cq.min_verified_signals} fresh verified signals and ${linkedImplications.length} linked implications.`,
      );
    }

    if (!options.structuralOnly && modelSpec) {
      const closedWorldContext = JSON.stringify(
        {
          organization: snapshot.org,
          challenges: snapshot.challenges,
          technologies: snapshot.technologies,
          signals: snapshot.signals,
          themes: snapshot.themes,
          implications: snapshot.implications,
        },
        null,
        2,
      );

      const res = await runModelAdapter({
        spec: modelSpec,
        allowWeb: false, // Closed-world invariant
        mockKind: "run-tests",
        systemPrompt:
          "You are a strict closed-world ontology evaluator. Answer ONLY from the provided JSON repository. Never use outside knowledge. Return JSON: { score: 0-100, answer: string, cited_entities: string[], gaps: string[] }.",
        prompt: `Competency Question (${cq.id}): ${cq.question}\n\nRepository Context:\n${closedWorldContext}`,
      });

      if (res.ok && res.json) {
        judgeScore = typeof res.json.score === "number" ? res.json.score : null;
        answer = typeof res.json.answer === "string" ? res.json.answer : null;
        citedEntities = Array.isArray(res.json.cited_entities)
          ? res.json.cited_entities.map(String)
          : [];
        if (Array.isArray(res.json.gaps)) {
          gaps = [...gaps, ...res.json.gaps.map(String)];
        }
      } else {
        gaps.push(`Closed-world judge failed: ${res.error ?? "invalid JSON"}`);
      }
    }

    results.push({
      id: cq.id,
      question: cq.question,
      structural_pass: structuralPass,
      verified_signal_count: freshVerifiedSignals.length,
      judge_score: judgeScore,
      answer,
      cited_entities: citedEntities,
      gaps,
    });
  }

  return {
    org_id: snapshot.org?.id ?? null,
    model: modelSpec?.raw ?? "structural-only",
    ran_at: new Date().toISOString(),
    passed_structural: results.filter((r) => r.structural_pass).length,
    total: results.length,
    results,
  };
}
