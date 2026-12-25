import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AcceptContext, judgeStaged } from "../accept-rules.js";
import type { ProposalItem } from "../schemas.js";
import { numbersNotIn, wordsAround } from "../skills/collect-signals.js";

const item = (entity_type: ProposalItem["entity_type"], value: Record<string, unknown>) =>
  ({
    item_id: String(value.id),
    op: "add",
    entity_type,
    path: `${entity_type}/${value.id}.json`,
    value,
    depends_on: [],
    triage: { status: "pending" },
  }) as ProposalItem;

const signal = (more: Record<string, unknown> = {}) =>
  item("signal", {
    id: "sig-a",
    title: "Fee rises to 340 euro",
    summary: "The city said so.",
    observed_at: "2026-12-01",
    target_node_ids: ["shop"],
    grounding: "verified",
    sources: [{ url: "https://example.org/a", excerpt: "The fee is 340 euro", verdict: "supports" }],
    ...more,
  });
const meaning = item("implication", {
  id: "imp-a",
  signal_id: "sig-a",
  target_node_ids: ["shop"],
  impact_summary: "Costs rise.",
});

const judge = (waiting: ProposalItem[], more: Partial<AcceptContext> = {}) => {
  const { accept, held } = judgeStaged({
    now: new Date("2026-12-22"),
    accepted: { challenges: [], signals: [], implications: [] },
    nodes: [{ id: "shop", visibility: "internal" }],
    waiting,
    quotes: { missing: [], unchecked: [] },
    technologies: new Set<string>(),
    hidden: () => false,
    onlyUs: false,
    ...more,
  });
  return { ok: accept.map((i) => i.item_id), why: held.flatMap((h) => h.why).join("; ") };
};

describe("accepting by rule", () => {
  it("accepts a quoted, dated signal with its meaning", () => {
    assert.deepEqual(judge([signal(), meaning]).ok, ["sig-a", "imp-a"]);
  });

  it("holds a signal that its page does not carry, and what rests on it", () => {
    const quote = { signal_id: "sig-a", url: "", excerpt: "", quote: "", state: "missing" as const };
    const cases: Array<[ReturnType<typeof judge>, RegExp]> = [
      [judge([signal({ title: "Fee rises to 390 euro" }), meaning]), /390/],
      [judge([signal(), meaning], { quotes: { missing: [quote], unchecked: [] } }), /not on the page/],
      [judge([signal({ observed_at: "2025-10-01" }), meaning]), /older than a year/],
      [judge([signal({ grounding: "pending" }), meaning]), /nobody checked/],
      [judge([signal({ target_node_ids: ["gone"] }), meaning]), /not on the map/],
    ];
    for (const [got, why] of cases) {
      assert.deepEqual(got.ok, []);
      assert.match(got.why, why);
    }
    assert.match(judge([signal()]).why, /nothing says what it changes/);
  });

  it("needs a page and an audience for a new item, but no page for our own notes", () => {
    const node = (more: object) => item("node", { id: "n", title: "N", ...more });
    assert.match(judge([node({})]).why, /no audience/);
    assert.match(judge([node({ visibility: "public" })]).why, /no page/);
    assert.deepEqual(judge([node({ visibility: "internal" })]).ok, ["n"]);
  });

  it("leaves a wider audience, a hidden word and a person's own item to mz", () => {
    const wider = item("node", { id: "shop", visibility: "public", sources: [{ url: "https://example.org" }] });
    assert.match(judge([wider]).why, /more people/);
    assert.match(judge([signal(), meaning], { hidden: () => true }).why, /never-show/);
    const set = [{ id: "shop", human_override: { by: "mz" } }];
    assert.match(judge([item("node", { id: "shop", title: "X" })], { nodes: set }).why, /a person set/);
  });

  it("finds the words around a number that the quote leaves out", () => {
    const page = `${"Some words before it. ".repeat(9)}O orçamento inclui R$ 120 milhões para uma plataforma. ${"More after it. ".repeat(12)}O PL 4.932 segue.`;
    const text = "CVM asks for R$120 million; bill 4,932 goes on";
    const shows = wordsAround(text, "O orçamento inclui", page) ?? "";
    assert.match(shows, /R\$ 120 milhões/);
    assert.deepEqual(numbersNotIn(text, shows), []);
    assert.ok(shows.length < 420);
    assert.equal(wordsAround(text, page, page), undefined);
    assert.equal(wordsAround("It costs 777 euro", "", page), undefined);
  });
});
