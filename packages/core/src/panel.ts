import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { resolveHomeDir } from "./paths.js";
import { writeJsonFile } from "./repo.js";

/**
 * Is something getting stronger, or do we only search more? A search cannot tell: it finds more the more it looks.
 * So a map can name a panel, the same newsrooms every week, and this module reads everything they publish. The
 * strength of a track is how many stories name it for every story of the panel in the scope of the map (for the
 * Brazil map: culture), in the last half year against the same weeks one year before, so that a yearly feast meets itself.
 *
 *   panel/panel.json     the newsrooms, the words that put a story in scope, and the tracks: written by an agent
 *   panel/strength.json  what was measured: counts and shares, with the pages behind them
 *
 * The stories stay in the cache of the machine (`<home>/panel`). They are the text of other people, so they never
 * enter an org repo or a page.
 */
export const PanelSchema = z
  .object({
    newsrooms: z.array(z.object({ host: z.string().regex(/^[a-z0-9.-]+$/), name: z.string().min(1), place: z.string().min(1).optional() }).strict()).min(3),
    /** How much each word, or pair of words, says that a story is in scope. Learned from newsrooms that file by section. */
    scope: z.object({ over: z.number(), words: z.record(z.number()) }).strict(),
    /** Headlines that this map leaves out of every count, in both years: a crime by a dance teacher says nothing about the dance */
    not: z.array(z.string().min(3)).optional(),
    tracks: z.array(
      z
        .object({
          id: z.string().regex(/^trk-[a-z0-9-]+$/),
          name: z.string().min(1).max(60),
          /** What a story says when it is about this, as patterns on text in small letters without accents */
          any: z.array(z.string().min(3)).min(1),
          /** The same words with another meaning */
          not: z.array(z.string().min(3)).optional(),
          signal_ids: z.array(z.string().regex(/^sig-[a-z0-9-]+$/)).optional(),
          /** What a reader has to know about the year before, such as an event that came only once */
          note: z.string().min(1).optional(),
        })
        .strict(),
    ),
  })
  .strict();
export type Panel = z.infer<typeof PanelSchema>;

const TREND = ["rising", "steady", "falling", "few"] as const;
const PageSchema = z.object({ url: z.string().url(), title: z.string(), date: z.string(), newsroom: z.string() });
export const StrengthSchema = z.object({
  measured_at: z.string(),
  recent: z.object({ from: z.string(), to: z.string() }),
  before: z.object({ from: z.string(), to: z.string() }),
  newsrooms: z.number(),
  places: z.number(),
  /** What was read, so a reader can judge what the counts rest on. `stories` is all of them, `scope` those that are counted in a share. */
  intake: z
    .object({
      from: z.string(),
      to: z.string(),
      stories: z.number(),
      /** Headlines that `not` takes out */
      left_out: z.number(),
      scope: z.number(),
      /** In steps of four weeks, oldest first */
      steps: z.array(z.object({ from: z.string(), stories: z.number(), scope: z.number() })),
      newsrooms: z.array(z.object({ name: z.string(), host: z.string(), place: z.string().optional(), stories: z.number(), scope: z.number(), counted: z.boolean() })),
    })
    .optional(),
  /** All stories in scope, in both half years: what every share is a share of */
  stories: z.object({ recent: z.number(), before: z.number() }),
  /** Tracks that one story names together more often than chance, by name. It says what goes together, and never what came from what. */
  relations: z.array(z.object({ a: z.string(), b: z.string(), stories: z.number(), newsrooms: z.number(), times: z.number(), page: PageSchema })).optional(),
  tracks: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      note: z.string().optional(),
      signal_ids: z.array(z.string()).optional(),
      trend: z.enum(TREND),
      recent: z.number(),
      before: z.number(),
      /** How many times its share of a year ago, and the range that the data allow (98%) */
      ratio: z.number(),
      low: z.number(),
      high: z.number(),
      newsrooms: z.number(),
      places: z.number(),
      /** Stories for every 10,000 in scope, in steps of four weeks, oldest first. The first and the last half year are compared. */
      series: z.array(z.number()),
      pages: z.array(PageSchema),
    }),
  ),
});
export type Strength = z.infer<typeof StrengthSchema>;

