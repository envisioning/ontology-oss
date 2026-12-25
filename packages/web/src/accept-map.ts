/**
 * Accept what waits in a map, by the rules of decision 0007 (`packages/core/src/accept-rules.ts`).
 *
 *   pnpm accept:map <org slug> --list                 what the rules would accept, and what they hold and why
 *   pnpm accept:map <org slug> --read-by "<agent>"    accept it, in one commit. `--read-by` says who read every
 *                                                     claim against its page and asked whether it matters here
 *
 *   ... --signals <id>,<id>                         only these signals, with what they mean
 *
 * Held items stay pending: repair them, or dismiss them with `pnpm cli triage <org> --dismiss <item>`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  InvariantRefusal,
  OPEN_TEXTS,
  SignalSchema,
  checkQuotes,
  commitRepoChanges,
  judgeStaged,
  loadCompanyMap,
  loadObjective,
  loadOrgRepo,
  loadTechRegistry,
  pullOrg,
  pushOrg,
  resolveHomeDir,
  resolveOrgRepoDir,
  triageProposalItem,
  validateOrgRepo,
} from "@signals-ontology/core";
import { findWords, neverShown } from "./never-show.js";

const args = process.argv.slice(2).filter((a) => a !== "--");
const readBy = args.includes("--read-by") ? args[args.indexOf("--read-by") + 1] : undefined;
const only = args.includes("--signals")
  ? args[args.indexOf("--signals") + 1]?.split(",")
  : undefined;
const slug = args.find(
  (a, i) => !a.startsWith("--") && !["--read-by", "--signals"].includes(args[i - 1] ?? ""),
);
const listOnly = args.includes("--list");
if (!slug || (!listOnly && (!readBy || readBy.startsWith("--")))) {
  console.error('Usage: pnpm accept:map <org slug> --list | --read-by "<agent>"');
  process.exit(1);
}

const home = resolveHomeDir(process.env.SIGNALS_HOME);
const repo = resolveOrgRepoDir(home, slug);
const registry = loadTechRegistry(home) ?? loadTechRegistry(resolveHomeDir());
if (!registry) throw new Error(`No technology registry in ${home}. Run export-registry.`);
if (!listOnly) pullOrg(repo);
/** The day the texts without an audience last changed */
const textsChanged = execFileSync("git", ["log", "-1", "--format=%as", "--", ...OPEN_TEXTS], {
  cwd: repo,
  encoding: "utf8",
}).trim();

const accepted = loadOrgRepo(repo);
const proposals = accepted.proposals.filter((p) => p.status !== "completed");
const waiting = proposals
  .flatMap((p) => p.items.filter((i) => i.triage.status === "pending"))
  .filter(
    (i) =>
      !only || only.includes(String(i.entity_type === "signal" ? i.value.id : i.value.signal_id)),
  );
const staged = waiting
  .filter((i) => i.entity_type === "signal")
  .map((i) => SignalSchema.parse(i.value));
const quotesFile = path.join(repo, "quotes.json");
const quotesBefore = fs.existsSync(quotesFile) ? fs.readFileSync(quotesFile) : null;
const quotes = await checkQuotes(repo, [...accepted.signals, ...staged]);
if (listOnly) {
  // A list changes nothing in the repo.
  if (quotesBefore) fs.writeFileSync(quotesFile, quotesBefore);
  else fs.rmSync(quotesFile, { force: true });
}
const words = neverShown(repo);

const { accept, held } = judgeStaged({
  now: new Date(),
  accepted,
  nodes: (loadCompanyMap(repo, { layer: "internal" })?.nodes ?? []) as never,
  waiting,
  quotes,
  technologies: registry.technologies,
  hidden: (v) => findWords(v, words).length > 0,
  onlyUs: loadObjective(repo).objective?.shown_to === "us",
});

const nameOf = (v: Record<string, unknown>) =>
  String(v.title ?? v.name ?? v.impact_summary ?? v.org_context ?? v.id).slice(0, 90);
for (const { item, why } of held)
  console.log(
    `held  ${item.entity_type}  ${item.item_id}  ${nameOf(item.value)}\n      ${why.join("; ")}`,
  );

let stoppedCount = 0;
if (!listOnly) {
  const actor = `rules:${readBy}`;
  const refused = new Map<string, string>();
  /** Stopped by a state invariant, or in need of an item that was. They stay staged for a person. */
  const gated = new Set<string>();
  let open = accept.map((item) => ({
    item,
    proposal: proposals.find((p) => p.items.includes(item))?.id ?? "",
  }));
  // An item can need one of a later proposal, so go round until nothing more is accepted.
  for (let before = -1; open.length && open.length !== before; ) {
    before = open.length;
    open = open.filter(({ item, proposal }) => {
      try {
        triageProposalItem(
          repo,
          proposal,
          { itemId: item.item_id, action: "accept", actor, reason: "decision 0007" },
          { commit: false },
        );
        return false;
      } catch (e) {
        refused.set(item.item_id, e instanceof Error ? e.message : String(e));
        // Asked once. A second try gives the same answer and a second line in the log.
        if (e instanceof InvariantRefusal) gated.add(item.item_id);
        return !gated.has(item.item_id);
      }
    });
  }
  for (let before = -1; gated.size !== before; ) {
    before = gated.size;
    for (const { item } of open)
      if (item.depends_on.some((id) => gated.has(id))) gated.add(item.item_id);
  }
  open = open.filter(({ item }) => !gated.has(item.item_id));
  for (const id of gated) console.log(`held  ${id}\n      ${refused.get(id)}`);
  stoppedCount = gated.size;
  for (const { item } of open)
    console.log(`FAILED  ${item.entity_type}  ${item.item_id}\n      ${refused.get(item.item_id)}`);
  const errors = validateOrgRepo(repo, registry).issues.filter((i) => i.severity === "error");
  if (open.length || errors.length) {
    for (const e of errors) console.error(`${e.code}: ${e.message}`);
    console.error(`Not committed. The changes are in ${path.resolve(repo)}.`);
    process.exit(1);
  }
  // Who accepts has read these texts. That keeps `texts_read` true, when it was true before.
  const readAt = loadObjective(repo).objective?.texts_read;
  if (readAt && (!textsChanged || textsChanged <= readAt)) {
    const file = path.join(repo, "objective.yaml");
    const today = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(
      file,
      fs.readFileSync(file, "utf8").replace(/^texts_read:.*$/m, `texts_read: ${today}`),
    );
  }
  commitRepoChanges(
    repo,
    `Accepted by the rules: ${accept.length - stoppedCount} items, ${held.length + stoppedCount} held`,
    {
      Actor: actor,
      Rules: "signals-ontology docs/decisions/0007",
    },
  );
  pushOrg(repo);
}
console.log(
  `${slug}: ${accept.length - stoppedCount} ${listOnly ? "would be accepted" : "accepted"}, ${held.length + stoppedCount} held`,
);
