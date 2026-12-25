import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { resolveOrgRepoDir, runSyncStarlingsSkill } from "../index.js";
import { signalsMrr } from "../skills/starlings-live.js";

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeJson(filePath: string, data: unknown): void {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

describe("sync-starlings skill", () => {
  it("normalizes fromDir data, commits on first run, and is a clean no-op on second identical run", async () => {
    const homeDir = makeTempDir("signals-home-");
    const dumpDir = makeTempDir("starlings-dump-");

    writeJson(path.join(dumpDir, "company-map.json"), {
      organization: "Envisioning",
      teams: ["Research", "Platform"],
      nodes: [{ id: "client-radars", class: "offering", title: "Client radars" }],
      personal_meetings: [{ id: "m-secret", title: "1:1 private" }],
    });

    writeJson(path.join(dumpDir, "licenses.json"), {
      licenses: [
        { id: "lic-2", client: "Beta Corp", active: true, ends_at: "2027-06-01", offering_node: "client-radars" },
        { id: "lic-1", client: "Alpha Corp", active: true, ends_at: "2027-01-15" },
        { id: "lic-3", client: "Expired Inc", active: false, ends_at: "2025-01-01" },
      ],
    });

    writeJson(path.join(dumpDir, "offers.json"), {
      offers: [
        { id: "off-1", title: "Enterprise Radar", status: "open", value_eur: 45000 },
        { id: "off-2", title: "Test Offer QA", status: "open", value_eur: 1 },
        { id: "off-3", title: "Closed Deal", status: "won", value_eur: 30000 },
        {
          id: "off-4",
          title: "Custom Observatory",
          status: "proposal",
          meetings: [{ id: "m-1", note: "should be stripped" }],
        },
      ],
    });

    writeJson(path.join(dumpDir, "funnel.json"), {
      pipeline: { id: "signals", label: "Signals", stages: [{ label: "Demo" }, { label: "Trial" }] },
      leads: [
        {
          id: "lead-1",
          title: "Gamma",
          organization: "Gamma Corp",
          contact_email: "someone@example.com",
          stage: "Trial",
          category: "open",
          responsible: null,
          next_step: { title: "Call", due_at: Date.UTC(2026, 11, 14) },
          stuck: ["no_owner", "overdue"],
        },
      ],
      personal_meetings: [{ id: "m-2" }],
    });

    // Dry run should not create files or commit
    const dry = await runSyncStarlingsSkill({
      orgSlug: "envisioning",
      homeDir,
      fromDir: dumpDir,
      dryRun: true,
    });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.changed, true);
    assert.equal(dry.committed, false);
    assert.equal(fs.existsSync(dry.starlingsLivePath), false);

    // First real run should write files and commit
    const first = await runSyncStarlingsSkill({
      orgSlug: "envisioning",
      homeDir,
      fromDir: dumpDir,
    });
    assert.equal(first.source, "local_dir");
    assert.equal(first.changed, true);
    assert.equal(first.committed, true);
    assert.ok(first.commitSha);
    assert.equal(first.activeLicensesCount, 2);
    assert.equal(first.openOffersCount, 2);

    const repoDir = resolveOrgRepoDir(homeDir, "envisioning");
    const live = JSON.parse(fs.readFileSync(path.join(repoDir, "starlings-live.json"), "utf8"));
    const companyMap = JSON.parse(fs.readFileSync(path.join(repoDir, "company-map.json"), "utf8"));

    // Active licenses sorted by ends_at ascending
    assert.deepEqual(
      live.licenses.map((l: { id: string }) => l.id),
      ["lic-1", "lic-2"],
    );
    // What was bought is an offering on the map, never a guess
    assert.deepEqual(
      live.licenses.map((l: { offering: unknown }) => l.offering),
      [null, { id: "client-radars", title: "Client radars" }],
    );
    // Open offers excluding test rows and closed offers
    assert.deepEqual(
      live.open_offers.map((o: { id: string }) => o.id),
      ["off-1", "off-4"],
    );
    // Meetings never included
    assert.equal("personal_meetings" in companyMap, false);
    assert.equal(JSON.stringify(live).includes("personal_meetings"), false);
    // Leads keep what is needed to act on them, and no contact address
    assert.deepEqual(live.funnel.stages, { Trial: 1 });
    assert.equal(live.leads[0].next_step_due, "2026-12-14");
    assert.deepEqual(live.leads[0].stuck, ["no_owner", "overdue"]);
    assert.equal(JSON.stringify(live).includes("someone@example.com"), false);
    assert.equal("meetings" in live.open_offers[1], false);

    const lastCommitMsg = execFileSync("git", ["log", "-1", "--pretty=%B"], {
      cwd: repoDir,
      encoding: "utf8",
    }).trim();
    assert.equal(lastCommitMsg, "Sync from Starlings\n\nActor: sync-starlings");

    const commitCountAfterFirst = Number(
      execFileSync("git", ["rev-list", "--count", "HEAD"], {
        cwd: repoDir,
        encoding: "utf8",
      }).trim(),
    );

    // Second identical run must be a clean no-op
    const second = await runSyncStarlingsSkill({
      orgSlug: "envisioning",
      homeDir,
      fromDir: dumpDir,
    });
    assert.equal(second.changed, false);
    assert.equal(second.committed, false);
    assert.equal(second.commitSha, null);

    const commitCountAfterSecond = Number(
      execFileSync("git", ["rev-list", "--count", "HEAD"], {
        cwd: repoDir,
        encoding: "utf8",
      }).trim(),
    );
    assert.equal(commitCountAfterSecond, commitCountAfterFirst);
  });

  it("counts the monthly recurring revenue from the dates of the Signals licences", () => {
    const signals = { product: "signals", is_active: true, offering_node: "signals" };
    const rows = signalsMrr(
      {
        licenses: [
          { ...signals, id: "a", amount_eur: 12000, start_date: "2025-11-28", renewal_date: "2026-01-15", is_active: false },
          { ...signals, id: "a2", amount_eur: 24000, start_date: "2026-01-15", renewal_date: "2027-01-15" },
          { ...signals, id: "b", amount_eur: 600, start_date: "2026-02-28", renewal_date: "2027-02-28" },
          { ...signals, id: "later", amount_eur: 9000, start_date: "2026-06-01", renewal_date: "2027-06-01" },
          { ...signals, id: "never", amount_eur: 5000, start_date: "2026-01-01", renewal_date: "2026-01-01", is_active: false },
          { id: "radar", product: "other", amount_eur: 99000, start_date: "2025-01-01", renewal_date: "2027-01-01" },
        ],
      },
      "2026-03-10",
    );
    assert.deepEqual(
      rows.map((r) => [r.as_of, r.value]),
      [["2025-11-30", 1000], ["2025-12-31", 1000], ["2026-01-31", 2000], ["2026-02-28", 2050], ["2026-03-10", 2050]],
    );
    assert.ok(rows.every((r) => r.visibility === "internal" && r.node_id === "signals"));
    assert.deepEqual(signalsMrr({ licenses: [] }, "2026-03-10"), []);
  });
});
