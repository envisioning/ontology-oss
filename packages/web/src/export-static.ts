import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir } from "@signals-ontology/core";
import { buildOrgGraphPayload } from "./graph-payload.js";
import { toPublicPayload } from "./public-payload.js";

const homeDir = resolveHomeDir(process.env.SIGNALS_HOME);
const orgFlagIdx = process.argv.indexOf("--org");
const cliOrgSlug =
  orgFlagIdx !== -1 && process.argv[orgFlagIdx + 1] ? process.argv[orgFlagIdx + 1] : undefined;
const slug = cliOrgSlug || process.env.ORG_SLUG || process.env.STATIC_ORG_SLUG || "envisioning";
const outDir = process.env.VITE_OUT_DIR || "/Users/mz/Dev/Envisioning/labs/site/ontology";

const full = buildOrgGraphPayload(homeDir, slug);
if (!full) {
  console.error(`Organization repo not found for slug "${slug}" in ${homeDir}`);
  process.exit(1);
}

// Internal items stay out unless the caller asks for them, so a forgotten flag cannot leak one.
const internal = process.argv.includes("--internal");
const payload = internal ? full : toPublicPayload(homeDir, slug, full);
const leftOut = (full.company_map?.nodes.length ?? 0) - (payload.company_map?.nodes.length ?? 0);
if (leftOut > 0) console.log(`Left out ${leftOut} internal map items (--internal keeps them).`);

// Review work stays on this machine: the local path, handled proposals, dismissals and the log.
const staticPayload = {
  ...payload,
  repo_dir: "",
  proposals: payload.proposals.filter((p) => p.status !== "completed"),
  rejections: [],
  audit: [],
};

fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "data.json");
fs.writeFileSync(outFile, `${JSON.stringify(staticPayload, null, 2)}\n`, "utf8");
console.log(`Exported static ontology payload for "${slug}" -> ${outFile}`);
