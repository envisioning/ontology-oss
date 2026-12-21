// Checks the parts of "Interface rules" in AGENTS.md that biome cannot see.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const MIN_TEXT_PX = 11;
const MIN_WHITE = 60;
const problems = [];

// Surfaces and plain white. Every other colour comes from client/palette.ts.
const SURFACES = new Set(["#ffffff", "#16171d", "#1e1f27", "#1b1c24"]);
for (const file of fs.readdirSync(src, { recursive: true })) {
  if (!/^client\/.*\.tsx?$/.test(file) || file.endsWith("palette.ts")) continue;
  fs.readFileSync(path.join(src, file), "utf8").split("\n").forEach((line, i) => {
    for (const [hex] of line.matchAll(/#[0-9a-f]{6}\b/gi)) {
      if (!SURFACES.has(hex.toLowerCase())) problems.push(`${file}:${i + 1} ${hex} is not in client/palette.ts`);
    }
  });
}

for (const file of fs.readdirSync(src, { recursive: true })) {
  if (!file.endsWith(".tsx")) continue;
  const text = fs.readFileSync(path.join(src, file), "utf8");
  const lines = text.split("\n");
  for (const m of text.matchAll(/\stitle=/g)) {
    // `title` on our own components is a prop; on an HTML element it is a browser tooltip.
    const tag = [...text.slice(0, m.index + 1).matchAll(/<([A-Za-z]\w*)\s/g)].at(-1)?.[1] ?? "";
    if (/^[a-z]/.test(tag)) {
      const line = text.slice(0, m.index + 1).split("\n").length;
      problems.push(`${file}:${line} <${tag} title> shows a browser tooltip, put the text on the page`);
    }
  }
  lines.forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    if (/border(Left|Right)(Width|Color)|\bborder-[lr]-(?!0\b|white\/)/.test(line)) {
      problems.push(`${at} coloured side border, use the layer badge or a dot for colour`);
    }
    if (/\b(text|bg|border|fill|stroke|from|to|ring)-(amber|yellow|orange|lime)-\d/.test(line)) {
      problems.push(`${at} a colour outside our palette, use white, or the accent where AGENTS.md allows it`);
    }
    if (/\b(text|border|fill|stroke|ring|from|to)-accent\b/.test(line) || (/\bbg-accent\b/.test(line) && !/rounded-(full|sm)/.test(line))) {
      problems.push(`${at} the accent is for the header dot and the focus ring`);
    }
    if (/strokeDasharray|setLineDash|\bborder-(dashed|dotted)\b/.test(line)) {
      problems.push(`${at} dashed or dotted line, use weight or colour instead`);
    }
    for (const [, px] of line.matchAll(/text-\[([\d.]+)px\]/g)) {
      if (Number(px) < MIN_TEXT_PX) problems.push(`${at} text is ${px}px, minimum ${MIN_TEXT_PX}px`);
    }
    for (const [, px] of line.matchAll(/fontSize="([\d.]+)"/g)) {
      if (Number(px) < MIN_TEXT_PX) problems.push(`${at} SVG text is ${px}, minimum ${MIN_TEXT_PX}`);
    }
    for (const [, alpha] of line.matchAll(/\btext-white\/(\d+)/g)) {
      if (Number(alpha) < MIN_WHITE) problems.push(`${at} text-white/${alpha} is too faint, use /65 or more`);
    }
  });
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("ui rules: ok");
