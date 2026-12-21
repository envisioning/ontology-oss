/**
 * Every colour with a meaning. Derived from our lime (#d6f249 and #aacc00) in OKLCH: the same
 * vividness, as far as a screen can show it, with only the hue turned. One colour per
 * layer, and everything on a layer has the colour of its layer, so no layer colour is ever a warning.
 * Stuck has its own red (`stuck` in tailwind.config.js), and only words and bars in the sidebar have it.
 * The yellow is warm, to stay clear of the accent. On our dark surface neighbours are at least
 * 11 apart (OKLab, ×100), also with a colour-vision deficiency. Check a change again.
 */
export const LAYER = {
  intent: "#c28dff",
  human: "#ff772f",
  capabilities: "#51fb9e",
  resources: "#eeb400",
  customers: "#4390ff",
  ecosystem: "#f7619a",
} as const;

export type LayerId = keyof typeof LAYER;

/**
 * Five-step OKLCH tonal family per layer (base, lighter+hue, deeper-hue, tint, muted-deep).
 * Keeps hue drift within ±14° so every sub-layer still reads as part of its parent layer.
 */
export const SUBLAYER_RAMPS: Record<LayerId, readonly [string, string, string, string, string]> = {
  intent: ["#c28dff", "#e8aefa", "#8c79e1", "#ddd1ff", "#9563a8"],
  human: ["#ff772f", "#ffab64", "#d95542", "#ffbfac", "#ac5d12"],
  capabilities: ["#51fb9e", "#8bffe5", "#72d262", "#d8ffd8", "#34be93"],
  resources: ["#eeb400", "#eedd7d", "#d88c00", "#ffe8b1", "#a08c2c"],
  customers: ["#4390ff", "#91a8ff", "#007ace", "#92c7f9", "#485dab"],
  ecosystem: ["#f7619a", "#ff93a0", "#c54b96", "#feb4d7", "#ad485a"],
};

/** Stable slot (0..4) for known sub-layers so colours never jump when card counts change. */
const SHELF_SLOTS: Record<string, number> = {
  // Strategic Intent
  challenges: 0,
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
  const ramp = SUBLAYER_RAMPS[layerId as LayerId];
  if (!ramp) return NEUTRAL;
  const key = shelfLabel.trim().toLowerCase();
  if (/^(past|dormant|kpis without)/i.test(key)) return PAST;
  const slot = SHELF_SLOTS[key] ?? hashSlot(key);
  return ramp[slot] ?? ramp[0];
}

/** On no layer: link types, watchlists, signals, organizations */
export const NEUTRAL = "#d9d9de";
/** On a layer, but past: dormant clients */
export const PAST = "#656877";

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
