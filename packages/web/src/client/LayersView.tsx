import type { ShelfName } from "./glossary";
import { CanvasCount, CountAfter, countWidth } from "./Count";
import { Dot } from "./Dot";
import { type PointerEvent, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NAMES, CX, HALF_H, HALF_W, SLAB, SQUEEZE_STEP, TOP_Y, fitLayers, useSize } from "./layers-fit";
import { Tick } from "./haptics";
import { type Light, useLight } from "./light";
import { pressable } from "./pressable";
import { t, tn } from "./i18n";
import { shelfNameOf, shelvesOf } from "./shelves";
import { type Spring, createSpring } from "./motion";
import { useMedia } from "./use-media";
import { dotGrowth } from "../radial-atlas/types";
import { type Focus, type ViewRect, usePanZoom } from "./use-pan-zoom";
import { GROUND, INK, ink, wordIn } from "./palette";

export interface LayerCard {
  id: string;
  title: string;
  subtitle?: string;
  /** Real substance summary shown when zoomed into a sub-layer */
  summary?: string;
  /** Orthogonal outside-in signal pulse for this node */
  signalPulse?: string;
  /** Optional explicit sub-layer shelf name inside an expanded isometric cube */
  shelf?: ShelfName;
  badge?: string;
  color: string;
  /** 1 = parent/category (top of cube), 2 = leaf/entity (bottom of cube) */
  depth?: number;
  /** Parent node id (`part_of`) when nested inside a sub-layer grouping */
  parentId?: string;
  isBlankMeasure?: boolean;
  /** 0 to 1: how linked it is, next to the most linked item. Sets the size of its dot. */
  hub?: number;
  /** Not observed yet: drawn as a ring */
  unproven?: boolean;
}

export interface OntologyLayerDef {
  id: string;
  index: number;
  title: string;
  question: string;
  accent: string;
  cards: LayerCard[];
}

/** How long the first-load animation runs, from data to the last dot. */
export const INTRO_MS = 1200;
const LAYER_STAGGER_MS = 60;

/** How strong the layers and shelves are drawn that are not the open one. Their names stay readable. */
export const CLOSED = 0.1;

/** A dot lying on its plane */
const markPath = (r: number) => {
  const h = r * 0.55;
  return `M${-r} 0A${r} ${h} 0 1 0 ${r} 0A${r} ${h} 0 1 0 ${-r} 0Z`;
};

/** Keeps a label readable where it crosses a plane. */
const HALO = {
  stroke: GROUND,
  strokeWidth: 4,
  strokeLinejoin: "round",
  paintOrder: "stroke",
} as const;

/** "Customers & Revenue" on two short lines. */
const twoLines = (title: string) => {
  const joint = [" & ", " ja ", " en ", " und ", " e "].map((x) => title.lastIndexOf(x)).find((x) => x > 0);
  const at = joint ?? title.lastIndexOf(" ");
  return at < 0 ? [title] : [title.slice(0, at), title.slice(at + 1)];
};
/** The name of a layer in the welcome: larger, alone beside its line, and never wider than the column of names */
const welcomeName = (title: string, room: number) => {
  const lines = title.length > 22 ? twoLines(title) : [title];
  const longest = Math.max(...lines.map((line) => line.length));
  // A bold capital with its spacing is about 0.76 of the font size wide.
  return { lines, size: Math.max(11, Math.min(16, NAMES / (longest * 0.76), room / lines.length / 1.1)) };
};
/** A name on the canvas, in full, on lines of about 28 letters */
const wrapped = (title: string) =>
  title.split(" ").reduce<string[]>((lines, word) => {
    const line = lines.at(-1);
    if (line === undefined || line.length + word.length > 28) return [...lines, word];
    return [...lines.slice(0, -1), `${line} ${word}`];
  }, []);
const BLOOM_MS = 360;

/** What a layer holds, for the names beside its plane */
function breakdownOf(layer: OntologyLayerDef) {
  const counts = new Map<string, number>();
  let missingCount = 0;
  for (const c of layer.cards) {
    if (c.isBlankMeasure) missingCount++;
    const key = shelfNameOf(c);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const breakdown = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    // Whole names only, as many as fit beside the plane.
    .reduce((line, part) => {
      const next = line ? `${line} · ${part}` : part;
      return !line || next.length <= 44 ? next : line;
    }, "");
  return { missingCount, breakdown };
}

/** One line from the change outside to an item, with a mark that travels along it once. */
function Reach({ from, to, color }: { from: { x: number; y: number }; to: { x: number; y: number }; color: string }) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const run = useRef<SVGElement>(null);
  const mid = (from.y + to.y) / 2;
  const d = `M ${from.x} ${from.y} C ${from.x} ${mid}, ${to.x} ${mid}, ${to.x} ${to.y}`;
  // The clock of an SVG starts with the page, so the movement starts by hand.
  useEffect(() => (run.current as (SVGElement & { beginElement?: () => void }) | null)?.beginElement?.(), []);
  return (
    <g className="arrive">
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeOpacity="0.85" />
      {!still && (
        <g className="traveller">
          <circle r="4" fill={INK}>
            <animateMotion ref={run as never} path={d} dur="0.8s" begin="indefinite" fill="freeze" />
          </circle>
        </g>
      )}
    </g>
  );
}

/** A finger has no hover: it would leave what it touched lit. */
export const byMouse = (run: () => void) => (e: PointerEvent) => {
  if (e.pointerType !== "touch") run();
};

interface IsoDotProps {
  card: LayerCard;
  x: number;
  y: number;
  /** While the first load plays: when it grows, in ms */
  delay?: number;
  /** 1 is in full */
  strength: number;
  interactive: boolean;
  onHover: (id: string, on: boolean) => void;
  onPick: (id: string) => void;
}

export const dotSize = (card: LayerCard) => 3 + (card.hub ?? 0) * 5;

function DotShape({ card, r, fill = card.color }: { card: LayerCard; r: number; fill?: string }) {
  return (
    <path
      d={markPath(r)}
      fill={card.unproven ? GROUND : fill}
      stroke={card.unproven ? fill : "none"}
      strokeWidth="1.5"
      pointerEvents="none"
    />
  );
}

/**
 * A dot that something points at, over the lines: they end at its edge. A linked one has a dark rim. The
 * chosen, hovered and lit ones have one thin ring with a gap. Never a glow, and never two rings.
 */
function Marked({ card, ring, chosen }: { card: LayerCard; ring: boolean; chosen: boolean }) {
  const r = dotSize(card);
  return (
    <>
      <path
        d={markPath(r + (ring ? 4 : 1.8))}
        fill={GROUND}
        stroke={ring ? INK : "none"}
        strokeWidth="1.3"
      />
      <DotShape card={card} r={r} fill={chosen ? INK : undefined} />
    </>
  );
}

