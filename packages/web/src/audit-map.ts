/**
 * What each reader would see if a person accepted everything that is staged now, and whether the map has
 * reached the level of docs/map-level.md. Changes nothing: it works on a copy. Exits 1 on an error.
 *
 *   pnpm audit:map <org slug>            one map, with every finding
 *   pnpm audit:map --all                 the gates of every map on this machine
 *   pnpm audit:map --all --json          the same for a script (`pnpm maps sync` stores it in the register)
 *   pnpm audit:map <org slug> --quotes   opens the page behind every quote and writes quotes.json
 *   pnpm audit:map <org slug> --readme   writes the README of the org repo from its profile and objective
 */
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  GATES,
  type GateResult,
  MeasureSchema,
  OPEN_TEXTS,
  SignalSchema,
  checkQuotes,
  judgeLevel,
  judgeQuotes,
  loadObjective,
  loadOrgRepo,
  loadQuotes,
  loadTechRegistry,
  readmeOf,
  resolveHomeDir,
  resolveOrgRepoDir,
  validateOrgRepo,
} from "@signals-ontology/core";
import { acceptedCopy } from "./accepted-copy.js";
import { buildOrgGraphPayload } from "./graph-payload.js";
import { findWords, neverShown } from "./never-show.js";
import { toEdition } from "./public-payload.js";

const args = process.argv.slice(2).filter((a) => a !== "--");
const home = resolveHomeDir(process.env.SIGNALS_HOME);
/** A mirror of the org repos has no registry of its own */
const registryDir = [home, resolveHomeDir()]
  .map((h) => path.join(h, "registry"))
  .find((d) => fs.existsSync(d));

