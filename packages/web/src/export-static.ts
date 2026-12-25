import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir, resolveOrgRepoDir } from "@signals-ontology/core";
import { acceptedCopy } from "./accepted-copy.js";
import { buildOrgGraphPayload } from "./graph-payload.js";
import { findWords, neverShown } from "./never-show.js";
import { toEdition } from "./public-payload.js";

const homeDir = resolveHomeDir(process.env.SIGNALS_HOME);
const orgFlagIdx = process.argv.indexOf("--org");
const cliOrgSlug =
  orgFlagIdx !== -1 && process.argv[orgFlagIdx + 1] ? process.argv[orgFlagIdx + 1] : undefined;
const slug = cliOrgSlug || process.env.ORG_SLUG || process.env.STATIC_ORG_SLUG || "envisioning";
const outDir = process.env.VITE_OUT_DIR || "public";

// The public edition unless the caller asks for more, so a forgotten flag cannot leak an item.
// --edition client: without our notes. --edition full (or --internal): everything.
const editionIdx = process.argv.indexOf("--edition");
const edition = process.argv.includes("--internal")
  ? "full"
  : editionIdx === -1
    ? "public"
    : process.argv[editionIdx + 1];
if (edition !== "full" && edition !== "client" && edition !== "public") {
  console.error(`Unknown edition "${edition}". Use full, client or public.`);
  process.exit(1);
}

// A map in which nobody has accepted anything yet goes online as a draft, for us only: every staged item
// is accepted in a copy, and the repo stays as it is.
const draft =
  fs.existsSync(resolveOrgRepoDir(homeDir, slug)) &&
  !fs.existsSync(path.join(resolveOrgRepoDir(homeDir, slug), "org.json"));
if (draft && edition !== "full") {
  console.error(`Nothing in "${slug}" is accepted yet, so it has no ${edition} edition.`);
  process.exit(1);
}
function draftPayload() {
  const { home, why } = acceptedCopy(homeDir, slug, path.join(homeDir, "registry"));
  try {
    for (const [item, reason] of why) console.warn(`Not in the draft: ${item}: ${reason}`);
    return buildOrgGraphPayload(home, slug);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}
const full = draft ? draftPayload() : buildOrgGraphPayload(homeDir, slug);
if (!full) {
  console.error(`Organization repo not found for slug "${slug}" in ${homeDir}`);
  process.exit(1);
}

const invented = full.validation.issues.filter((i) => i.code === "invented_number");
if (invented.length) {
  console.error(`"${slug}" holds invented numbers:\n${invented.map((i) => i.message).join("\n")}`);
  process.exit(1);
}

const payload = edition === "full" ? full : toEdition(homeDir, slug, full, edition);
const leftOut = (full.company_map?.nodes.length ?? 0) - (payload.company_map?.nodes.length ?? 0);
if (leftOut > 0) console.log(`Left out ${leftOut} map items the ${edition} edition may not show.`);

// Review work stays on this machine: the local path, handled proposals, dismissals and the log.
const staticPayload = {
  ...payload,
  edition,
  repo_dir: "",
  proposals: payload.proposals.filter((p) => p.status !== "completed"),
  rejections: [],
  audit: [],
};

const hits = edition === "full" ? [] : findWords(staticPayload, neverShown(resolveOrgRepoDir(homeDir, slug)));
if (hits.length) {
  console.error(`The ${edition} edition of "${slug}" shows a word from never-show.txt:\n${hits.join("\n")}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "data.json");
fs.writeFileSync(outFile, `${JSON.stringify(staticPayload, null, 2)}\n`, "utf8");
console.log(`Exported static ontology payload for "${slug}" -> ${outFile}`);
