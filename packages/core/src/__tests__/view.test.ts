import { trackOf } from "../track.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyMapNode } from "../company-map.js";
import { type Brief, SignalSchema, ViewSchema } from "../schemas.js";
import { cardFile, photosOf, renderView, renderViewPages, viewAssets, viewCards, viewIssues, viewPage } from "../view.js";

const signal = (over = {}) =>
  SignalSchema.parse({
    id: "sig-a", title: "A <b>", summary: "What", observed_at: "2026-12-01", grounding: "verified", target_node_ids: ["secret-node"],
    sources: [{ url: "https://www.example.org/a", title: "Page" }], ...over,
  });
const node = (over = {}) =>
  ({ id: "idea", title: "Idea", summary: "Text", visibility: "public", sources: [{ url: "https://www.example.org/i" }], ...over }) as unknown as CompanyMapNode;
const view = (over = {}) =>
  ViewSchema.parse({
    id: "viw-x", title: "T", intro: "I", language: "pt",
    slices: [{ title: "S", changes: [{ signal_id: "sig-a", matters: "M" }], ideas: [{ node_id: "idea" }] }], ...over,
  });
const codes = (v = view(), s = [signal()], n = [node()]) => viewIssues({ signals: s, views: [v] }, n).map((i) => `${i.severity} ${i.code}`);

test("a view holds only verified signals and public items with a page behind them", () => {
  assert.deepEqual(codes(), []);
  assert.deepEqual(codes(view(), [signal()], [node({ visibility: "client" })]), ["error view_private_item"]);
  assert.deepEqual(codes(view(), [signal()], [node({ sources: [] })]), ["error view_private_item"]);
  assert.deepEqual(codes(view(), []), ["warning view_missing_item"]);
  assert.deepEqual(codes(view({ status: "released", released_by: "A", released_at: "2026-12-22T10:00:00Z" }), []), ["error view_missing_item"]);
  assert.deepEqual(codes(view({ status: "released" })), ["error view_without_release"]);
});

test("what is private or no longer verified is not on the page, also when the view names it", () => {
  const page = viewPage(view(), [signal({ grounding: "rejected" })], [node({ visibility: "internal" })]);
  assert.deepEqual([page.slices[0]!.changes, page.slices[0]!.ideas], [[], []]);
});