export const WEEKS = 78;
export const HALF = 26;
const STEP = 4;
const DAY = 86_400_000;
/** Below this, a ratio is noise */
const MIN_STORIES = 12;
const MIN_NEWSROOMS = 3;
/** A newsroom counts only when it published enough in both half years */
const MIN_IN_SCOPE = 40;
const DRAWS = 2000;
/** One in a hundred on each side: a panel has a hundred tracks, and some would rise by chance alone */
const TAIL = 0.01;
/** Plain words such as "show" and "theatre" move by a fifth from year to year, because headlines change. A track has to do more. */
const MIN_CHANGE = 1.5;

export type Story = { host: string; date: string; url: string; title: string; summary: string };

export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** The Mondays of the last whole weeks before `now`, oldest first */
export function weeksBefore(now: Date, count = WEEKS): string[] {
  const day = Date.parse(iso(now.getTime()));
  const monday = day - ((new Date(day).getUTCDay() + 6) % 7) * DAY;
  return Array.from({ length: count }, (_, i) => iso(monday - (count - i) * 7 * DAY));
}

export const panelFile = (repoDir: string) => path.join(repoDir, "panel", "panel.json");
const strengthFile = (repoDir: string) => path.join(repoDir, "panel", "strength.json");
export const loadPanel = (repoDir: string): Panel | undefined =>
  fs.existsSync(panelFile(repoDir)) ? PanelSchema.parse(JSON.parse(fs.readFileSync(panelFile(repoDir), "utf8"))) : undefined;
export const loadStrength = (repoDir: string): Strength | undefined =>
  fs.existsSync(strengthFile(repoDir)) ? StrengthSchema.parse(JSON.parse(fs.readFileSync(strengthFile(repoDir), "utf8"))) : undefined;

/** The twelve words that say most decide, so a long text does not win by its length. */
export function inScope(text: string, scope: Panel["scope"]): boolean {
  const words = text.match(/[a-z]{3,}/g) ?? [];
  const seen = new Set<string>();
  words.forEach((w, i) => {
    seen.add(w);
    if (i > 0) seen.add(`${words[i - 1]} ${w}`);
  });
  const says = [...seen].flatMap((w) => (Object.hasOwn(scope.words, w) ? [scope.words[w] as number] : []));
  return says.sort((a, b) => Math.abs(b) - Math.abs(a)).slice(0, 12).reduce((a, b) => a + b, 0) > scope.over;
}

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', lt: "<", gt: ">", nbsp: " ", apos: "'" };
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1)) || 32) : (ENTITIES[e] ?? all),
    )
    .replace(/\s+/g, " ")
    .trim();

const PostsSchema = z.array(
  z.object({ date: z.string(), link: z.string(), title: z.object({ rendered: z.string() }), excerpt: z.object({ rendered: z.string() }).optional() }),
);
const PER_PAGE = 100;
const MAX_PAGES = 40;

async function weekOf(host: string, monday: string): Promise<Story[]> {
  const from = iso(Date.parse(monday) - DAY);
  const to = iso(Date.parse(monday) + 7 * DAY);
  const rows: Story[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `https://${host}/wp-json/wp/v2/posts?per_page=${PER_PAGE}&page=${page}&_fields=date,link,title,excerpt&after=${from}T23:59:59&before=${to}T00:00:00`;
    const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; research)" }, signal: AbortSignal.timeout(40_000) });
    // The page after the last one is an error of its own.
    if (res.status === 400 && page > 1) break;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const posts = PostsSchema.parse(await res.json());
    for (const p of posts) {
      const title = plain(p.title.rendered);
      rows.push({ host, date: p.date.slice(0, 10), url: p.link, title, summary: plain(p.excerpt?.rendered ?? "").slice(0, 400) });
    }
    if (posts.length < PER_PAGE) break;
  }
  return rows;
}

