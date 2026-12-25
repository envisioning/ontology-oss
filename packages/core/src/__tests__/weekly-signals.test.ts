import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import YAML from "yaml";
import { createSampleRegistry } from "../registry.js";
import { commitRepoChanges, initOrgRepo, loadOrgRepo, writeJsonFile } from "../repo.js";
import { OrganizationSchema } from "../schemas.js";
import { numbersNotIn } from "../skills/collect-signals.js";
import { writableFrom } from "../skills/explain-signals.js";
import {
  acceptCollected,
  collectedItems,
  collectedWaiting,
  runWeeklySignals,
  unpublishedChanges,
  weeklyMail,
} from "../skills/weekly-signals.js";

const today = new Date().toISOString().slice(0, 10);
const FILLER =
  "The rest of the page gives details that a reader needs to follow the event. ".repeat(5);
let base = "";
const server = http.createServer((req, res) => {
  const page = /^\/p(\d+)$/.exec(req.url ?? "");
  if (page)
    return res.end(`<p>Company ${page[1]} opened a new plant near the coast today. ${FILLER}</p>`);
  const feed = /^\/feed(\d+)$/.exec(req.url ?? "");
  if (!feed) return res.writeHead(500).end();
  const items = Array.from({ length: Number(feed[1]) }, (_, n) => n + 1).map(
    (n) =>
      `<item><title>Company ${"abcdefghijklmnopqrstuvwxyz"[n]} opens a plant</title><link>${base}/p${n}</link><pubDate>${today}</pubDate></item>`,
  );
  res.end(`<rss>${items.join("")}</rss>`);
});
before(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" });

/** A home with one org repo per entry, each with the feeds named by their number of items */
function homeWith(
  orgs: Record<string, { feeds?: string[]; accepted?: boolean; language?: string }>,
) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "weekly-"));
  for (const [slug, { feeds = [], accepted = true, language }] of Object.entries(orgs)) {
    const repo = path.join(home, "orgs", `org-${slug}`);
    const org = OrganizationSchema.parse({
      id: `org:${slug}`,
      name: slug,
      url: "https://example.org",
      sector: "test",
      summary:
        "The company sells the parts that are made in the plants of the region to all of its customers.",
      language,
      updated_at: new Date().toISOString(),
    });
    initOrgRepo(repo, accepted ? org : undefined);
    writeJsonFile(path.join(repo, "company-map.json"), {
      nodes: [
        { id: "secret", class: "offering", title: "Secret plan", visibility: "internal" },
        { id: "parts", class: "offering", title: "Parts" },
      ],
      links: [],
    });
    const sources = feeds.map((f, n) => ({ type: "feed", name: `Feed ${n}`, url: `${base}/${f}` }));
    if (feeds.length)
      fs.writeFileSync(
        path.join(repo, "watchlists.yaml"),
        YAML.stringify({
          watchlists: [{ id: "w", title: "W", mandate: "Plants", pocket: "events", sources }],
        }),
      );
    commitRepoChanges(repo, "map");
  }
  return home;
}
const weekly = (homeDir: string, more = {}) =>
  runWeeklySignals({
    homeDir,
    registry: createSampleRegistry(),
    modelSpec: "mock:claude",
    sync: false,
    ...more,
  });
const repoOf = (home: string, slug: string) => path.join(home, "orgs", `org-${slug}`);

test("every org repo is covered, and a broken map or source does not stop the others", async () => {
  const home = homeWith({
    a: { feeds: ["feed1"] },
    b: { feeds: ["broken", "feed1"] },
    c: { feeds: ["feed1"] },
    d: { accepted: false },
    e: {},
  });
  fs.writeFileSync(path.join(repoOf(home, "a"), "org.json"), "{");
  const { maps } = await weekly(home);
  assert.deepEqual(
    maps.map((m) => [m.org, m.status, m.staged]),
    [
      ["a", "failed", 0],
      ["b", "ok", 1],
      ["c", "ok", 1],
      ["d", "skipped", 0],
      ["e", "ok", 0],
    ],
  );
  assert.deepEqual(maps[1]?.failures, ["Feed 0: HTTP 500"]);
  assert.match(maps[3]?.reason ?? "", /waits for review/);
  assert.match(maps[4]?.reason ?? "", /no watchlist/);
  const mail = weeklyMail({
    at: new Date().toISOString(),
    model: "m",
    calls: 0,
    pages_read: 0,
    tokens: 0,
    failures: [],
    maps,
  });
  assert.ok(mail.text.startsWith("Failed\n- a: "));
  assert.match(mail.subject, /0 signals on 0 maps, 2 failed/);
});

