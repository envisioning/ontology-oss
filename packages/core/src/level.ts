import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import { DEFAULT_COMPETENCY_QUESTIONS } from "./repo.js";
import type { Challenge, Implication, Measure, Organization, Signal, Theme } from "./schemas.js";

/**
 * The level every map has to reach (docs/map-level.md). Eight gates, each passed or failed with a
 * reason. No score: a map with a leak is not "80 percent fine".
 */

/** Collection runs weekly, so a month without one dated outside event means the sources are wrong. */
export const MAX_SIGNAL_AGE_DAYS = 30;
/** About a dozen technologies on every map. More than this is a list, fewer is no picture. */
export const TECHNOLOGIES = { min: 10, max: 18 };
/** A few dozen signals from the last year on every map, and they reach every part of it. */
export const MIN_SIGNALS_A_YEAR = 24;
/** One missed weekly run is allowed, two are not. */
export const MAX_COLLECTED_AGE_DAYS = 15;
/** The latest read is written after a collection, so it may trail the newest signal by the same month. */
export const MAX_READ_LAG_DAYS = 30;
/** A sentence of the latest read names the signals that carry it best, not all that agree. */
export const MAX_READ_SIGNALS = 4;

export const GATES = [
  "objective",
  "described",
  "content",
  "meaning",
  "dynamic",
  "safe",
  "synced",
  "reviewed",
] as const;
export type Gate = (typeof GATES)[number];

/** The checks that a map's objective may switch off, with the reason. Safety and review have none. */
export const EXCEPTIONS = [
  "mark",
  "layers",
  "pages",
  "measures",
  "technologies",
  "signals",
  "spread",
  "implications",
  "latest_read",
  "watchlists",
  "newest_signal",
  "collected",
] as const;

/** `objective.yaml` in the org repo. It is never exported. */
export const ObjectiveSchema = z
  .object({
    /** Who opens this map */
    for: z.string().min(10),
    /** The decision it must help with */
    decision: z.string().min(10),
    /** What has to be true before we show this one */
    presentable: z.string().min(10),
    /** Who it is made to be shown to. Who may open it today is in the register, not here. */
    shown_to: z.enum(["public", "client", "us"]),
    /** The day somebody last read every text that has no audience: signals, themes, technologies, implications */
    texts_read: z.string().date().optional(),
    exceptions: z.record(z.enum(EXCEPTIONS), z.string().min(10)).default({}),
  })
  .strict();
export type Objective = z.infer<typeof ObjectiveSchema>;

/** Files whose text has no audience of its own: whoever opens the map can read them (decision 0004) */
export const OPEN_TEXTS = ["signals", "themes", "technologies", "implications"];

export function loadObjective(repoDir: string): { objective: Objective | null; problem?: string } {
  const file = path.join(repoDir, "objective.yaml");
  if (!fs.existsSync(file)) return { objective: null, problem: "no objective.yaml" };
  try {
    const parsed = ObjectiveSchema.safeParse(YAML.parse(fs.readFileSync(file, "utf8")));
    if (parsed.success) return { objective: parsed.data };
    const issue = parsed.error.issues[0];
    return {
      objective: null,
      problem: `objective.yaml: ${issue?.path.join(".")} ${issue?.message}`,
    };
  } catch {
    return { objective: null, problem: "objective.yaml is not valid YAML" };
  }
}

