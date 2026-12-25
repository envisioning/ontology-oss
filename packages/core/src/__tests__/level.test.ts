import assert from "node:assert/strict";
import { test } from "node:test";
import { type LevelFacts, ObjectiveSchema, judgeLevel, languageOf, readmeOf } from "../level.js";
import { ImplicationSchema, MeasureSchema, OrganizationSchema, SignalSchema } from "../schemas.js";

const page = { url: "https://www.envisioning.com/about", title: "About" };
const org = OrganizationSchema.parse({
  id: "org:envisioning",
  name: "Envisioning",
  url: "https://www.envisioning.com",
  sector: "research",
  language: "en",
  summary:
    "Envisioning is a technology research institute that maps emerging technologies for organizations.",
  latest_read: {
    sentences: [{ text: "The rules for AI change.", signal_ids: ["sig-1"] }],
    as_of: "2026-12-20",
  },
  updated_at: "2026-12-20T00:00:00Z",
});
const objective = ObjectiveSchema.parse({
  for: "The team of Envisioning",
  decision: "What to work on next quarter",
  presentable: "Every offering is on the map",
  shown_to: "client",
  texts_read: "2026-12-21",
});
const signal = SignalSchema.parse({
  id: "sig-1",
  title: "The rules for AI change",
  summary: "A new rule was published for the use of AI in the public sector.",
  observed_at: "2026-12-10",
  grounding: "verified",
  target_node_ids: ["offering", "customer", "resource", "context"],
  sources: [{ url: "https://example.org/news/rule", excerpt: "a new rule was published today" }],
});
const signals = Array.from({ length: 24 }, (_, i) => ({ ...signal, id: `sig-${i + 1}` }));
const facts: LevelFacts = {
  now: new Date("2026-12-22T12:00:00Z"),
  objective,
  org,
  hasMark: true,
  readme: readmeOf("envisioning", org, objective),
  expectedReadme: readmeOf("envisioning", org, objective),
  nodes: "offering customer channel capability process resource context player"
    .split(" ")
    .map((c) => ({ id: c, class: c, title: c, visibility: "public", sources: [page] })),
  challenges: [],
  signals,
  themes: [],
  implications: signals.map((s) =>
    ImplicationSchema.parse({
      id: s.id.replace("sig", "imp"),
      signal_id: s.id,
      target_node_ids: ["offering"],
      direction: "threat",
      impact_summary: "The offer has to follow the rule.",
      time_horizon: "0-12m",
      confidence: "high",
    }),
  ),
  technologies: 12,
  measures: [
    MeasureSchema.parse({
      metric: "m",
      label: "m",
      value: 1,
      as_of: "2026-12-01T00:00:00Z",
      source: page.url,
    }),
  ],
  questions: ["Which one first?", "Which one next?", "Which one never?"].map((question) => ({
    question,
  })),
  watchlists: [{ sources: [{ type: "feed" }] }],
  translations: {},
  collected: { at: "2026-12-20T00:00:00Z", sources: [{ ok: true }] },
  quotes: { missing: 0, unchecked: 0 },
  errors: 0,
  leaks: 0,
  neverShow: 1,
  addresses: 0,
  textsChanged: "2026-12-20",
  pending: 0,
  blocked: 0,
  git: { dirty: 0, unpushed: 0, behind: 0 },
};
const failed = (change: Partial<LevelFacts> = {}) =>
  Object.fromEntries(
    judgeLevel({ ...facts, ...change })
      .filter((g) => !g.ok)
      .map((g) => [g.gate, g.why.join("; ")]),
  );

test("a map with everything in place passes every gate", () => {
  assert.deepEqual(failed(), {});
});

