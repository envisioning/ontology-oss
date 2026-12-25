import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type AuditEntry, AuditEntrySchema } from "./schemas.js";
import {
  keysDirOf,
  localPublicKey,
  openSignerKey,
  type SignerKind,
  signText,
} from "./signer-keys.js";
import {
  holdersOf,
  isLive,
  readRegister,
  type Register,
  type Signer,
  withSignature,
} from "./signer-register.js";

/**
 * The audit log, with edits that show (decision 0013).
 *
 * Each line names the fingerprint of every line that nothing named before it. In one clone that is one
 * line back. After two machines wrote at the same time it is two, so the next line joins both ends.
 * Lines from before the chain are covered by one token: `legacy:<line count>:<hash of those lines>`.
 */

export interface AuditLogIssue {
  severity: "error" | "warning";
  code:
    | "audit_log_broken"
    | "audit_log_unchained"
    | "audit_ledger_damaged"
    | "audit_signature_invalid";
  message: string;
}

const LEGACY = /^legacy:(\d+):([0-9a-f]{64})$/;
/** The commit trailer that carries the latest fingerprints to every clone of the repo */
const HEAD_TRAILER = "Audit-Head";
/** This machine's own copy of the latest fingerprints, outside every org repo */
const LEDGER = "audit-heads.jsonl";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const logFile = (repoDir: string) => path.join(repoDir, "audit.jsonl");

function readLines(file: string): string[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim());
}

/** What a line names, or null when it is not part of the chain */
function prevOf(line: string): string[] | null {
  try {
    const prev = JSON.parse(line)?.prev;
    return Array.isArray(prev) ? prev.map(String) : null;
  } catch {
    return null;
  }
}

export interface Chain {
  lines: string[];
  hashes: string[];
  prevs: (string[] | null)[];
  /** Lines at the start that a legacy token stands for */
  legacy: number;
  /** False while every line is from before the chain */
  started: boolean;
  /** Hashes of the lines that no line names yet */
  heads: string[];
}

export function readChain(repoDir: string): Chain {
  const lines = readLines(logFile(repoDir));
  const hashes = lines.map(sha256);
  const prevs = lines.map(prevOf);
  const named = new Set(prevs.flatMap((p) => p ?? []));
  const started = prevs.some((p) => p !== null);
  let legacy = started ? 0 : lines.length;
  for (const token of named) legacy = Math.max(legacy, Number(LEGACY.exec(token)?.[1] ?? 0));
  const heads = hashes.filter((hash, i) => i >= legacy && !named.has(hash));
  return { lines, hashes, prevs, legacy, started, heads };
}

const legacyToken = (lines: string[]) => `legacy:${lines.length}:${sha256(lines.join("\n"))}`;

function resolveAutoSigner(repoDir: string, register: Register, actor: string): string | null {
  const keysDir = keysDirOf(repoDir);
  const holders = holdersOf(register, actor).filter(
    (s) => isLive(s) && localPublicKey(keysDir, s.id) === s.publicKey,
  );
  if (holders.length === 1) return holders[0]!.id;

  const liveLocal = [...register.signers.values()].filter(
    (s) => isLive(s) && localPublicKey(keysDir, s.id) === s.publicKey,
  );
  const exact = liveLocal.find((s) => s.id === actor);
  if (exact) return exact.id;
  if (liveLocal.length === 1 && !holdersOf(register, actor).length) return liveLocal[0]!.id;
  return null;
}

function chainWithLine(chain: Chain, line: string, prev: string[]): Chain {
  const hash = sha256(line);
  const named = new Set(prev);
  return {
    lines: [...chain.lines, line],
    hashes: [...chain.hashes, hash],
    prevs: [...chain.prevs, prev],
    legacy: chain.legacy,
    started: true,
    heads: [...chain.heads.filter((h) => !named.has(h)), hash],
  };
}

