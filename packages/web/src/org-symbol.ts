import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 32_000;

/**
 * The org's own marks in its repo: `symbol.svg` (about square, for the header and the tab) and
 * `logo.svg` (the full logo, for the welcome). They stay there: no logo belongs in this engine.
 */
export function loadSymbol(repoDir: string, name: "symbol" | "logo" = "symbol"): string | undefined {
  const file = path.join(repoDir, `${name}.svg`);
  if (!fs.existsSync(file)) return undefined;
  const svg = fs.readFileSync(file, "utf8").trim();
  const root = /^<svg\s[^>]*>/.exec(svg)?.[0];
  if (!root || !/viewBox=/.test(root) || /\s(width|height)=/.test(root) || svg.length > MAX_BYTES) {
    throw new Error(`${file}: needs one <svg> with a viewBox, no width or height, under ${MAX_BYTES} bytes`);
  }
  return svg;
}
