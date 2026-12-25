/**
 * Every colour with a meaning, for a dark and a light page. This file holds the numbers; tailwind.config.js writes them
 * into the page as variables, so the app draws with `var(--l-intent)` and a change of theme needs no new drawing.
 * Only the canvas of the radial view needs the number itself: `paint` in `theme.ts`.
 *
 * Dark is derived from our lime (#d6f249 and #aacc00) in OKLCH: the same vividness, as far as a screen can show it, with
 * only the hue turned. Light has the same hues, darker until a dot or a line has a contrast of 3 on the page. Its green
 * leans to teal and its yellow to orange, because dark green, brown and orange look the same with a colour-vision deficiency.
 * One colour per layer, and everything on a layer has the colour of its layer, so no layer colour is ever a warning.
 * Stuck has its own red (`stuck` in tailwind.config.js), and only words and bars in the sidebar have it.
 * Neighbours are at least 11 apart (OKLab, x100) in both themes, also with a colour-vision deficiency. Check a change again.
 */
export type LayerId = "intent" | "human" | "capabilities" | "resources" | "customers" | "ecosystem";
type Ramp = readonly [string, string, string, string, string];

/**
 * Five steps per layer: the layer itself, then its sub-layers. The hue drifts little, so every sub-layer still reads
 * as part of its layer.
 */
const DARK: Record<LayerId, Ramp> = {
  intent: ["#c28dff", "#e8aefa", "#8c79e1", "#ddd1ff", "#9563a8"],
  human: ["#ff772f", "#ffab64", "#d95542", "#ffbfac", "#ac5d12"],
  capabilities: ["#51fb9e", "#8bffe5", "#72d262", "#d8ffd8", "#34be93"],
  resources: ["#eeb400", "#eedd7d", "#d88c00", "#ffe8b1", "#a08c2c"],
  customers: ["#4390ff", "#91a8ff", "#007ace", "#92c7f9", "#485dab"],
  ecosystem: ["#f7619a", "#ff93a0", "#c54b96", "#feb4d7", "#ad485a"],
};
const LIGHT: Record<LayerId, Ramp> = {
  intent: ["#9e5be2", "#be70d6", "#6e56c5", "#5a3b8f", "#7b558a"],
  human: ["#db5a01", "#d57701", "#c33221", "#8f2700", "#915524"],
  capabilities: ["#01a082", "#399221", "#197900", "#005913", "#017154"],
  resources: ["#bf8300", "#8e7c02", "#925d00", "#614900", "#72631d"],
  customers: ["#1b76f0", "#6c85ff", "#006bb7", "#004f86", "#4e619e"],
  ecosystem: ["#e34686", "#f35875", "#b73087", "#8a215f", "#9a4b58"],
};
/** The same on a light page where the colour is a word: a contrast of 4.7. On a dark page a word has the colour itself. */
const LIGHT_WORDS: Record<LayerId, Ramp> = {
  intent: ["#904cd3", "#9b4fb2", "#6e56c5", "#5a3b8f", "#7b558a"],
  human: ["#bc4b00", "#a65c01", "#c33221", "#8f2700", "#915524"],
  capabilities: ["#017d65", "#247f00", "#197900", "#005913", "#017154"],
  resources: ["#956501", "#7f6e00", "#925d00", "#614900", "#72631d"],
  customers: ["#0569e2", "#4f63da", "#006bb7", "#004f86", "#4e619e"],
  ecosystem: ["#cb2d72", "#cc3256", "#b73087", "#8a215f", "#9a4b58"],
};
const LAYERS = Object.keys(DARK) as LayerId[];

const varsOf = (colours: Record<LayerId, Ramp>, words: Record<LayerId, Ramp>, neutral: string, past: string) => ({
  ...Object.fromEntries(
    LAYERS.flatMap((id) =>
      colours[id].flatMap((c, i) => [
        [`--l-${id}-${i}`, c],
        [`--l-${id}-${i}-word`, words[id][i] as string],
      ]),
    ),
  ),
  "--l-neutral": neutral,
  "--l-neutral-word": neutral,
  "--l-past": past,
  "--l-past-word": past,
});
/** For tailwind.config.js */
export const THEME_VARS = {
  dark: varsOf(DARK, DARK, "#d9d9de", "#656877"),
  light: varsOf(LIGHT, LIGHT_WORDS, "#6b6e7b", "#8a8d9a"),
};

const step = (id: LayerId, i: number) => `var(--l-${id}-${i})`;
export const LAYER: Record<LayerId, string> = {
  intent: step("intent", 0),
  human: step("human", 0),
  capabilities: step("capabilities", 0),
  resources: step("resources", 0),
  customers: step("customers", 0),
  ecosystem: step("ecosystem", 0),
};

/** A colour of this file for a word, not for a dot or a line */
export const wordIn = (color: string) => color.replace(/^var\((--l-[a-z0-9-]+)\)$/, "var($1-word)");

/** What is chosen or lit, and the text on the canvas */
export const INK = "rgb(var(--ink))";
export const ink = (alpha: number) => `rgb(var(--ink) / ${alpha})`;
/** The page itself: a rim that lets a dot stand free of the lines */
export const GROUND = "rgb(var(--ground))";

/** Stable slot (0..4) for known sub-layers so colours never jump when card counts change. */
const SHELF_SLOTS: Record<string, number> = {
  // Strategic Intent
  challenges: 0,
  goals: 3,
  "strategic questions": 1,
  kpis: 2,
  // Human & Governance
  person: 0,
  area: 1,
  people: 2,
  // Capabilities & Offerings
  offerings: 0,
  capabilities: 1,
  processes: 2,
  // Resources, Systems & Stack
  system: 0,
  resource: 1,
  data: 2,
  stack: 3,
  // Customers & Revenue
  "active clients": 0,
  segments: 1,
  occasions: 2,
  // Market & Ecosystem
  channels: 0,
  "competitors & players": 1,
  "emerging technologies": 2,
  themes: 3,
  implications: 4,
  "macro context": 1,
};

function hashSlot(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h % 5;
}

/** Deterministic sub-layer colour derived from its parent layer's OKLCH ramp. */
export function subLayerColor(layerId: string, shelfLabel: string): string {
  if (!Object.hasOwn(DARK, layerId)) return NEUTRAL;
  const key = shelfLabel.trim().toLowerCase();
  if (/^(past|dormant|kpis without)/i.test(key)) return PAST;
  const slot = SHELF_SLOTS[key] ?? hashSlot(key);
  return step(layerId as LayerId, slot);
}

/** The slices of a public view that name no colour of their own, in this order and never repeated. Not layers: the reader has not seen the map. The page of a view makes its own light ones (`view.ts`). */
export const SLICES = [DARK.human[0], DARK.intent[0], DARK.capabilities[0], DARK.resources[0], DARK.customers[0], DARK.ecosystem[0]] as const;

/** On no layer: link types, watchlists, signals, organizations */
export const NEUTRAL = "var(--l-neutral)";
/** On a layer, but past: dormant clients */
export const PAST = "var(--l-past)";

/** The layer of each class of the company map */
export const CLASS_COLORS: Record<string, string> = {
  team_and_areas: LAYER.human,
  offering: LAYER.capabilities,
  process: LAYER.capabilities,
  capability: LAYER.capabilities,
  resource: LAYER.resources,
  customer: LAYER.customers,
  channel: LAYER.ecosystem,
  player: LAYER.ecosystem,
  context: LAYER.ecosystem,
};