/** The README of an org repo. Written from the profile and the objective, so it cannot say something else. */
export function readmeOf(repo: string, org: Organization, o: Objective): string {
  const shown = {
    public: "Everyone.",
    client: "The organization itself.",
    us: "Envisioning only.",
  }[o.shown_to];
  const exceptions = Object.entries(o.exceptions);
  return `${[
    `# ${org.name}`,
    org.summary,
    "## What this map is for",
    `- **For:** ${o.for}`,
    `- **Decision:** ${o.decision}`,
    `- **Presentable when:** ${o.presentable}`,
    `- **Made to be shown to:** ${shown}`,
    ...(exceptions.length
      ? [
          "## What does not apply",
          exceptions.map(([k, why]) => `- **${k.replaceAll("_", " ")}:** ${why}`).join("\n"),
        ]
      : []),
    "## Working on it",
    "This is private data. Who may open the map is in the register (`pnpm maps`), not in this repo. New items arrive as proposals and are accepted by rule (decision 0007).",
    `Engine, rules and the level a map has to reach: [signals-ontology](https://github.com/envisioning/signals-ontology/blob/main/docs/map-level.md). Check this map with \`pnpm audit:map ${repo}\`.`,
    "This file is written by `pnpm audit:map --readme`. Change `org.json` or `objective.yaml` instead.",
  ]
    .join("\n\n")
    .replace(/\n\n(- \*\*(?:Decision|Presentable when|Made to be))/g, "\n$1")}\n`;
}

const WORDS: Record<string, string[]> = {
  en: "the of and to in is for with that by from are on as it".split(" "),
  pt: "de da do que para com uma em os das dos não por ao são".split(" "),
  nl: "de het een van en voor met niet op zijn door wordt aan bij".split(" "),
  de: "der die das und für mit von ist den im auf eine nicht".split(" "),
  et: "ja on ei et see kui oma ning mis kes ka aastal".split(" "),
};
/** The language a text is written in, by its small words. Null when it is too short to tell. */
export function languageOf(text: string): string | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 6) return null;
  const hits = Object.entries(WORDS)
    .map(([lang, small]) => ({ lang, n: words.filter((w) => small.includes(w)).length }))
    .sort((a, b) => b.n - a.n);
  return hits[0] && hits[0].n > (hits[1]?.n ?? 0) ? hits[0].lang : null;
}

interface MapNode {
  id?: unknown;
  class?: unknown;
  title?: unknown;
  summary?: unknown;
  visibility?: unknown;
  sources?: unknown;
}

export interface LevelFacts {
  now: Date;
  objective: Objective | null;
  objectiveProblem?: string;
  org: Organization | null;
  hasMark: boolean;
  readme: string | null;
  expectedReadme: string | null;
  nodes: MapNode[];
  /** Items, challenges and signals as this map's intended reader gets them */
  challenges: Challenge[];
  signals: Signal[];
  themes: Theme[];
  implications: Implication[];
  /** Technologies on the map, without the dismissed ones */
  technologies: number;
  measures: Measure[];
  questions: Array<{ question: string }>;
  watchlists: Array<{ sources?: unknown[] }>;
  translations: Record<string, Record<string, string>>;
  collected: { at: string; sources: Array<{ ok: boolean }> } | null;
  /** Excerpts that are not on their page, and those nobody checked (quotes.json) */
  quotes: { missing: number; unchecked: number };
  errors: number;
  leaks: number;
  neverShow: number;
  /** Mail addresses in what an outsider would get */
  addresses: number;
  /** The last change of a text that has no audience, YYYY-MM-DD */
  textsChanged: string | null;
  pending: number;
  blocked: number;
  /** Null where nobody can tell: outside a Git repo */
  git: { dirty: number; unpushed: number; behind: number } | null;
}

export interface GateResult {
  gate: Gate;
  ok: boolean;
  /** Counts and names of checks only, never text from the map: the register shows them */
  why: string[];
  /** Checks this map's objective switched off */
  skipped: string[];
}

const DAY = 86_400_000;
const isPage = (url: unknown) => /^https?:\/\/./.test(String(url ?? ""));
/** A home page says nothing about an event */
const isHomePage = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname.replace(/\/+$/, "") === "" && !u.search && !u.hash;
  } catch {
    return true;
  }
};
/** "2026-09" and "2026" count as their last day: nobody can say it is older */
function dayOf(date: string): number | null {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), m[2] ? Number(m[2]) : 12, m[3] ? Number(m[3]) : 0];
  return d ? Date.UTC(y, mo - 1, d) : Date.UTC(y, mo, 0);
}
const CLASSES = [
  "offering",
  "customer",
  "channel",
  "capability",
  "process",
  "resource",
  "context",
  "player",
];

/** The parts of a map that an outside event can reach. The goals stand apart: an event reaches them through these. */
const PARTS: Record<string, string[]> = {
  "what it does": ["offering", "capability", "process"],
  "the people it serves": ["customer"],
  "what it runs on": ["resource"],
  "the world around it": ["context", "player", "channel"],
};

export function judgeLevel(f: LevelFacts): GateResult[] {
  const off = f.objective?.exceptions ?? {};
  const results = new Map<Gate, GateResult>(
    GATES.map((gate) => [gate, { gate, ok: true, why: [], skipped: [] }]),
  );
  const fail = (gate: Gate, bad: unknown, why: string, exception?: (typeof EXCEPTIONS)[number]) => {
    const r = results.get(gate);
    if (!r || !bad) return;
    const reason = exception && off[exception];
    if (reason) {
      const line = `${exception.replaceAll("_", " ")}: ${reason}`;
      if (!r.skipped.includes(line)) r.skipped.push(line);
      return;
    }
    r.ok = false;
    r.why.push(why);
  };
  const ago = (ms: number) => Math.floor((f.now.getTime() - ms) / DAY);
  const outsiders = f.objective?.shown_to !== "us";

  fail("objective", !f.objective, f.objectiveProblem ?? "no objective.yaml");

  // Described
  const thisYear = f.now.getUTCFullYear();
  fail("described", !f.org, "no profile");
  fail(
    "described",
    (f.org?.summary.length ?? 99) < 40,
    "the summary is too short to say what it is",
  );
  fail(
    "described",
    (f.org?.summary.match(/\b20\d{2}\b/g) ?? []).some(
      (y) => Number(y) >= thisYear - 3 && Number(y) <= thisYear,
    ),
    "the summary holds a recent year",
  );
  fail("described", !f.hasMark, "no mark", "mark");
  fail(
    "described",
    f.expectedReadme !== null && f.readme !== f.expectedReadme,
    f.readme ? "the README is out of date" : "no README",
  );
  const unmarked = f.nodes.filter((n) => !n.visibility).length;
  fail("described", unmarked, `${unmarked} items without an audience`);
  const texts = [
    f.org?.summary,
    ...(f.org?.latest_read?.sentences ?? []).map((s) => s.text),
    ...f.nodes.map((n) => n.summary),
    ...f.challenges.flatMap((c) => [c.title, c.description]),
    ...f.signals.flatMap((s) => [s.title, s.summary]),
    ...f.themes.flatMap((t) => [t.title, t.summary]),
    ...f.implications.map((i) => i.impact_summary),
    ...f.questions.map((q) => q.question),
  ].filter((t): t is string => typeof t === "string" && t.length > 0);
  // Every map is in English and can have one more language, which it then opens in. A text is in both, or the map is English only.
  const language = f.org?.language;
  fail("described", f.org && !language, "org.json does not say its second language");
  const oneSided =
    !language || language === "en"
      ? texts.filter((t) => ![null, "en"].includes(languageOf(t)) && !f.translations.en?.[t]).length
      : texts.filter((t) => !f.translations[language]?.[t] && !f.translations.en?.[t]).length;
  fail(
    "described",
    oneSided,
    `${oneSided} texts are not in ${!language || language === "en" ? "English" : `both English and ${language}`}`,
  );

  // Content
  fail("content", f.errors, `${f.errors} validation errors`);
  const bare = f.nodes.filter(
    (n) =>
      (n.visibility ?? "public") === "public" &&
      !(Array.isArray(n.sources) && n.sources.some((s: { url?: unknown }) => isPage(s?.url))),
  ).length;
  fail("content", bare, `${bare} public items without a page`, "pages");
  const goals = f.challenges.filter(
    (c) =>
      c.kind === "goal" &&
      (c.visibility ?? (c.origin === "internal_context" ? "internal" : "public")) === "public" &&
      !c.sources?.length,
  ).length;
  fail("content", goals, `${goals} public goals without a page`, "pages");
  const weak = f.signals.filter(
    (s) =>
      s.grounding !== "rejected" &&
      !s.grounding_override &&
      // The organization's own radar is not ours to requote: there, a checked page with what it shows will do.
      !s.sources.some(
        (x) =>
          x.verdict === "supports" && (x.excerpt || (s.radar && x.shows)) && !isHomePage(x.url),
      ),
  ).length;
  fail("content", weak, `${weak} signals without a quoted page`);
  fail("content", f.quotes.missing, `${f.quotes.missing} quotes are not on their page`);
  fail(
    "content",
    f.quotes.unchecked,
    `${f.quotes.unchecked} quotes not yet looked up on their page`,
  );
  const open = f.signals.filter((s) => s.grounding === "pending").length;
  fail("content", open, `${open} signals not checked against their page`);
  const loose = f.measures.filter(
    (m) => m.value !== null && /^(public|manual)?$/i.test(m.source.trim()),
  ).length;
  fail("content", loose, `${loose} numbers without a source`);
  fail(
    "content",
    !f.measures.some((m) => m.value !== null),
    "no measured or published number",
    "measures",
  );
  const missing = CLASSES.filter((c) => !f.nodes.some((n) => n.class === c));
  fail("content", missing.length, `nothing under ${missing.join(", ")}`, "layers");
  fail(
    "content",
    f.technologies < TECHNOLOGIES.min || f.technologies > TECHNOLOGIES.max,
    `${f.technologies} technologies, a dozen needed (${TECHNOLOGIES.min} to ${TECHNOLOGIES.max})`,
    "technologies",
  );
  const defaults = new Set(DEFAULT_COMPETENCY_QUESTIONS.questions.map((q) => q.question));
  const own = f.questions.filter((q) => !defaults.has(q.question)).length;
  fail("content", own < 3, `${own} questions of its own, 3 needed`);
  fail("content", own < f.questions.length, `${f.questions.length - own} standard questions left`);

  // Meaning
  const byTheme = new Set(f.implications.map((i) => i.theme_id));
  const explained = new Set([
    ...f.implications.map((i) => i.signal_id),
    ...f.themes.filter((t) => byTheme.has(t.id)).flatMap((t) => t.signal_ids),
  ]);
  const live = f.signals.filter((s) => s.grounding !== "rejected");
  fail("meaning", !live.length, "no signals", "newest_signal");
  const year = live.filter((s) => ago(dayOf(s.observed_at) ?? 0) <= 365);
  fail(
    "meaning",
    year.length < MIN_SIGNALS_A_YEAR,
    `${year.length} signals from the last year, ${MIN_SIGNALS_A_YEAR} needed`,
    "signals",
  );
  const reached = new Set(year.flatMap((s) => s.target_node_ids));
  const quiet = Object.entries(PARTS)
    .filter(([, classes]) => {
      const part = f.nodes.filter((n) => classes.includes(String(n.class)));
      return part.length > 0 && !part.some((n) => reached.has(String(n.id)));
    })
    .map(([name]) => name);
  fail("meaning", quiet.length, `no signal of the last year reaches ${quiet.join(", ")}`, "spread");
  const silent = live.filter((s) => !explained.has(s.id) && !s.touches_nothing).length;
  fail("meaning", silent, `${silent} signals without an implication or a reason`, "implications");
  const read = f.org?.latest_read;
  fail("meaning", !read, "no latest read", "latest_read");
  const uncited = read?.sentences.filter((s) => !s.signal_ids.length).length ?? 0;
  fail("meaning", uncited, `${uncited} sentences of the latest read cite no signal`, "latest_read");
  const crowded = read?.sentences.filter((s) => s.signal_ids.length > MAX_READ_SIGNALS).length ?? 0;
  fail(
    "meaning",
    crowded,
    `${crowded} sentences of the latest read cite more than ${MAX_READ_SIGNALS} signals`,
    "latest_read",
  );
  const newest = Math.max(...live.map((s) => dayOf(s.observed_at) ?? 0), 0);
  const lag = read && newest ? Math.floor((newest - (dayOf(read.as_of) ?? 0)) / DAY) : 0;
  fail(
    "meaning",
    lag > MAX_READ_LAG_DAYS,
    `the latest read is ${lag} days behind the newest signal`,
    "latest_read",
  );

  // Dynamic
  const dry = f.watchlists.filter((w) => !w.sources?.length).length;
  fail("dynamic", !f.watchlists.length, "no watchlists", "watchlists");
  fail("dynamic", dry, `${dry} of ${f.watchlists.length} watchlists have no source`, "watchlists");
  fail(
    "dynamic",
    newest && ago(newest) > MAX_SIGNAL_AGE_DAYS,
    `the newest signal is ${ago(newest)} days old`,
    "newest_signal",
  );
  fail("dynamic", !newest, "no dated signal", "newest_signal");
  const collected = f.collected ? ago(Date.parse(f.collected.at)) : null;
  fail("dynamic", collected === null, "its sources were never collected", "collected");
  fail(
    "dynamic",
    (collected ?? 0) > MAX_COLLECTED_AGE_DAYS,
    `last collected ${collected} days ago`,
    "collected",
  );
  const broken = f.collected?.sources.filter((s) => !s.ok).length ?? 0;
  fail(
    "dynamic",
    broken,
    `${broken} of ${f.collected?.sources.length} sources failed`,
    "collected",
  );

  // Safe
  const inside =
    f.nodes.filter((n) => ["internal", "client"].includes(String(n.visibility))).length +
    f.challenges.filter((c) => c.origin === "internal_context").length;
  fail("safe", f.leaks, `${f.leaks} hidden words in a text for others`);
  if (outsiders) {
    // With only published pages on the map there is no inside knowledge that could slip out.
    fail("safe", inside && !f.neverShow, "never-show.txt is empty");
    fail("safe", f.addresses, `${f.addresses} mail addresses in a text for others`);
    const readAt = f.objective?.texts_read;
    fail("safe", !readAt, "nobody read the texts that have no audience");
    fail(
      "safe",
      readAt && f.textsChanged && f.textsChanged > readAt,
      "texts changed after they were last read",
    );
  }
  fail(
    "safe",
    f.org?.sensitivity_policy === "public_only" && inside,
    `${inside} private items on a map from public sources only`,
  );

  // Synced
  fail("synced", f.git?.dirty, `${f.git?.dirty} files not committed`);
  fail("synced", f.git?.unpushed, `${f.git?.unpushed} commits not pushed`);
  fail("synced", f.git?.behind, `${f.git?.behind} commits behind GitHub`);

  // Reviewed
  fail("reviewed", f.blocked, `${f.blocked} staged items cannot be accepted`);
  const waiting = f.pending - f.blocked;
  fail("reviewed", waiting > 0, `${waiting} items wait to be accepted`);

  return [...results.values()];
}
