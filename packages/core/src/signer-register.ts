import { z } from "zod";
import type { Chain } from "./audit-log.js";
import { parsePublicKey, SIGNER_ID, type SignerKind, verifyText } from "./signer-keys.js";

/**
 * Who may sign the audit log (decision 0014). The log itself is the only register: a signer exists because
 * a line adds it, and that line is signed by a signer that was there before. The first one signs itself.
 *
 * "Before" is a matter of the chain and not of dates or of the place in the file: line A is before line B
 * when B names A, or names a line that comes after A.
 */

export const SIGNER_EVENTS = ["signer_added", "signer_revoked", "audit_accepted"] as const;
type SignerEvent = (typeof SIGNER_EVENTS)[number];

export const SignerAddedSchema = z.object({
  signer: z.string().regex(SIGNER_ID),
  kind: z.enum(["person", "agent"]),
  /** Null holds the names of a person who has no key yet */
  public_key: z.string().nullable(),
  names: z.array(z.string().trim().min(1)).default([]),
});
export const SignerRevokedSchema = z.object({
  signer: z.string().regex(SIGNER_ID),
  reason: z.string().trim().min(1),
});
export const AuditAcceptedSchema = z.object({
  /** Fingerprints of the lines */
  lines: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1),
  reason: z.string().trim().min(1),
});

export interface Signer {
  id: string;
  kind: SignerKind;
  publicKey: string | null;
  names: string[];
  /** The line that gave this signer its key */
  keyAt: number | null;
  /** The lines that revoked it. Two machines can do that at the same time. */
  revokedAt: number[];
}

interface Line {
  event: string;
  actor: string;
  signer?: string;
  sig?: string;
  /** The exact text that was signed */
  body?: string;
  detail: unknown;
}

export interface Register {
  /** False for a log that has no signers. It works as it did before decision 0014. */
  enrolled: boolean;
  signers: Map<string, Signer>;
  /** Why the register as a whole cannot be used */
  broken: string | null;
  /** What is wrong with the signature of one line, or null. */
  problem(index: number): string | null;
  /** Who accepted a line that has a problem */
  acceptedBy(index: number): string | null;
}

const SIG = /,"sig":"([A-Za-z0-9+/=]+)"\}$/;
/** Puts the signature in the line as its last field, so that the signed text is the line without it */
export const withSignature = (body: string, sig: string) => `${body.slice(0, -1)},"sig":"${sig}"}`;

export const nameKey = (name: string) => name.normalize("NFKC").trim().toLowerCase();
export const isLive = (signer: Signer) => signer.publicKey !== null && !signer.revokedAt.length;
const isSignerEvent = (event: string): event is SignerEvent =>
  (SIGNER_EVENTS as readonly string[]).includes(event);

function parseLine(text: string): Line {
  try {
    const raw = JSON.parse(text);
    const sig = SIG.exec(text);
    return {
      event: String(raw.event),
      actor: String(raw.actor),
      signer: raw.signer === undefined ? undefined : String(raw.signer),
      sig: raw.sig === undefined ? undefined : String(raw.sig),
      body: sig && sig[1] === raw.sig ? `${text.slice(0, sig.index)}}` : undefined,
      detail: raw.detail,
    };
  } catch {
    return { event: "", actor: "", detail: null };
  }
}

/** Answers "is line A before line B" from the fingerprints in the lines */
function orderOf({ hashes, prevs }: Chain) {
  const at = new Map<string, number[]>();
  hashes.forEach((hash, i) => {
    at.set(hash, [...(at.get(hash) ?? []), i]);
  });
  const parents = prevs.map((prev) =>
    (prev ?? []).flatMap((token) => {
      const count = Number(/^legacy:(\d+):/.exec(token)?.[1] ?? 0);
      return count
        ? Array.from({ length: Math.min(count, hashes.length) }, (_, i) => i)
        : (at.get(token) ?? []);
    }),
  );
  const children: number[][] = hashes.map(() => []);
  parents.forEach((list, child) => {
    for (const parent of list) children[parent]?.push(child);
  });
  const reach = (edges: number[][]) => {
    const seen = new Map<number, Set<number>>();
    return (from: number): Set<number> => {
      const known = seen.get(from);
      if (known) return known;
      const found = new Set<number>();
      const open = [...(edges[from] ?? [])];
      for (let i = open.pop(); i !== undefined; i = open.pop()) {
        if (found.has(i)) continue;
        found.add(i);
        for (const next of edges[i] ?? []) if (!found.has(next)) open.push(next);
      }
      seen.set(from, found);
      return found;
    };
  };
  return { before: reach(parents), after: reach(children) };
}

