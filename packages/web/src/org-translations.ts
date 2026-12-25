import fs from "node:fs";
import path from "node:path";

/** `translations/<lang>.json` in the org's repo: { "text as written": "translation" } */
export function loadTranslations(repoDir: string): Record<string, Record<string, string>> | undefined {
  const dir = path.join(repoDir, "translations");
  if (!fs.existsSync(dir)) return undefined;
  const out: Record<string, Record<string, string>> = {};
  for (const file of fs.readdirSync(dir)) {
    const lang = /^([a-z]{2})\.json$/.exec(file)?.[1];
    if (!lang) continue;
    const words = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as Record<string, unknown>;
    for (const [from, to] of Object.entries(words)) {
      if (typeof to !== "string" || !to.trim()) throw new Error(`${file}: no translation for "${from.slice(0, 60)}"`);
    }
    out[lang] = words as Record<string, string>;
  }
  return out;
}

/** Only the translations of texts that are in the data: the file also holds what a public map leaves out. */
export function translationsIn(
  data: object,
  translations: Record<string, Record<string, string>> | undefined,
): Record<string, Record<string, string>> | undefined {
  if (!translations) return undefined;
  const texts = new Set<string>();
  const collect = (v: unknown, key = ""): void => {
    if (typeof v === "string") texts.add(v);
    else if (key !== "translations" && v !== null && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) collect(x, k);
    }
  };
  collect(data);
  return Object.fromEntries(
    Object.entries(translations).map(([lang, words]) => [
      lang,
      Object.fromEntries(Object.entries(words).filter(([from]) => texts.has(from))),
    ]),
  );
}
