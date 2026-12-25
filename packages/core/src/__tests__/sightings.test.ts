import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { addSightings, loadSightings, movementOf } from "../sightings.js";

const NOW = new Date("2026-12-22T12:00:00Z");
const seen = (over = {}) =>
  ({ signal_id: "sig-a", url: "https://www.example.org/a", title: "A", date: "2026-12-01", stance: "seen" as const, quote: "words", added_at: "2026-12-22", ...over });

test("the same page counts once for a signal, whatever its address looks like", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sightings-"));
  assert.equal(addSightings(dir, [seen(), seen({ url: "http://example.org/a/?utm=1" })]).length, 1);
  assert.equal(addSightings(dir, [seen(), seen({ signal_id: "sig-b" })]).length, 1);
  assert.equal(loadSightings(dir).length, 2);
  fs.rmSync(dir, { recursive: true });
});

test("movement is what the pages say, and nothing more", () => {
  assert.equal(movementOf([], NOW), "quiet");
  assert.equal(movementOf([seen({ date: "2026-05-01" }), seen({ date: "2026-06-01", stance: "against" })], NOW), "quiet");
  assert.equal(movementOf([seen({ place: "PA" }), seen({ place: "PA" })], NOW), "one");
  assert.equal(movementOf([seen({ place: "PA" }), seen({ place: "CE" })], NOW), "several");
  assert.equal(movementOf([seen({ place: "PA" }), seen({ place: "CE", stance: "against" })], NOW), "contested");
});