/** Reads the weeks that the cache does not have yet, one request at a time for a newsroom and all newsrooms beside each other. `read` gives the stories of one newsroom: all of them at once do not fit in memory. */
export async function fetchPanel(panel: Panel, options: { homeDir?: string; now?: Date } = {}): Promise<{ read: (host: string) => Story[]; failures: string[] }> {
  const dir = path.join(resolveHomeDir(options.homeDir), "panel");
  const weeks = weeksBefore(options.now ?? new Date());
  const failures: string[] = [];
  await Promise.all(
    panel.newsrooms.map(async ({ host }) => {
      let failed = 0;
      for (const week of [...weeks].reverse()) {
        const file = path.join(dir, host, `${week}.json`);
        if (fs.existsSync(file)) continue;
        if (failed >= 3) break;
        try {
          const found = await weekOf(host, week).catch(() => weekOf(host, week));
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, JSON.stringify(found.map(({ host: _, ...s }) => s)));
          failed = 0;
        } catch (err) {
          failed++;
          if (failed === 3) failures.push(`${host}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }),
  );
  const read = (host: string) =>
    weeks.flatMap((week) => {
      const file = path.join(dir, host, `${week}.json`);
      if (!fs.existsSync(file)) return [];
      return (JSON.parse(fs.readFileSync(file, "utf8")) as Array<Omit<Story, "host">>).map((s) => ({ host, ...s }));
    });
  return { read, failures };
}

/** Cut between two words, because half a word can be another word */
const cut = (text: string, length: number) => (text.length <= length ? text : text.slice(0, length + 1).replace(/\S*$/, ""));

/** The same draws for the same data, so a number changes only when the stories do */
function draws(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Counts by newsroom and week */
type Grid = number[][];
const sumOver = (g: Grid, h: number, weeks: readonly number[]) => weeks.reduce((sum, w) => sum + (g[h]?.[w] ?? 0), 0);

/** Mantel-Haenszel: each newsroom is compared with itself, so one that publishes more now does not move the result. One story on each side holds small counts back. */
function ratioOf(hits: Grid, base: Grid, recent: readonly number[], before: readonly number[], hosts: readonly number[]): number {
  let now = 0;
  let then = 0;
  for (const h of hosts) {
    const [n1, n0] = [sumOver(base, h, recent), sumOver(base, h, before)];
    if (n1 + n0 === 0) continue;
    now += (sumOver(hits, h, recent) * n0) / (n1 + n0);
    then += (sumOver(hits, h, before) * n1) / (n1 + n0);
  }
  return (now + 0.5) / (then + 0.5);
}

export function measureStrength(panel: Panel, stories: Story[] | ((host: string) => Story[]), now = new Date()): Strength {
  const storiesOf = typeof stories === "function" ? stories : (host: string) => stories.filter((s) => s.host === host);
  const weeks = weeksBefore(now);
  const weekAt = (date: string) => Math.floor((Date.parse(date) - Date.parse(weeks[0] as string)) / (7 * DAY));
  const range = (from: number) => Array.from({ length: HALF }, (_, i) => from + i);
  const [before, recent] = [range(0), range(WEEKS - HALF)];
  const empty = (): Grid => panel.newsrooms.map(() => new Array<number>(WEEKS).fill(0));
  const never = panel.not?.length ? new RegExp(panel.not.join("|")) : undefined;
  const middle = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  // Most stories name no track, so one pattern for all of them decides which ones to look at again.
  const anyTrack = new RegExp(panel.tracks.flatMap((t) => t.any).join("|"));
  const base = empty();
  const all = empty();
  let leftOut = 0;
  const read: Array<Story & { h: number; w: number; folded: string }> = [];
  panel.newsrooms.forEach(({ host }, h) => {
    const seen = new Set<string>();
    const placed = storiesOf(host).flatMap((s) => {
      const w = weekAt(s.date);
      if (w < 0 || w >= WEEKS || seen.has(s.url)) return [];
      seen.add(s.url);
      (all[h] as number[])[w]!++;
      if (never?.test(fold(s.title))) {
        leftOut++;
        return [];
      }
      return [{ ...s, h, w }];
    });
    // A newsroom that writes longer summaries this year names more of everything. So it is read to the same length in
    // both half years: the shorter of its two usual ones.
    const usual = Math.min(
      middle(placed.filter((s) => s.w < HALF).map((s) => s.summary.length)),
      middle(placed.filter((s) => s.w >= WEEKS - HALF).map((s) => s.summary.length)),
    );
    for (const s of placed) {
      const folded = fold(`${s.title} . ${cut(s.summary, usual)}`);
      if (anyTrack.test(folded)) read.push({ ...s, folded });
      if (inScope(folded, panel.scope)) (base[h] as number[])[s.w]!++;
    }
  });
  const hosts = panel.newsrooms.flatMap((_, h) => (Math.min(sumOver(base, h, recent), sumOver(base, h, before)) >= MIN_IN_SCOPE ? [h] : []));
  const counted = new Set(hosts);
  const placesOf = (hs: Iterable<number>) => new Set([...hs].flatMap((h) => panel.newsrooms[h]?.place ?? [])).size;
  const total = (g: Grid, ws: readonly number[]) => hosts.reduce((sum, h) => sum + sumOver(g, h, ws), 0);

  /** Which tracks each story names, and with which letters: one word that belongs to two tracks ties nothing */
  const naming = new Map<(typeof read)[number], Array<{ track: number; from: number; to: number }>>();
  const tracks = panel.tracks.map((t, index): Strength["tracks"][number] => {
    const any = new RegExp(t.any.join("|"));
    const not = t.not?.length ? new RegExp(t.not.join("|")) : undefined;
    const hits = empty();
    // A text that several newsrooms carry from one agency is one story, though each of them chose to print it.
    const texts = new Set<string>();
    const found = read.filter((s) => {
      const match = counted.has(s.h) ? any.exec(s.folded) : null;
      if (!match || not?.test(s.folded)) return false;
      const key = `${s.w >> 1} ${fold(s.title).replace(/[^a-z0-9]/g, "")}`;
      if (texts.has(key)) return false;
      texts.add(key);
      (hits[s.h] as number[])[s.w]!++;
      naming.set(s, [...(naming.get(s) ?? []), { track: index, from: match.index, to: match.index + match[0].length }]);
      return true;
    });
    const latest = found.filter((s) => s.w >= WEEKS - HALF);
    const by = new Map<number, number>();
    for (const s of latest) by.set(s.h, (by.get(s.h) ?? 0) + 1);
    const [n1, n0] = [total(hits, recent), total(hits, before)];
    const ratio = ratioOf(hits, base, recent, before, hosts);
    // Whole weeks are drawn again, because the stories of one event come together.
    const next = draws(7);
    const pick = (ws: readonly number[]) => ws.map(() => ws[Math.floor(next() * ws.length)] as number);
    // A newsroom that never names it adds nothing to either side.
    const speaking = hosts.filter((h) => hits[h]?.some((n) => n > 0));
    const spread = Array.from({ length: DRAWS }, () => ratioOf(hits, base, pick(recent), pick(before), speaking)).sort((a, b) => a - b);
    const [low, high] = [spread[Math.floor(DRAWS * TAIL)] as number, spread[Math.floor(DRAWS * (1 - TAIL))] as number];
    // And the whole change must hold without the newsroom that writes about it most.
    const loudest = [...by].sort((a, b) => b[1] - a[1])[0]?.[0];
    const without = ratioOf(hits, base, recent, before, hosts.filter((h) => h !== loudest));
    const wide = new Set(found.filter((s) => s.w >= WEEKS - HALF || s.w < HALF).map((s) => s.h)).size >= MIN_NEWSROOMS;
    const trend = n1 + n0 < MIN_STORIES || !wide ? "few" : ratio >= MIN_CHANGE && low > 1 && without >= MIN_CHANGE && by.size >= MIN_NEWSROOMS ? "rising" : ratio <= 1 / MIN_CHANGE && high < 1 && without <= 1 / MIN_CHANGE ? "falling" : "steady";
    const series: number[] = [];
    for (let w = WEEKS % STEP; w < WEEKS; w += STEP) {
      const step = [w, w + 1, w + 2, w + 3];
      series.push(Number(((total(hits, step) / Math.max(1, total(base, step))) * 10_000).toFixed(1)));
    }
    const pages: Strength["tracks"][number]["pages"] = [];
    // A page that proves the track names it in the headline, and is in scope. Of those, the newest, and one of each newsroom.
    const shows = (s: (typeof latest)[number]) => (any.test(fold(s.title)) ? 2 : 0) + (inScope(s.folded, panel.scope) ? 1 : 0);
    for (const s of [...latest].sort((a, b) => shows(b) - shows(a) || b.date.localeCompare(a.date))) {
      const newsroom = panel.newsrooms[s.h]?.name ?? s.host;
      if (pages.length < 3 && !pages.some((p) => p.newsroom === newsroom || fold(p.title) === fold(s.title))) pages.push({ url: s.url, title: s.title, date: s.date, newsroom });
    }
    const short = (x: number) => Number(x.toFixed(2));
    return { id: t.id, name: t.name, ...(t.note ? { note: t.note } : {}), ...(t.signal_ids ? { signal_ids: t.signal_ids } : {}), trend, recent: n1, before: n0, ratio: short(ratio), low: short(low), high: short(high), newsrooms: by.size, places: placesOf(by.keys()), series, pages };
  });
  const everyWeek = Array.from({ length: WEEKS }, (_, w) => w);
  const everyHost = panel.newsrooms.map((_, h) => h);
  const whole = (g: Grid, ws: readonly number[]) => everyHost.reduce((sum, h) => sum + sumOver(g, h, ws), 0);
  const steps = Array.from({ length: Math.floor(WEEKS / STEP) }, (_, i) => {
    const w = (WEEKS % STEP) + i * STEP;
    const step = [w, w + 1, w + 2, w + 3];
    return { from: weeks[w] as string, stories: whole(all, step), scope: whole(base, step) };
  });
  const ends = (ws: readonly number[]) => ({ from: weeks[ws[0] as number] as string, to: iso(Date.parse(weeks[ws.at(-1) as number] as string) + 6 * DAY) });
  return {
    measured_at: iso(now.getTime()),
    recent: ends(recent),
    before: ends(before),
    newsrooms: hosts.length,
    places: placesOf(hosts),
    intake: {
      ...ends(everyWeek),
      stories: whole(all, everyWeek),
      left_out: leftOut,
      scope: whole(base, everyWeek),
      steps,
      newsrooms: panel.newsrooms.map((n, h) => ({ ...n, stories: sumOver(all, h, everyWeek), scope: sumOver(base, h, everyWeek), counted: counted.has(h) })),
    },
    stories: { recent: total(base, recent), before: total(base, before) },
    relations: relationsOf(naming, tracks.map((t) => t.name), (h) => panel.newsrooms[h]?.name ?? ""),
    tracks: tracks.sort((a, b) => TREND.indexOf(a.trend) - TREND.indexOf(b.trend) || b.ratio - a.ratio),
  };
}

const TIE = { stories: 5, newsrooms: 4, times: 3 };
/** A story that names more than this is a list of events, and ties everything to everything */
const MAX_NAMED = 5;

function relationsOf(naming: Map<Story & { h: number }, Array<{ track: number; from: number; to: number }>>, names: string[], newsroomOf: (h: number) => string): NonNullable<Strength["relations"]> {
  const count = names.map(() => 0);
  const pairs = new Map<string, { a: number; b: number; stories: Array<Story & { h: number }> }>();
  for (const [story, named] of naming) {
    for (const n of named) (count[n.track] as number)++;
    if (named.length > MAX_NAMED) continue;
    named.forEach((x, i) => {
      for (const y of named.slice(i + 1)) {
        if (x.from < y.to && y.from < x.to) continue;
        const key = `${x.track} ${y.track}`;
        const pair = pairs.get(key) ?? { a: x.track, b: y.track, stories: [] };
        pair.stories.push(story);
        pairs.set(key, pair);
      }
    });
  }
  return [...pairs.values()]
    .flatMap(({ a, b, stories }) => {
      const times = (stories.length * naming.size) / ((count[a] as number) * (count[b] as number));
      const newsrooms = new Set(stories.map((s) => s.h)).size;
      const newest = [...stories].sort((x, y) => y.date.localeCompare(x.date))[0];
      if (!newest || stories.length < TIE.stories || newsrooms < TIE.newsrooms || times < TIE.times) return [];
      return [{ a: names[a] as string, b: names[b] as string, stories: stories.length, newsrooms, times: Number(times.toFixed(1)), page: { url: newest.url, title: newest.title, date: newest.date, newsroom: newsroomOf(newest.h) } }];
    })
    .sort((x, y) => y.stories - x.stories);
}

/** Too few newsrooms that answered would make a change of the panel look like a change of the culture. */
const ANSWERED = 0.8;

/** Reads the new weeks and writes `panel/strength.json`. A map without a panel has nothing to measure. */
export async function runPanel(options: { repoDir: string; homeDir?: string; now?: Date }): Promise<{ strength?: Strength; failures: string[] }> {
  const panel = loadPanel(options.repoDir);
  if (!panel) return { failures: [] };
  const { read, failures } = await fetchPanel(panel, options);
  if (failures.length > panel.newsrooms.length * (1 - ANSWERED)) {
    return { failures: [`only ${panel.newsrooms.length - failures.length} of ${panel.newsrooms.length} newsrooms answered, so nothing was measured`, ...failures] };
  }
  const strength = measureStrength(panel, read, options.now);
  writeJsonFile(strengthFile(options.repoDir), strength);
  return { strength, failures };
}
