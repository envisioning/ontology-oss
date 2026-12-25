import assert from "node:assert/strict";
import { test } from "node:test";
import { briefCandidates, briefIssues, briefPages, briefPath, renderBrief } from "../brief.js";
import type { OrgRepoSnapshot } from "../repo.js";
import { BriefSchema, ImplicationSchema, SignalSchema, UpcomingSchema } from "../schemas.js";

const signal = (id: string, observed_at: string, over = {}) =>
  SignalSchema.parse({
    id, title: id, summary: id, observed_at, grounding: "verified", target_node_ids: ["shops", id],
    sources: [{ url: "https://www.example.org/a?b=1&c=2", title: "A <page>" }], ...over,
  });
const implication = (signal_id: string, target: string) =>
  ImplicationSchema.parse({
    id: signal_id.replace("sig-", "imp-"), signal_id, target_node_ids: [target], direction: "opportunity",
    impact_summary: "x", time_horizon: "0-12m", confidence: "high", status: "accepted",
  });
const brief = (over = {}) =>
  BriefSchema.parse({
    id: "brf-2027-01-shops", title: "Shops & more", date: "2027-01-12", language: "de", audience_ids: ["shops"],
    items: [{ signal_ids: ["sig-new"], title: "T", what: "W", means: "M", action: "A", by: "2027-02-15" }], ...over,
  });
const snap = (over: Partial<OrgRepoSnapshot> = {}) =>
  ({
    signals: [
      signal("sig-new", "2026-12-20"), signal("sig-dated", "2026-12-01"), signal("sig-old", "2026-01-01"),
      signal("sig-other", "2026-12-20"), signal("sig-open", "2026-12-20", { grounding: "pending" }),
    ],
    implications: [
      implication("sig-new", "shops"), implication("sig-dated", "shops"), implication("sig-old", "shops"),
      implication("sig-other", "hotels"), implication("sig-open", "shops"),
    ],
    upcoming: [UpcomingSchema.parse({ id: "upc-a", date: "2027-05", title: "a", why: "a", target_node_ids: ["sig-dated", "shops"] })],
    briefs: [],
    ...over,
  }) as unknown as OrgRepoSnapshot;
const codes = (s: OrgRepoSnapshot) => briefIssues(s, new Set(["shops"])).map((i) => i.code);

test("candidates are recent, verified, explained for this reader and not told before; a date ahead goes first", () => {
  const ids = (s: OrgRepoSnapshot) => briefCandidates(s, "shops", { today: "2026-12-22" }).map((c) => c.signal.id);
  assert.deepEqual(ids(snap()), ["sig-dated", "sig-new"]);
  assert.deepEqual(ids(snap({ briefs: [brief()] })), ["sig-dated"]);
});

test("a brief must rest on verified items of the map and a date that is still ahead", () => {
  assert.deepEqual(codes(snap({ briefs: [brief()] })), []);
  const item = brief().items[0]!;
  assert.deepEqual(codes(snap({ briefs: [brief({ audience_ids: ["nobody"] })] })), ["brief_missing_item"]);
  assert.deepEqual(codes(snap({ briefs: [brief({ items: [{ ...item, signal_ids: ["sig-open"] }] })] })), ["brief_unverified_signal"]);
  assert.deepEqual(codes(snap({ briefs: [brief({ items: [{ ...item, implication_id: "imp-old" }] })] })), ["brief_wrong_implication"]);
  assert.deepEqual(codes(snap({ briefs: [brief({ items: [{ ...item, by: "2026-12" }] })] })), ["brief_date_passed"]);
  assert.deepEqual(codes(snap({ briefs: [brief({ status: "sent" })] })), ["brief_without_approval"]);
  assert.deepEqual(codes(snap({ briefs: [brief({ id: "brf-2026-12-22-shops", date: "2026-12-22" }), brief()] })), ["brief_repeats_signal"]);
});

test("the page is in the brief's language, escaped, with a source, and says when it is a draft", () => {
  const html = renderBrief(brief(), snap());
  assert.match(html, /lang="de"/);
  assert.match(html, /Shops &amp; more/);
  assert.match(html, /Bis 2027-02-15/);
  assert.match(html, /a\?b=1&amp;c=2/);
  assert.match(html, /A &lt;page&gt;/);
  assert.match(html, /Entwurf/);
  assert.doesNotMatch(renderBrief(brief({ status: "approved" }), snap()), /Entwurf/);
});

test("a permalink names the readers, then the issue, and every level is a page", () => {
  assert.equal(briefPath("brf-2027-01-retail"), "briefs/retail/2027-01");
  assert.equal(briefPath("brf-2027-01-12-real-estate"), "briefs/real-estate/2027-01-12");
  assert.throws(() => brief({ id: "brf-first-one" }));
  const briefs = [brief(), brief({ id: "brf-2026-12-22-shops", date: "2026-12-22" }), brief({ id: "brf-2027-01-hotels" })];
  const pages = briefPages({ org: { name: "Us & co" }, signals: snap().signals, briefs }, "/us/");
  assert.deepEqual([...pages.keys()].sort(), [
    "briefs", "briefs/hotels", "briefs/hotels/2027-01", "briefs/shops", "briefs/shops/2026-12-22", "briefs/shops/2027-01",
  ]);
  const shops = pages.get("briefs/shops")!;
  assert.ok(shops.indexOf("/us/briefs/shops/2027-01") < shops.indexOf("/us/briefs/shops/2026-12-22"));
  assert.doesNotMatch(shops, /hotels/);
  assert.match(pages.get("briefs/shops/2027-01")!, /href="\/us\/briefs\/shops"/);
  assert.equal(briefPages({ signals: [] }, "/us/").size, 0);
});