/**
 * One item on its plane. It is drawn again only when it changes itself: a plane that moves carries its
 * dots along, and the zoom sets their size through `--dot` on the drawing.
 */
const IsoDot = memo(function IsoDot({
  card,
  x,
  y,
  delay,
  strength,
  interactive,
  onHover,
  onPick,
}: IsoDotProps) {
  const dotR = dotSize(card);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the sidebar lists every node as a button
    <g
      style={{
        transform: `translate(${x}px, ${y}px) scale(var(--dot, 1))`,
        cursor: interactive ? "pointer" : "default",
        pointerEvents: interactive ? "auto" : "none",
        transition: "opacity 220ms ease",
      }}
      opacity={strength}
      onPointerEnter={byMouse(() => interactive && onHover(card.id, true))}
      onPointerLeave={() => onHover(card.id, false)}
      onClick={(e) => {
        if (!interactive) return;
        e.stopPropagation();
        onPick(card.id);
      }}
    >
      {/* Fixed invariant hit target so hover never mutates pointer geometry (prevents flicker) and mobile taps are effortless */}
      <circle cx={0} cy={0} r={11} fill="transparent" />
      <g
        className={delay === undefined ? undefined : "seed"}
        style={
          delay === undefined ? undefined : { animationDelay: `${delay}ms` }
        }
      >
        {card.depth === 1 && (
          <path d={markPath(dotR + 2.4)} fill="none" stroke={card.color} strokeOpacity="0.45" strokeWidth="0.9" pointerEvents="none" />
        )}
        <DotShape card={card} r={dotR} />
      </g>
    </g>
  );
});

interface LayersViewProps {
  /** False while another view or, on a phone, another screen is open: then nothing here moves */
  visible: boolean;
  /** The welcome lies over it: no hint and no controls, as they would do nothing */
  watched?: boolean;
  /** No data yet: draw the empty planes with their real labels */
  loading: boolean;
  layers: OntologyLayerDef[];
  selectedSlug: string | null;
  connectedSlugs: Set<string>;
  highlightedNodeIds?: Set<string>;
  /** The open signal, or an event that is coming up. It lies on no plane, so it stands beside them, with a line to each item it touches. */
  signal?: { id: string; title: string } | null;
  focusedLayerId: string | null;
  focusedShelf: string | null;
  /** Nodes that pending proposals would link to the selected node */
  suggestedSlugs: Set<string>;
  onFocusLayer: (layerId: string | null) => void;
  onFocusShelf: (shelfLabel: string | null) => void;
  onSelectNode: (slug: string) => void;
}

interface PlacedIsoNode {
  card: LayerCard;
  layerIndex: number;
  /** On its plane, from the height of its centre */
  x: number;
  y: number;
  /** How far down it sits in an open layer, from 0 to 1 */
  part: number;
}

interface PlacedShelf {
  /** Its key */
  label: string;
  name: string;
  color: string;
  part: number;
  nodes: PlacedIsoNode[];
}

/** The layer that the welcome holds open, if one of those it names has sublayers */
export const openByLight = (layers: readonly OntologyLayerDef[], light: Light) =>
  light.open?.find((id) => layers.some((l) => l.id === id && shelvesOf(l).length > 1)) ?? null;

/** Where an open signal stands: in the gap at the right corner, above the highest plane it touches */
function besidePlanes(top: number, centers: readonly number[], thicknesses: readonly number[]) {
  const x = CX + HALF_W - 24;
  // How far the edge of a plane is from the height of its centre there
  const slope = (HALF_H * 24) / HALF_W;
  const below = centers[top]! - slope;
  const above = top === 0 ? below - 72 : centers[top - 1]! + slope + thicknesses[top - 1]!;
  return { x, y: (above + below) / 2 };
}

/** Between two seeds of a sunflower, in radians */
const GOLDEN_ANGLE = 2.399963229728653;

/**
 * Interactive 5-Plane Isometric Ontology Stack.
 * Projects each layer's live entities onto a stacked isometric diamond plane
 * with vertical cross-layer connection beams when a node is selected or hovered.
 */