function prepareAuditLine(
  repoDir: string,
  entry: AuditEntry,
  options?: { signer?: string },
): { lineToWrite: string; signerId: string | null } {
  const chain = readChain(repoDir);
  const { lines, started, heads } = chain;
  const register = readRegister(chain);
  const prev = started ? heads : lines.length ? [legacyToken(lines)] : [];
  const shouldSign = register.enrolled || entry.event === "signer_added";

  if (!shouldSign) {
    if (options?.signer) {
      throw new Error(
        `This map has no signers yet. Add a first signer before signing lines as "${options.signer}".`,
      );
    }
    const valid = AuditEntrySchema.parse({ ...entry, prev });
    return { lineToWrite: JSON.stringify(valid), signerId: null };
  }

  if (register.broken) {
    throw new Error(`audit.jsonl: ${register.broken}`);
  }

  const requestedSigner = (options?.signer ?? process.env.ONTOLOGY_SIGNER?.trim()) || undefined;
  const signerId = requestedSigner ?? resolveAutoSigner(repoDir, register, entry.actor);
  if (!signerId) {
    throw new Error(
      `audit.jsonl requires a signed line, but no matching local key was found for "${entry.actor}". Pass --signer <id> or set ONTOLOGY_SIGNER.`,
    );
  }
  const key = openSignerKey(keysDirOf(repoDir), signerId);
  const { sig: _ignored, ...rest } = entry;
  const valid = AuditEntrySchema.parse({ ...rest, prev, signer: signerId });
  const body = JSON.stringify(valid);
  const lineToWrite = withSignature(body, signText(key, body));

  const nextRegister = readRegister(chainWithLine(chain, lineToWrite, prev));
  if (nextRegister.broken) {
    throw new Error(`Cannot write audit line: ${nextRegister.broken}`);
  }
  const problem = nextRegister.problem(chain.lines.length);
  if (problem) {
    throw new Error(`Cannot write audit line: line ${problem}`);
  }
  return { lineToWrite, signerId };
}

/** Checks that a line can be signed and accepted before any repo file is modified. */
export function assertCanAudit(
  repoDir: string,
  entry: Pick<AuditEntry, "event" | "actor"> & Partial<AuditEntry>,
  options?: { signer?: string },
): string | null {
  return prepareAuditLine(
    repoDir,
    { at: new Date().toISOString(), detail: {}, ...entry },
    options,
  ).signerId;
}

/** The only way to add a line to audit.jsonl */
export function appendAudit(
  repoDir: string,
  entry: AuditEntry,
  options?: { signer?: string },
): void {
  const { lineToWrite } = prepareAuditLine(repoDir, entry, options);
  const file = logFile(repoDir);
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const gap = text && !text.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(file, `${gap}${lineToWrite}\n`, "utf8");
}

export function addSigner(
  repoDir: string,
  input: {
    signer: string;
    kind: SignerKind;
    publicKey: string | null;
    names?: string[];
    bySigner?: string;
    actor?: string;
  },
): void {
  const register = readRegister(readChain(repoDir));
  const signingAs = register.enrolled ? (input.bySigner ?? process.env.ONTOLOGY_SIGNER?.trim()) : input.signer;
  if (!signingAs) {
    throw new Error("This map already has signers. Pass --by <signer-id> to authorize adding another.");
  }
  appendAudit(
    repoDir,
    {
      at: new Date().toISOString(),
      event: "signer_added",
      actor: input.actor ?? signingAs,
      detail: {
        signer: input.signer,
        kind: input.kind,
        public_key: input.publicKey,
        names: input.names ?? [],
      },
    },
    { signer: signingAs },
  );
}

export function revokeSigner(
  repoDir: string,
  input: { signer: string; reason: string; bySigner?: string; actor?: string },
): void {
  const register = readRegister(readChain(repoDir));
  const target = register.signers.get(input.signer);
  if (target && !isLive(target) && target.revokedAt.length > 0) {
    throw new Error(`Signer "${input.signer}" is already revoked.`);
  }
  const signingAs = input.bySigner ?? process.env.ONTOLOGY_SIGNER?.trim();
  if (!signingAs) {
    throw new Error("Pass --by <signer-id> (or set ONTOLOGY_SIGNER) to revoke a signer.");
  }
  appendAudit(
    repoDir,
    {
      at: new Date().toISOString(),
      event: "signer_revoked",
      actor: input.actor ?? signingAs,
      detail: { signer: input.signer, reason: input.reason },
    },
    { signer: signingAs },
  );
}

export function acceptAuditLines(
  repoDir: string,
  input: { lines: string[]; reason: string; bySigner?: string; actor?: string },
): void {
  const signingAs = input.bySigner ?? process.env.ONTOLOGY_SIGNER?.trim();
  if (!signingAs) {
    throw new Error("Pass --by <signer-id> (or set ONTOLOGY_SIGNER) to accept flagged lines.");
  }
  appendAudit(
    repoDir,
    {
      at: new Date().toISOString(),
      event: "audit_accepted",
      actor: input.actor ?? signingAs,
      detail: { lines: input.lines, reason: input.reason },
    },
    { signer: signingAs },
  );
}

export function listSigners(repoDir: string): {
  enrolled: boolean;
  broken: string | null;
  signers: Signer[];
} {
  const register = readRegister(readChain(repoDir));
  return {
    enrolled: register.enrolled,
    broken: register.broken,
    signers: [...register.signers.values()],
  };
}

/** The trailer for a commit. Undefined while the log has no chained line. */
export function auditHeadTrailer(repoDir: string): Record<string, string | undefined> {
  return { [HEAD_TRAILER]: readChain(repoDir).heads.join(" ") || undefined };
}

