// Checks the parts of "Interface rules" in AGENTS.md that biome cannot see.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const MIN_TEXT_PX = 11;
const MIN_INK = 60;
const problems = [];

// A colour in the code is dark or light for good. Surfaces and text are in styles.css, the rest in client/palette.ts.
for (const file of fs.readdirSync(src, { recursive: true })) {
  if (!/^client\/.*\.tsx?$/.test(file) || /(palette|theme)\.ts$/.test(file)) continue;
  fs.readFileSync(path.join(src, file), "utf8").split("\n").forEach((line, i) => {
    for (const [hex] of line.matchAll(/#[0-9a-f]{6}\b/gi)) {
      problems.push(`${file}:${i + 1} ${hex} is the same in light and dark, use INK, GROUND or LAYER of client/palette.ts`);
    }
  });
}

for (const file of fs.readdirSync(src, { recursive: true })) {
  if (!file.endsWith(".tsx")) continue;
  const text = fs.readFileSync(path.join(src, file), "utf8");
  const lines = text.split("\n");
  for (const m of text.matchAll(/\stitle=/g)) {
    // `title` on our own components is a prop; on an HTML element it is a browser tooltip.
    // An <iframe> has to have one: it is the name of the frame for a screen reader.
    const tag = [...text.slice(0, m.index + 1).matchAll(/<([A-Za-z]\w*)\s/g)].at(-1)?.[1] ?? "";
    if (/^[a-z]/.test(tag) && tag !== "iframe") {
      const line = text.slice(0, m.index + 1).split("\n").length;
      problems.push(`${file}:${line} <${tag} title> shows a browser tooltip, put the text on the page`);
    }
  }
  lines.forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    if (/border(Left|Right)(Width|Color)|\bborder-[lr]-(?!0\b|ink\/)/.test(line)) {
      problems.push(`${at} coloured side border, use the layer badge or a dot for colour`);
    }
    if (/\b(text|bg|border|fill|stroke|from|to|ring)-(amber|yellow|orange|lime)-\d/.test(line)) {
      problems.push(`${at} a colour outside our palette, use white, or the accent where AGENTS.md allows it`);
    }
    if (!file.endsWith("client/FromUs.tsx") && (/\b(text|border|fill|stroke|ring|from|to)-accent\b/.test(line) || (/\bbg-accent\b/.test(line) && !/rounded-(full|sm)/.test(line)))) {
      problems.push(`${at} the accent is for the header dot, the focus ring and FromUs.tsx`);
    }
    if (!file.endsWith("client/FromUs.tsx") && /(?<!backdrop:)\b(?:text|bg|border|ring|fill|stroke)-(?:white|black)\b/.test(line)) {
      problems.push(`${at} white and black do not follow the theme, use ink and on-ink`);
    }
    if (/\brounded-b\b/.test(line) && !file.endsWith("client/Fold.tsx")) {
      problems.push(`${at} the shape of an open row and its body comes from Fold.tsx`);
    }
    if (/strokeDasharray|setLineDash|\bborder-(dashed|dotted)\b/.test(line)) {
      problems.push(`${at} dashed or dotted line, use weight or colour instead`);
    }
    if (/\btransition-all\b|cubic-bezier\(/.test(line)) {
      problems.push(`${at} name what moves, and move it on the one curve: --spring in styles.css, motion.ts in code`);
    }
    if (/navigator\.vibrate/.test(line) && !file.endsWith("haptics.tsx")) {
      problems.push(`${at} haptics go through buzz() and Tick in haptics.tsx`);
    }
    for (const [, px] of line.matchAll(/text-\[([\d.]+)px\]/g)) {
      if (Number(px) < MIN_TEXT_PX) problems.push(`${at} text is ${px}px, minimum ${MIN_TEXT_PX}px`);
    }
    for (const [, px] of line.matchAll(/fontSize="([\d.]+)"/g)) {
      if (Number(px) < MIN_TEXT_PX) problems.push(`${at} SVG text is ${px}, minimum ${MIN_TEXT_PX}`);
    }
    for (const [, alpha] of line.matchAll(/\btext-ink\/(\d+)/g)) {
      if (Number(alpha) < MIN_INK) problems.push(`${at} text-ink/${alpha} is too faint, use /65 or more`);
    }
  });
}

