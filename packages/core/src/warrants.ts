import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { appendAudit, readChain } from "./audit-log.js";
import { checkInvariants } from "./invariants.js";
import { IsoDateTimeSchema, ProposalSchema } from "./schemas.js";
import { isLive, readRegister } from "./signer-register.js";
import { itemPathIssue, validateEntityPayload } from "./validate.js";

/**
 * Signed warrants for gated invariants (decision 0015).
 *
 * A `hard_reject` rule has no override. A `gate` rule stops acceptance until a live person signer
 * issues a `warrant_issued` entry in `audit.jsonl` bound to the exact proposal, item, payload hash,
 * and invariant IDs.
 */

export const WarrantDetailSchema = z.object({
  proposal_id: z.string().min(1),
  item_id: z.string().min(1),
  value_hash: z.string().regex(/^[0-9a-f]{64}$/),
  invariants: z.array(z.string().min(1)).min(1),
  reason: z.string().trim().min(1),
  expires_at: IsoDateTimeSchema.optional(),
});
export type WarrantDetail = z.infer<typeof WarrantDetailSchema>;

export interface WarrantRecord extends WarrantDetail {
  /** SHA-256 fingerprint of the `warrant_issued` line in `audit.jsonl` */
  hash: string;
  signer: string;
  at: string;
  expired: boolean;
  /** True when the issuing person signer is still live in the register */
  signer_live: boolean;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Deterministic SHA-256 of an item's payload so a warrant cannot survive an edit. */
export function hashItemValue(value: Record<string, unknown>): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

/** Lists all validly signed warrants in `audit.jsonl`. */
export function listWarrants(repoDir: string, now = new Date()): WarrantRecord[] {
  const chain = readChain(repoDir);
  const register = readRegister(chain);
  if (!register.enrolled || register.broken) return [];

  const warrants: WarrantRecord[] = [];
  chain.lines.forEach((text, i) => {
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    if (raw.event !== "warrant_issued") return;
    if (register.problem(i) !== null) return;
    const signerId = typeof raw.signer === "string" ? raw.signer : null;
    const signer = signerId ? register.signers.get(signerId) : undefined;
    if (!signer || signer.kind !== "person") return;

    const detail = WarrantDetailSchema.safeParse(raw.detail);
    if (!detail.success) return;

    const expired = Boolean(
      detail.data.expires_at && now.getTime() > Date.parse(detail.data.expires_at),
    );
    warrants.push({
      ...detail.data,
      hash: chain.hashes[i]!,
      signer: signer.id,
      at: String(raw.at ?? ""),
      expired,
      signer_live: isLive(signer),
    });
  });

  return warrants;
}

/** Finds the latest live, unexpired warrant covering every gated invariant for this exact item payload. */
export function findValidWarrant(
  repoDir: string,
  query: {
    proposalId: string;
    itemId: string;
    value: Record<string, unknown>;
    invariantIds: string[];
    now?: Date;
  },
): WarrantRecord | null {
  if (query.invariantIds.length === 0) return null;
  const valueHash = hashItemValue(query.value);
  const warrants = listWarrants(repoDir, query.now ?? new Date());
  for (let i = warrants.length - 1; i >= 0; i--) {
    const w = warrants[i]!;
    if (w.expired || !w.signer_live) continue;
    if (w.proposal_id !== query.proposalId || w.item_id !== query.itemId) continue;
    if (w.value_hash !== valueHash) continue;
    if (query.invariantIds.every((id) => w.invariants.includes(id))) return w;
  }
  return null;
}

/** Issues a person-signed warrant in `audit.jsonl` for a gated proposal item. */
export function issueWarrant(
  repoDir: string,
  input: {
    proposalId: string;
    itemId: string;
    reason: string;
    bySigner?: string;
    actor?: string;
    expiresAt?: string;
    invariants?: string[];
    value?: Record<string, unknown>;
  },
): { hash: string; warrant: WarrantDetail } {
  const register = readRegister(readChain(repoDir));
  if (!register.enrolled) {
    throw new Error(
      "This map has no enrolled signers. Enroll a person signer first before issuing warrants (decision 0014).",
    );
  }
  const signingAs = input.bySigner ?? process.env.ONTOLOGY_SIGNER?.trim();
  if (!signingAs) {
    throw new Error("Pass --by <signer-id> (or set ONTOLOGY_SIGNER) to issue a warrant.");
  }

  const propPath = path.join(repoDir, "proposals", `${input.proposalId}.json`);
  if (!fs.existsSync(propPath)) {
    throw new Error(`Proposal '${input.proposalId}' not found at ${propPath}`);
  }
  const proposal = ProposalSchema.parse(JSON.parse(fs.readFileSync(propPath, "utf8")));
  const item = proposal.items.find((i) => i.item_id === input.itemId);
  if (!item) {
    throw new Error(`Item '${input.itemId}' not found in proposal '${input.proposalId}'`);
  }

  const targetValue = input.value ?? item.value;
  validateEntityPayload(item.entity_type, targetValue);
  const wrongPath = itemPathIssue(item);
  if (wrongPath) throw new Error(wrongPath);

  const checked = checkInvariants(repoDir, {
    ...proposal,
    items: [{ ...item, value: targetValue }],
  });
  if (checked.hard_rejected.length > 0) {
    const ids = [...new Set(checked.hard_rejected.map((v) => v.invariant_id))].join(", ");
    throw new Error(
      `Cannot issue a warrant: item '${input.itemId}' violates hard_reject rule(s) (${ids}), which have no override.`,
    );
  }

  const invariantIds = input.invariants?.length
    ? [...new Set(input.invariants)]
    : [...new Set(checked.gated.map((v) => v.invariant_id))];
  if (invariantIds.length === 0) {
    throw new Error(
      `No gated invariant blocks item '${input.itemId}' in proposal '${input.proposalId}'; a warrant is not needed.`,
    );
  }

  const detail = WarrantDetailSchema.parse({
    proposal_id: proposal.id,
    item_id: item.item_id,
    value_hash: hashItemValue(targetValue),
    invariants: invariantIds,
    reason: input.reason,
    ...(input.expiresAt ? { expires_at: input.expiresAt } : {}),
  });

  appendAudit(
    repoDir,
    {
      at: new Date().toISOString(),
      event: "warrant_issued",
      actor: input.actor ?? signingAs,
      proposal_id: proposal.id,
      entity_id: item.item_id,
      detail,
    },
    { signer: signingAs },
  );

  const hash = readChain(repoDir).hashes.at(-1)!;
  return { hash, warrant: detail };
}
