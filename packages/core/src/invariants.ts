import fs from "node:fs";
import path from "node:path";
import { type Proposal, type StateInvariant, StateInvariantSchema } from "./schemas.js";

export interface InvariantViolation {
  invariant_id: string;
  item_id: string;
  enforcement: StateInvariant["enforcement"];
  severity: StateInvariant["severity"];
  message: string;
}

export interface InvariantEvaluation {
  ok: boolean;
  hard_rejected: InvariantViolation[];
  gated: InvariantViolation[];
  advisories: InvariantViolation[];
}

/** The rules that have a check in `evaluateInvariants`. Any other active rule stops nothing. */
export const RULES_WITH_CHECK: readonly string[] = [
  "inv-llm-spend-containment",
  "inv-service-role-blast-radius",
];

const DIRECT_LLM_KEY_HINTS = ["OPENROUTER_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"];

/**
 * Loads all active StateInvariant rules from `<repoDir>/invariants/*.json`.
 * Returns an empty array if the directory does not exist (100% backwards-compatible).
 */
export function loadActiveInvariants(repoDir: string): StateInvariant[] {
  return activeRuleFiles(repoDir).map(({ rule }) => rule);
}

function activeRuleFiles(repoDir: string): { file: string; rule: StateInvariant }[] {
  const dir = path.join(repoDir, "invariants");
  if (!fs.existsSync(dir)) return [];

  const active: { file: string; rule: StateInvariant }[] = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith(".json")) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    const parsed = StateInvariantSchema.parse(raw);
    if (parsed.status === "active") {
      active.push({ file, rule: parsed });
    }
  }
  return active;
}

/**
 * A proposal must not change a rule that is active: it could switch the check off and then pass.
 * A person edits the rule file instead (decision 0013).
 */
function activeRuleChanges(repoDir: string, proposal: Proposal): InvariantViolation[] {
  const active = activeRuleFiles(repoDir);
  return proposal.items.flatMap((item) => {
    if (item.entity_type !== "invariant") return [];
    // Without case, because a Mac disk has one file for both spellings.
    const target = path.basename(item.path).toLowerCase();
    return active
      .filter(({ file, rule }) => file.toLowerCase() === target || rule.id === item.value.id)
      .map(({ file, rule }) => ({
        invariant_id: rule.id,
        item_id: item.item_id,
        enforcement: "hard_reject" as const,
        severity: rule.severity,
        message: `A proposal cannot change the active rule in invariants/${file}. A person edits that file.`,
      }));
  });
}

/** Every check of a proposal against the rules of its repo, at staging and again at acceptance. */
export function checkInvariants(repoDir: string, proposal: Proposal): InvariantEvaluation {
  const result = evaluateInvariants(proposal, loadActiveInvariants(repoDir));
  const hard_rejected = [...activeRuleChanges(repoDir, proposal), ...result.hard_rejected];
  return { ...result, ok: hard_rejected.length === 0, hard_rejected };
}

/**
 * Deterministic, LLM-free topological & dependency invariant evaluator.
 * Checks each proposal item against active invariants and partitions violations
 * by enforcement level (`advisory` | `gate` | `hard_reject`).
 */
export function evaluateInvariants(
  proposal: Proposal,
  invariants: StateInvariant[],
): InvariantEvaluation {
  const hard_rejected: InvariantViolation[] = [];
  const gated: InvariantViolation[] = [];
  const advisories: InvariantViolation[] = [];

  const record = (v: InvariantViolation) => {
    if (v.enforcement === "hard_reject") hard_rejected.push(v);
    else if (v.enforcement === "gate") gated.push(v);
    else advisories.push(v);
  };

  for (const inv of invariants) {
    for (const item of proposal.items) {
      if (item.entity_type !== "vendor_dependency") continue;
      const signals = Array.isArray(item.value.signals)
        ? (item.value.signals as string[])
        : [];
      const repos = Array.isArray(item.value.repos) ? (item.value.repos as string[]) : [];

      if (inv.id === "inv-llm-spend-containment") {
        const directKeys = signals.filter((s) =>
          DIRECT_LLM_KEY_HINTS.some((hint) => s.includes(hint)),
        );
        if (directKeys.length > 0) {
          record({
            invariant_id: inv.id,
            item_id: item.item_id,
            enforcement: inv.enforcement,
            severity: inv.severity,
            message: `Direct LLM provider key(s) (${directKeys.join(", ")}) detected across ${repos.length} repo(s). Route through AI_GATEWAY.`,
          });
        }
      }

      if (inv.id === "inv-service-role-blast-radius") {
        const hasServiceRole = signals.some((s) => s.includes("SUPABASE_SERVICE_ROLE_KEY"));
        if (hasServiceRole && repos.length > 2) {
          record({
            invariant_id: inv.id,
            item_id: item.item_id,
            enforcement: inv.enforcement,
            severity: inv.severity,
            message: `SUPABASE_SERVICE_ROLE_KEY fans out across ${repos.length} repos (${repos.join(", ")}). Restrict to <= 2 server/worker repos.`,
          });
        }
      }
    }
  }

  return {
    ok: hard_rejected.length === 0,
    hard_rejected,
    gated,
    advisories,
  };
}
