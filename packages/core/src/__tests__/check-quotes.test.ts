import assert from "node:assert/strict";
import { test } from "node:test";
import { SignalSchema } from "../schemas.js";
import { plainText } from "../skills/collect-signals.js";
import { judgeQuotes, quoteMatches } from "../skills/check-quotes.js";

const page =
  "On Tuesday the court ruled that the operator may refuse the connection, because the grid is full.";

test("the words of the page are a quote, a summary of them is not", () => {
  assert.ok(quoteMatches("the operator may refuse the connection", [page]));
  assert.ok(quoteMatches("The court ruled … “because the grid is full”", [page]));
  assert.ok(!quoteMatches("because the grid is full … the court ruled", [page]));
  assert.ok(!quoteMatches("Court upholds refusal of the connection", [page]));
  assert.ok(!quoteMatches("…", [page]));
});

test("a quote counts only after somebody looked it up, and again after it changed", () => {
  const url = "https://example.org/ruling";
  const signal = (excerpt: string) =>
    SignalSchema.parse({
      id: "sig-a",
      title: "a",
      summary: "a",
      observed_at: "2026-12-01",
      sources: [{ url, excerpt }],
    });
  const line = { signal_id: "sig-a", url, quote: "ca978112ca1b", at: "2026-12-22" }; // of "a"
  const count = (
    s: ReturnType<typeof signal>,
    state: "found" | "missing" | "read",
    note?: string,
  ) => {
    const j = judgeQuotes([s], [{ ...line, state, note }]);
    return [j.missing.length, j.unchecked.length];
  };
  assert.deepEqual(count(signal("a"), "found"), [0, 0]);
  assert.deepEqual(count(signal("a"), "missing"), [1, 0]);
  assert.deepEqual(count(signal("b"), "found"), [0, 1]);
  assert.deepEqual(count(signal("a"), "read"), [0, 1], "read needs a note");
  assert.deepEqual(count(signal("a"), "read", "Opened in a browser"), [0, 0]);
});

test("an accent written as an entity is the same word", () => {
  assert.equal(plainText("<p>Avil&eacute;s, &Uuml;ber &ntilde;</p>"), "Avilés, Über ñ");
});
