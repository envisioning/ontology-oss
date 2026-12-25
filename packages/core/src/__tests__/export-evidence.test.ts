import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveOrgRepoDir } from "../paths.js";
import { initOrgRepo, writeJsonFile } from "../repo.js";
import { OrganizationSchema, SignalSchema } from "../schemas.js";
import { exportEvidence } from "../skills/export-evidence.js";

test("evidence holds only what the page says, from verified signals that are not a competitor's move", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "evidence-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = resolveOrgRepoDir(home, "envisioning");
  initOrgRepo(
    dir,
    OrganizationSchema.parse({
      id: "org:envisioning",
      name: "Envisioning",
      summary: "Sells power",
      url: "https://www.envisioning.com",
      sector: "Energy",
      updated_at: "2026-12-22",
    }),
  );
  const add = (n: number, over: object) => {
    const signal = SignalSchema.parse({
      id: `sig-${n}`,
      pocket: "tech",
      title: "Envisioning must react",
      summary: "This matters to Envisioning",
      observed_at: "2026-12-14",
      grounding: "verified",
      sources: [
        {
          url: `https://www.a.example/${n}`,
          title: "Page",
          excerpt: "A battery opened.",
          reachability: "reachable",
        },
      ],
      ...over,
    });
    writeJsonFile(path.join(dir, "signals", `sig-${n}.json`), signal);
  };
  add(1, {});
  add(2, { pocket: "competition" });
  add(3, { grounding: "pending" });
  add(4, { observed_at: "2026-09" });
  const { items } = exportEvidence(home);
  assert.deepEqual(items, [
    {
      url: "https://www.a.example/1",
      publisher: "a.example",
      title: "Page",
      summary: "A battery opened.",
      date: "2026-12-14",
    },
  ]);
});