test("a second run proposes nothing again and calls no model for it", async () => {
  const home = homeWith({ a: { feeds: ["feed3"] } });
  const first = await weekly(home);
  assert.equal(first.maps[0]?.staged, 3);
  const second = await weekly(home);
  assert.deepEqual(
    [second.maps[0]?.staged, second.maps[0]?.waiting.length, second.calls],
    [0, 3, 0],
  );
  // Accepts nothing by itself
  assert.equal(loadOrgRepo(repoOf(home, "a")).signals.length, 0);
  // Every signal comes with what it means, and never from an internal item
  const items = loadOrgRepo(repoOf(home, "a")).proposals.flatMap((p) => p.items);
  assert.equal(items.filter((i) => i.entity_type === "implication").length, 3);
  assert.ok(items.every((i) => !JSON.stringify(i.value).includes("secret")));
});

test("the reader passes on what it read, and still accepts nothing", async () => {
  const home = homeWith({ a: { feeds: ["feed3"] } });
  const { maps } = await weekly(home, { review: true });
  const map = maps[0];
  assert.deepEqual([map?.staged, map?.read?.length, map?.left_out], [3, 3, []]);
  assert.equal(map?.waiting.length, 3);
  assert.equal(loadOrgRepo(repoOf(home, "a")).signals.length, 0);
});

test("at most five new ones a week, and none while ten wait", async () => {
  // Three from one source at most, so four sources are needed to go over the limit
  const home = homeWith({
    a: { feeds: ["feed4", "feed8", "feed12", "feed16", "feed20", "feed24"] },
  });
  const staged = [];
  let last = await weekly(home);
  staged.push(last.maps[0]?.staged);
  last = await weekly(home);
  staged.push(last.maps[0]?.staged);
  last = await weekly(home);
  assert.deepEqual(staged, [5, 5]);
  assert.equal(last.maps[0]?.status, "skipped");
  assert.equal(last.calls, 0);
  assert.match(weeklyMail(last).text, /10 signals are held/);
});

test("the limits of a map and of the run hold", async () => {
  const home = homeWith({ a: { feeds: ["feed3"] }, b: { feeds: ["feed3"] } });
  const pages = await weekly(home, { mapLimits: { calls: 25, pages: 2 } });
  assert.deepEqual(
    pages.maps.map((m) => [m.pages_read, m.staged]),
    [
      [2, 2],
      [2, 2],
    ],
  );
  const again = homeWith({ a: { feeds: ["feed3"] }, b: { feeds: ["feed3"] } });
  const calls = await weekly(again, { runLimits: { calls: 3, pages: 99 } });
  assert.equal(calls.calls, 3);
  assert.equal(calls.maps[1]?.status, "failed");
  assert.match(calls.maps[1]?.failures[0] ?? "", /limit of 3 model calls/);
  // Nothing was lost: the next run takes it
  assert.equal((await weekly(again)).maps[1]?.staged, 3);
});

test("staged texts get the second language of the map", async () => {
  const home = homeWith({ a: { feeds: ["feed1"], language: "et" } });
  await weekly(home);
  const words = JSON.parse(
    fs.readFileSync(path.join(repoOf(home, "a"), "translations/et.json"), "utf8"),
  );
  assert.equal(words["Company b opens a plant"], "et: Company b opens a plant");
});

