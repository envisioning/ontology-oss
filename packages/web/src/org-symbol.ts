import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 32_000;

/** The org's own symbol, `symbol.svg` in its repo. It stays there: no logo belongs in this engine. */
export function loadSymbol(repoDir: string): string | undefined {
  const file = path.join(repoDir, "symbol.svg");
  if (!fs.existsSync(file)) return undefined;
  const svg = fs.readFileSync(file, "utf8").trim();
  const root = /^<svg\s[^>]*>/.exec(svg)?.[0];
  if (!root || !/viewBox=/.test(root) || /\s(width|height)=/.test(root) || svg.length > MAX_BYTES) {
    throw new Error(`${file}: needs one <svg> with a viewBox, no width or height, under ${MAX_BYTES} bytes`);
  }
  return svg;
}