test("on a radar every change has a ring, a size and a link to its text", () => {
  const radar = { stage: { label: "Stage", steps: ["Done", "Open"] }, reach: { label: "Reach", steps: ["City", "Country"] } };
  const placed = view({ radar, slices: [{ title: "S", changes: [{ signal_id: "sig-a", matters: "M", stage: "Open", reach: "City" }] }] });
  assert.deepEqual(codes(placed), []);
  assert.deepEqual(codes(view({ radar })), ["error view_off_radar"]);
  const html = renderView(viewPage(placed, [signal()], [node()], ["#fff000"]));
  assert.match(html, /<a href="#m1"[^>]*class="dot d1"/);
  assert.match(html, /<article id="m1"/);
  assert.match(html, /#fff000/);
});

test("the page has no ids of the map, is escaped, and says when it is a draft", () => {
  const html = renderView(viewPage(view(), [signal()], [node()]));
  assert.doesNotMatch(html, /sig-a|secret-node|viw-x/);
  assert.match(html, /A &lt;b&gt;/);
  assert.match(html, /Rascunho/);
});

test("a photo comes from a page of its signal, and only the photos on the page can be fetched", () => {
  const with_ = (page: string) => view({ slices: [{ title: "S", changes: [{ signal_id: "sig-a", matters: "M", place: "Belém, PA", photo: { url: "https://img.example.org/p.jpg", page } }] }] });
  assert.deepEqual(codes(with_("https://other.example.org/")), ["error view_photo_without_page"]);
  const page = viewPage(with_("https://www.example.org/a"), [signal()], []);
  const { photos, hosts } = viewAssets([page]);
  assert.deepEqual([Object.values(photos), hosts], [["https://img.example.org/p.jpg"], ["example.org"]]);
  const html = renderView(page, { base: "/x/" });
  assert.match(html, new RegExp(`src="/x/photo/${Object.keys(photos)[0]}"`));
  assert.match(html, /src="\/x\/icon\/example\.org"/);
  assert.doesNotMatch(html, /img\.example\.org/);
  assert.match(html, /Belém, PA/);
  const [source] = page.slices[0]!.changes[0]!.sources;
  source!.title = "Example: The headline";
  assert.match(renderView(page), /<b>The headline<\/b><small>Example<\/small>/);
});

test("a view that follows its changes shows when, where and against what, and never an id", () => {
  const claim = { title: "Claim", text: "Text", signal_ids: ["sig-a", "sig-b"], against: { text: "But", sources: [{ url: "https://against.example/x", title: "Other" }] } };
  const two = view({ sightings: true, claim, slices: [{ title: "S", changes: [{ signal_id: "sig-a", matters: "M" }, { signal_id: "sig-b", matters: "M" }] }] });
  const signals = [signal(), signal({ id: "sig-b", title: "B" })];
  assert.deepEqual(codes(two, signals), []);
  assert.deepEqual(codes(view({ claim }), signals), ["error view_claim_without_card"]);
  const at = { signal_id: "sig-a", title: "Seen", quote: "q", added_at: "2026-12-22" };
  const page = viewPage(two, signals, [], [], {
    now: new Date("2026-12-22T12:00:00Z"),
    sightings: [
      { ...at, url: "https://one.example/1", date: "2026-11-01", place: "PA", stance: "seen" },
      { ...at, url: "https://two.example/2", date: "2026-12-01", place: "CE", stance: "against" },
      { ...at, url: "https://old.example/3", date: "2025-01-01", place: "SP", stance: "seen" },
    ],
  });
  const [a, b] = page.slices[0]!.changes;
  assert.deepEqual([a!.movement, a!.single, a!.seen!.length, b!.movement, b!.single], ["contested", false, 2, "quiet", true]);
  const html = renderView(page);
  assert.match(html, /Contestado/);
  assert.match(html, /Só uma fonte/);
  assert.match(html, /O que pesa contra/);
  assert.doesNotMatch(html, /old\.example|sig-/);
  assert.ok(viewAssets([page]).hosts.includes("against.example"));
});

test("strength is on the page only when the view asks for it", () => {
  const half = { from: "2026-06-22", to: "2026-12-20" };
  const strength = {
    measured_at: "2026-12-22", recent: half, before: half, newsrooms: 30, places: 20, stories: { recent: 12000, before: 11000 },
    tracks: [{ id: "trk-a", name: "Corridas", trend: "rising" as const, recent: 40, before: 10, ratio: 3.9, low: 2, high: 7, newsrooms: 9, places: 6, series: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], pages: [{ url: "https://p.example/1", title: "P", date: "2026-12-01", newsroom: "N" }] }],
  };
  assert.doesNotMatch(renderView(viewPage(view(), [signal()], [], [], { strength })), /Ganhando força/);
  const page = viewPage(view({ strength: true }), [signal()], [], [], { strength });
  const html = renderView(page);
  assert.match(html, /Ganhando força/);
  assert.match(html, /3,9×/);
  assert.match(html, /12\.000 matérias/);
  assert.doesNotMatch(html, /trk-/);
  assert.ok(viewAssets([page]).hosts.includes("p.example"));
});

test("with an address for every slice, each one is a page, and the first page leads to them", () => {
  const two = (over = {}) => view({ slices: [{ id: "women", title: "Women", changes: [{ signal_id: "sig-a", matters: "M" }], ...over }, { id: "north", title: "North", changes: [] }] });
  const pages = renderViewPages(viewPage(two(), [signal()], []), { root: "/m/views/x", base: "/m/" });
  assert.deepEqual([...pages.keys()], ["", "women", "north", "sources"]);
  assert.match(pages.get("")!, /href="\/m\/views\/x\/women"/);
  assert.doesNotMatch(pages.get("")!, /<article/);
  assert.match(pages.get("women")!, /<article id="m1"/);
  assert.match(pages.get("sources")!, /https:\/\/example\.org/);
  assert.deepEqual(codes(two()), []);
  assert.deepEqual(codes(two({ id: undefined })), ["error view_half_pages"]);
  assert.deepEqual(codes(two({ id: "north" })), ["error view_same_address"]);
  assert.throws(() => two({ id: "sources" }));
});

test("the briefs for the readers of a slice are its issues, and only a sent public one is on a released view", () => {
  const brief = (over = {}) => ({ id: "brf-2027-01-retail", title: "Issue", date: "2027-01", language: "de", audience_ids: ["idea"], items: [], status: "draft", ...over }) as unknown as Brief;
  const of = (status: "draft" | "released", b: Brief) =>
    viewPage(view({ status, slices: [{ id: "retail", audience_id: "idea", title: "Retail" }] }), [], [node()], [], { briefs: [b] }).slices[0]!.issues!.map((i) => i.path);
  assert.deepEqual(of("draft", brief()), ["briefs/retail/2027-01"]);
  assert.deepEqual(of("released", brief()), []);
  assert.deepEqual(of("released", brief({ status: "sent" })), []);
  assert.deepEqual(of("released", brief({ status: "sent", visibility: "public" })), ["briefs/retail/2027-01"]);
});

