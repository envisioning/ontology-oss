/** One character of the 11px mono the labels are set in, and the air between two labels, in px. */
const CHAR = 6.7;
const GAP = 8;
/** A step smaller than this part of the highest bar is not worth a label. */
const STEP = 0.04;

export interface BarLabel {
  index: number;
  /** The left edge in px, inside the chart. */
  left: number;
  /** The highest bar under the label, from 0 to 1: the label stands on that one, never across it. */
  over: number;
}

export const labelWidth = (text: string) => text.length * CHAR;

/** Where a label for one bar goes: centred on it, but kept inside the chart. */
export function labelLeft(index: number, count: number, text: string, width: number): number {
  const wide = labelWidth(text);
  const middle = ((index + 0.5) / count) * width;
  return Math.max(0, Math.min(width - wide, middle - wide / 2));
}

/**
 * Which bars carry their value. The newest always does. Then the peak, the start, and the months where the
 * value moved, the largest move first, each only where it does not touch one that is already there.
 * A month that repeats the one before it says nothing new and stays bare.
 */
export function barLabels(values: readonly number[], texts: readonly string[], width: number): BarLabel[] {
  const end = values.length - 1;
  if (end < 0 || width <= 0) return [];
  const high = Math.max(1, ...values);
  const peak = values.indexOf(Math.max(...values));
  const worth = values.map((value, i) => {
    if (i === end) return Infinity;
    if (i === peak && value > values[end]!) return 3;
    if (i === 0) return 2;
    const move = Math.abs(value - values[i - 1]!) / high;
    return move < STEP ? 0 : move;
  });
  const placed: BarLabel[] = [];
  const order = values.map((_, i) => i).sort((a, b) => (worth[a] === worth[b] ? b - a : worth[b]! - worth[a]!));
  for (const index of order) {
    if (worth[index] === 0) continue;
    const text = texts[index]!;
    const left = labelLeft(index, values.length, text, width);
    const right = left + labelWidth(text);
    if (placed.some((p) => left < p.left + labelWidth(texts[p.index]!) + GAP && p.left < right + GAP)) continue;
    const column = width / values.length;
    const under = values.slice(Math.floor(left / column), Math.ceil(right / column));
    placed.push({ index, left, over: Math.max(0, ...under) / high });
  }
  return placed;
}

/** Between a label and the line it stands on or under, and the height of its text, in px. */
const AIR = 6;
const TEXT = 11;
/** Further from its own point than this, a label reads as the label of another one. */
const AWAY = 10;

export interface LineLabel {
  index: number;
  left: number;
  /** The lower edge of the text over the foot of the chart, in px. */
  bottom: number;
}

/**
 * Which points of a line carry their value: the newest first, then the highest, the lowest, the start, and
 * the largest turns, each where its text stands clear of the line, of the other labels and close to its own
 * point. `xs` and `ys` are px.
 */
export function lineLabels(xs: readonly number[], ys: readonly number[], texts: readonly string[], width: number): LineLabel[] {
  const end = xs.length - 1;
  if (end < 1 || width <= 0) return [];
  const high = ys.indexOf(Math.max(...ys));
  const low = ys.indexOf(Math.min(...ys));
  const turn = (i: number) => {
    const [a, b] = [ys[i]! - ys[i - 1]!, ys[i]! - ys[i + 1]!];
    return a * b > 0 && Math.min(Math.abs(a), Math.abs(b)) > TEXT ? Math.min(Math.abs(a), Math.abs(b)) : 0;
  };
  const inner = xs.map((_, i) => i).filter((i) => i > 0 && i < end && turn(i) > 0);
  const order = [...new Set([end, high, low, 0, ...inner.sort((a, b) => turn(b) - turn(a))])];
  /** The height of the line at a place, between two points too */
  const lineAt = (x: number) => {
    const i = Math.max(1, xs.findIndex((v) => v >= x));
    const [x0, x1] = [xs[i - 1]!, xs[i]!];
    return ys[i - 1]! + ((ys[i]! - ys[i - 1]!) * (x - x0)) / (x1 - x0 || 1);
  };
  const placed: Array<LineLabel & { right: number }> = [];
  for (const index of order) {
    const wide = labelWidth(texts[index]!);
    const left = Math.max(0, Math.min(width - wide, xs[index]! - wide / 2));
    const right = left + wide;
    const under = [lineAt(Math.max(xs[0]!, left)), lineAt(Math.min(xs[end]!, right)), ...ys.filter((_, i) => xs[i]! >= left && xs[i]! <= right)];
    const own = ys[index]!;
    const above = Math.max(...under);
    const below = Math.min(...under);
    const spots = [
      ...(above - own <= AWAY ? [above + AIR] : []),
      ...(own - below <= AWAY && below - AIR - TEXT >= 2 ? [below - AIR - TEXT] : []),
    ];
    // A low point has its value under it, where there is room.
    if (index === low || (index !== 0 && own < ys[index - 1]!)) spots.reverse();
    const bottom =
      index === end
        ? above + AIR
        : spots.find((b) =>
            placed.every((p) => right + GAP <= p.left || left >= p.right + GAP || b >= p.bottom + TEXT + 2 || b + TEXT + 2 <= p.bottom),
          );
    if (bottom !== undefined) placed.push({ index, left, right, bottom });
  }
  return placed.map(({ index, left, bottom }) => ({ index, left, bottom }));
}