const git = (dir: string, ...a: string[]) => {
  try {
    return execFileSync("git", ["-C", dir, ...a], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
};

function gitFacts(dir: string) {
  if (git(dir, "rev-parse", "HEAD") === null) return null;
  const count = (range: string) => Number(git(dir, "rev-list", "--count", range) ?? 0);
  return {
    dirty: (git(dir, "status", "--porcelain") ?? "").split("\n").filter(Boolean).length,
    unpushed: git(dir, "rev-parse", "-q", "--verify", "origin/main")
      ? count("origin/main..HEAD")
      : count("HEAD"),
    behind: count("HEAD..origin/main"),
  };
}

function audit(slug: string) {
  const source = resolveOrgRepoDir(home, slug);
  const errors: string[] = [];
  const warnings: string[] = [];
  const { home: copy, repo, staged, why } = acceptedCopy(home, slug, registryDir);
  try {
    for (const [item, reason] of why) errors.push(`cannot be accepted: ${item}: ${reason}`);

    const validation = validateOrgRepo(repo, loadTechRegistry(copy)).issues;
    for (const i of validation) {
      (i.severity === "error" ? errors : warnings).push(`${i.code}: ${i.message}`);
    }

    const full = buildOrgGraphPayload(copy, slug);
    if (!full) throw new Error("The map does not build");
    const editions = {
      full,
      client: toEdition(copy, slug, full, "client"),
      public: toEdition(copy, slug, full, "public"),
    };

    // Rule: what everybody may read has a page behind it.
    for (const n of editions.public.company_map?.nodes ?? []) {
      const pages = (n.sources ?? []).filter((s) => /^https?:/.test(String(s.url ?? "")));
      if (!pages.length && n.class !== "team_and_areas") {
        warnings.push(`public without a source: ${n.id} "${n.title}"`);
      }
    }
    const words = neverShown(repo);
    if (!words.length) warnings.push("never-show.txt is empty: no names or prices are checked");
    for (const edition of ["client", "public"] as const) {
      for (const hit of findWords(editions[edition], words))
        errors.push(`${edition} edition shows a hidden word at ${hit}`);
    }

    const dated = full.signals
      .map((s) => String(s.observed_at ?? ""))
      .filter((d) => /^\d{4}-\d{2}/.test(d))
      .sort();
    const newest = dated.at(-1);
    const ago = newest ? Math.round((Date.now() - Date.parse(newest)) / 86_400_000) : null;
    if (ago === null) warnings.push("no dated signal");
    else if (ago > 60) warnings.push(`the newest signal is ${ago} days old`);
    const loose = full.signals.filter((s) => !s.target_node_ids?.length).length;
    if (loose) warnings.push(`${loose} signals touch no item of the map`);
    const sources = full.watchlists.flatMap((w) => (w as { sources?: unknown[] }).sources ?? []);
    if (!sources.length)
      warnings.push("no watchlist has a source, so nothing will find the next signal");

    const lang = full.org?.language;
    if (!lang)
      warnings.push(
        'org.json has no `language`: write the second language of the map, or "en" when there is none',
      );
    else if (lang !== "en") {
      // A text is written in English or in the second language, and has a line in the file of the other one.
      const said = (t: string) => full.translations?.[lang]?.[t] ?? full.translations?.en?.[t];
      const texts = [
        ...(full.company_map?.nodes ?? []).flatMap((n) => [n.title, n.summary]),
        ...full.signals.flatMap((s) => [s.title, s.summary]),
        ...full.challenges.flatMap((c) => [c.title, c.description]),
      ].filter((t): t is string => Boolean(t));
      const missing = texts.filter((t) => !said(t));
      if (missing.length)
        warnings.push(
          `${missing.length} texts are in one language only (en, ${lang}): ${missing[0]?.slice(0, 60)}`,
        );
    }

    const count = (e: (typeof editions)[keyof typeof editions]) => ({
      items: e.company_map?.nodes.length ?? 0,
      links: e.company_map?.links.length ?? 0,
      goals: e.challenges.length,
      signals: e.signals.length,
      implications: e.implications.length,
      technologies: e.technologies.length,
      questions: e.competency_questions.length,
    });

    const quotes = judgeQuotes(full.signals, loadQuotes(source));
    for (const q of quotes.missing)
      warnings.push(`the quote is not on its page: ${q.signal_id} ${q.url}`);
    for (const q of quotes.unchecked)
      warnings.push(`nobody looked up the quote: ${q.signal_id} ${q.url}`);

    const { objective, problem } = loadObjective(source);
    const outside = editions[objective?.shown_to === "public" ? "public" : "client"];
    // The summaries of the public maps stand beside each other at `/`, so they have one pattern.
    if (objective?.shown_to === "public") {
      const said = full.org?.summary ?? "";
      const summary = full.translations?.en?.[said] ?? said;
      if (/[\u2013\u2014]/.test(summary)) errors.push("the summary has a dash as punctuation");
      if (!/\bThis map (links|follows|shows)\b/.test(summary))
        errors.push('the summary does not say what "This map links", "follows" or "shows"');
      if (!summary.includes("It is an independent map from public pages."))
        errors.push('the summary does not say "It is an independent map from public pages."');
    }
    const { validation: _, gaps: __, repo_dir: ___, ...shown } = outside;
    const readme = path.join(source, "README.md");
    const collected = path.join(source, "collected.json");
    const gates = judgeLevel({
      now: new Date(),
      objective,
      objectiveProblem: problem,
      org: full.org,
      hasMark: Boolean(full.symbol),
      readme: fs.existsSync(readme) ? fs.readFileSync(readme, "utf8") : null,
      expectedReadme: objective && full.org ? readmeOf(slug, full.org, objective) : null,
      nodes: full.company_map?.nodes ?? [],
      challenges: full.challenges,
      signals: full.signals,
      themes: full.themes,
      implications: full.implications,
      technologies: full.technologies.length,
      measures: full.measures.map((m) => MeasureSchema.parse(m)),
      questions: full.competency_questions,
      watchlists: full.watchlists,
      translations: full.translations ?? {},
      collected: fs.existsSync(collected) ? JSON.parse(fs.readFileSync(collected, "utf8")) : null,
      quotes: { missing: quotes.missing.length, unchecked: quotes.unchecked.length },
      errors: validation.filter((i) => i.severity === "error").length,
      leaks: objective?.shown_to === "us" ? 0 : findWords(outside, words).length,
      neverShow: words.length,
      addresses: new Set(JSON.stringify(shown).match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/gi)).size,
      textsChanged: git(source, "log", "-1", "--format=%as", "--", ...OPEN_TEXTS) || null,
      pending: staged,
      blocked: why.size,
      git: gitFacts(source),
    });
    return {
      slug,
      name: full.org?.name ?? slug,
      staged,
      editions: {
        "full (us)": count(editions.full),
        client: count(editions.client),
        public: count(editions.public),
      },
      newest,
      errors,
      warnings,
      gates,
      readme: objective && full.org ? readmeOf(slug, full.org, objective) : null,
    };
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

const wants = (flag: string) => args.includes(flag);
const localOrgs = () =>
  fs
    .readdirSync(path.join(home, "orgs"))
    .filter((d) => /^org-/.test(d) && fs.existsSync(path.join(home, "orgs", d, ".git")))
    .map((d) => d.slice(4));
const slugs = wants("--all") ? localOrgs() : args.filter((a) => !a.startsWith("--"));
const unknown = slugs.find((s) => !fs.existsSync(resolveOrgRepoDir(home, s)));
if (!slugs.length || unknown) {
  console.error(
    `Usage: pnpm audit:map <org slug> | --all${unknown ? `. There is no ${resolveOrgRepoDir(home, unknown)}` : ""}`,
  );
  process.exit(1);
}

const line = (g: GateResult) => (g.ok ? "ok" : g.why.join("; "));
const list = (title: string, xs: string[]) => {
  if (xs.length)
    console.log(
      `\n${title} (${xs.length})\n${xs
        .slice(0, 40)
        .map((x) => `- ${x}`)
        .join("\n")}${xs.length > 40 ? `\n… ${xs.length - 40} more` : ""}`,
    );
};

// At the same time: one after another, the network is most of the run.
await Promise.all(
  slugs.map(
    (slug) =>
      new Promise<void>((done) =>
        execFile(
          "git",
          ["-C", resolveOrgRepoDir(home, slug), "fetch", "-q", "origin"],
          { timeout: 30_000 },
          () => done(),
        ),
      ),
  ),
);

if (wants("--quotes")) {
  for (const slug of slugs) {
    const repo = resolveOrgRepoDir(home, slug);
    const { signals, proposals } = loadOrgRepo(repo);
    // The audit judges the map with everything staged in it, so those quotes count too.
    const staged = proposals.flatMap((p) =>
      p.items
        .filter((i) => i.entity_type === "signal" && i.triage.status === "pending")
        .map((i) => SignalSchema.parse(i.value)),
    );
    const { missing, unchecked } = await checkQuotes(repo, [...signals, ...staged]);
    console.log(
      `${slug}: ${missing.length} quotes not on their page, ${unchecked.length} pages a script cannot read`,
    );
    for (const q of missing) console.log(`- missing ${q.signal_id} ${q.url}`);
    for (const q of unchecked) console.log(`- unread ${q.signal_id} ${q.url}`);
  }
} else if (wants("--readme")) {
  for (const slug of slugs) {
    const { readme } = audit(slug);
    if (!readme) {
      console.error(`${slug}: no profile or no valid objective.yaml`);
      process.exitCode = 1;
      continue;
    }
    fs.writeFileSync(path.join(resolveOrgRepoDir(home, slug), "README.md"), readme);
    console.log(`${slug}: README.md written`);
  }
} else if (wants("--json") || slugs.length > 1) {
  // One map that does not build must not hide the others.
  const all = slugs.map((slug) => {
    try {
      return { slug, gates: audit(slug).gates };
    } catch (e) {
      // Nothing passes unseen, and the message can hold text of the map: it stays on this machine.
      console.error(`${slug}: ${(e as Error).message}`);
      const why = ["not checked: the map does not build"];
      return { slug, gates: GATES.map((gate) => ({ gate, ok: false, why, skipped: [] })) };
    }
  });
  if (wants("--json")) console.log(JSON.stringify(all));
  else {
    console.table(
      Object.fromEntries(
        all.map(({ slug, gates }) => [
          slug,
          Object.fromEntries(gates.map((g) => [g.gate, g.ok ? "ok" : "FAIL"])),
        ]),
      ),
    );
    for (const { slug, gates } of all)
      list(
        slug,
        gates.filter((g) => !g.ok).map((g) => `${g.gate}: ${line(g)}`),
      );
  }
} else {
  const a = audit(slugs[0] as string);
  console.log(`${a.name}: ${a.staged} items wait for review. With all of them accepted:`);
  console.table(a.editions);
  console.log(`Newest signal: ${a.newest ?? "none"}\n`);
  for (const g of a.gates) {
    console.log(`${g.ok ? "ok  " : "FAIL"} ${g.gate}${g.ok ? "" : `: ${line(g)}`}`);
    for (const s of g.skipped) console.log(`       does not apply: ${s}`);
  }
  list("Errors", a.errors);
  list("Warnings", a.warnings);
  if (a.errors.length) process.exitCode = 1;
  else console.log("\nNo errors.");
}