export function readRegister(chain: Chain): Register {
  const lines = chain.lines.map(parseLine);
  const events = lines.flatMap((line, i) => (isSignerEvent(line.event) ? [i] : []));
  const enrolled = events.length > 0 || lines.some((l) => l.signer !== undefined || l.sig);
  const none = { signers: new Map<string, Signer>(), acceptedBy: () => null };
  if (!enrolled) return { ...none, enrolled, broken: null, problem: () => null };

  const { before, after } = orderOf(chain);
  const signed = (line: Line, publicKey: string | null) => {
    const key = publicKey ? parsePublicKey(publicKey) : null;
    return !!(key && line.body && line.sig && verifyText(key, line.body, line.sig));
  };

  const added = events.filter((i) => lines[i]?.event === "signer_added");
  const roots = added.filter((i) => {
    const line = lines[i] as Line;
    const detail = SignerAddedSchema.safeParse(line.detail);
    return (
      detail.success &&
      detail.data.signer === line.signer &&
      signed(line, detail.data.public_key) &&
      !added.some((other) => before(i).has(other))
    );
  });
  const root = roots[0];
  if (root === undefined || roots.length > 1) {
    const broken =
      root === undefined
        ? "audit.jsonl has signed lines, but no first signer that signed itself"
        : `audit.jsonl has more than one first signer (lines ${roots.map((i) => i + 1).join(", ")})`;
    return { ...none, enrolled, broken, problem: () => null };
  }

  events.sort((a, b) => before(a).size - before(b).size || a - b);

  let signers = new Map<string, Signer>();
  let reserved = new Map<string, { person: string; at: number }[]>();
  let accepted = new Map<string, string>();
  let refused = new Map<number, string>();

  /** What is wrong with the signature of a line, by the signers that are known now */
  const signerProblem = (i: number): string | null => {
    const line = lines[i] as Line;
    if (i !== root && before(root).has(i)) return null;
    if (line.signer === undefined || !line.sig) return "has no signature";
    const signer = signers.get(line.signer);
    if (!signer || signer.keyAt === null) return `is signed by "${line.signer}", who is not a signer`;
    if (i !== signer.keyAt && !after(signer.keyAt).has(i))
      return `is signed by "${signer.id}" before that key was added`;
    if (signer.revokedAt.some((r) => r !== i && !before(r).has(i)))
      return `is signed by "${signer.id}" after that key was revoked`;
    if (!signed(line, signer.publicKey)) return `has a signature that is not from "${signer.id}"`;
    // A line written before the name was taken keeps its actor.
    const owners = reserved.get(nameKey(line.actor)) ?? [];
    if (owners.some((o) => !before(o.at).has(i)) && !owners.some((o) => o.person === signer.id))
      return `says "${line.actor}", but "${signer.id}" signed it`;
    if (signer.kind === "agent" && line.event === "warrant_issued") {
      return "issues a warrant, which only a person may do";
    }
    if (signer.kind === "agent" && isSignerEvent(line.event)) {
      const person = [...signers.values()].find(
        (s) => s.kind === "person" && s.keyAt !== null && s.keyAt !== i && !before(s.keyAt).has(i),
      );
      if (person) return `changes the signers, which only a person may do since "${person.id}" has a key`;
    }
    return null;
  };

  /** Puts one line of the register into effect, or says why not */
  const apply = (i: number): string | null => {
    const line = lines[i] as Line;
    if (line.event === "audit_accepted") {
      const detail = AuditAcceptedSchema.safeParse(line.detail);
      if (!detail.success) return "does not say which lines it accepts, and why";
      for (const hash of detail.data.lines) accepted.set(hash, String(line.signer));
      return null;
    }
    if (line.event === "signer_revoked") {
      const detail = SignerRevokedSchema.safeParse(line.detail);
      if (!detail.success) return "does not say which signer it revokes, and why";
      const signer = signers.get(detail.data.signer);
      if (!signer || signer.keyAt === null) return `revokes "${detail.data.signer}", who has no key`;
      const hasPerson = [...signers.values()].some((s) => s.kind === "person" && s.keyAt !== null);
      const otherGoverning = [...signers.values()].some(
        (s) => s.id !== signer.id && isLive(s) && (!hasPerson || s.kind === "person"),
      );
      if (!otherGoverning)
        return `revokes "${signer.id}", the last live ${hasPerson ? "person " : ""}signer. Add another first`;
      signer.revokedAt.push(i);
      return null;
    }
    const detail = SignerAddedSchema.safeParse(line.detail);
    if (!detail.success) return "adds a signer that is not complete";
    const { signer: id, kind, public_key, names } = detail.data;
    if (public_key !== null && !parsePublicKey(public_key)) return `adds "${id}" with a bad key`;
    if (public_key && [...signers.values()].some((s) => s.publicKey === public_key))
      return `adds "${id}" with a key that is in use`;
    const now = signers.get(id);
    if (now && !(now.kind === "person" && kind === "person" && now.keyAt === null && public_key))
      return `adds "${id}", who is a signer already`;
    if (kind === "agent") {
      if (names.length) return `gives names to "${id}", but only a person can hold a name`;
      if (public_key === null) return `adds the agent "${id}" without a key`;
      if (reserved.has(nameKey(id))) return `adds the agent "${id}", but a person holds that name`;
    } else {
      const own = [id, ...names].map(nameKey);
      const agent = [...signers.values()].find((s) => s.kind === "agent" && own.includes(s.id));
      if (agent) return `gives "${id}" the name of the agent "${agent.id}"`;
      for (const name of new Set(own)) {
        const owners = reserved.get(name) ?? [];
        if (!owners.some((o) => o.person === id))
          reserved.set(name, [...owners, { person: id, at: i }]);
      }
    }
    signers.set(id, {
      id,
      kind,
      publicKey: public_key,
      names: [...new Set([...(now?.names ?? []), ...names])],
      keyAt: public_key ? i : null,
      revokedAt: [],
    });
    return null;
  };

  // A line can lose its effect through a line that another machine wrote at the same time, for example when
  // that one revokes its signer. Then the last such line is left out, and the register is read again.
  const leftOut = new Map<number, string>();
  for (;;) {
    signers = new Map();
    reserved = new Map();
    accepted = new Map();
    refused = new Map(leftOut);
    for (const i of events) {
      if (refused.has(i)) continue;
      const why = (i === root ? null : signerProblem(i)) ?? apply(i);
      if (why) refused.set(i, why);
    }
    const late = events.filter((i) => !refused.has(i) && signerProblem(i)).pop();
    if (late === undefined) break;
    leftOut.set(late, signerProblem(late) as string);
  }

  return {
    enrolled,
    signers,
    broken: refused.has(root) ? `the first signer ${refused.get(root)}` : null,
    problem: (i) => refused.get(i) ?? signerProblem(i),
    acceptedBy: (i) => accepted.get(chain.hashes[i] ?? "") ?? null,
  };
}

/** Who holds a name, or an empty list when anyone may use it */
export function holdersOf(register: Register, name: string): Signer[] {
  const key = nameKey(name);
  return [...register.signers.values()].filter(
    (s) => s.kind === "person" && [s.id, ...s.names].some((n) => nameKey(n) === key),
  );
}
