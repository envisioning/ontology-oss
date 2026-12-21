import type { LayerCard, OntologyLayerDef } from "./LayersView";

export interface Shelf {
  label: string;
  color: string;
  cards: LayerCard[];
}

const MAX_SHELVES = 5;
const isSecondary = (label: string) => /^(past|dormant|kpis without)/i.test(label);

/** The sub-layers of a layer, largest first. The canvas, the sidebar and the URL all use these. */
export function shelvesOf(layer: OntologyLayerDef): Shelf[] {
  const byLabel = new Map<string, LayerCard[]>();
  for (const c of layer.cards) {
    const label = c.shelf ?? ((c.subtitle ?? c.color).split("·")[0]?.trim() || "items");
    byLabel.set(label, [...(byLabel.get(label) ?? []), c]);
  }
  const sorted = [...byLabel].sort(
    (a, b) => Number(isSecondary(a[0])) - Number(isSecondary(b[0])) || b[1].length - a[1].length,
  );
  const shelves = sorted.slice(0, MAX_SHELVES).map(([label, cards]) => ({
    label: label.toUpperCase(),
    color: cards[0]?.color ?? layer.accent,
    cards: [...cards],
  }));
  const rest = sorted.slice(MAX_SHELVES).flatMap(([, cards]) => cards);
  const last = shelves[MAX_SHELVES - 1];
  if (last && rest.length > 0) {
    last.label += " & MORE";
    last.cards.push(...rest);
  }
  return shelves;
}
