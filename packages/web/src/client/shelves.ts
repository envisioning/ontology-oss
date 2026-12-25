import type { LayerCard, OntologyLayerDef } from "./LayersView";
import { t, uiLang } from "./i18n";
import { sentenceCase } from "./search-index";

export interface Shelf {
  /** Its key, in English capitals in every language: it is in the URL */
  label: string;
  /** What the reader sees */
  name: string;
  color: string;
  cards: LayerCard[];
}

const MAX_SHELVES = 5;
const isSecondary = (label: string) => /^(past|dormant|kpis without)/i.test(label);

const keyOf = (c: LayerCard) => c.shelf ?? ((c.subtitle ?? c.color).split("·")[0]?.trim() || "items");

/** The shelf of a card in the language on screen. In English only the first word has a capital: "Strategic questions". */
export function shelfNameOf(card: LayerCard): string {
  const name = t(sentenceCase(keyOf(card)));
  return uiLang() === "en" ? name.replace(/(?<=.)\b[A-Z](?=[a-z])/g, (c) => c.toLowerCase()) : name;
}

/** The name of a shelf by its key */
export const shelfName = (layer: OntologyLayerDef | undefined, label: string): string =>
  (layer && shelvesOf(layer).find((s) => s.label === label)?.name) ?? sentenceCase(label.toLowerCase());

/** The sub-layers of a layer, largest first. The canvas, the sidebar and the URL all use these. */
export function shelvesOf(layer: OntologyLayerDef): Shelf[] {
  const byLabel = new Map<string, LayerCard[]>();
  for (const c of layer.cards) {
    const label = keyOf(c);
    byLabel.set(label, [...(byLabel.get(label) ?? []), c]);
  }
  const sorted = [...byLabel].sort(
    (a, b) => Number(isSecondary(a[0])) - Number(isSecondary(b[0])) || b[1].length - a[1].length,
  );
  const shelves = sorted.slice(0, MAX_SHELVES).map(([label, cards]) => ({
    label: label.toUpperCase(),
    name: cards[0] ? shelfNameOf(cards[0]) : label,
    color: cards[0]?.color ?? layer.accent,
    cards: [...cards],
  }));
  const rest = sorted.slice(MAX_SHELVES).flatMap(([, cards]) => cards);
  const last = shelves[MAX_SHELVES - 1];
  if (last && rest.length > 0) {
    last.label += " & MORE";
    last.name = t("{shelf} & more", { shelf: last.name });
    last.cards.push(...rest);
  }
  return shelves;
}
