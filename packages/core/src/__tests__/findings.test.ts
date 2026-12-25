import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { FindingsSchema, proofOf, searchRequestFor, topicIdOf } from "../findings.js";

const NOW = new Date("2026-12-23T12:00:00Z");

function mapRepo(shownTo: "client" | "public"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "findings-"));
  const write = (file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(
      path.join(dir, file),
      typeof value === "string" ? value : JSON.stringify(value),
    );
  };
  write("org.json", {
    id: "org:envisioning",
    name: "Envisioning",
    url: "https://www.envisioning.com",
    sector: "research",
    summary: "A research institute",
    updated_at: "2026-12-23T00:00:00Z",
  });
  write(
    "objective.yaml",
    `for: The people who run it\ndecision: Which technology to follow next\npresentable: Every item has a page behind it\nshown_to: ${shownTo}\n`,
  );
  write("company-map.json", {
    nodes: [
      { id: "a", class: "offering", title: "Open radars", visibility: "public" },
      { id: "b", class: "context", title: "Quiet pricing plan", visibility: "internal" },
    ],
    edges: [],
  });
  const challenge = (id: string, title: string, more: object) =>
    write(`challenges/${id}.json`, {
      id,
      title,
      scope: "org-wide",
      description: `Text of ${title}`,
      ...more,
    });
  challenge("chg-1", "Reach more readers", { origin: "outside_in" });
  challenge("chg-2", "Leave the old office", { origin: "internal_context" });
  challenge("chg-3", "Raise the day rate", { origin: "outside_in", visibility: "client" });
  challenge("chg-4", "Hire two analysts", { origin: "outside_in", visibility: "internal" });
  write(
    "watchlists.yaml",
    `watchlists:
  - id: secret-unit
    title: "UNIT-X: foresight tools"
    mandate: "New tools for foresight teams"
    pocket: competition
    target_node_ids: [a]
    sources:
      - { type: feed, name: "News", url: "https://news.example/feed", node_id: a }
      - type: search
        name: "Tools"
        queries: ["foresight tool launch 2026", "envisioning rivals 2026"]
  - id: own
    title: "Own name"
    mandate: "What people write about Envisioning"
    pocket: tech
  - id: plan
    title: "Plan"
    mandate: "Rivals that react to our quiet pricing plan"
    pocket: tech
`,
  );
  write(
    "rejections.jsonl",
    `${JSON.stringify({ at: "2026-12-22T00:00:00Z", actor: "x", entity_type: "signal", title_or_summary: "A tool was sold", reason: "The board already knows" })}\n`,
  );
  return dir;
}

test("a search request holds public words only and never says whose map it is", () => {
  const { request, leftOut } = searchRequestFor(mapRepo("client"), { now: NOW });
  const text = JSON.stringify(request).toLowerCase();
  for (const secret of [
    "old office",
    "day rate",
    "two analysts",
    "quiet pricing",
    "unit-x",
    "secret-unit",
    "node_id",
    "board already knows",
    "org:",
  ])
    assert.ok(!text.includes(secret), `holds "${secret}"`);
  // The name of the format is ours, on every request.
  assert.ok(!text.replaceAll('"envisioning/search-request@1"', "").includes("envisioning"));

  assert.deepEqual(request.goals, ["Reach more readers"]);
  assert.deepEqual(request.skip, []);
  assert.equal(request.topics.length, 1);
  assert.equal(request.topics[0]?.id, topicIdOf("org:envisioning", "secret-unit"));
  assert.deepEqual(request.topics[0]?.sources[1], {
    type: "search",
    name: "Tools",
    queries: ["foresight tool launch 2026"],
    undated: false,
  });
  assert.equal(leftOut.length, 7);
});

test("a public map may say its own name, never what is not public", () => {
  const { request } = searchRequestFor(mapRepo("public"), { now: NOW });
  assert.deepEqual(
    request.topics.map((t) => t.looking_for),
    ["New tools for foresight teams", "What people write about Envisioning"],
  );
  assert.deepEqual(request.goals, ["Reach more readers"]);
  assert.deepEqual(request.skip, ["A tool was sold"]);
});

test("a finding without a date or a quote is valid, and proves nothing yet", () => {
  const { findings } = FindingsSchema.parse({
    format: "envisioning/findings@1",
    engine: { name: "signals", run: "session-1" },
    at: "2026-12-23T12:00:00Z",
    findings: [
      {
        id: "a",
        title: "A tool was launched",
        summary: "It was launched.",
        sources: [{ url: "https://news.example/a", verdict: "supports" }],
      },
      {
        id: "b",
        title: "A tool was launched",
        summary: "It was launched.",
        sources: [
          {
            url: "https://news.example/b",
            verdict: "supports",
            published_at: "2026-12-20",
            quote: "Today the tool was launched for all teams.",
          },
        ],
      },
    ],
  });
  assert.deepEqual(
    findings.map((f) => proofOf(f).length),
    [0, 1],
  );
});
