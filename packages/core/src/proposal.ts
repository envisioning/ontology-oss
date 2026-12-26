import fs from "node:fs";
import path from "node:path";
import { applyMapNode } from "./map-node.js";
import { appendAudit, assertCanAudit } from "./audit-log.js";
import { checkInvariants, type InvariantViolation } from "./invariants.js";
import { findValidWarrant } from "./warrants.js";
import type { TechRegistryIndex } from "./registry.js";
import { appendRejection, commitAuditLog, commitRepoChanges, writeJsonFile } from "./repo.js";
import {
  ChallengeSchema,
  type Proposal,
  type ProposalItem,
  ProposalSchema,
  SignalSchema,
} from "./schemas.js";
import { itemPathIssue, validateEntityPayload, validateProposalAgainstRepo } from "./validate.js";

/** Agents type "->". The map shows "→". */
function withArrows<T>(value: T): T {
  if (typeof value === "string") return value.replace(/ -> /g, " → ") as T;
  if (Array.isArray(value)) return value.map(withArrows) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withArrows(v)])) as T;
  }
  return value;
}

export function stageProposal(
  repoDir: string,
  proposal: Proposal,
  registry: TechRegistryIndex | null = null,
  opts: { signer?: string } = {},
): { path: string; proposal: Proposal } {
  const parsed = withArrows(ProposalSchema.parse(proposal));
  const check = validateProposalAgainstRepo(repoDir, parsed, registry);
  if (!check.ok) {
    const details = check.issues
      .filter((i) => i.severity === "error")
      .map((i) => `${i.code}: ${i.message}`)
      .join("; ");
    throw new Error(`Proposal '${parsed.id}' failed validation: ${details}`);
  }

  const signer =
    assertCanAudit(repoDir, { event: "proposal_staged", actor: parsed.skill }, opts) ?? undefined;

  const invResult = checkInvariants(repoDir, parsed);
  if (!invResult.ok) {
    refuse(repoDir, parsed.id, parsed.skill, "staging", invResult.hard_rejected, true, signer);
  }

  const outPath = path.join(repoDir, "proposals", `${parsed.id}.json`);
  writeJsonFile(outPath, parsed);
  appendAudit(
    repoDir,
    {
      at: new Date().toISOString(),
      event: "proposal_staged",
      actor: parsed.skill,
      proposal_id: parsed.id,
      detail: {
        model: parsed.model,
        item_count: parsed.items.length,
        invariant_advisories: invResult.advisories.length,
        invariant_gated: invResult.gated.length,
      },
    },
    { signer },
  );
  return { path: outPath, proposal: parsed };
}

export interface TriageDecision {
  itemId: string;
  action: "accept" | "edit" | "dismiss";
  actor: string;
  signer?: string;
  reason?: string;
  editedValue?: Record<string, unknown>;
}

function recomputeProposalStatus(proposal: Proposal): Proposal["status"] {
  const statuses = proposal.items.map((i) => i.triage.status);
  if (statuses.every((s) => s === "pending")) return "pending";
  if (statuses.every((s) => s !== "pending")) return "completed";
  return "partial";
}

function summarizeItem(item: ProposalItem): string {
  const v = item.value;
  return String(v.title ?? v.impact_summary ?? v.org_context ?? v.name ?? item.path);
}

/** A state invariant stopped the change. The refusal is in the audit log before this is thrown. */
export class InvariantRefusal extends Error {
  override name = "InvariantRefusal";
}

function refuse(
  repoDir: string,
  proposalId: string,
  actor: string,
  stage: "staging" | "acceptance",
  violations: InvariantViolation[],
  commit = true,
  signer?: string,
): never {
  const reasons = violations
    .map((v) => `${v.invariant_id} (${v.item_id}): ${v.message}`)
    .join("; ");
  appendAudit(
    repoDir,
    {
      at: new Date().toISOString(),
      event: "proposal_refused",
      actor,
      proposal_id: proposalId,
      entity_id: stage === "acceptance" ? violations[0]?.item_id : undefined,
      detail: { stage, violations },
    },
    { signer },
  );
  let note = "";
  if (commit) {
    try {
      commitAuditLog(repoDir, `Refused at ${stage}: ${proposalId}`);
    } catch {
      note = " (the refusal is in audit.jsonl, not committed)";
    }
  }
  throw new InvariantRefusal(
    `Proposal '${proposalId}' rejected by state invariant(s): ${reasons}${note}`,
  );
}

