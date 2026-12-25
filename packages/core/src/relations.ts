import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import type { Strength } from "./panel.js";

export interface PlacedNode {
  name: string;
  x: number;
  y: number;
  r: number;
  trend: Strength["tracks"][number]["trend"];
  /** Its first link in the list, for the reader who cannot use the picture */
  links: number;
}
export interface PlacedNet {
  width: number;
  height: number;
  nodes: PlacedNode[];
  links: Array<{ a: PlacedNode; b: PlacedNode; width: number }>;
}

/** About how wide a name is at 13px, so two names do not lie on each other */
const wide = (name: string) => Math.min(name.length, LINE) * 6.9;
const LINE = 18;

/** A name on one or two lines */
export function linesOf(name: string): string[] {
  if (name.length <= LINE) return [name];
  const words = name.split(" ");
  let best = 1;
  const longest = (i: number) => Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length);
  for (let i = 1; i < words.length; i++) if (longest(i) < longest(best)) best = i;
  return words.length === 1 ? [name] : [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/**
 * Where each practice stands: linked ones pull each other, all push each other away. Worked out once when the page is
 * built, always the same for the same data, so the page needs no script.
 */
export function placeRelations(strength: Strength, ratio = 1.45): PlacedNet {
  const relations = strength.relations ?? [];
  const names = [...new Set(relations.flatMap((x) => [x.a, x.b]))];
  type N = SimulationNodeDatum & PlacedNode;
  const nodes: N[] = names.map((name, i) => {
    const t = strength.tracks.find((x) => x.name === name);
    const angle = i * 2.399963;
    return { name, r: 5 + Math.sqrt(t?.recent ?? 1) * 0.75, trend: t?.trend ?? "few", links: relations.filter((x) => x.a === name || x.b === name).length, x: ratio * 14 * Math.sqrt(i) * Math.cos(angle), y: 14 * Math.sqrt(i) * Math.sin(angle) };
  });
  const byName = new Map(nodes.map((n) => [n.name, n]));
  const links = relations.map((x) => ({ source: byName.get(x.a) as N, target: byName.get(x.b) as N, stories: x.stories }));
  forceSimulation(nodes)
    .force("link", forceLink<N, (typeof links)[number]>(links).distance(74).strength(0.55))
    .force("push", forceManyBody().strength(-260).distanceMax(420))
    .force("x", forceX(0).strength(0.05 / ratio))
    .force("y", forceY(0).strength(0.05 * ratio))
    .force("room", forceCollide<N>((n) => n.r + 16))
    .stop()
    .tick(500);
  // Then names make room for each other: a circle and the words below it are one box.
  const box = (n: N) => {
    const w = Math.max(n.r, ...linesOf(n.name).map((l) => wide(l) / 2)) + 5;
    return { l: n.x! - w, r: n.x! + w, t: n.y! - n.r - 4, b: n.y! + n.r + 6 + linesOf(n.name).length * 15 };
  };
  for (let round = 0; round < 600; round++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const [p, q] = [nodes[i] as N, nodes[j] as N];
        const [a, b] = [box(p), box(q)];
        const [dx, dy] = [Math.min(a.r, b.r) - Math.max(a.l, b.l), Math.min(a.b, b.b) - Math.max(a.t, b.t)];
        if (dx <= 0 || dy <= 0) continue;
        moved = true;
        if (dx < dy) {
          const s = (p.x! <= q.x! ? 1 : -1) * (dx / 2 + 0.5);
          p.x! -= s;
          q.x! += s;
        } else {
          const s = (p.y! <= q.y! ? 1 : -1) * (dy / 2 + 0.5);
          p.y! -= s;
          q.y! += s;
        }
      }
    }
    if (!moved) break;
  }
  const boxes = nodes.map(box);
  const [left, top] = [Math.min(0, ...boxes.map((b) => b.l)) - 8, Math.min(0, ...boxes.map((b) => b.t)) - 8];
  for (const n of nodes) {
    n.x = Number((n.x! - left).toFixed(1));
    n.y = Number((n.y! - top).toFixed(1));
    n.r = Number(n.r.toFixed(1));
  }
  return {
    width: Math.ceil(Math.max(0, ...boxes.map((b) => b.r)) - left + 8),
    height: Math.ceil(Math.max(0, ...boxes.map((b) => b.b)) - top + 8),
    nodes: nodes as PlacedNode[],
    links: links.map((l) => ({ a: l.source, b: l.target, width: Number(Math.min(6, 1 + Math.sqrt(l.stories) / 2).toFixed(1)) })),
  };
}
