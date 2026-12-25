import fs from "node:fs";
import path from "node:path";
import { resolveOrgsDir } from "../paths.js";
import { loadOrgRepo } from "../repo.js";

/** One public page, in the shape that `research:feeds --items` in envisioning/core reads. */
export interface EvidenceItem {
  url: string;
  publisher: string;
  title: string;
  summary: string;
  date: string;
}

/**
 * The pages behind the accepted signals of every map, for the Envisioning research database.
 * Only what the page itself says leaves a map: no organization, no signal text, no map item.
 * A page without a full date stays out, and so do the undated notes of a client's own radar.
 * Moves by competitors stay out, because they show whom a client watches.
 */
export function exportEvidence(homeDir: string): { items: EvidenceItem[]; maps: number } {
  const orgsDir = resolveOrgsDir(homeDir);
  const items = new Map<string, EvidenceItem>();
  let maps = 0;
  for (const dir of fs.readdirSync(orgsDir).sort()) {
    const repoDir = path.join(orgsDir, dir);
    if (!fs.existsSync(path.join(repoDir, "org.json"))) continue;
    maps++;
    for (const signal of loadOrgRepo(repoDir).signals) {
      if (signal.grounding !== "verified" || signal.pocket === "competition") continue;
      const date = /^\d{4}-\d{2}-\d{2}/.exec(signal.observed_at)?.[0];
      if (!date) continue;
      for (const source of signal.sources) {
        const quote = source.excerpt?.trim();
        if (source.verdict !== "supports" || source.reachability !== "reachable" || !quote)
          continue;
        const url = URL.parse(source.url);
        if (!url || !/^https?:$/.test(url.protocol) || items.has(source.url)) continue;
        const publisher = url.hostname.replace(/^www\./, "");
        items.set(source.url, {
          url: source.url,
          publisher,
          title: source.title?.trim() || publisher,
          summary: quote,
          date,
        });
      }
    }
  }
  return { items: [...items.values()], maps };
}
