import { type RefObject, useLayoutEffect, useState } from "react";
import type { ViewRect } from "./use-pan-zoom";

/** The isometric drawing, in SVG units. Everything that depends on the canvas comes from `fitLayers`. */
export const CX = 480;
export const HALF_W = 215;
export const HALF_H = 72;
export const TOP_Y = 92;
export const SLAB = 7;
/** Between two planes while another one is open */
export const SQUEEZE_STEP = 38;

export interface CanvasSize {
  w: number;
  h: number;
}

export interface LayersFit {
  /** Names in the gaps beside the planes, not in a column on their left */
  compact: boolean;
  /** A canvas too low for names in the gaps: the planes lie closer, with their names in one column on the left */
  low: boolean;
  /** Font size in SVG units per pixel of the design, so text keeps its size while the planes grow */
  text: number;
  /** Between two planes at rest */
  step: number;
  /** Height of an open layer */
  cube: number;
  /** What the canvas shows, at rest and with a layer open. `y` of an open view is relative to its plane. */
  view: ViewRect;
}

const MIN_STEP = 114;
const MAX_STEP = 170;
const MIN_CUBE = 195;
const MAX_CUBE = 320;
/** The lines between a plane and its names, and the widest names, in pixels at text size 1 */
const LEAD = 52;
export const NAMES = 270;
/** Room beside a plane when its names are in the gaps */
const EDGE = 20;
/** A low canvas: between two planes, the column of names in pixels, and the size under which names in the gaps get too small */
const LOW_STEP = 72;
const LOW_NAMES = 122;
const LOW_SCALE = 0.7;
/** Before the canvas is measured (prerender) */
const DEFAULT_SIZE: CanvasSize = { w: 1100, h: 760 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Lay the planes out for this canvas: as large as it allows, with names beside them where they fit.
 * A tall canvas spreads the planes, a narrow one moves the names into the gaps.
 */
export function fitLayers(size: CanvasSize | null, layerCount: number, open: boolean): LayersFit {
  const { w, h } = size && size.w > 0 && size.h > 0 ? size : DEFAULT_SIZE;
  const gaps = Math.max(1, layerCount - 1);
  const planes = 2 * HALF_W;
  // Above the first plane and below the last one
  const ends = TOP_Y + HALF_H + SLAB + EDGE;

  const minHeight = open ? MIN_CUBE + 2 * HALF_H + 48 : ends + gaps * MIN_STEP;
  const besideByWidth = (w - NAMES) / (planes + LEAD + EDGE);
  const gapsByWidth = w / (planes + 2 * EDGE);
  const beside = Math.min(besideByWidth, h / minHeight);
  const inGaps = Math.min(gapsByWidth, h / minHeight);
  // Names beside the planes say more, so they may cost a little of the size. An open layer gains more from them.
  const compact = beside < inGaps * (open ? 0.6 : 0.85);

  if (compact && !open && h / minHeight < Math.min(LOW_SCALE, gapsByWidth)) {
    const across = (w - LOW_NAMES) / (planes + EDGE);
    const size = Math.min(across, h / (ends + gaps * LOW_STEP));
    const lowStep = clamp((h / size - ends) / gaps, LOW_STEP, MIN_STEP);
    const column = LOW_NAMES / size;
    return {
      compact,
      low: true,
      text: 1 / size,
      step: lowStep,
      cube: MIN_CUBE,
      view: { x: CX - HALF_W - column, y: 0, w: planes + column + EDGE, h: ends + gaps * lowStep },
    };
  }

  const byWidth = compact ? gapsByWidth : besideByWidth;
  const scale = compact ? inGaps : beside;
  const text = clamp(1 / scale, 0.45, compact ? 1.2 : 1.6);
  const roomy = h / byWidth;
  const step = clamp((roomy - ends) / gaps, MIN_STEP, MAX_STEP);
  const cube = clamp(roomy - 2 * HALF_H - 48 - gaps * SQUEEZE_STEP, MIN_CUBE, MAX_CUBE);

  const names = LEAD + NAMES * text;
  const left = compact ? EDGE : names;
  return {
    compact,
    low: false,
    text,
    step,
    cube,
    view: {
      x: CX - HALF_W - left,
      y: open ? -HALF_H - 24 : 0,
      w: planes + left + EDGE,
      h: open ? cube + 2 * HALF_H + 48 : ends + gaps * step,
    },
  };
}

/** The size of an element in pixels, null until it is on the page. */
export function useSize(ref: RefObject<Element | null>): CanvasSize | null {
  const [size, setSize] = useState<CanvasSize | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      setSize((old) => (old && old.w === next.w && old.h === next.h ? old : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return size;
}
