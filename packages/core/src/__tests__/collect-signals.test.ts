import assert from "node:assert/strict";
import test from "node:test";
import {
  parseChangelog,
  parseFeedItems,
  parseSitemapItems,
  plainText,
  publishedOn,
  quoteIsOnPage,
} from "../skills/collect-signals.js";

test("feed items: RSS with CDATA, Atom links, undated items left out", () => {
  const rss =
    "<rss><item><title><![CDATA[A &amp; B]]></title><link>https://a.example/x</link><pubDate>Fri, 18 Dec 2026 00:00:00 GMT</pubDate><description>&lt;p&gt;Hi&lt;/p&gt;</description></item><item><title>No date</title><link>https://a.example/y</link></item></rss>";
  assert.deepEqual(parseFeedItems(rss), [
    { url: "https://a.example/x", title: "A & B", summary: "Hi", date: "2026-12-18" },
  ]);
  const atom = `<entry><title>T</title><link rel="self" href="https://a.example/self"/><link rel="alternate" href="https://a.example/z"/><updated>2026-07-28T16:47:49Z</updated></entry>`;
  assert.equal(parseFeedItems(atom)[0]?.url, "https://a.example/z");
});

test("sitemap items: only matching pages with a date", () => {
  const xml =
    "<url><loc>https://a.example/blog/new-thing/</loc><lastmod>2026-12-18</lastmod></url><url><loc>https://a.example/about</loc><lastmod>2026-12-18</lastmod></url><url><loc>https://a.example/blog/old</loc></url>";
  assert.deepEqual(
    parseSitemapItems(xml, "/blog/").map((i) => i.title),
    ["new thing"],
  );
});

test("a quote counts only when the page holds it", () => {
  const page = plainText(
    "<p>Today we’re launching <b>Synapse 2</b>, our new agent — for teams.</p>",
  );
  assert.ok(quoteIsOnPage("Today we're launching Synapse 2, our new agent - for teams.", page));
  assert.ok(!quoteIsOnPage("Today we are launching Synapse 3, our new agent", page));
  assert.ok(!quoteIsOnPage("our new agent", page));
});

test("the publication date comes from the page", () => {
  assert.equal(
    publishedOn('<time class="x" dateTime="2025-10-02">Oct 2, 2025</time>'),
    "2025-10-02",
  );
  assert.equal(publishedOn("<p>NEW YORK, Dec. 7, 2026</p>"), "2026-12-07");
  assert.equal(publishedOn("<p>10 December 2026</p>"), "2026-12-10");
  assert.equal(publishedOn("<p>No date</p>"), null);
});

test("release notes: one item for each date", () => {
  const body = "New feature. ".repeat(10);
  const items = parseChangelog(
    `<h2>December 11, 2026</h2>${body}<h2>December 7, 2026</h2>${body}`,
    "https://a.example/u",
  );
  assert.deepEqual(
    items.map((i) => i.url),
    ["https://a.example/u#2026-12-11", "https://a.example/u#2026-12-07"],
  );
});