test("one defect fails its own gate and no other", () => {
  const cases: Array<[string, Partial<LevelFacts>]> = [
    ["objective", { objective: null }],
    ["described", { hasMark: false }],
    ["described", { readme: "something else" }],
    [
      "meaning",
      {
        org: {
          ...org,
          latest_read: {
            as_of: "2026-12-20",
            sentences: [{ text: "The rules for AI change.", signal_ids: signals.slice(0, 5).map((s) => s.id) }],
          },
        },
      },
    ],
    [
      "content",
      {
        signals: [
          ...signals.slice(1),
          { ...signal, sources: [{ ...signal.sources[0], url: "https://example.org/" }] },
        ] as never,
      },
    ],
    ["content", { quotes: { missing: 1, unchecked: 0 } }],
    ["meaning", { implications: [] }],
    ["content", { technologies: 2 }],
    ["content", { technologies: 40 }],
    ["meaning", { signals: signals.slice(1) }],
    ["meaning", { signals: signals.map((s) => ({ ...s, target_node_ids: ["offering"] })) }],
    ["dynamic", { watchlists: [{ sources: [] }] }],
    ["dynamic", { collected: { at: "2026-12-20T00:00:00Z", sources: [{ ok: false }] } }],
    ["safe", { leaks: 1 }],
    ["safe", { textsChanged: "2026-12-22" }],
    ["synced", { git: { dirty: 0, unpushed: 1, behind: 0 } }],
    ["reviewed", { pending: 3 }],
  ];
  for (const [gate, change] of cases) {
    // Without an objective there is nobody to say who reads it, so the reading fails as well
    const also = gate === "objective" ? ["objective", "safe"] : [gate];
    assert.deepEqual(Object.keys(failed(change)), also, JSON.stringify(change).slice(0, 80));
  }
});

test("a signal that changes nothing needs the reason, not an implication", () => {
  const quiet = { ...signal, touches_nothing: "It is about schools, and this map has none." };
  assert.deepEqual(
    failed({
      implications: facts.implications.slice(1),
      signals: [quiet, ...signals.slice(1)] as never,
    }),
    {},
  );
});

test("an item without a page or an audience fails, unless the objective says why", () => {
  const nodes = facts.nodes.map((n) => ({ ...n, sources: [] }));
  assert.match(failed({ nodes }).content ?? "", /8 public items without a page/);
  const exceptions = { pages: "The items come from our own records in Starlings." };
  assert.equal(failed({ nodes, objective: { ...objective, exceptions } }).content, undefined);
  assert.match(
    failed({ nodes: facts.nodes.map(({ visibility: _, ...n }) => n) }).described ?? "",
    /without an audience/,
  );
});

test("hidden words are needed once the map holds something private", () => {
  assert.deepEqual(failed({ neverShow: 0 }), {});
  const nodes = facts.nodes.map((n, i) => (i ? n : { ...n, visibility: "internal" }));
  assert.match(failed({ neverShow: 0, nodes }).safe ?? "", /never-show/);
});

test("safety for others does not apply to a map for us, and a leak always does", () => {
  const ours = { ...objective, shown_to: "us" as const, texts_read: undefined };
  const rest = { objective: ours, neverShow: 0, readme: null, expectedReadme: null };
  assert.equal(failed(rest).safe, undefined);
  assert.match(failed({ ...rest, leaks: 1 }).safe ?? "", /hidden words/);
});

test("a month as a date counts until its last day", () => {
  const dated = (observed_at: string) => failed({ signals: [{ ...signal, observed_at }] }).dynamic;
  assert.equal(dated("2026-11"), undefined);
  assert.match(dated("2026-10") ?? "", /days old/);
});

test("a map with a second language has every text in both", () => {
  const dutch = {
    ...facts,
    org: { ...org, language: "nl" as const },
    readme: null,
    expectedReadme: null,
  };
  assert.match(failed(dutch).described ?? "", /not in both English and nl/);
  const portuguese = { ...signal, summary: "As regras para o uso de IA não são novas em um país" };
  assert.match(failed({ signals: [portuguese] }).described ?? "", /1 texts are not in English/);
});

test("the language of a text comes from its small words", () => {
  assert.equal(languageOf("The rules for the use of AI are new in this country"), "en");
  assert.equal(languageOf("As regras para o uso de IA não são novas em um país"), "pt");
  assert.equal(languageOf("De regels voor het gebruik van AI zijn niet nieuw"), "nl");
  assert.equal(languageOf("Pix Automático"), null);
});
