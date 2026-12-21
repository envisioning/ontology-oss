import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { stageProposal, triageProposalItem } from "../proposal.js";
import { initOrgRepo } from "../repo.js";
import { ProposalSchema } from "../schemas.js";

function setup() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "map-node-"));
  initOrgRepo(repo);
  const file = path.join(repo, "company-map.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      nodes: [{ id: "a", class: "resource", type: "area", title: "A", summary: "a", source: "x" }],
      links: [],
    }),
  );
  return { repo, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}

const proposal = (values: object[]) =>
  ProposalSchema.parse({
    id: "prop-nodes",
    skill: "test",
    model: "none",
    created_at: new Date().toISOString(),
    rationale: "test",
    items: values.map((value, i) => ({
      item_id: `i${i}`,
      op: "add",
      entity_type: "node",
      path: "company-map.json",
      value,
    })),
  });

const accept = (repo: string, itemId: string) =>
  triageProposalItem(repo, "prop-nodes", { itemId, action: "accept", actor: "test" });

test("an accepted map item joins the map with its links, and an update keeps the rest", () => {
  const { repo, read } = setup();
  stageProposal(
    repo,
    proposal([
      {
        id: "b",
        class: "resource",
        type: "investment",
        title: "B",
        summary: "b -> c",
        part_of: "a",
        links: [{ to: "a", kind: "funds" }],
      },
      { id: "a", summary: "new" },
    ]),
  );
  assert.equal(read().nodes.length, 1);
  accept(repo, "i0");
  accept(repo, "i1");
  const map = read();
  assert.deepEqual(map.links, [{ to: "a", kind: "funds", from: "b" }]);
  assert.equal(map.nodes.length, 2);
  assert.equal(map.nodes[0].summary, "new");
  assert.equal(map.nodes[0].source, "x");
  assert.equal(map.nodes[1].summary, "b → c");
  assert.equal("links" in map.nodes[1], false);
});

test("a map item cannot point at nothing, and a synced map refuses changes", () => {
  const { repo } = setup();
  const base = { class: "resource", type: "t", title: "B", summary: "b" };
  assert.throws(() => stageProposal(repo, proposal([{ id: "b", ...base, part_of: "zz" }])), /not in the map/);
  assert.throws(() => stageProposal(repo, proposal([{ id: "b" }])), /needs class/);
  fs.writeFileSync(path.join(repo, "starlings-live.json"), "{}");
  assert.throws(() => stageProposal(repo, proposal([{ id: "b", ...base }])), /synced from Starlings/);
});
