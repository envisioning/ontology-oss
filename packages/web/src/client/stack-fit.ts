import type { LayerCard, OntologyLayerDef } from "./LayersView";
import type { CanvasSize } from "./layers-fit";
import { type Shelf, shelvesOf } from "./shelves";

/** Between two rows and two cells: the lines of the grid */
const GAP = 4;
const PAD = 8;
/** The line with the name of a shelf, and that of a layer on a narrow canvas */
const NAME_H = 20;
const HEAD_H = 20;
/** From this width the names of the layers stand in a column on the left */
const WIDE = 620;
/** Between two dots, in pixels */
const MAX_PITCH = 28;
const MIN_PITCH = 5;
/** An item with its name beside its dot */
const NAMED_W = 150;
const NAMED_MAX_W = 260;
const NAMED_H = 28;
const NAMED_MAX_H = 42;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StackSlot extends Box {
  card: LayerCard;
  layerIndex: number;
  shelf: string;
  /** The middle of its dot. The box is what takes the press. */
  cx: number;
  cy: number;
  /** The largest dot that keeps clear of its neighbours */
  maxR: number;
  named: boolean;
}

export interface StackCell extends Box {
  layerIndex: number;
  shelf: Shelf;
  /** There is room for its name */
  titled: boolean;
}

export interface StackFit {
  wide: boolean;
  /** The name of each layer */
  heads: Box[];
  cells: StackCell[];
  slots: StackSlot[];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** The name, a space and its count in a circle */
const nameWidth = (shelf: Shelf) =>
  (shelf.name.length + 1) * 6.6 + Math.max(18, String(shelf.cards.length).length * 6.6 + 8) + 2 * PAD;
const fitsIn = (n: number, w: number, h: number, pitch: number) => Math.floor(w / pitch) * Math.floor(h / pitch) >= n;

/** The largest distance between dots at which all of them lie in the box */
function pitchFor(n: number, w: number, h: number): number {
  for (let p = MAX_PITCH; p > MIN_PITCH; p--) if (fitsIn(n, w, h, p)) return p;
  return Math.max(1, Math.min(MIN_PITCH, Math.sqrt((w * h) / Math.max(1, n)) * 0.8));
}

/**
 * Widths of the shelves of a closed layer: as many columns of dots as each one needs, and room for its name
 * when all names fit. What is left over is shared out. Null when the dots do not fit at this distance.
 */
function closedWidths(shelves: Shelf[], width: number, dotsH: number, pitch: number, names: boolean): number[] | null {
  const rows = Math.max(1, Math.floor(dotsH / pitch));
  const need = shelves.map((s) =>
    Math.max(names ? nameWidth(s) : 0, Math.ceil(s.cards.length / rows) * pitch + 2 * PAD),
  );
  const sum = need.reduce((a, b) => a + b, 0);
  return sum > width ? null : need.map((w) => (w / sum) * width);
}

/** Widths in the open layer: by the number of items, and nearly all of it for an open shelf. */
function openWidths(shelves: Shelf[], width: number, open: string | null): number[] {
  const least = shelves.map((s) => Math.min(nameWidth(s), (width / shelves.length) * 0.8));
  const rest = width - least.reduce((a, b) => a + b, 0);
  const weight = shelves.map((s) => (open ? Number(s.label === open) : s.cards.length));
  const sum = weight.reduce((a, b) => a + b, 0) || 1;
  return least.map((w, i) => w + (rest * weight[i]!) / sum);
}

/**
 * The flat drawing of the planes: a row for each layer, a cell for each shelf, a dot for each item on one
 * regular grid. At rest the distance between dots is the same everywhere, so a longer cell holds more.
 * An open layer takes the height, and its items get their names where these fit.
 */
export function fitStack(size: CanvasSize, layers: OntologyLayerDef[], openLayerId: string | null, openShelf: string | null): StackFit {
  const wide = size.w >= WIDE;
  const headW = wide ? clamp(size.w * 0.22, 150, 210) : 0;
  const count = layers.length;
  const openAt = layers.findIndex((l) => l.id === openLayerId);
  const room = size.h - GAP * Math.max(0, count - 1);
  const least = wide ? 34 : HEAD_H + 20;
  const closedH = openAt < 0 ? room / Math.max(1, count) : Math.min(least, (room * 0.5) / Math.max(1, count - 1));
  const openH = room - closedH * (count - 1);
  const cellsX = wide ? headW + GAP : 0;
  const cellsW = size.w - cellsX;
  const top = wide ? 0 : HEAD_H;

  const shelvesAt = layers.map(shelvesOf);
  const cellsWidth = (shelves: Shelf[]) => cellsW - GAP * Math.max(0, shelves.length - 1);
  const closedInner = closedH - top;
  const titledRows = closedInner >= NAME_H + 20;
  const dotsH = (named: boolean) => Math.max(4, closedInner - (named ? NAME_H + PAD / 2 : PAD));

  // One distance for all closed layers. A layer whose names do not fit goes without them.
  let pitch = MAX_PITCH;
  const widthsAt = (shelves: Shelf[], p: number) =>
    (titledRows ? closedWidths(shelves, cellsWidth(shelves), dotsH(true), p, true) : null) ??
    closedWidths(shelves, cellsWidth(shelves), dotsH(titledRows), p, false);
  const closed = shelvesAt.filter((s, i) => i !== openAt && s.length > 0);
  while (pitch > MIN_PITCH && closed.some((s) => !widthsAt(s, pitch))) pitch--;

  const heads: Box[] = [];
  const cells: StackCell[] = [];
  const slots: StackSlot[] = [];
  let y = 0;
  shelvesAt.forEach((shelves, li) => {
    const isOpen = li === openAt;
    const h = isOpen ? openH : closedH;
    heads.push({ x: 0, y, w: wide ? headW : size.w, h: wide ? h : HEAD_H });
    const widths = isOpen
      ? openWidths(shelves, cellsWidth(shelves), openShelf)
      : (widthsAt(shelves, pitch) ?? openWidths(shelves, cellsWidth(shelves), null));
    let x = cellsX;
    shelves.forEach((shelf, i) => {
      const w = widths[i]!;
      const cell: StackCell = {
        x,
        y: y + top,
        w,
        h: h - top,
        layerIndex: li,
        shelf,
        titled: isOpen || (titledRows && w >= nameWidth(shelf) - 1),
      };
      cells.push(cell);
      const inner: Box = {
        x: x + PAD,
        y: cell.y + (isOpen || titledRows ? NAME_H : PAD / 2),
        w: Math.max(4, w - 2 * PAD),
        h: isOpen ? Math.max(4, cell.h - NAME_H - PAD / 2) : dotsH(titledRows),
      };
      slots.push(...slotsIn(inner, shelf, li, isOpen ? null : pitch));
      x += w + GAP;
    });
    y += h + GAP;
  });
  return { wide, heads, cells, slots };
}

function slotsIn(box: Box, shelf: Shelf, layerIndex: number, shared: number | null): StackSlot[] {
  const n = shelf.cards.length;
  const slot = (card: LayerCard, at: Box, cx: number, maxR: number, named: boolean): StackSlot => ({
    ...at, card, layerIndex, shelf: shelf.label, cx, cy: at.y + at.h / 2, maxR, named,
  });
  if (shared === null) {
    const cols = Math.min(n, Math.floor(box.w / NAMED_W));
    const h = cols > 0 ? Math.min(NAMED_MAX_H, box.h / Math.ceil(n / cols)) : 0;
    if (h >= NAMED_H) {
      const w = Math.min(NAMED_MAX_W, box.w / cols);
      return shelf.cards.map((card, i) => {
        const at = { x: box.x + (i % cols) * w, y: box.y + Math.floor(i / cols) * h, w, h };
        return slot(card, at, at.x + 9, 8, true);
      });
    }
  }
  const p = shared !== null && fitsIn(n, box.w, box.h, shared) ? shared : pitchFor(n, box.w, box.h);
  const cols = Math.max(1, Math.floor(box.w / p));
  return shelf.cards.map((card, i) => {
    const at = { x: box.x + (i % cols) * p, y: box.y + Math.floor(i / cols) * p, w: p, h: p };
    return slot(card, at, at.x + p / 2, p * 0.4, false);
  });
}