test("a page of our own map carries our offer and a share image, and the page of a client does not carry the offer", () => {
  const half = { from: "2026-06-22", to: "2026-12-20" };
  const track = (name: string) => ({ id: `trk-${name}`, name, trend: "rising" as const, recent: 40, before: 10, ratio: 3.9, low: 2, high: 7, newsrooms: 9, places: 6, series: [1, 2, 3], pages: [] });
  const strength = {
    measured_at: "2026-12-22", recent: half, before: half, newsrooms: 30, places: 20, stories: { recent: 12000, before: 11000 },
    tracks: [track("Frevo"), track("Maracatu")],
    relations: [{ a: "Frevo", b: "Maracatu", stories: 18, newsrooms: 10, times: 20.2, page: { url: "https://p.example/2", title: "P", date: "2026-12-01", newsroom: "N" } }],
  };
  const page = viewPage(view({ status: "released", strength: true, slices: [{ id: "north", title: "North", changes: [] }] }), [signal()], [], [], { strength });
  const images = new Map([...viewCards(page).keys()].map((k) => [k, "v1"]));
  const root = "/open/m/x";
  const ours = renderViewPages(page, { root, ours: true, origin: "https://maps.example", images, follow: "open/m/x" });
  assert.deepEqual([...images.keys()].sort(), [...ours.keys()].sort());
  for (const [path, html] of ours) {
    assert.match(html, /class="offer"><b class="sign"/);
    assert.match(html, /href="#subscribe"/);
    assert.match(html, /<section[^>]* id="subscribe"/);
    assert.ok(html.includes(`<meta property="og:image" content="https://maps.example${root}/${cardFile(path)}?v=v1">`));
  }
  assert.match(ours.get("relations")!, /<line class="t0 t1"/);
  assert.match(ours.get("relations")!, /https:\/\/p\.example\/2/);
  for (const html of renderViewPages(page, { root }).values()) {
    assert.doesNotMatch(html, /class="offer"/);
    assert.doesNotMatch(html, /og:image/);
  }
});

test("a signal has the photo that a view chose, and only from a page it cites", () => {
  const photo = { url: "https://example.org/a.jpg", page: signal().sources[0]!.url };
  const views = (p: typeof photo) => [view({ slices: [{ title: "S", changes: [{ signal_id: "sig-a", matters: "M", photo: p }] }] })];
  const found = photosOf({ views: views(photo), signals: [signal()] }).get("sig-a")!;
  assert.equal(found.page, photo.page);
  assert.deepEqual(viewAssets([], [{ photo: found }]).photos, { [found.key]: photo.url });
  assert.equal(photosOf({ views: views({ ...photo, page: "https://elsewhere.example/" }), signals: [signal()] }).size, 0);
});

test("the line on a signal is of its narrowest subject with enough stories", () => {
  const t = (name: string, trend: string, recent: number, signal_ids: string[]) => ({ name, trend, recent, signal_ids });
  const tracks = [t("wide", "steady", 90, ["a", "b", "c"]), t("narrow", "steady", 40, ["a"]), t("thin", "few", 2, ["a", "d"])];
  assert.equal(trackOf("a", tracks)?.name, "narrow");
  assert.equal(trackOf("b", tracks)?.name, "wide");
  assert.equal(trackOf("d", tracks)?.name, "thin");
  assert.equal(trackOf("x", tracks), undefined);
});

test("the subjects stand in a second row, only on the front page and on a subject", () => {
  const strength = {
    measured_at: "2026-12-22", recent: { from: "2026-06-22", to: "2026-12-20" }, before: { from: "2025-06-23", to: "2025-12-21" },
    newsrooms: 30, places: 20, stories: { recent: 12000, before: 11000 },
    tracks: [{ id: "trk-f", name: "Frevo", signal_ids: [signal().id], trend: "steady" as const, recent: 40, before: 10, ratio: 3.9, low: 2, high: 7, newsrooms: 9, places: 6, series: [1, 2, 3], pages: [] }],
  };
  const page = viewPage(view({ strength: true, slices: [{ id: "north", title: "North", changes: [{ signal_id: signal().id, matters: "It counts." }] }] }), [signal()], [], [], { strength });
  const pages = renderViewPages(page, { root: "/x" });
  assert.match(pages.get("north")!, /aria-current="true"[\s\S]*<nav class="subjects"[\s\S]*aria-current="page"/);
  assert.match(pages.get("north")!, /class="measured"><b>[^<]*: Frevo<\/b><svg/);
  assert.match(pages.get("")!, /class="subjects"/);
  assert.doesNotMatch(pages.get("trends")!, /class="subjects"/);
  // Only who may open the map gets a way into it, and only then a page names an id.
  assert.doesNotMatch(pages.get("north")!, /signals\?subject|\/node\//);
  const open = renderViewPages(page, { root: "/x", map: "/m/" }).get("north")!;
  assert.match(open, /href="\/m\/signals\?subject=north"/);
  assert.ok(open.includes(`href="/m/signals/node/${signal().id}"`));
});
