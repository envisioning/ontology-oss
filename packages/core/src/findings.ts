import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { loadObjective } from "./level.js";
import { loadOrgRepo } from "./repo.js";
import { SignalPocketSchema, SourceVerdictSchema } from "./schemas.js";
import { WatchSourceSchema, loadWatchlists } from "./skills/collect-signals.js";

/**
 * What a map asks of an engine that searches, and what the engine gives back (decision 0012).
 * Our own collector is one engine, the Signals app is another. The engine knows nothing of the
 * map. What a finding means for the organization is decided on the map, never by the engine.
 */

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

/** `node_id` is an id of the map, so it stays here. */
const RequestSourceSchema = WatchSourceSchema.transform(({ node_id: _, ...source }) => source);

export const SearchRequestSchema = z
  .object({
    format: z.literal("envisioning/search-request@1"),
    /** Says nothing about whose map it is */
    id: z.string().regex(/^req-[0-9a-f]{12}$/),
    /** The language the findings are written in */
    language: z.string().min(2),
    since: Day,
    until: Day,
    topics: z
      .array(
        z
          .object({
            id: z.string().regex(/^top-[0-9a-f]{12}$/),
            looking_for: z.string().min(1),
            kind: SignalPocketSchema,
            /** Where to look. An engine with sources of its own may leave these out. */
            sources: z.array(RequestSourceSchema).default([]),
          })
          .strict(),
      )
      .min(1),
    /** What the reader wants to reach, in public words. Helps to choose, never a filter. */
    goals: z.array(z.string().min(1)).default([]),
    /**
     * Events we have or turned down, from a public map only: on another, the list itself says whose map it
     * is. The map takes out what it already has when the findings come in.
     */
    skip: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type SearchRequest = z.infer<typeof SearchRequestSchema>;

export const FindingSchema = z
  .object({
    /** The id the engine gives it, the same on every sync */
    id: z.string().min(1),
    /** The topic of the request it answers */
    topic_id: z.string().optional(),
    title: z.string().min(1),
    summary: z.string().min(1),
    sources: z
      .array(
        z
          .object({
            url: z.string().url(),
            title: z.string().optional(),
            /** The day the page was published */
            published_at: Day.optional(),
            /** The exact words of the page */
            quote: z.string().min(1).optional(),
            verdict: SourceVerdictSchema.optional(),
            checked_at: z.string().datetime({ offset: true }).optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type Finding = z.infer<typeof FindingSchema>;

export const FindingsSchema = z
  .object({
    format: z.literal("envisioning/findings@1"),
    /** Left out when the search did not start from a map */
    request_id: z.string().optional(),
    /** `run` is the run or session in that engine */
    engine: z.object({ name: z.string().min(1), run: z.string().min(1).optional() }).strict(),
    at: z.string().datetime({ offset: true }),
    findings: z.array(FindingSchema),
  })
  .strict();
export type Findings = z.infer<typeof FindingsSchema>;

/** The sources of a finding that can prove it: they support it, with a date and a quote. */
export const proofOf = (finding: Finding) =>
  finding.sources.filter((s) => s.verdict === "supports" && s.published_at && s.quote);

const opaque = (prefix: string, ...parts: string[]) =>
  `${prefix}-${crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 12)}`;

/** The id a topic has outside. The map finds its watchlist back with it. */
export const topicIdOf = (orgId: string, watchlistId: string) => opaque("top", orgId, watchlistId);

const words = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** Every way to write who the organization is: its name, a short name in brackets, its site and its slug. */
function namesOf(org: { id: string; name: string; url: string }): string[] {
  const bracket = /\(([^)]+)\)/.exec(org.name)?.[1];
  const host = new URL(org.url).hostname.replace(/^www\./, "");
  return [
    ...new Set(
      [
        org.name,
        org.name.replace(/\([^)]*\)/g, ""),
        bracket ?? "",
        ...org.name.split("/"),
        host,
        host.split(".").at(0) ?? "",
        org.id.replace(/^org:/, ""),
      ]
        .map(words)
        .filter((n) => n.trim().length > 2),
    ),
  ];
}

/** Titles of map items that are not public, when they are more than a common phrase. */
function closedTitles(repoDir: string): string[] {
  const file = path.join(repoDir, "company-map.json");
  if (!fs.existsSync(file)) return [];
  const nodes: Array<{ title?: string; visibility?: string }> =
    JSON.parse(fs.readFileSync(file, "utf8")).nodes ?? [];
  return nodes
    .filter((n) => n.visibility === "internal" || n.visibility === "client")
    .map((n) => words(n.title ?? ""))
    .filter((t) => t.split(" ").filter((w) => w.length > 3).length > 2);
}

export interface SearchRequestResult {
  request: SearchRequest;
  /** What did not go in, for us only */
  leftOut: Array<{ what: string; why: string }>;
}

/**
 * The request of one map. It leaves our hands, so it holds public words only, and on a map that is
 * not public nothing in it says whose map it is.
 */
export function searchRequestFor(
  repoDir: string,
  options: { days?: number; now?: Date; watchlistId?: string } = {},
): SearchRequestResult {
  const { days = 45, now = new Date() } = options;
  const snapshot = loadOrgRepo(repoDir);
  const org = snapshot.org;
  if (!org) throw new Error(`No org.json found in ${repoDir}`);

  const isPublic = loadObjective(repoDir).objective?.shown_to === "public";
  const names = isPublic ? [] : namesOf(org);
  const closed = closedTitles(repoDir);
  const leftOut: SearchRequestResult["leftOut"] = [];
  const open = (what: string, text: string): boolean => {
    const name = names.find((n) => words(text).includes(n));
    if (name) leftOut.push({ what, why: `names the organization (${name.trim()})` });
    const item = name ? undefined : closed.find((t) => words(text).includes(t));
    if (item) leftOut.push({ what, why: `names an item that is not public (${item.trim()})` });
    return !name && !item;
  };

  const topics = loadWatchlists(repoDir)
    .filter((w) => !options.watchlistId || w.id === options.watchlistId)
    .filter((w) => open(`watchlist ${w.id}`, w.mandate))
    .map((w) => ({
      id: topicIdOf(org.id, w.id),
      // Not the title: it often holds the name of a unit.
      looking_for: w.mandate,
      kind: w.pocket,
      sources: w.sources.flatMap((s): typeof w.sources => {
        const what = `source of ${w.id}`;
        if (s.type !== "search") return open(what, JSON.stringify(s)) ? [s] : [];
        const queries = s.queries.filter((q) => open(`query of ${w.id}: ${q}`, q));
        return queries.length > 0 && open(what, s.name) ? [{ ...s, queries }] : [];
      }),
    }));
  if (topics.length === 0) throw new Error("No watchlist that can go in a search request");

  const goals = snapshot.challenges
    .filter((c) => c.status !== "dismissed")
    .filter((c) => {
      // Without a mark, only what we read on public pages is public.
      const pub = c.visibility ? c.visibility === "public" : c.origin === "outside_in";
      if (!pub) leftOut.push({ what: `goal ${c.id}`, why: "not public" });
      return pub && open(`goal ${c.id}`, c.title);
    })
    .map((c) => c.title);

  // The reason of a dismissal is ours and stays here.
  const events = [
    ...snapshot.signals.map((s) => s.title),
    ...snapshot.rejections.filter((r) => r.entity_type === "signal").map((r) => r.title_or_summary),
  ];
  const skip = isPublic ? events.filter((title) => open(`event "${title}"`, title)) : [];
  if (!isPublic && events.length > 0)
    leftOut.push({ what: `${events.length} known events`, why: "the map is not public" });

  const day = (d: Date) => d.toISOString().slice(0, 10);
  const since = day(new Date(now.getTime() - days * 86_400_000));
  const until = day(now);
  const request = SearchRequestSchema.parse({
    format: "envisioning/search-request@1",
    id: opaque("req", org.id, since, until, options.watchlistId ?? ""),
    // Translations into English exist only on a map written in its second language
    language: fs.existsSync(path.join(repoDir, "translations", "en.json"))
      ? (org.language ?? "en")
      : "en",
    since,
    until,
    topics,
    goals,
    skip: [...new Set(skip)],
  });
  return { request, leftOut };
}