// Every interface text has a line in Estonian and Portuguese. Read from the syntax tree:
// - literals passed to t(), tn(), lead() and the translate() of the radial atlas
// - the tables marked `@words` (their texts) or `@words keys` (their names too)
// It also finds text in the markup that skips t().
const SPOKEN = { t: [0], say: [0], translate: [0], lead: [0], tn: [1, 2] };
/** Shown only in the local dashboard, where proposals are reviewed and numbers logged. */
const LOCAL_ONLY = new Set([
  "Select organization", "Hide review", "Review", "pending", "All clear", "Close review", "Pending Proposals",
  "Change to map item", "New map item", "Accept", "Dismiss", "Log a value", "Internal:", "Checked", "Review proposals ()",
  "Accept:", "Dismiss:", "Width of the review",
]);
/** Names and keys on the keyboard */
const NOT_WORDS = new Set([", Envisioning", "Esc", "Tab", "Ctrl ↵", "Starlings"]);
const used = new Map();
const inTables = (node, keys, add) => {
  const visit = (n) => {
    if (ts.isPropertyAssignment(n)) {
      if (keys && !ts.isComputedPropertyName(n.name)) add(n.name.text, n);
      // `long` goes into an English sentence only.
      if (n.name.text !== "long") visit(n.initializer);
    } else if (ts.isStringLiteralLike(n)) {
      // Small letters without spaces are an id: "overview", "team_and_areas".
      if (!/^[a-z_]+$/.test(n.text)) add(n.text, n);
    }
    else ts.forEachChild(n, visit);
  };
  visit(node);
};
for (const file of fs.readdirSync(src, { recursive: true })) {
  if (!/^(client|radial-atlas)\/.*\.tsx?$/.test(file) || /lang\/(et|pt)\.ts$/.test(file)) continue;
  const text = fs.readFileSync(path.join(src, file), "utf8");
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const at = (n) => `${file}:${tree.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const add = (word, n) => used.has(word) || used.set(word, at(n));
  /** The texts an expression can give: both ends of a condition, the fallback of `??` */
  const literals = (n) => {
    if (ts.isStringLiteralLike(n)) return [n];
    if (ts.isConditionalExpression(n)) return [...literals(n.whenTrue), ...literals(n.whenFalse)];
    if (ts.isParenthesizedExpression(n)) return literals(n.expression);
    if (ts.isTemplateExpression(n)) return [n];
    if (ts.isBinaryExpression(n) && /^(\?\?|\|\||&&)$/.test(n.operatorToken.getText())) {
      return [...(n.operatorToken.getText() === "&&" ? [] : literals(n.left)), ...literals(n.right)];
    }
    return [];
  };
  const bare = (word, n) => {
    const plain = word.replace(/\s+/g, " ").trim();
    if (!/\p{L}{2}/u.test(plain) || LOCAL_ONLY.has(plain) || NOT_WORDS.has(plain)) return;
    // The atlas also has parts that this app never shows.
    if (file.startsWith("radial-atlas/")) return;
    problems.push(`${at(n)} "${plain}" does not go through t()`);
  };
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && Object.hasOwn(SPOKEN, n.expression.text)) {
      for (const i of SPOKEN[n.expression.text]) {
        for (const x of n.arguments[i] ? literals(n.arguments[i]) : []) {
          if (ts.isStringLiteralLike(x)) add(x.text, x);
          else if (x.templateSpans.length !== 1 || !x.getText().endsWith(" this`")) {
            problems.push(`${at(x)} t() with a value built into its text, use {name} and pass the value`);
          }
        }
      }
    }
    if (ts.isVariableStatement(n)) {
      const mark = /@words( keys)?/.exec(text.slice(n.getFullStart(), n.getStart()));
      const table = n.declarationList.declarations[0]?.initializer;
      if (mark && table) inTables(table, Boolean(mark[1]), add);
    }
    if (ts.isJsxText(n)) bare(n.text, n);
    if (ts.isJsxExpression(n) && n.expression && !ts.isJsxAttribute(n.parent)) {
      for (const x of literals(n.expression)) bare(x.text ?? x.getText().replace(/\$\{[^}]*\}|`/g, ""), x);
    }
    if (ts.isJsxAttribute(n) && /^(aria-label|placeholder|alt|label|note|subtitle|title|lead)$/.test(n.name.getText())) {
      const value = n.initializer && ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer;
      for (const x of value ? literals(value) : []) bare(x.text ?? x.getText().replace(/\$\{[^}]*\}|`/g, ""), x);
    }
    ts.forEachChild(n, visit);
  };
  visit(tree);
}
used.delete("");
// Every text with the place that uses it, to write a new language from
if (process.argv.includes("--words")) {
  fs.writeSync(1, JSON.stringify([...used]));
  process.exit(0);
}
for (const lang of ["de", "et", "nl", "pt"]) {
  const file = `client/lang/${lang}.ts`;
  const lines = new Map();
  const tree = ts.createSourceFile(file, fs.readFileSync(path.join(src, file), "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (n) => {
    if (ts.isPropertyAssignment(n)) {
      const key = n.name.text;
      if (lines.has(key)) problems.push(`${file} "${key}" is there twice`);
      lines.set(key, n.initializer.text ?? "");
    }
    ts.forEachChild(n, visit);
  };
  visit(tree);
  for (const [word, at] of used) if (!lines.has(word)) problems.push(`${at} no ${lang} for ${JSON.stringify(word)}`);
  for (const [word, said] of lines) {
    if (!used.has(word)) problems.push(`${file} "${word}" is not used any more`);
    const slots = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
    if (!said || slots(word) !== slots(said)) problems.push(`${file} "${word}" is empty or its {values} differ`);
    if (said.includes("\u2014")) problems.push(`${file} "${word}" has an em dash`);
  }
}

if (problems.length > 0) {
  fs.writeSync(2, `${problems.join("\n")}\n`);
  process.exit(1);
}
console.log("ui rules: ok");