test("accept takes all, or all except the named ones, which are remembered", async () => {
  const home = homeWith({ a: { feeds: ["feed3"] } });
  await weekly(home);
  const repo = repoOf(home, "a");
  const [out] = collectedWaiting(loadOrgRepo(repo));
  assert.ok(out);
  assert.throws(
    () => acceptCollected(repo, { except: ["sig-none"], actor: "mz" }),
    /Nothing was changed/,
  );
  const { accepted, dismissed } = acceptCollected(repo, { except: [out.id], actor: "mz" });
  assert.deepEqual([accepted.length, dismissed.length], [2, 1]);
  const after = loadOrgRepo(repo);
  assert.deepEqual(
    [after.signals.length, after.implications.length, after.rejections.length],
    [2, 2, 1],
  );
  assert.equal(collectedWaiting(after).length, 0);
  assert.equal(git(repo, "status", "--porcelain"), "");
  assert.equal((await weekly(home)).maps[0]?.staged, 0);
});

test("work goes to the remote on top of what others pushed; uncommitted work is left alone", async () => {
  const home = homeWith({ a: { feeds: ["feed1"] }, b: { feeds: ["feed1"] } });
  const repo = repoOf(home, "a");
  const remote = path.join(home, "remote.git");
  git(home, "clone", "-q", "--bare", repo, remote);
  git(repo, "remote", "add", "origin", remote);
  const other = path.join(home, "other");
  git(home, "clone", "-q", remote, other);
  fs.appendFileSync(path.join(other, "note.md"), "theirs");
  git(other, "add", ".");
  git(other, "-c", "user.name=o", "-c", "user.email=o@o", "commit", "-qm", "theirs");
  git(other, "push", "-q", "origin", "HEAD:main");
  fs.writeFileSync(path.join(repoOf(home, "b"), "draft.md"), "not committed");

  const { maps } = await weekly(home, { sync: true });
  assert.deepEqual(maps[0]?.failures, []);
  assert.equal(git(repo, "rev-parse", "HEAD"), git(remote, "rev-parse", "main"));
  assert.ok(fs.existsSync(path.join(repo, "note.md")));
  assert.match(maps[1]?.failures[0] ?? "", /uncommitted changes/);
});

test("the publish guard names every change that is not a collected signal", async () => {
  const home = homeWith({ a: { feeds: ["feed1"] } });
  await weekly(home);
  const items = collectedItems(loadOrgRepo(repoOf(home, "a")));
  const waiting = items.find((i) => String(i.id).startsWith("sig-"));
  const sig = waiting?.id;
  const live = {
    edition: "client",
    org: { name: "a" },
    built_at: "1",
    signals: [{ id: "sig-1", title: "x" }],
    translations: { et: { x: "y" } },
  };
  const next = {
    ...live,
    built_at: "2",
    signals: [
      { title: "x", id: "sig-1" },
      { id: sig, title: "new" },
    ],
    translations: { et: { x: "y", new: "uus" } },
  };
  assert.deepEqual(unpublishedChanges(live, next, items), []);
  // Before the accept, a map that only we read already holds the translation of a waiting signal.
  const early = { ...live, translations: { et: { x: "y", [String(waiting?.title)]: "uus" } } };
  assert.deepEqual(unpublishedChanges(live, early, items), []);
  assert.deepEqual(
    unpublishedChanges(
      live,
      { ...next, edition: "full", org: { name: "b" }, brand_new: 1, signals: [{ id: "sig-2" }] },
      items,
    ),
    [
      "readers: client edition becomes full",
      "org changed",
      "brand_new changed",
      "signals added: sig-2",
      "signals removed: sig-1",
      'translation added: et "new"',
    ],
  );
});

test("a number has to be on the page", () => {
  const page = "In 2026 it added 1,500 MW on 14 December, up 12.5 percent.";
  assert.deepEqual(numbersNotIn("1500 MW and 12.5 percent on 2026-12-14, in 3 plants", page), []);
  assert.deepEqual(numbersNotIn("75 MW", page), ["75"]);
});

test("a map that others read keeps our notes out of the prompt", () => {
  const home = homeWith({ a: {} });
  const repo = repoOf(home, "a");
  assert.deepEqual(
    writableFrom(repo, []).nodes.map((n) => n.id),
    ["parts"],
  );
  fs.writeFileSync(
    path.join(repo, "objective.yaml"),
    "for: only the team here\ndecision: what to do next week\npresentable: when it is ready\nshown_to: us\n",
  );
  assert.equal(writableFrom(repo, []).nodes.length, 2);
});
