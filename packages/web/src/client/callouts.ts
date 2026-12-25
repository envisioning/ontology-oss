import type { RadialAtlasCallout } from "../radial-atlas/types";
import { t } from "./i18n";
import type { MapNode } from "./payload";

/** Below these a fact is not worth a card. */
const MIN_DEPENDENTS = 4;
const MIN_SIGNALS = 3;
const MIN_SHARE = 0.25;

interface Item {
  id: string;
  title: string;
  unproven?: boolean;
  node?: MapNode;
}

/**
 * What stands out on a map, for the cards beside the radial view. Every card is a count from the
 * data that its own item confirms when it opens. No scores, no guesses. At most one card per item.
 */
export function calloutsFor(
  items: Item[],
  count: {
    dependents: (id: string) => number;
    links: (id: string) => number;
    signals: (id: string) => number;
  },
): RadialAtlasCallout[] {
  const out: RadialAtlasCallout[] = [];
  const add = (pool: Item[], size: (i: Item) => number, min: number, fact: (n: number) => string) => {
    const top = pool
      .filter((i) => !out.some((c) => c.slug === i.id))
      .reduce<Item | null>((best, i) => (best && size(best) >= size(i) ? best : i), null);
    if (top && size(top) >= min) out.push({ slug: top.id, fact: fact(size(top)), name: top.title });
  };
  const isPerson = (i: Item) => i.node?.type === "person";
  const dependents = (i: Item) => count.dependents(i.id);

  add(items.filter(isPerson), dependents, MIN_DEPENDENTS, (n) => t("{n} items depend on one person", { n }));
  add(
    items.filter((i) => i.unproven),
    (i) => count.links(i.id),
    MIN_DEPENDENTS,
    (n) => t("Not verified, has {n} links", { n }),
  );
  add(items.filter((i) => !isPerson(i)), dependents, MIN_DEPENDENTS, (n) => t("{n} items depend on this", { n }));

  const clients = items.filter((i) => i.node?.type === "client-organization" && (i.node.signed ?? 0) > 0);
  const signed = clients.reduce((sum, i) => sum + (i.node?.signed ?? 0), 0);
  if (clients.length > 1) {
    add(clients, (i) => (i.node?.signed ?? 0) / signed, MIN_SHARE, (n) => t("{n}% of signed revenue", { n: Math.round(n * 100) }));
  }
  add(items, (i) => count.signals(i.id), MIN_SIGNALS, (n) => t("Most signals: {n}", { n }));
  return out.slice(0, 4);
}