export function LayersView({
  visible,
  watched = false,
  loading,
  layers,
  selectedSlug,
  connectedSlugs,
  highlightedNodeIds,
  signal,
  focusedLayerId: chosenLayerId,
  focusedShelf,
  suggestedSlugs,
  onFocusLayer,
  onFocusShelf,
  onSelectNode,
}: LayersViewProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredShelf, setHoveredShelf] = useState<string | null>(null);
  const [ownHoveredLayerId, setHoveredLayerId] = useState<string | null>(null);
  const light = useLight();
  const focusedLayerId = chosenLayerId ?? openByLight(layers, light);
  const hoveredLayerId = ownHoveredLayerId ?? (light.shelf ? null : light.layerId) ?? null;
  // A whole layer or shelf lights as a plane; single nodes get a ring and a name.
  const litNodeIds = light.layerId ? [] : light.ids;

  // The drawing follows the size of its canvas, not of the window: the sidebar takes a part of that.
  const canvasRef = useRef<HTMLDivElement>(null);
  const size = useSize(canvasRef);
  const rest = useMemo(() => fitLayers(size, layers.length, false), [size, layers.length]);
  const opened = useMemo(() => fitLayers(size, layers.length, true), [size, layers.length]);
  /** The welcome opened this layer: the camera stays back, so the other layers stay in the picture until it has closed. */
  const wide = useRef(false);
  if (focusedLayerId) wide.current = !chosenLayerId;
  const { compact, text } = focusedLayerId && !wide.current ? opened : rest;
  const LAYER_STEP_Y = rest.step;
  const CUBE_H = opened.cube;

  // First data only: the dots grow outward from the centre of each plane, top plane first.
  const [introDone, setIntroDone] = useState(false);
  useEffect(() => {
    if (loading) return;
    const id = setTimeout(() => setIntroDone(true), INTRO_MS);
    return () => clearTimeout(id);
  }, [loading]);

  // Label hit areas: one solid block per row, sized so neighbouring rows never overlap.
  // With a layer open, rows sit SQUEEZE_STEP apart and shelves at least 31 apart.
  // Bands run past the viewBox so they always cover the full label, whatever its length.
  const BAND_OUTER = 480;
  const BAND_FADE = 360;
  const layerHit = focusedLayerId
    ? { top: -22, height: SQUEEZE_STEP }
    : { top: -36, height: 72 };
  const SHELF_HIT_H = 30;
  const labelShift = focusedLayerId ? -4 * text : 0; // centres the two lines in the band

  // At rest the band's inner edge follows the diamond, so label and plane read as one shape.
  // With a layer open the planes overlap, so the band stops at the corner.
  const bandPoints = (cy: number) => {
    const top = cy + layerHit.top;
    const bottom = top + layerHit.height;
    const corner = CX - HALF_W;
    const outer = CX - HALF_W - BAND_OUTER;
    const inset = (dy: number) => (focusedLayerId ? 0 : (dy / HALF_H) * HALF_W);
    return [
      [outer, top],
      [corner + inset(cy - top), top],
      [corner, cy],
      [corner, cy + SLAB],
      [corner + inset(bottom - cy - SLAB), bottom],
      [outer, bottom],
    ]
      .map((pt) => pt.join(","))
      .join(" ");
  };

  const { targetCenters, targetThicknesses } = useMemo(() => {
    const centers: number[] = [];
    const thicknesses: number[] = [];
    const focusedIdx = focusedLayerId
      ? layers.findIndex((l) => l.id === focusedLayerId)
      : -1;

    layers.forEach((_, li) => {
      const isFocused = li === focusedIdx;
      let cy: number;
      if (focusedIdx === -1) {
        cy = TOP_Y + li * LAYER_STEP_Y;
      } else if (li < focusedIdx) {
        cy = 82 + li * SQUEEZE_STEP;
      } else if (li === focusedIdx) {
        cy = 82 + focusedIdx * SQUEEZE_STEP + 38;
      } else {
        const belowStart = 82 + focusedIdx * SQUEEZE_STEP + 38 + CUBE_H + 54;
        cy = belowStart + (li - focusedIdx - 1) * SQUEEZE_STEP;
      }
      centers.push(cy);
      thicknesses.push(isFocused ? CUBE_H : SLAB);
    });
    return { targetCenters: centers, targetThicknesses: thicknesses };
  }, [focusedLayerId, layers, LAYER_STEP_Y, CUBE_H]);

  // The layer inflates into a volume and its neighbours glide apart. The planes and the thicknesses are one
  // list, so they move in step; a press on the way turns them round without a stop.
  const [frame, setFrame] = useState<readonly number[]>(() => [...targetCenters, ...targetThicknesses]);
  const springRef = useRef<Spring>(null);
  if (!springRef.current) springRef.current = createSpring(frame, () => 0.05, setFrame);
  const spring = springRef.current;
  useEffect(() => () => spring.stop(), [spring]);
  const movedFor = useRef(focusedLayerId);
  useLayoutEffect(() => {
    // Only opening and closing a layer moves; a new canvas size or new data is drawn at once.
    const moves = visible && movedFor.current !== focusedLayerId;
    movedFor.current = focusedLayerId;
    const target = [...targetCenters, ...targetThicknesses];
    if (moves) spring.to(target);
    else spring.jump(target);
  }, [focusedLayerId, spring, targetCenters, targetThicknesses, visible]);
  const count = layers.length;
  const fits = frame.length === 2 * count;
  const planeCenters = useMemo(() => (fits ? frame.slice(0, count) : targetCenters), [count, fits, frame, targetCenters]);
  const slabThicknesses = useMemo(() => (fits ? frame.slice(count) : targetThicknesses), [count, fits, frame, targetThicknesses]);

  // Where the dots lie on their plane. It depends on the data only, never on the movement.
  const { shelvesAt, byId } = useMemo(() => {
    const map = new Map<string, PlacedIsoNode>();
    const all = layers.map((layer, li): PlacedShelf[] => {
      const shelves = shelvesOf(layer);
      // Take one of each shelf in turn, so every shelf spreads over the whole plane and not over one ring.
      const interleaved: LayerCard[] = [];
      const longest = Math.max(0, ...shelves.map((shelf) => shelf.cards.length));
      for (let i = 0; i < longest; i++) {
        for (const shelf of shelves) if (shelf.cards[i]) interleaved.push(shelf.cards[i]!);
      }
      // As the seeds of a sunflower: turned by the golden angle, the plane fills evenly.
      const spots = new Map(
        interleaved.map((card, i) => {
          const away = interleaved.length === 1 ? 0 : Math.sqrt((i + 0.5) / interleaved.length);
          const turn = i * GOLDEN_ANGLE;
          return [
            card.id,
            { x: CX + Math.cos(turn) * away * HALF_W * 0.68, y: Math.sin(turn) * away * HALF_H * 0.58 },
          ] as const;
        }),
      );
      return shelves.map((shelf, i) => {
        // In an open layer the shelves part evenly: one at a half, two at a third and two thirds.
        const part = (i + 1) / (shelves.length + 1);
        const nodes = shelf.cards.map((card) => {
          const node = { card, layerIndex: li, part, ...spots.get(card.id)! };
          map.set(card.id, node);
          return node;
        });
        return { label: shelf.label, name: shelf.name, color: shelf.color, part, nodes };
      });
    });
    return { shelvesAt: all, byId: map };
  }, [layers]);

  /** Where a dot is in the drawing now, for what is drawn over the planes */
  const spotOf = (n: PlacedIsoNode) => ({
    x: n.x,
    y: n.y + planeCenters[n.layerIndex]! + n.part * (slabThicknesses[n.layerIndex]! - SLAB),
  });

  // The highest plane that the open signal touches
  const signalTop = useMemo(() => {
    const planes = signal ? [...(highlightedNodeIds ?? [])].flatMap((id) => byId.get(id)?.layerIndex ?? []) : [];
    return planes.length > 0 ? Math.min(...planes) : null;
  }, [byId, highlightedNodeIds, signal]);
  const signalSpot = signalTop === null ? null : besidePlanes(signalTop, planeCenters, slabThicknesses);

  // The view moves in on the open layer, driven by the same animation that inflates it.
  // An open layer needs no counts on the right (each shelf has its own), so that side is cropped.
  const baseView = useMemo<ViewRect>(() => {
    const full = rest.view;
    let openness = 0;
    let weightedCy = 0;
    planeCenters.forEach((cy, li) => {
      const v = Math.max(0, Math.min(1, ((slabThicknesses[li] ?? SLAB) - SLAB) / (CUBE_H - SLAB)));
      openness += v;
      weightedCy += v * cy;
    });
    if (openness < 0.001) return full;
    const stack = 82 + (layers.length - 1) * SQUEEZE_STEP + CUBE_H + 54 + HALF_H + SLAB + 20;
    const open: ViewRect = wide.current
      ? { ...full, h: Math.max(full.h, stack) }
      : { ...opened.view, y: weightedCy / openness + opened.view.y };
    const t = Math.min(1, openness);
    const mix = (a: number, b: number) => a + (b - a) * t;
    return {
      x: mix(full.x, open.x),
      y: mix(full.y, open.y),
      w: mix(full.w, open.w),
      h: mix(full.h, open.h),
    };
  }, [rest, opened, CUBE_H, layers.length, planeCenters, slabThicknesses]);
  // Where the planes will stand, not where they are on the way there: the camera and the planes arrive together.
  const focus = useMemo<Focus | null>(() => {
    const placed = (ids: Iterable<string>) => [...ids].flatMap((id) => byId.get(id) ?? []);
    const chosen = selectedSlug ? byId.get(selectedSlug) : undefined;
    // What the map does not draw, such as a signal, shows as what it touches.
    const items = chosen ? [chosen, ...placed(connectedSlugs)] : placed(highlightedNodeIds ?? []);
    if (!selectedSlug || items.length === 0) return null;
    const li = layers.findIndex((l) => l.id === focusedLayerId);
    const view = li < 0 ? rest.view : { ...opened.view, y: targetCenters[li]! + opened.view.y };
    const spots = items.map((n) => ({
      x: n.x - view.x - view.w / 2,
      y: n.y + targetCenters[n.layerIndex]! + n.part * (targetThicknesses[n.layerIndex]! - SLAB) - view.y - view.h / 2,
    }));
    if (signalTop !== null) {
      const from = besidePlanes(signalTop, targetCenters, targetThicknesses);
      spots.push({ x: from.x - view.x - view.w / 2, y: from.y - view.y - view.h / 2 });
    }
    return { id: selectedSlug, spots, view, room: { x: 150 * text, y: 60 } };
  }, [byId, connectedSlugs, focusedLayerId, highlightedNodeIds, layers, opened, rest, selectedSlug, signalTop, targetCenters, targetThicknesses, text]);
  const { svgRef, handlers, viewBox, zoom, zoomBy, resetZoom, isGliding } = usePanZoom(
    baseView,
    focusedLayerId,
    visible,
    focus,
  );
  // Dots grow a little on the screen while the space between them grows in full, also when a layer opens.
  const reach = (view: ViewRect) => (size ? Math.min(size.w / view.w, size.h / view.h) : 1);
  const closer = Math.max(1, reach(baseView) / reach(rest.view)) * zoom;
  const dotScale = dotGrowth(closer) / closer;
  const percent = Math.max(100, Math.round(zoom * 100));
  // On a narrow canvas the camera goes close to an open item. The names stay at the left edge and keep their size.
  const nameX = Math.max(CX - HALF_W - 14, Number.parseFloat(viewBox) + 6 / zoom);
  const nameText = text / zoom;

  const hoverDot = useCallback(
    (id: string, on: boolean) => {
      // A dot that passes under a resting pointer is not pointed at.
      if (on && isGliding()) return;
      setHoveredId((prev) => (on ? id : prev === id ? null : prev));
    },
    [isGliding],
  );
  const pick = useRef(onSelectNode);
  pick.current = onSelectNode;
  const pickDot = useCallback((id: string) => pick.current(id), []);
  const breakdowns = useMemo(() => new Map(layers.map((l) => [l.id, breakdownOf(l)])), [layers]);

  /** Where the change of the welcome stands: outside the planes, above them */
  const origin = { x: CX + HALF_W - 24, y: 26 };

  const activeId = hoveredId ?? selectedSlug;
  const activeNode = activeId ? byId.get(activeId) ?? null : null;

  // Cross-layer beams from selected node to its connected neighbors
  const beams = useMemo(() => {
    if (!selectedSlug) return [];
    const src = byId.get(selectedSlug);
    if (!src) return [];
    const list: Array<{ from: PlacedIsoNode; to: PlacedIsoNode }> = [];
    for (const slug of connectedSlugs) {
      const dst = byId.get(slug);
      if (dst && dst.card.id !== src.card.id) {
        list.push({ from: src, to: dst });
      }
    }
    return list;
  }, [byId, connectedSlugs, selectedSlug]);

  const selectedPlaced = selectedSlug ? byId.get(selectedSlug) : undefined;

  const hasHighlight = (highlightedNodeIds?.size ?? 0) > 0;
  // The welcome plays one change: what it does not reach steps back.
  const playing = Boolean(light.from);
  const alone = playing || Boolean(light.alone);
  const litSet = new Set(litNodeIds);
  /** One name per plane, so no name lies over another */
  const onePerLayer = (ids: readonly string[]) => {
    const layerOf = (id: string) => byId.get(id)?.layerIndex;
    return ids.filter((id, i) => ids.findIndex((x) => layerOf(x) === layerOf(id)) === i);
  };
  const hasSelection = Boolean(selectedSlug) || hasHighlight;
  // Drawn over the lines: what is linked, then what is lit, hovered and chosen with a ring. Each one once.
  const marks = new Map<string, boolean>();
  if (selectedPlaced) for (const id of [...connectedSlugs, ...suggestedSlugs]) marks.set(id, false);
  for (const id of [...(highlightedNodeIds ?? []), ...litNodeIds, hoveredId, selectedSlug]) {
    if (!id) continue;
    marks.delete(id);
    marks.set(id, true);
  }

  return (
    <div className="h-full w-full overflow-hidden bg-ground p-3 select-none">
      <div className="w-full h-full flex flex-col items-center">
        <div ref={canvasRef} className="relative w-full flex-1 min-h-0">
          {/* Overlay, so hovering never changes the layout under the cursor */}
          {activeNode && (
            <div className="pointer-events-none absolute right-2 sm:right-3 top-1 z-10 px-2.5 py-1 rounded-full border border-ink/15 bg-raised text-xs text-ink flex items-center gap-2 max-w-[min(340px,calc(100%-1rem))]">
              <Dot color={activeNode.card.color} hollow={activeNode.card.unproven} />
              <span className="truncate font-medium">{activeNode.card.title}</span>
              {activeNode.card.badge && (
                <span className="font-mono text-[11px] text-ink/70 shrink-0">
                  {activeNode.card.badge}
                </span>
              )}
            </div>
          )}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: background click steps back, Escape does the same */}
          <svg
            ref={svgRef}
            {...handlers}
            viewBox={viewBox}
            preserveAspectRatio="xMidYMid meet"
            className="block w-full h-full"
            style={{
              // The map is a screen of its own on a phone: there is nothing here to scroll, and a pinch is ours.
              touchAction: "none",
              cursor: zoom > 1 ? "grab" : undefined,
              ["--dot" as string]: dotScale,
            }}
            // biome-ignore lint/a11y/useSemanticElements: svg has no semantic group element
            role="group"
            aria-label={t("Map layers")}
            onClick={() => {
              if (focusedShelf) onFocusShelf(null);
              if (focusedLayerId) onFocusLayer(null);
              if (selectedSlug) onSelectNode("");
            }}
          >
            <defs>
              {layers.map((layer) => (
                <linearGradient
                  key={`grad-${layer.id}`}
                  id={`iso-grad-${layer.id}`}
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="100%"
                >
                  <stop offset="0%" stopColor={layer.accent} stopOpacity="0.24" />
                  <stop offset="100%" stopColor={layer.accent} stopOpacity="0.06" />
                </linearGradient>
              ))}
              {layers.map((layer) => (
                <linearGradient
                  key={`band-${layer.id}`}
                  id={`band-${layer.id}`}
                  gradientUnits="userSpaceOnUse"
                  x1={CX - HALF_W / 2}
                  y1="0"
                  x2={CX - HALF_W - BAND_FADE}
                  y2="0"
                >
                  <stop offset="0%" stopColor={layer.accent} stopOpacity="0.26" />
                  <stop offset="45%" stopColor={layer.accent} stopOpacity="0.14" />
                  <stop offset="100%" stopColor={layer.accent} stopOpacity="0" />
                </linearGradient>
              ))}
              {shelvesAt.flatMap((shelves, li) =>
                slabThicknesses[li]! - SLAB < 1
                  ? []
                  : shelves.map((shelf, i) => (
                      <linearGradient
                        key={`shelf-${li}-${shelf.label}`}
                        id={`shelf-band-${li}-${i}`}
                        gradientUnits="userSpaceOnUse"
                        x1={CX - HALF_W}
                        y1="0"
                        x2={CX - HALF_W - BAND_FADE}
                        y2="0"
                      >
                        <stop offset="0%" stopColor={shelf.color} stopOpacity="0.26" />
                        <stop offset="100%" stopColor={shelf.color} stopOpacity="0" />
                      </linearGradient>
                    )),
              )}
            </defs>

            {/* Render planes bottom-to-top so upper planes visually float cleanly above lower planes */}
            {[...layers].reverse().map((layer) => {
              const li = layer.index - 1;
              const cy = planeCenters[li] ?? TOP_Y + li * LAYER_STEP_Y;
              const thickness = slabThicknesses[li] ?? SLAB;
              const top = `${CX},${cy - HALF_H}`;
              const right = `${CX + HALF_W},${cy}`;
              const bottom = `${CX},${cy + HALF_H}`;
              const left = `${CX - HALF_W},${cy}`;
              const points = `${top} ${right} ${bottom} ${left}`;

              // 3D volume / slab faces (expands from 7px slab into a 54px translucent prism when focused)
              const bottomFloorPoints = `${CX},${cy - HALF_H + thickness} ${CX + HALF_W},${cy + thickness} ${CX},${cy + HALF_H + thickness} ${CX - HALF_W},${cy + thickness}`;
              const slabPoints = `${CX - HALF_W},${cy} ${CX},${cy + HALF_H} ${CX + HALF_W},${cy} ${CX + HALF_W},${cy + thickness} ${CX},${cy + HALF_H + thickness} ${CX - HALF_W},${cy + thickness}`;

              const isLayerFocused = focusedLayerId === layer.id;
              const isLayerDimmed = Boolean(focusedLayerId) && !isLayerFocused;
              const volumeProgress = Math.max(0, Math.min(1, (thickness - SLAB) / (CUBE_H - SLAB)));
              const showVolume = volumeProgress > 0.04;

              return (
                <g
                  key={layer.id}
                  // The welcome speaks about all layers while one is open.
                  opacity={isLayerDimmed ? (hoveredLayerId === layer.id ? (watched ? 1 : 0.5) : watched ? 0.45 : CLOSED) : 1}
                  style={{ transition: "opacity 280ms ease" }}
                  onPointerEnter={byMouse(() => setHoveredLayerId(layer.id))}
                  onPointerLeave={() => setHoveredLayerId(null)}
                >
                  {/* 3D slab / volume front walls */}
                  <polygon
                    points={slabPoints}
                    fill={layer.accent}
                    fillOpacity={isLayerFocused ? 0 : 0.14}
                    stroke={layer.accent}
                    strokeOpacity={isLayerFocused ? "0.28" : "0.25"}
                    strokeWidth={isLayerFocused ? "1" : "0.8"}
                  />

                  {/* Vertical corner pillars + visible labeled internal sub-layer shelves when expanded into a cube */}
                  {showVolume && (
                    <g opacity={volumeProgress}>
                      <line
                        x1={CX}
                        y1={cy - HALF_H}
                        x2={CX}
                        y2={cy - HALF_H + thickness}
                        stroke={layer.accent}
                        strokeOpacity="0.2"
                      />
                      <line
                        x1={CX}
                        y1={cy + HALF_H}
                        x2={CX}
                        y2={cy + HALF_H + thickness}
                        stroke={layer.accent}
                        strokeOpacity="0.4"
                        strokeWidth="1"
                      />
                      {shelvesAt[li]!.map((shelf, i) => {
                          const sy = cy + shelf.part * (thickness - SLAB);
                          // True orthographic isometric slice: exact same HALF_W / HALF_H so all 4 corners lock flush to the cube walls
                          const shelfPts = `${CX},${sy - HALF_H} ${CX + HALF_W},${sy} ${CX},${sy + HALF_H} ${CX - HALF_W},${sy}`;
                          const isShelfSelected = focusedShelf === shelf.label;
                          const isShelfHovered = hoveredShelf === `${layer.id}:${shelf.label}`;
                          const isShelfLit =
                            light.layerId === layer.id && light.shelf === shelf.label;
                          const isShelfActive = isShelfSelected || isShelfHovered || isShelfLit;
                          const isShelfClosed = Boolean(focusedShelf) && !isShelfSelected && !isShelfHovered && !isShelfLit;
                          const countW = countWidth(shelf.nodes.length, 11 * text);
                          const dotR = 3.5 * text;
                          return (
                            <g
                              key={shelf.label}
                              className={isShelfLit ? "svg-target lit" : "svg-target"}
                              style={{ cursor: "pointer" }}
                              aria-pressed={isShelfSelected}
                              onPointerEnter={() => setHoveredShelf(`${layer.id}:${shelf.label}`)}
                              onPointerLeave={() => setHoveredShelf(null)}
                              {...pressable(`${shelf.name}, ${tn(shelf.nodes.length, "{n} item", "{n} items")}`, () =>
                                onFocusShelf(isShelfSelected ? null : shelf.label),
                              )}
                            >
                              <polygon
                                points={shelfPts}
                                opacity={isShelfClosed ? CLOSED : 1}
                                fill={shelf.color}
                                fillOpacity={isShelfActive ? "0.32" : "0.14"}
                                stroke={isShelfSelected || isShelfHovered ? INK : shelf.color}
                                strokeOpacity={isShelfActive ? "0.9" : "0.42"}
                                strokeWidth={isShelfSelected || isShelfHovered ? "1.4" : "0.9"}
                                style={{ transition: "fill-opacity 140ms ease, stroke-opacity 140ms ease" }}
                              />
                              <line
                                x1={CX - HALF_W}
                                y1={sy}
                                x2={CX - HALF_W - (compact ? 18 : 42)}
                                y2={sy}
                                opacity={isShelfClosed ? CLOSED : 1}
                                stroke={isShelfSelected ? INK : shelf.color}
                                strokeOpacity="0.55"
                                strokeWidth="1"
                              />
                              {compact ? (
                                <g opacity={isShelfClosed ? 0.55 : 1}>
                                  <circle
                                    cx={CX - HALF_W - 14 + dotR}
                                    cy={sy - 12 * text}
                                    r={dotR}
                                    fill={shelf.color}
                                  />
                                  <text
                                    x={CX - HALF_W - 14 + dotR * 2 + 6 * text}
                                    y={sy - 8 * text}
                                    fontSize={12.5 * text}
                                    fontWeight="600"
                                    fill={INK}
                                    {...HALO}
                                  >
                                    {shelf.name}
                                  </text>
                                  <g opacity={watched ? 0 : 1}>
                                    <CountAfter
                                      name={shelf.name}
                                      n={shelf.nodes.length}
                                      x={CX - HALF_W - 14 + dotR * 2 + 6 * text}
                                      y={sy - 8 * text}
                                      size={12.5 * text}
                                    />
                                  </g>
                                </g>
                              ) : (
                                <g opacity={isShelfClosed ? 0.55 : 1}>
                                  <circle
                                    cx={CX - HALF_W - 50}
                                    cy={sy}
                                    r={dotR}
                                    fill={shelf.color}
                                  />
                                  <text
                                    x={CX - HALF_W - 50 - dotR - 7 * text - countW - 6 * text}
                                    y={sy + 3.5 * text}
                                    fontSize={11.5 * text}
                                    textAnchor="end"
                                    fontWeight="600"
                                    fill={INK}
                                  >
                                    {shelf.name}
                                  </text>
                                  <g opacity={watched ? 0 : 1}>
                                    <CanvasCount
                                      n={shelf.nodes.length}
                                      x={CX - HALF_W - 50 - dotR - 7 * text - countW}
                                      y={sy + 3.5 * text}
                                      size={11 * text}
                                    />
                                  </g>
                                </g>
                              )}
                            </g>
                          );
                        })}
                    </g>
                  )}

                  {/* Isometric diamond plane (hidden when expanded into a cube so it doesn't add a top pane) */}
                  {!showVolume && (
                    /* biome-ignore lint/a11y/useKeyWithClickEvents: the layer label is the keyboard target */
                    <polygon
                      points={points}
                      fill={`url(#iso-grad-${layer.id})`}
                      fillOpacity={1}
                      stroke={isLayerFocused && !focusedShelf ? INK : layer.accent}
                      strokeOpacity={isLayerFocused && !focusedShelf ? "0.92" : "0.55"}
                      strokeWidth={isLayerFocused && !focusedShelf ? "1.8" : "1.1"}
                      style={{ cursor: "pointer" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (focusedShelf) {
                          onFocusShelf(null);
                        } else {
                          onFocusLayer(isLayerFocused ? null : layer.id);
                        }
                      }}
                    />
                  )}

                  {/* Outer hexagon outline of the expanded isometric cube (matches homepage prism geometry) */}
                  {isLayerFocused && !focusedShelf && showVolume && (
                    <polygon
                      points={`${CX},${cy - HALF_H} ${CX + HALF_W},${cy} ${CX + HALF_W},${cy + thickness} ${CX},${cy + HALF_H + thickness} ${CX - HALF_W},${cy + thickness} ${CX - HALF_W},${cy}`}
                      fill="none"
                      stroke={INK}
                      strokeOpacity={0.92 * volumeProgress}
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                      pointerEvents="none"
                    />
                  )}

                  {/* Same highlight as the label band, so the row lights up as one */}
                  <polygon
                    points={points}
                    fill={layer.accent}
                    fillOpacity="0.16"
                    stroke={layer.accent}
                    strokeWidth="1.8"
                    pointerEvents="none"
                    opacity={hoveredLayerId === layer.id && !isLayerFocused ? 1 : 0}
                    style={{ transition: "opacity 160ms ease" }}
                  />

                  {/* Subtle internal isometric grid lines (only on flat slabs, not on top of expanded cubes) */}
                  {!showVolume && (
                    <>
                      <line
                        x1={CX - HALF_W * 0.5}
                        y1={cy - HALF_H * 0.5}
                        x2={CX + HALF_W * 0.5}
                        y2={cy + HALF_H * 0.5}
                        stroke={layer.accent}
                        strokeOpacity="0.14"
                        strokeWidth="0.8"
                      />
                      <line
                        x1={CX + HALF_W * 0.5}
                        y1={cy - HALF_H * 0.5}
                        x2={CX - HALF_W * 0.5}
                        y2={cy + HALF_H * 0.5}
                        stroke={layer.accent}
                        strokeOpacity="0.14"
                        strokeWidth="0.8"
                      />
                    </>
                  )}


                  {/* Live nodes plotted on this plane */}
                  {shelvesAt[li]!.map((shelf) => (
                    <g key={shelf.label} transform={`translate(0, ${cy + shelf.part * (thickness - SLAB)})`}>
                      {shelf.nodes.map((n) => {
                        const isSelected = selectedSlug === n.card.id;
                        const isConnected = connectedSlugs.has(n.card.id) || suggestedSlugs.has(n.card.id);
                        const isHighlighted = highlightedNodeIds?.has(n.card.id) ?? false;
                        const isShelfFilteredOut =
                          isLayerFocused && Boolean(focusedShelf) && shelf.label !== focusedShelf;
                        return (
                          <IsoDot
                            key={n.card.id}
                            card={n.card}
                            x={n.x}
                            y={n.y}
                            delay={
                              introDone
                                ? undefined
                                : Math.round(
                                    li * LAYER_STAGGER_MS +
                                      Math.min(1, Math.abs(n.x - CX) / (HALF_W * 0.68)) * BLOOM_MS,
                                  )
                            }
                            interactive={
                              (!isLayerDimmed || isConnected || isSelected || isHighlighted) && !isShelfFilteredOut
                            }
                            strength={
                              isShelfFilteredOut
                                ? CLOSED
                                : (alone && !litSet.has(n.card.id)) ||
                                    // The plane of a closed layer is dimmed already
                                    (hasSelection && !isSelected && !isConnected && !isHighlighted)
                                  ? 0.18
                                  : 1
                            }
                            onHover={hoverDot}
                            onPick={pickDot}
                          />
                        );
                      })}
                    </g>
                  ))}
                </g>
              );
            })}

            {/* Layer callouts, top to bottom so tab order matches reading order */}
            {layers.map((layer) => {
              const li = layer.index - 1;
              const cy = planeCenters[li] ?? TOP_Y + li * LAYER_STEP_Y;
              const isLayerFocused = focusedLayerId === layer.id;
              const isLit = hoveredLayerId === layer.id || (isLayerFocused && !focusedShelf && !watched);
              const inside = breakdowns.get(layer.id);
              // Not while a layer is open, and not in the welcome, which writes its own names.
              const breakdown =
                loading || focusedLayerId || compact || playing || watched || !inside
                  ? ""
                  : [inside.breakdown, inside.missingCount > 0 && t("{n} without a value", { n: inside.missingCount })].filter(Boolean).join(" · ");
              const long = layer.title.length > 32;
              const nameY = cy + (isLayerFocused || breakdown ? -4 : 4) * text + labelShift;
              // The count stands in its circle at the end of the line, the name before it.
              const welcome = welcomeName(layer.title, (focusedLayerId ? SQUEEZE_STEP : 72) / text);
              const nameEnd =
                CX - HALF_W - 52 - (layer.cards.length > 0 ? countWidth(layer.cards.length, 11 * text) + 6 * text : 0);
              return (
                <g
                  key={`callout-${layer.id}`}
                  className="svg-target"
                  style={{ cursor: "pointer", transition: "opacity 280ms ease" }}
                  opacity={focusedLayerId && !isLayerFocused && !isLit ? 0.6 : 1}
                  aria-expanded={isLayerFocused}
                  {...pressable(loading ? layer.title : `${layer.title}, ${tn(layer.cards.length, "{n} item", "{n} items")}`, () => {
                    onFocusShelf(null);
                    onFocusLayer(isLayerFocused ? null : layer.id);
                  })}
                  onPointerEnter={byMouse(() => setHoveredLayerId(layer.id))}
                  onPointerLeave={() => setHoveredLayerId(null)}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible")) setHoveredLayerId(layer.id);
                  }}
                  onBlur={() => setHoveredLayerId(null)}
                >
                  <polygon
                    className={isLit ? "band band-on" : "band"}
                    points={bandPoints(cy)}
                    fill={`url(#band-${layer.id})`}
                  />
                  {compact ? (
                    // Squeezed planes leave no room for names; the cards above the map have them.
                    !focusedLayerId && (
                      <>
                        {!rest.low && (
                          <rect x={nameX - 6} y={cy - 68} width="150" height="50" fill="transparent" />
                        )}
                        <text
                          fill={isLit ? INK : wordIn(layer.accent)}
                          fontSize={rest.low ? 12 * text : 13 * nameText}
                          fontWeight="700"
                          {...HALO}
                        >
                          {twoLines(layer.title).map((line, i) => (
                            <tspan
                              key={line}
                              x={rest.low ? rest.view.x + 2 : nameX}
                              y={rest.low ? cy + (i * 14 - 3) * text : cy - 31 + (i - 1) * 15 * nameText}
                            >
                              {line}
                            </tspan>
                          ))}
                        </text>
                        {!rest.low && !watched && layer.cards.length > 0 && (
                          <CountAfter
                            name={twoLines(layer.title).at(-1) ?? ""}
                            n={layer.cards.length}
                            x={nameX}
                            y={cy - 31 + (twoLines(layer.title).length - 2) * 15 * nameText}
                            size={13 * nameText}
                          />
                        )}
                      </>
                    )
                  ) : (
                    <>
                  <line
                    x1={CX - HALF_W - 14}
                    y1={cy}
                    x2={CX - HALF_W - 42}
                    y2={cy}
                    stroke={layer.accent}
                    strokeOpacity={isLit ? "1" : "0.5"}
                    strokeWidth="1"
                  />
                  <circle cx={CX - HALF_W - 42} cy={cy} r="3" fill={layer.accent} />
                  {layer.cards.length > 0 && !watched && (
                    <CanvasCount
                      n={layer.cards.length}
                      x={CX - HALF_W - 52 - countWidth(layer.cards.length, 11 * text)}
                      y={nameY + (long ? 7 * text : 0)}
                      size={11 * text}
                    />
                  )}
                  {watched ? (
                  <text
                    textAnchor="end"
                    fill={isLit ? INK : wordIn(layer.accent)}
                    fontSize={welcome.size * text}
                    fontWeight="700"
                    letterSpacing="0.06em"
                  >
                    {welcome.lines.map((line, i) => (
                      // Capitals are 0.72 of the font size high, so 0.36 below the line puts them in its middle.
                      <tspan
                        key={line}
                        x={CX - HALF_W - 52}
                        y={cy + (0.36 + (i - (welcome.lines.length - 1) / 2) * 1.15) * welcome.size * text}
                      >
                        {line.toUpperCase()}
                      </tspan>
                    ))}
                  </text>
                  ) : (
                  <text
                    x={nameEnd}
                    y={nameY}
                    textAnchor="end"
                    fill={isLit ? INK : wordIn(layer.accent)}
                    fontSize={11.5 * text}
                    fontWeight="700"
                    letterSpacing="0.06em"
                  >
                    {long
                      ? twoLines(layer.title).map((line, i) => (
                          <tspan key={line} x={i === 0 ? CX - HALF_W - 52 : nameEnd} dy={(i === 0 ? -7 : 14) * text}>
                            {line.toUpperCase()}
                          </tspan>
                        ))
                      : layer.title.toUpperCase()}
                  </text>
                  )}
                  {isLayerFocused && !watched && (
                  <text
                    x={CX - HALF_W - 52}
                    y={cy + 12 * text + labelShift}
                    textAnchor="end"
                    fill={isLit ? ink(0.92) : ink(0.7)}
                    fontSize={11 * text}
                  >
                    {layer.question}
                  </text>
                  )}
                  {/* What is in it. It unfolds into the shelves when the layer opens. */}
                  {breakdown && (
                    <text
                      className={introDone ? "arrive-view" : "arrive"}
                      style={introDone ? undefined : { animationDelay: `${li * LAYER_STAGGER_MS}ms` }}
                      x={CX - HALF_W - 52}
                      y={cy + 12 * text + (layer.title.length > 32 ? 7 * text : 0)}
                      textAnchor="end"
                      fill={isLit ? ink(0.92) : ink(0.7)}
                      fontSize={11 * text}
                    >
                      {breakdown}
                    </text>
                  )}
                  {loading && <rect className="sk" x={CX - HALF_W - 202} y={cy + 10} width="150" height="8" rx="3" />}
                    </>
                  )}
                </g>
              );
            })}

            {/* Suggested links of the selected node, thin and white, on no layer yet: not reviewed yet */}
            {selectedPlaced &&
              [...suggestedSlugs].map((slug) => {
                const node = byId.get(slug);
                if (!node || node === selectedPlaced) return null;
                const from = spotOf(selectedPlaced);
                const to = spotOf(node);
                return (
                  <path
                    key={`suggested-${selectedSlug}-${slug}`}
                    className="arrive-view"
                    d={`M ${from.x} ${from.y} C ${from.x} ${(from.y + to.y) / 2}, ${to.x} ${(from.y + to.y) / 2}, ${to.x} ${to.y}`}
                    fill="none"
                    stroke={INK}
                    strokeWidth="1.2"
                    strokeOpacity="0.55"
                    pointerEvents="none"
                  />
                );
              })}

            {/* Vertical cross-layer causal beams when a node is selected (gradient between endpoint layer colors) */}
            {beams.map((b, i) => {
              const fromColor = layers[b.from.layerIndex]?.accent ?? b.from.card.color;
              const toColor = layers[b.to.layerIndex]?.accent ?? b.to.card.color;
              const gradId = `beam-grad-${i}`;
              const from = spotOf(b.from);
              const to = spotOf(b.to);
              return (
                <g key={`${b.from.card.id}>${b.to.card.id}`} pointerEvents="none">
                  <defs>
                    <linearGradient
                      id={gradId}
                      gradientUnits="userSpaceOnUse"
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                    >
                      <stop offset="0%" stopColor={fromColor} />
                      <stop offset="100%" stopColor={toColor} />
                    </linearGradient>
                  </defs>
                  <path
                    d={`M ${from.x} ${from.y} C ${from.x} ${(from.y + to.y) / 2}, ${to.x} ${(from.y + to.y) / 2}, ${to.x} ${to.y}`}
                    className="draw"
                    pathLength={1}
                    fill="none"
                    stroke={`url(#${gradId})`}
                    strokeWidth="1.5"
                    strokeOpacity="0.78"
                  />
                </g>
              );
            })}

            {/* The welcome: a change outside, and its way to each item it touches */}
            {light.from && (
              <g pointerEvents="none">
                {litNodeIds.map((id) => {
                  const n = byId.get(id);
                  return n ? <Reach key={`reach-${light.from}-${id}`} from={origin} to={spotOf(n)} color={n.card.color} /> : null;
                })}
                <g transform={`translate(${origin.x}, ${origin.y})`}>
                  <rect x={-6} y={-6} width={12} height={12} fill={INK} />
                </g>
              </g>
            )}

            {/* An open signal, and its way to each item it touches */}
            {signal && signalSpot && !playing && (
              <g pointerEvents="none">
                {[...(highlightedNodeIds ?? [])].map((id) => {
                  const n = byId.get(id);
                  return n ? <Reach key={`${signal.id}>${id}`} from={signalSpot} to={spotOf(n)} color={n.card.color} /> : null;
                })}
                <g transform={`translate(${signalSpot.x}, ${signalSpot.y}) scale(${dotScale})`}>
                  <rect x={-6} y={-6} width={12} height={12} fill={INK} />
                </g>
              </g>
            )}

            {/* Topmost label layer: floats above every translucent plane for 100% readability (no OS tooltip) */}
            <g style={{ pointerEvents: "none" }}>
              {[...marks].map(([id, ring]) => {
                const n = byId.get(id);
                if (!n) return null;
                const { x, y } = spotOf(n);
                return (
                  <g key={`mark-${id}`} transform={`translate(${x}, ${y}) scale(${dotScale})`}>
                    <Marked card={n.card} ring={ring} chosen={id === selectedSlug} />
                  </g>
                );
              })}
              {[selectedSlug, hoveredId, ...(playing ? onePerLayer(litNodeIds) : litNodeIds.length <= 4 ? litNodeIds : [])]
                .filter((id, idx, arr): id is string => Boolean(id) && arr.indexOf(id) === idx)
                .map((id) => {
                  const n = byId.get(id);
                  const open = !n && signal?.id === id && !playing ? signalSpot : null;
                  const spot = n ? spotOf(n) : open;
                  if (!spot) return null;
                  const { x, y } = spot;
                  const lines = wrapped(n ? n.card.title : signal!.title);
                  const pillW = Math.max(64, Math.max(...lines.map((l) => l.length)) * 6.5 + 16);
                  // Never past the right edge of what the canvas shows at rest
                  const right = zoom > 1 ? Number.POSITIVE_INFINITY : baseView.x + baseView.w;
                  const wide = (pillW * text) / zoom;
                  // On the other side of its dot when there is no room, never over it
                  const gap = dotGrowth(zoom) / zoom;
                  const left = zoom > 1 ? Number.NEGATIVE_INFINITY : baseView.x;
                  const onRight = x + 10 * gap + wide <= right;
                  // With room on neither side, or with another marked dot on that side, it goes under its dot
                  const covers = litNodeIds.some((other) => {
                    const spot = other !== id && byId.get(other);
                    if (!spot) return false;
                    const at = spotOf(spot);
                    return at.x < x && at.x > x - 24 * gap - wide && Math.abs(at.y - y) < 26 * gap;
                  });
                  const under = !onRight && (covers || x - 14 * gap - wide < left);
                  const labelX = onRight ? x + 10 * gap : under ? right - wide - 2 : x - 14 * gap - wide;
                  return (
                    <g
                      key={`top-label-${id}`}
                      transform={`translate(${labelX}, ${under ? y + 14 * gap : y - 10 / zoom}) scale(${text / zoom})`}
                      className="arrive-view"
                    >
                      <rect
                        x={0}
                        y={0}
                        width={pillW}
                        height={7 + lines.length * 13}
                        rx={5}
                        fill={GROUND}
                        fillOpacity="0.96"
                        stroke={ink(0.65)}
                        strokeOpacity="0.75"
                        strokeWidth="1"
                      />
                      <text fill={INK} fontSize="11" fontWeight="700">
                        {lines.map((line, i) => (
                          <tspan key={line} x={8} y={13.5 + i * 13}>
                            {line}
                          </tspan>
                        ))}
                      </text>
                    </g>
                  );
                })}
            </g>
          </svg>
          <div className={`${watched ? "invisible" : ""} absolute bottom-1 right-1 flex items-center rounded-full border border-ink/15 bg-ground/90 px-1 text-xs backdrop-blur`}>
            <button
              type="button"
              aria-label={t("Zoom out")}
              disabled={zoom <= 1}
              onClick={() => zoomBy(1 / 1.5)}
              className="relative w-8 rounded-full text-base text-ink/85 enabled:hover:bg-ink/10 disabled:opacity-40"
            >
              −
              {zoom > 1 && <Tick />}
            </button>
            <button
              type="button"
              aria-label={t("Zoom {n}%, reset", { n: percent })}
              onClick={resetZoom}
              className="min-w-12 rounded-full tabular-nums text-ink/75 hover:bg-ink/10 hover:text-ink"
            >
              {percent}%
            </button>
            <button
              type="button"
              aria-label={t("Zoom in")}
              onClick={() => zoomBy(1.5)}
              className="relative w-8 rounded-full text-base text-ink/85 hover:bg-ink/10"
            >
              +
              <Tick />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
