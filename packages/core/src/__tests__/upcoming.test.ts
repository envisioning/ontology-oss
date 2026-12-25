import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadOrgRepo } from "../repo.js";
import { OrganizationSchema, UpcomingSchema } from "../schemas.js";

const event = {
  id: "upc-grid-auction",
  date: "2027-03",
  title: "Grid capacity auction",
  why: "It sets the price of new grid connections for the next two years.",
  sources: [{ url: "https://example.org/auction" }],
  target_node_ids: ["offering-x"],
};

test("upcoming events load from upcoming/ and default to expected", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "org-upc-"));
  fs.mkdirSync(path.join(dir, "upcoming"));
  fs.writeFileSync(path.join(dir, "upcoming", "upc-grid-auction.json"), JSON.stringify(event));
  const snap = loadOrgRepo(dir);
  assert.equal(snap.upcoming.length, 1);
  assert.equal(snap.upcoming[0]?.status, "expected");
});

test("an upcoming event needs a day or a month, and an upc- id", () => {
  assert.ok(UpcomingSchema.safeParse({ ...event, date: "2027-03-15" }).success);
  assert.ok(!UpcomingSchema.safeParse({ ...event, date: "March 2027" }).success);
  assert.ok(!UpcomingSchema.safeParse({ ...event, id: "sig-x" }).success);
});

test("a door token is long and URL-safe", () => {
  const org = {
    id: "org:x",
    name: "X",
    url: "https://x.example",
    sector: "Energy",
    summary: "X",
    updated_at: "2026-12-21",
  };
  assert.ok(OrganizationSchema.safeParse({ ...org, door: { token: "a".repeat(16) } }).success);
  assert.ok(!OrganizationSchema.safeParse({ ...org, door: { token: "short" } }).success);
  assert.ok(!OrganizationSchema.safeParse({ ...org, door: { token: "has a space in it ok" } }).success);
});
