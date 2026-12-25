import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type AuditEntry, AuditEntrySchema } from "./schemas.js";

/**
 * The audit log, with edits that show (decision 0013).
 *
 * Each line names the fingerprint of every line that nothing named before it. In one clone that is one
 * line back. After two machines wrote at the same time it is two, so the next line joins both ends.
 * Lines from before the chain are covered by one token: `legacy:<line count>:<hash of those lines>`.
 */

export interface AuditLogIssue {
  severity: "error" | "warning";
  code: "audit_log_broken" | "audit_log_unchained" | "audit_ledger_damaged";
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

interface Chain {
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

function readChain(repoDir: string): Chain {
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

/** The only way to add a line to audit.jsonl */
export function appendAudit(repoDir: string, entry: AuditEntry): void {
  const { lines, started, heads } = readChain(repoDir);
  const prev = started ? heads : lines.length ? [legacyToken(lines)] : [];
  const valid = AuditEntrySchema.parse({ ...entry, prev });
  const file = logFile(repoDir);
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const gap = text && !text.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(file, `${gap}${JSON.stringify(valid)}\n`, "utf8");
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
  const { lines, hashes, prevs, legacy, heads } = readChain(repoDir);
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
  return issues;
}