/** Every fingerprint in the commits of this repo, or null when it has no history of its own */
function headsInHistory(repoDir: string): string[] | null {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: repoDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    }).trim();
  try {
    // A folder inside another repo would answer with the history of that repo.
    if (fs.realpathSync(git("rev-parse", "--show-toplevel")) !== fs.realpathSync(repoDir))
      return null;
    return git("log", `--format=%(trailers:key=${HEAD_TRAILER},valueonly,separator=%x20)`)
      .split(/\s+/)
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** The ledger belongs to a home folder, so a repo outside `<home>/orgs/` has none */
function ledgerFile(repoDir: string): string | null {
  const orgs = path.dirname(path.resolve(repoDir));
  return path.basename(orgs) === "orgs" ? path.join(path.dirname(orgs), LEDGER) : null;
}

/** `damaged` counts lines that cannot be read. One of them must not stop every write on this machine. */
function readLedger(repoDir: string): { heads: string[]; damaged: number } {
  const file = ledgerFile(repoDir);
  if (!file) return { heads: [], damaged: 0 };
  const repo = path.basename(path.resolve(repoDir));
  let heads: string[] = [];
  let damaged = 0;
  for (const line of readLines(file)) {
    try {
      const entry = JSON.parse(line) as { repo: string; heads: string[] };
      if (!Array.isArray(entry.heads)) throw new Error("no heads");
      if (entry.repo === repo) heads = entry.heads;
    } catch {
      damaged++;
    }
  }
  return { heads, damaged };
}

/** Copies the latest fingerprints to this machine's ledger. A log that lost a line is not copied. */
export function recordAuditHeads(repoDir: string): void {
  const file = ledgerFile(repoDir);
  const { heads, hashes } = readChain(repoDir);
  if (!file || !heads.length) return;
  const last = readLedger(repoDir).heads;
  if (last.some((hash) => !hashes.includes(hash))) return;
  if (last.join() === heads.join()) return;
  const repo = path.basename(path.resolve(repoDir));
  fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), repo, heads })}\n`);
}

/**
 * Finds a line that was changed, removed or put before the chain. It does not find lines that only
 * changed places, or the loss of one of two equal lines.
 */
export function verifyAuditLog(repoDir: string): AuditLogIssue[] {
  const chain = readChain(repoDir);
  const { lines, hashes, prevs, legacy, heads } = chain;
  const present = new Set(hashes);
  const issues: AuditLogIssue[] = [];
  const broken = (message: string) =>
    issues.push({ severity: "error", code: "audit_log_broken", message });

  prevs.forEach((prev, i) => {
    for (const token of prev ?? []) {
      const old = LEGACY.exec(token);
      if (old) {
        const count = Number(old[1]);
        if (count > lines.length || legacyToken(lines.slice(0, count)) !== token)
          broken(
            `audit.jsonl: the first ${count} lines are not the ones line ${i + 1} was written after`,
          );
      } else if (!present.has(token)) {
        broken(
          `audit.jsonl: a line before line ${i + 1} was changed or removed (${token.slice(0, 12)})`,
        );
      }
    }
  });

  const lost = (from: string[]) => [...new Set(from)].filter((hash) => !present.has(hash));
  for (const hash of lost(headsInHistory(repoDir) ?? []))
    broken(`audit.jsonl: a line that a commit names is gone (${hash.slice(0, 12)})`);
  const ledger = readLedger(repoDir);
  if (ledger.damaged)
    issues.push({
      severity: "warning",
      code: "audit_ledger_damaged",
      message: `${ledgerFile(repoDir)}: ${ledger.damaged} line(s) cannot be read`,
    });
  for (const hash of lost(ledger.heads))
    broken(
      `audit.jsonl: a line that this machine saw is gone (${hash.slice(0, 12)}, in ${ledgerFile(repoDir)})`,
    );

  const open = new Set(heads);
  hashes.forEach((hash, i) => {
    if (i >= legacy && prevs[i] === null && open.has(hash))
      issues.push({
        severity: "warning",
        code: "audit_log_unchained",
        message: `audit.jsonl: line ${i + 1} was not written by this version of the app`,
      });
  });

  const register = readRegister(chain);
  if (register.broken) {
    issues.push({
      severity: "error",
      code: "audit_signature_invalid",
      message: register.broken,
    });
  } else if (register.enrolled) {
    for (let i = 0; i < lines.length; i++) {
      const problem = register.problem(i);
      if (problem && !register.acceptedBy(i)) {
        issues.push({
          severity: "error",
          code: "audit_signature_invalid",
          message: `audit.jsonl: line ${i + 1} ${problem}`,
        });
      }
    }
  }
  return issues;
}
