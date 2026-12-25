import assert from "node:assert/strict";
import { test } from "node:test";
import { inScope, measureStrength, PanelSchema, type Story, weeksBefore } from "../panel.js";

const NOW = new Date("2026-12-22T12:00:00Z");
const HOSTS = ["a.example", "b.example", "c.example", "d.example"];
const panel = (tracks: unknown[]) =>
  PanelSchema.parse({ newsrooms: HOSTS.map((host, i) => ({ host, name: host, place: `P${i % 2}` })), scope: { over: 0, words: { festa: 2, bolsa: -5 } }, tracks });
const day = (monday: string, n: number) => new Date(Date.parse(monday) + n * 86_400_000).toISOString().slice(0, 10);

/** Ten stories in scope a week from each newsroom, and `hits` of them name the subject */
function stories(hits: (host: number, week: number) => number, per = (_week: number) => 10): Story[] {
  return weeksBefore(NOW).flatMap((monday, w) =>
    HOSTS.flatMap((host, h) =>
      Array.from({ length: per(w) }, (_, i) => {
        const title = `${i < hits(h, w) ? "Corrida católica" : "Outra"} ${host} ${w} ${i}`;
        return { host, date: day(monday, i % 7), url: `https://${host}/${w}/${i}`, title, summary: "Uma festa na rua" };
      }),
    ),
  );
}
const run = [{ id: "trk-run", name: "Runs", any: ["corridas? catolica"] }];
const recent = (w: number) => w >= 52;

test("the weeks are whole ones, from Monday, and end before the day of the measure", () => {
  const weeks = weeksBefore(NOW);
  assert.deepEqual([weeks.length, weeks[0], weeks.at(-1)], [78, "2025-06-23", "2026-12-14"]);
});

test("the words that say most decide what is in scope", () => {
  const scope = panel(run).scope;
  assert.equal(inScope("a festa da rua", scope), true);
  assert.equal(inScope("festa na bolsa", scope), false);
  assert.equal(inScope("constructor", scope), false);
});

test("a larger share is a rise, in several newsrooms", () => {
  const s = measureStrength(panel(run), stories((h, w) => (recent(w) ? 1 : (w + h) % 4 === 0 ? 1 : 0)), NOW);
  const t = s.tracks[0]!;
  assert.deepEqual([t.trend, t.newsrooms, t.places, s.newsrooms, s.stories.recent], ["rising", 4, 2, 4, 1040]);
  assert.ok(t.ratio > 3.5 && t.ratio < 4.5 && t.low > 1 && t.pages.length === 3);
});

test("more stories of everything is no rise", () => {
  const twice = (w: number) => (recent(w) ? 20 : 10);
  const t = measureStrength(panel(run), stories((_, w) => twice(w) / 10, twice), NOW).tracks[0]!;
  assert.deepEqual([t.trend, t.ratio], ["steady", 1]);
});

test("one event, one loud newsroom or a handful of stories is no rise", () => {
  const trend = (hits: Parameters<typeof stories>[0]) => measureStrength(panel(run), stories(hits), NOW).tracks[0]!.trend;
  assert.equal(trend((_, w) => (w === 60 ? 8 : w % 13 === 0 ? 1 : 0)), "steady");
  assert.notEqual(trend((h, w) => (h === 0 && recent(w) ? 5 : w % 9 === 0 ? 1 : 0)), "rising");
  assert.equal(trend((h, w) => (w === 60 + h ? 2 : 0)), "few");
});

test("longer summaries are no rise", () => {
  const all = stories((h, w) => ((w + h) % 4 === 0 ? 1 : 0)).map((s) => (s.date >= "2026-06-22" ? { ...s, summary: `${s.summary}, com corrida catolica` } : s));
  assert.equal(measureStrength(panel(run), all, NOW).tracks[0]!.trend, "steady");
});

test("a headline that the map leaves out counts nowhere, and a page that names the track in its headline comes first", () => {
  const all = stories((h, w) => ((w + h) % 4 === 0 ? 1 : 0));
  const crimes = all.filter((s) => recent(weeksBefore(NOW).findLastIndex((m) => m <= s.date))).map((s) => ({ ...s, url: `${s.url}/x`, title: `Preso na corrida catolica ${s.url}` }));
  const p = panel(run);
  assert.equal(measureStrength(p, [...all, ...crimes], NOW).tracks[0]!.trend, "rising");
  const without = measureStrength({ ...p, not: ["\\bpres[oa]\\b"] }, [...all, ...crimes], NOW);
  assert.deepEqual([without.tracks[0]!.trend, without.stories.recent], ["steady", 1040]);
  const named = all.map((s) => (s.date === "2026-12-20" ? { ...s, title: "Outra coisa", summary: "Uma festa, corrida catolica" } : s));
  assert.ok(measureStrength(p, named, NOW).tracks[0]!.pages.every((x) => /Corrida/.test(x.title)));
});

test("the measure says what was read, also from a newsroom that is not counted", () => {
  const few = stories(() => 0).filter((s) => s.host !== "d.example" || s.url.endsWith("/0"));
  const intake = measureStrength(PanelSchema.parse({ ...panel(run), not: ["d.example 3 "] }), few, NOW).intake!;
  assert.deepEqual([intake.stories, intake.left_out, intake.scope, intake.from, intake.to], [78 * 31, 1, 78 * 31 - 1, "2025-06-23", "2026-12-20"]);
  assert.deepEqual(intake.newsrooms.map((n) => n.stories), [780, 780, 780, 78]);
  assert.equal(intake.steps.length, 19);
});

test("two practices are tied when stories name both more often than chance, and not by one shared word", () => {
  const two = [...run, { id: "trk-saint", name: "Saints", any: ["santo"] }, { id: "trk-church", name: "Church", any: ["catolica"] }, { id: "trk-other", name: "Other", any: ["outra"] }];
  const all = stories((h, w) => (w % 6 === h ? 1 : 0)).map((s) => (s.title.startsWith("Corrida") ? { ...s, summary: "Festa do santo" } : s));
  const ties = measureStrength(panel(two), all, NOW).relations!;
  assert.deepEqual(ties.map((t) => [t.a, t.b]), [["Runs", "Saints"], ["Saints", "Church"]]);
  assert.ok(ties[0]!.times > 3 && ties[0]!.newsrooms === 4 && ties[0]!.page.url.startsWith("https://"));
});
