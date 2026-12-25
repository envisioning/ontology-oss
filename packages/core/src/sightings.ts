import fs from "node:fs";
import path from "node:path";
import { type Sighting, SightingSchema, type Signal } from "./schemas.js";

/**
 * `sightings.jsonl`: every dated page that saw what a signal says, one line each. A signal is one claim with its
 * proof, and this is what happened to it since. Append only: what a page said on a day does not change.
 */
const FILE = "sightings.jsonl";

const addressOf = (url: string) =>
  url.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
const keyOf = (s: Pick<Sighting, "signal_id" | "url">) => `${s.signal_id} ${addressOf(s.url)}`;

export function loadSightings(repoDir: string): Sighting[] {
  const file = path.join(repoDir, FILE);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => SightingSchema.parse(JSON.parse(l)));
}

/** Writes the ones that are not there yet, and returns them. The same page counts once for a signal. */
export function addSightings(repoDir: string, found: Sighting[]): Sighting[] {
  const known = new Set(loadSightings(repoDir).map(keyOf));
  const fresh = found.map((s) => SightingSchema.parse(s)).filter((s) => !known.has(keyOf(s)) && known.add(keyOf(s)));
  if (fresh.length) {
    fs.appendFileSync(path.join(repoDir, FILE), `${fresh.map((s) => JSON.stringify(s)).join("\n")}\n`);
  }
  return fresh;
}

export const isKnownPage = (signal: Signal, seen: Sighting[], url: string) =>
  [...signal.sources.map((s) => s.url), ...seen.filter((s) => s.signal_id === signal.id).map((s) => s.url)].some(
    (u) => addressOf(u) === addressOf(url),
  );

/**
 * What the sightings of a year say. Facts and no forecast: "several" is two places or more, and "quiet" is four
 * months without a page. In this order, because a dispute that nobody writes about any more is quiet.
 */
export type Movement = "quiet" | "contested" | "several" | "one";
const QUIET_DAYS = 120;

export function movementOf(seen: Array<Pick<Sighting, "date" | "place" | "stance">>, now: Date): Movement {
  const last = seen.map((s) => s.date).sort().at(-1);
  if (!last || last < new Date(now.getTime() - QUIET_DAYS * 86_400_000).toISOString().slice(0, 10)) return "quiet";
  if (seen.some((s) => s.stance === "against")) return "contested";
  return new Set(seen.flatMap((s) => (s.place ? [s.place] : []))).size > 1 ? "several" : "one";
}
