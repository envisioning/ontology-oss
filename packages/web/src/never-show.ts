import fs from "node:fs";
import path from "node:path";

/** `never-show.txt` in the org's repo: one word or phrase per line that no reader outside our team may see. */
export function neverShown(repoDir: string): string[] {
  const file = path.join(repoDir, "never-show.txt");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").map((w) => w.trim()).filter(Boolean);
}

/** Where the words stand in the data, as whole words in any case: "signals[3].title: … word …" */
export function findWords(data: unknown, words: string[]): string[] {
  if (!words.length) return [];
  const any = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${any})(?![\\p{L}\\p{N}])`, "iu");
  const found: string[] = [];
  const look = (text: string, at: string) => {
    const m = re.exec(text);
    if (m) found.push(`${at}: …${text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40)}…`);
  };
  const walk = (v: unknown, at: string): void => {
    if (typeof v === "string") look(v, at);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        look(k, `${at} (key)`);
        walk(x, at ? `${at}.${k}` : k);
      }
    }
  };
  walk(data, "");
  return found;
}
