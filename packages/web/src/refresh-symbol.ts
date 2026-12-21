import fs from "node:fs";
import { resolveHomeDir, resolveOrgRepoDir } from "@signals-ontology/core";
import { loadSymbol } from "./org-symbol.js";

// An interface-only build keeps the published data, but takes the symbol as it is now.
const file = process.argv.at(-1) ?? "";
const data = JSON.parse(fs.readFileSync(file, "utf8")) as { slug: string; symbol?: string };
data.symbol = loadSymbol(resolveOrgRepoDir(resolveHomeDir(process.env.SIGNALS_HOME), data.slug)) ?? data.symbol;
fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
