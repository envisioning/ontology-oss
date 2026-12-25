import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir, resolveOrgRepoDir } from "@signals-ontology/core";
import { loadSymbol } from "./org-symbol.js";
import { loadTranslations, translationsIn } from "./org-translations.js";

// An interface-only build keeps the published data, but takes the marks, languages and translations as they are now.
const file = process.argv.at(-1) ?? "";
const data = JSON.parse(fs.readFileSync(file, "utf8")) as { slug: string; symbol?: string; logo?: string; org?: { language?: string; opens_in?: string } | null; translations?: Record<string, Record<string, string>> };
const repo = resolveOrgRepoDir(resolveHomeDir(process.env.SIGNALS_HOME), data.slug);
data.symbol = loadSymbol(repo) ?? data.symbol;
data.logo = loadSymbol(repo, "logo") ?? data.logo;
data.translations = translationsIn(data, loadTranslations(repo) ?? data.translations);
const orgFile = path.join(repo, "org.json");
if (data.org && fs.existsSync(orgFile)) {
  const { language, opens_in } = JSON.parse(fs.readFileSync(orgFile, "utf8"));
  Object.assign(data.org, { language, opens_in });
}
fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