/**
 * Applies a human triage decision to a single item inside a staged proposal.
 * Enforces:
 * - ADR-0034 sticky grounding_override (never overwrites overridden grounding; logs grounding_skipped)
 * - Cascade blocking when a dependency item is dismissed
 * - Rejection memory logging on dismiss
 * - Atomic Git commit with structured trailers on accept/edit
 */
export function triageProposalItem(
  repoDir: string,
  proposalId: string,
  decision: TriageDecision,
  /** false in a throwaway copy, where the history has no reader (audit:map) */
  opts: { commit?: boolean } = {},
): { proposal: Proposal; commitSha: string | null } {
  const propPath = path.join(repoDir, "proposals", `${proposalId}.json`);
  if (!fs.existsSync(propPath)) {
    throw new Error(`Proposal '${proposalId}' not found at ${propPath}`);
  }

  const proposal = ProposalSchema.parse(JSON.parse(fs.readFileSync(propPath, "utf8")));
  const item = proposal.items.find((i) => i.item_id === decision.itemId);
  if (!item) {
    throw new Error(`Item '${decision.itemId}' not found in proposal '${proposalId}'`);
  }

  if (item.triage.status === "blocked_by_dismissal") {
    throw new Error(
      `Item '${decision.itemId}' is blocked because a dependency was dismissed; cannot ${decision.action}.`,
    );
  }

  const now = new Date().toISOString();
  let commitSha: string | null = null;

  if (decision.action === "dismiss") {
    const signer =
      assertCanAudit(
        repoDir,
        { event: "proposal_dismissed", actor: decision.actor },
        { signer: decision.signer },
      ) ?? undefined;
    const reason = decision.reason?.trim() || "Dismissed during human triage";
    item.triage = { status: "dismissed", actor: decision.actor, reason, at: now };

    // Cascade-block dependent items
    for (const candidate of proposal.items) {
      if (candidate.depends_on.includes(item.item_id) && candidate.triage.status === "pending") {
        candidate.triage = {
          status: "blocked_by_dismissal",
          actor: decision.actor,
          reason: `Blocked because dependency '${item.item_id}' was dismissed.`,
          at: now,
        };
      }
    }

    appendRejection(repoDir, {
      at: now,
      actor: decision.actor,
      proposal_id: proposal.id,
      entity_type: item.entity_type,
      title_or_summary: summarizeItem(item),
      tech_id: typeof item.value.tech_id === "string" ? item.value.tech_id : undefined,
      challenge_id:
        typeof item.value.challenge_id === "string" ? item.value.challenge_id : undefined,
      reason,
    });

    appendAudit(
      repoDir,
      {
        at: now,
        event: "proposal_dismissed",
        actor: decision.actor,
        proposal_id: proposal.id,
        entity_id: item.item_id,
        detail: { path: item.path, reason },
      },
      { signer },
    );
  } else {
    const nextValue = decision.action === "edit" && decision.editedValue
      ? decision.editedValue
      : item.value;

    // Validate schema before writing to main
    validateEntityPayload(item.entity_type, nextValue);
    const wrongPath = itemPathIssue(item);
    if (wrongPath) throw new Error(wrongPath);

    const signer =
      assertCanAudit(
        repoDir,
        { event: "proposal_accepted", actor: decision.actor },
        { signer: decision.signer },
      ) ?? undefined;

    // The value or the rules can have changed since staging. Hard rejects have no override;
    // gated rules stop unless a live person signer issued a warrant for this exact payload (decision 0015).
    const checked = checkInvariants(repoDir, {
      ...proposal,
      items: [{ ...item, value: nextValue }],
    });
    let warrantHash: string | undefined;
    if (checked.hard_rejected.length > 0) {
      refuse(
        repoDir,
        proposal.id,
        decision.actor,
        "acceptance",
        checked.hard_rejected,
        opts.commit,
        signer,
      );
    }
    if (checked.gated.length > 0) {
      const warrant = findValidWarrant(repoDir, {
        proposalId: proposal.id,
        itemId: item.item_id,
        value: nextValue,
        invariantIds: [...new Set(checked.gated.map((v) => v.invariant_id))],
      });
      if (!warrant) {
        refuse(
          repoDir,
          proposal.id,
          decision.actor,
          "acceptance",
          checked.gated,
          opts.commit,
          signer,
        );
      }
      warrantHash = warrant.hash;
    }

    const targetPath = path.join(repoDir, item.path);

    // Respect ADR-0034 sticky grounding_override on existing signals
    let finalValue: Record<string, unknown> = nextValue;
    if (item.entity_type === "signal" && fs.existsSync(targetPath)) {
      const existing = SignalSchema.parse(JSON.parse(fs.readFileSync(targetPath, "utf8")));
      if (existing.grounding_override) {
        appendAudit(
          repoDir,
          {
            at: now,
            event: "grounding_skipped",
            actor: proposal.skill,
            entity_id: existing.id,
            proposal_id: proposal.id,
            detail: {
              would_have_set: {
                grounding: nextValue.grounding,
                grounding_rationale: nextValue.grounding_rationale,
              },
              preserved_override: existing.grounding_override,
            },
          },
          { signer },
        );
        finalValue = {
          ...nextValue,
          grounding: existing.grounding,
          grounding_rationale: existing.grounding_rationale,
          grounding_override: existing.grounding_override,
        };
      }
    }

    // Respect human_override on existing challenges during accept (prevent silent overwrite)
    if (item.entity_type === "challenge" && fs.existsSync(targetPath)) {
      const existing = ChallengeSchema.parse(JSON.parse(fs.readFileSync(targetPath, "utf8")));
      if (existing.human_override && decision.action !== "edit") {
        finalValue = {
          ...nextValue,
          title: existing.title,
          scope: existing.scope,
          unit_name: existing.unit_name,
          description: existing.description,
          priority: existing.priority,
          status: existing.status,
          human_override: existing.human_override,
        };
      }
    }

    // Promote proposed entities on human acceptance
    if (
      (item.entity_type === "technology" || item.entity_type === "theme") &&
      (finalValue.status ?? "proposed") === "proposed"
    ) {
      finalValue = { ...finalValue, status: "active" };
    }
    if (item.entity_type === "implication" && (finalValue.status ?? "proposed") === "proposed") {
      finalValue = { ...finalValue, status: "accepted" };
    }

    if (item.entity_type === "node") applyMapNode(repoDir, finalValue);
    else writeJsonFile(targetPath, finalValue);
    item.value = finalValue;
    item.triage = {
      status: decision.action === "edit" ? "edited" : "accepted",
      actor: decision.actor,
      reason: decision.reason,
      at: now,
    };

    appendAudit(
      repoDir,
      {
        at: now,
        event: "proposal_accepted",
        actor: decision.actor,
        proposal_id: proposal.id,
        entity_id: item.item_id,
        detail: {
          path: item.path,
          action: decision.action,
          ...(warrantHash ? { warrant_hash: warrantHash } : {}),
        },
      },
      { signer },
    );
  }

  proposal.status = recomputeProposalStatus(proposal);
  writeJsonFile(propPath, proposal);

  if (opts.commit !== false) commitSha = commitRepoChanges(
    repoDir,
    `triage(${proposal.id}): ${decision.action} ${item.item_id} (${item.path})`,
    {
      Actor: decision.actor,
      "Proposal-Id": proposal.id,
      Skill: proposal.skill,
      Model: proposal.model,
    },
  );

  return { proposal, commitSha };
}
