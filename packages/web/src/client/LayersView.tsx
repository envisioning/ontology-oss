import type { ShelfName } from "./glossary";
import { Dot } from "./Dot";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLight } from "./light";
import { pressable } from "./pressable";
import { shelvesOf } from "./shelves";
import { useMedia } from "./use-media";
import { type ViewRect, usePanZoom } from "./use-pan-zoom";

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
  /** Researched outside the organization: drawn as a diamond */
  outside?: boolean;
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

/** A dot lying on its plane, or a diamond for what comes from outside */
const markPath = (r: number, outside?: boolean) => {
  const h = r * 0.55;
  if (!outside) return `M${-r} 0A${r} ${h} 0 1 0 ${r} 0A${r} ${h} 0 1 0 ${-r} 0Z`;
  const k = 1.3;
  return `M0 ${-h * k}L${r * k} 0L0 ${h * k}L${-r * k} 0Z`;
};

/** Keeps a label readable where it crosses a plane. */
const HALO = {
  stroke: "#16171d",
  strokeWidth: 4,
  strokeLinejoin: "round",
  paintOrder: "stroke",
} as const;

/** "Customers & Revenue" on two short lines. */
const twoLines = (title: string) => {
  const at = title.includes(" & ") ? title.lastIndexOf(" & ") : title.lastIndexOf(" ");
  return at < 0 ? [title] : [title.slice(0, at), title.slice(at + 1)];
};
const BLOOM_MS = 360;

interface LayersViewProps {
  /** No data yet: draw the empty planes with their real labels */
  loading: boolean;
  layers: OntologyLayerDef[];
  selectedSlug: string | null;
  connectedSlugs: Set<string>;
  highlightedNodeIds?: Set<string>;
  focusedLayerId: string | null;
  focusedShelf: string | null;
  /** Nodes that pending proposals would link to the selected node */
  suggestedSlugs: Set<string>;
  onFocusLayer: (layerId: string | null) => void;
  onFocusShelf: (shelfLabel: string | null) => void;
  onSelectNode: (slug: string) => void;
}

interface ShelfMeta {
  layerIndex: number;
  label: string;
  color: string;
  count: number;
  zOffset: number;
}

interface PlacedIsoNode {
  card: LayerCard;
  layerIndex: number;
  x: number;
  y: number;
  shelfLabel?: string;
}

/**
 * Interactive 5-Plane Isometric Ontology Stack.
 * Projects each layer's live entities onto a stacked isometric diamond plane
 * with vertical cross-layer connection beams when a node is selected or hovered.
 */
export function LayersView({
  loading,
  layers,
  selectedSlug,
  connectedSlugs,
  highlightedNodeIds,
  focusedLayerId,
  focusedShelf,
  suggestedSlugs,
  onFocusLayer,
  onFocusShelf,
  onSelectNode,
}: LayersViewProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [ownHoveredLayerId, setHoveredLayerId] = useState<string | null>(null);
  const light = useLight();
  const hoveredLayerId = ownHoveredLayerId ?? (light.shelf ? null : light.layerId) ?? null;
  // A whole layer or shelf lights as a plane; single nodes get a ring and a name.
  const litNodeIds = light.layerId ? [] : light.ids;

  // On a phone the planes fill the width and their names move into the gaps beside them.
  const compact = useMedia("(max-width: 639px)");

  // First data only: the dots grow outward from the centre of each plane, top plane first.
  const [introDone, setIntroDone] = useState(false);
  useEffect(() => {
    if (loading) return;
    const id = setTimeout(() => setIntroDone(true), INTRO_MS);
    return () => clearTimeout(id);
  }, [loading]);

  // Isometric plane geometry (SVG coordinate space: 960 x 780)
  const CX = 480;
  const HALF_W = 215;
  const HALF_H = 72;
  const TOP_Y = 92;
  const LAYER_STEP_Y = 114;

  // Target vertical layout for each plane (resting stack vs. expanded 195px cube)
  const CUBE_H = 195;
  const SQUEEZE_STEP = 38;

  // Label hit areas: one solid block per row, sized so neighbouring rows never overlap.
  // With a layer open, rows sit SQUEEZE_STEP apart and shelves at least 31 apart.
  // Bands run past the viewBox so they always cover the full label, whatever its length.
  const BAND_OUTER = 480;
  const BAND_FADE = 360;
  const SLAB = 7;
  const layerHit = focusedLayerId
    ? { top: -22, height: SQUEEZE_STEP }
    : { top: -36, height: 72 };
  const SHELF_HIT_H = 30;
  const labelShift = focusedLayerId ? -4 : 0; // centres the two lines in the band

  // At rest the band's inner edge follows the diamond, so label and plane read as one shape.
  // With a layer open the planes overlap, so the band stops at the corner.
  const bandPoints = (cy: number, side: -1 | 1) => {
    const top = cy + layerHit.top;
    const bottom = top + layerHit.height;
    const corner = CX + side * HALF_W;
    const outer = CX + side * (HALF_W + BAND_OUTER);
    const inset = (dy: number) => (focusedLayerId ? 0 : (dy / HALF_H) * HALF_W);
    return [
      [outer, top],
      [corner - side * inset(cy - top), top],
      [corner, cy],
      [corner, cy + SLAB],
      [corner - side * inset(bottom - cy - SLAB), bottom],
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
      thicknesses.push(isFocused ? CUBE_H : 7);
    });
    return { targetCenters: centers, targetThicknesses: thicknesses };
  }, [focusedLayerId, layers]);

  // Smooth 60fps interpolation so the layer physically inflates into a volume and neighbors glide apart
  const [anim, setAnim] = useState(() => ({
    centers: targetCenters,
    thicknesses: targetThicknesses,
  }));
  const animRef = useRef(anim);
  animRef.current = anim;

  useEffect(() => {
    const startCenters =
      animRef.current.centers.length === targetCenters.length
        ? [...animRef.current.centers]
        : [...targetCenters];
    const startThicknesses =
      animRef.current.thicknesses.length === targetThicknesses.length
        ? [...animRef.current.thicknesses]
        : [...targetThicknesses];

    const alreadyAtTarget =
      startCenters.every((v, i) => Math.abs(v - targetCenters[i]!) < 0.25) &&
      startThicknesses.every((v, i) => Math.abs(v - targetThicknesses[i]!) < 0.25);
    if (alreadyAtTarget) {
      setAnim({ centers: targetCenters, thicknesses: targetThicknesses });
      return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setAnim({ centers: targetCenters, thicknesses: targetThicknesses });
      return;
    }

    const DURATION_MS = 460;
    const t0 = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const raw = Math.min(1, (now - t0) / DURATION_MS);
      // Cubic ease-out for physical deceleration
      const ease = 1 - Math.pow(1 - raw, 3);
      const nextCenters = startCenters.map(
        (s, i) => s + (targetCenters[i]! - s) * ease,
      );
      const nextThicknesses = startThicknesses.map(
        (s, i) => s + (targetThicknesses[i]! - s) * ease,
      );
      setAnim({ centers: nextCenters, thicknesses: nextThicknesses });
      if (raw < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [targetCenters, targetThicknesses]);

  const { placed, byId, planeCenters, slabThicknesses, activeShelves } = useMemo(() => {
    const allPlaced: PlacedIsoNode[] = [];
    const map = new Map<string, PlacedIsoNode>();
    const centers = anim.centers.length === layers.length ? anim.centers : targetCenters;
    const thicknesses =
      anim.thicknesses.length === layers.length ? anim.thicknesses : targetThicknesses;
    const shelvesMeta: ShelfMeta[] = [];

    layers.forEach((layer, li) => {
      const cy = centers[li] ?? TOP_Y + li * LAYER_STEP_Y;
      const thickness = thicknesses[li] ?? 7;
      const volT = Math.max(0, Math.min(1, (thickness - 7) / (CUBE_H - 7)));

      const allItems = layer.cards;
      if (allItems.length === 0) return;

      // Golden-angle phyllotaxis (sunflower seed) packing projected onto an isometric plane
      const GOLDEN_ANGLE = 2.399963229728653;
      const computePhyllotaxis = (
        cards: LayerCard[],
        centerY: number,
        rx: number,
        ry: number,
      ) => {
        const coords = new Map<string, { x: number; y: number }>();
        const nCount = cards.length;
        cards.forEach((card, idx) => {
          const r = nCount === 1 ? 0 : Math.sqrt((idx + 0.5) / nCount);
          const theta = idx * GOLDEN_ANGLE;
          coords.set(card.id, {
            x: CX + Math.cos(theta) * r * rx,
            y: centerY + Math.sin(theta) * r * ry,
          });
        });
        return coords;
      };

      // Group into shelves first, then round-robin interleave before phyllotaxis
      // so every sub-layer gets an even distribution across the full diamond (no concentric rings)
      const shelves = shelvesOf(layer);

      const interleaved: LayerCard[] = [];
      const maxShelfLen = Math.max(0, ...shelves.map((s) => s.cards.length));
      for (let idx = 0; idx < maxShelfLen; idx++) {
        for (const s of shelves) {
          if (idx < s.cards.length) interleaved.push(s.cards[idx]!);
        }
      }

      const flatCoords = computePhyllotaxis(interleaved, cy, HALF_W * 0.68, HALF_H * 0.58);

      // Inside an open/expanding volume, separate the interleaved dots purely vertically onto their shelves
      if (volT > 0.005) {

        const shelfCount = shelves.length;
        shelves.forEach((shelf, sIdx) => {
          // Evenly distribute 1..N sub-layers inside the volume:
          // 1 -> [0.5], 2 -> [0.33, 0.67], 3 -> [0.25, 0.5, 0.75], 4 -> [0.2, 0.4, 0.6, 0.8], ...
          const zFrac = (sIdx + 1) / (shelfCount + 1);
          const zOffset = Math.max(0, thickness - 7) * zFrac;
          const shelfLabel = shelf.label;
          shelvesMeta.push({
            layerIndex: li,
            label: shelfLabel,
            color: shelf.color,
            count: shelf.cards.length,
            zOffset,
          });
          shelf.cards.forEach((card) => {
            const f = flatCoords.get(card.id)!;
            const node: PlacedIsoNode = {
              card,
              layerIndex: li,
              x: f.x,
              y: f.y + zOffset,
              shelfLabel,
            };
            allPlaced.push(node);
            map.set(card.id, node);
          });
        });
      } else {
        shelves.forEach((shelf) => {
          shelf.cards.forEach((card) => {
            const f = flatCoords.get(card.id)!;
            const node: PlacedIsoNode = { card, layerIndex: li, x: f.x, y: f.y };
            allPlaced.push(node);
            map.set(card.id, node);
          });
        });
      }
    });

    return {
      placed: allPlaced,
      byId: map,
      planeCenters: centers,
      slabThicknesses: thicknesses,
      activeShelves: shelvesMeta,
    };
  }, [anim, layers, targetCenters, targetThicknesses]);

  // The view moves in on the open layer, driven by the same animation that inflates it.
  // An open layer needs no counts on the right (each shelf has its own), so that side is cropped.
  const baseView = useMemo<ViewRect>(() => {
    const phone = { x: CX - HALF_W - 20, w: 2 * HALF_W + 40 };
    const full: ViewRect = { x: -70, y: 0, w: 1100, h: 760, ...(compact && phone) };
    let openness = 0;
    let weightedCy = 0;
    planeCenters.forEach((cy, li) => {
      const v = Math.max(0, Math.min(1, ((slabThicknesses[li] ?? SLAB) - SLAB) / (CUBE_H - SLAB)));
      openness += v;
      weightedCy += v * cy;
    });
    if (openness < 0.001) return full;
    const open: ViewRect = {
      x: -65,
      y: weightedCy / openness - HALF_H - 24,
      w: CX + HALF_W + 25 + 65,
      h: CUBE_H + 2 * HALF_H + 48,
      ...(compact && phone),
    };
    const t = Math.min(1, openness);
    const mix = (a: number, b: number) => a + (b - a) * t;
    return {
      x: mix(full.x, open.x),
      y: mix(full.y, open.y),
      w: mix(full.w, open.w),
      h: mix(full.h, open.h),
    };
  }, [compact, planeCenters, slabThicknesses]);
  const { svgRef, handlers, viewBox, zoom, zoomBy, resetZoom } = usePanZoom(
    baseView,
    focusedLayerId,
  );
  // Dots grow slower than the space between them, so zooming in separates a dense layer.
  const dotScale = 1 / Math.sqrt(zoom);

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
  const hasSelection = Boolean(selectedSlug) || hasHighlight;

  return (
    <div className="h-full w-full overflow-hidden bg-[#16171d] p-3 select-none">
      <div className="w-full h-full flex flex-col items-center">
        <div className="w-full flex flex-wrap items-center justify-between gap-2 px-2 sm:px-3 pb-1">
          <div className="hidden md:block min-w-0">
            <h2 className="text-[11px] sm:text-xs font-semibold uppercase tracking-widest text-white/85">
              Anatomy of the Organizational Ontology
            </h2>
            <p className="text-[11px] sm:text-[11px] text-white/65">
              Open a layer, or pick a node to trace its links.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {focusedLayerId && (
              <button
                type="button"
                onClick={() => {
                  onFocusShelf(null);
                  onFocusLayer(null);
                }}
                className="px-2.5 py-1 rounded-full border border-white/25 bg-white/10 text-white text-xs font-medium hover:bg-white/20"
              >
                ← All layers
              </button>
            )}
          </div>
        </div>

        <div className="relative w-full flex-1 min-h-0">
          {/* Overlay, so hovering never changes the layout under the cursor */}
          {activeNode && (
            <div className="pointer-events-none absolute right-2 sm:right-3 top-1 z-10 px-2.5 py-1 rounded-full border border-white/15 bg-[#1e1f27] text-xs text-white flex items-center gap-2 max-w-[340px]">
              <Dot color={activeNode.card.color} hollow={activeNode.card.unproven} outside={activeNode.card.outside} />
              <span className="truncate font-medium">{activeNode.card.title}</span>
              {activeNode.card.badge && (
                <span className="font-mono text-[11px] text-white/70 shrink-0">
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
              // At rest a swipe scrolls the phone's page; zoomed in, it moves the map.
              touchAction: zoom > 1 ? "none" : "pan-y",
              cursor: zoom > 1 ? "grab" : undefined,
            }}
            // biome-ignore lint/a11y/useSemanticElements: svg has no semantic group element
            role="group"
            aria-label="Ontology layers"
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
              {layers.flatMap((layer) =>
                ([-1, 1] as const).map((side) => (
                  <linearGradient
                    key={`band-${layer.id}-${side}`}
                    id={`band-${layer.id}-${side}`}
                    gradientUnits="userSpaceOnUse"
                    x1={CX + side * (HALF_W - HALF_W / 2)}
                    y1="0"
                    x2={CX + side * (HALF_W + BAND_FADE)}
                    y2="0"
                  >
                    <stop offset="0%" stopColor={layer.accent} stopOpacity="0.26" />
                    <stop offset="45%" stopColor={layer.accent} stopOpacity="0.14" />
                    <stop offset="100%" stopColor={layer.accent} stopOpacity="0" />
                  </linearGradient>
                )),
              )}
              {activeShelves.map((shelf) => (
                <linearGradient
                  key={`shelf-${shelf.layerIndex}-${shelf.label}`}
                  id={`shelf-band-${shelf.layerIndex}-${activeShelves.indexOf(shelf)}`}
                  gradientUnits="userSpaceOnUse"
                  x1={CX - HALF_W}
                  y1="0"
                  x2={CX - HALF_W - BAND_FADE}
                  y2="0"
                >
                  <stop offset="0%" stopColor={shelf.color} stopOpacity="0.26" />
                  <stop offset="100%" stopColor={shelf.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>

            {/* Render planes bottom-to-top so upper planes visually float cleanly above lower planes */}
            {[...layers].reverse().map((layer) => {
              const li = layer.index - 1;
              const cy = planeCenters[li] ?? TOP_Y + li * LAYER_STEP_Y;
              const thickness = slabThicknesses[li] ?? 7;
              const top = `${CX},${cy - HALF_H}`;
              const right = `${CX + HALF_W},${cy}`;
              const bottom = `${CX},${cy + HALF_H}`;
              const left = `${CX - HALF_W},${cy}`;
              const points = `${top} ${right} ${bottom} ${left}`;

              // 3D volume / slab faces (expands from 7px slab into a 54px translucent prism when focused)
              const bottomFloorPoints = `${CX},${cy - HALF_H + thickness} ${CX + HALF_W},${cy + thickness} ${CX},${cy + HALF_H + thickness} ${CX - HALF_W},${cy + thickness}`;
              const slabPoints = `${CX - HALF_W},${cy} ${CX},${cy + HALF_H} ${CX + HALF_W},${cy} ${CX + HALF_W},${cy + thickness} ${CX},${cy + HALF_H + thickness} ${CX - HALF_W},${cy + thickness}`;

              const layerNodes = placed.filter((p) => p.layerIndex === li);
              const isLayerFocused = focusedLayerId === layer.id;
              const isLayerDimmed = Boolean(focusedLayerId) && !isLayerFocused;
              const volumeProgress = Math.max(0, Math.min(1, (thickness - 7) / (CUBE_H - 7)));
              const showVolume = volumeProgress > 0.04;

              return (
                <g
                  key={layer.id}
                  opacity={isLayerDimmed ? (hoveredLayerId === layer.id ? 0.6 : 0.2) : 1}
                  style={{ transition: "opacity 280ms ease" }}
                  onMouseEnter={() => setHoveredLayerId(layer.id)}
                  onMouseLeave={() => setHoveredLayerId(null)}
                >
                  {/* Volume floor plane (visible as the layer inflates into a 3D prism) */}
                  {showVolume && (
                    <polygon
                      points={bottomFloorPoints}
                      fill={layer.accent}
                      fillOpacity={0.08 * volumeProgress}
                      stroke={layer.accent}
                      strokeOpacity={0.45 * volumeProgress}
                      strokeWidth="1"
                    />
                  )}

                  {/* 3D slab / volume front walls */}
                  <polygon
                    points={slabPoints}
                    fill={layer.accent}
                    fillOpacity={isLayerFocused ? "0.10" : "0.14"}
                    stroke={layer.accent}
                    strokeOpacity={isLayerFocused ? "0.55" : "0.25"}
                    strokeWidth={isLayerFocused ? "1.1" : "0.8"}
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
                        strokeOpacity="0.3"
                      />
                      <line
                        x1={CX}
                        y1={cy + HALF_H}
                        x2={CX}
                        y2={cy + HALF_H + thickness}
                        stroke={layer.accent}
                        strokeOpacity="0.7"
                        strokeWidth="1.2"
                      />
                      {activeShelves
                        .filter((s) => s.layerIndex === li)
                        .map((shelf) => {
                          const sy = cy + shelf.zOffset;
                          // True orthographic isometric slice: exact same HALF_W / HALF_H so all 4 corners lock flush to the cube walls
                          const shelfPts = `${CX},${sy - HALF_H} ${CX + HALF_W},${sy} ${CX},${sy + HALF_H} ${CX - HALF_W},${sy}`;
                          const isShelfSelected = focusedShelf === shelf.label;
                          const isShelfLit =
                            light.layerId === layer.id && light.shelf === shelf.label;
                          const isShelfDimmed = Boolean(focusedShelf) && !isShelfSelected;
                          return (
                            <g
                              key={shelf.label}
                              className={isShelfLit ? "svg-target lit" : "svg-target"}
                              style={{ cursor: "pointer" }}
                              opacity={isShelfDimmed && !isShelfLit ? 0.5 : 1}
                              aria-pressed={isShelfSelected}
                              {...pressable(`${shelf.label}, ${shelf.count} items`, () =>
                                onFocusShelf(isShelfSelected ? null : shelf.label),
                              )}
                            >
                              <polygon
                                points={shelfPts}
                                fill={shelf.color}
                                fillOpacity={isShelfSelected || isShelfLit ? "0.24" : "0.10"}
                                stroke={isShelfSelected ? "#ffffff" : shelf.color}
                                strokeOpacity={isShelfSelected || isShelfLit ? "0.9" : "0.45"}
                                strokeWidth={isShelfSelected ? "1.5" : "1"}
                              />
                              <rect
                                className={isShelfSelected ? "band band-on" : "band"}
                                x={CX - HALF_W - BAND_OUTER}
                                y={sy - SHELF_HIT_H / 2}
                                width={BAND_OUTER}
                                height={SHELF_HIT_H}
                                fill={`url(#shelf-band-${li}-${activeShelves.indexOf(shelf)})`}
                              />
                              <line
                                x1={CX - HALF_W}
                                y1={sy}
                                x2={CX - HALF_W - 42}
                                y2={sy}
                                stroke={isShelfSelected ? "#ffffff" : shelf.color}
                                strokeOpacity="0.6"
                                strokeWidth="1"
                              />
                              <text
                                {...(compact
                                  ? { x: CX - HALF_W - 14, y: sy - 8, fontSize: 13.5, ...HALO }
                                  : { x: CX - HALF_W - 52, y: sy + 3.5, fontSize: 11, textAnchor: "end" })}
                                fill={isShelfSelected ? "#ffffff" : shelf.color}
                                fontFamily="monospace"
                                fontWeight="700"
                              >
                                {shelf.label} ({shelf.count})
                              </text>
                            </g>
                          );
                        })}
                    </g>
                  )}

                  {/* Isometric diamond plane (click to focus/unfocus this layer) */}
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: the layer label is the keyboard target */}
                  <polygon
                    points={points}
                    fill={`url(#iso-grad-${layer.id})`}
                    stroke={isLayerFocused && !focusedShelf ? "#ffffff" : layer.accent}
                    strokeOpacity={isLayerFocused && !focusedShelf ? "0.95" : isLayerFocused ? "0.45" : "0.55"}
                    strokeWidth={isLayerFocused && !focusedShelf ? "1.8" : "1.2"}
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

                  {/* Subtle internal isometric grid lines */}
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


                  {/* Live nodes plotted on this plane */}
                  {layerNodes.map((n) => {
                    const isSelected = selectedSlug === n.card.id;
                    const isConnected =
                      connectedSlugs.has(n.card.id) || suggestedSlugs.has(n.card.id);
                    const isHighlighted = highlightedNodeIds?.has(n.card.id) ?? false;
                    const isHovered = hoveredId === n.card.id;
                    const isShelfFilteredOut =
                      isLayerFocused &&
                      Boolean(focusedShelf) &&
                      n.shelfLabel !== focusedShelf;
                    const isInteractive =
                      (!isLayerDimmed || isConnected || isSelected || isHighlighted) &&
                      !isShelfFilteredOut;
                    const dimmed =
                      isShelfFilteredOut ||
                      (hasSelection && !isSelected && !isConnected && !isHighlighted) ||
                      (isLayerDimmed && !isConnected && !isSelected && !isHighlighted);

                    const dotR =
                      3 + (n.card.hub ?? 0) * 5 + (isSelected ? 1.4 : isHovered ? 0.8 : 0);
                    const halo = Math.max(dotR + 3, isSelected || isHighlighted ? 11 : 8);

                    return (
                      // biome-ignore lint/a11y/useKeyWithClickEvents: the sidebar lists every node as a button
                      <g
                        key={n.card.id}
                        transform={`translate(${n.x}, ${n.y}) scale(${dotScale})`}
                        style={{
                          cursor: isInteractive ? "pointer" : "default",
                          pointerEvents: isInteractive ? "auto" : "none",
                          transition: "opacity 220ms ease",
                        }}
                        opacity={dimmed ? 0.18 : 1}
                        onMouseEnter={() => isInteractive && setHoveredId(n.card.id)}
                        onMouseLeave={() =>
                          setHoveredId((prev) => (prev === n.card.id ? null : prev))
                        }
                        onClick={(e) => {
                          if (!isInteractive) return;
                          e.stopPropagation();
                          onSelectNode(n.card.id);
                        }}
                      >
                        {/* Fixed invariant hit target so hover never mutates pointer geometry (prevents flicker) and mobile taps are effortless */}
                        <circle cx={0} cy={0} r={11} fill="transparent" />
                        <g
                          className={introDone ? undefined : "seed"}
                          style={
                            introDone
                              ? undefined
                              : {
                                  animationDelay: `${Math.round(
                                    li * LAYER_STAGGER_MS +
                                      Math.min(1, Math.abs(n.x - CX) / (HALF_W * 0.68)) * BLOOM_MS,
                                  )}ms`,
                                }
                          }
                        >
                        {/* Unified RadialAtlas dot language projected as isometric discs lying on the plane */}
                        {(n.card.depth === 1 || isSelected || isHovered || isConnected || isHighlighted) && (
                          <ellipse
                            cx={0}
                            cy={0}
                            rx={halo}
                            ry={halo * 0.55}
                            fill={isSelected && !isHighlighted ? "#ffffff" : n.card.color}
                            fillOpacity={isHighlighted ? "0.34" : isSelected ? "0.28" : isHovered ? "0.24" : "0.14"}
                            pointerEvents="none"
                          />
                        )}
                        {isHighlighted && (
                          <ellipse
                            cx={0}
                            cy={0}
                            rx={halo + 0.5}
                            ry={(halo + 0.5) * 0.55}
                            fill="none"
                            stroke={n.card.color}
                            strokeOpacity="0.9"
                            strokeWidth="1.2"
                            pointerEvents="none"
                          />
                        )}
                        {n.card.depth === 1 && !isSelected && (
                          <ellipse
                            cx={0}
                            cy={0}
                            rx={dotR + 2.4}
                            ry={(dotR + 2.4) * 0.55}
                            fill="none"
                            stroke={n.card.color}
                            strokeOpacity="0.45"
                            strokeWidth="0.9"
                            pointerEvents="none"
                          />
                        )}
                        <path
                          d={markPath(dotR, n.card.outside)}
                          fill={n.card.unproven ? "#16171d" : isSelected ? "#ffffff" : n.card.color}
                          stroke={n.card.unproven ? (isSelected ? "#ffffff" : n.card.color) : "none"}
                          strokeWidth="1.5"
                          pointerEvents="none"
                        />
                        </g>
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* Layer callouts, top to bottom so tab order matches reading order */}
            {layers.map((layer) => {
              const li = layer.index - 1;
              const cy = planeCenters[li] ?? TOP_Y + li * LAYER_STEP_Y;
              const isLayerFocused = focusedLayerId === layer.id;
              const isLit = hoveredLayerId === layer.id || (isLayerFocused && !focusedShelf);
              return (
                <g
                  key={`callout-${layer.id}`}
                  className="svg-target"
                  style={{ cursor: "pointer", transition: "opacity 280ms ease" }}
                  opacity={focusedLayerId && !isLayerFocused && !isLit ? 0.6 : 1}
                  aria-expanded={isLayerFocused}
                  {...pressable(loading ? layer.title : `${layer.title}, ${layer.cards.length} items`, () => {
                    onFocusShelf(null);
                    onFocusLayer(isLayerFocused ? null : layer.id);
                  })}
                  onMouseEnter={() => setHoveredLayerId(layer.id)}
                  onMouseLeave={() => setHoveredLayerId(null)}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible")) setHoveredLayerId(layer.id);
                  }}
                  onBlur={() => setHoveredLayerId(null)}
                >
                  {(focusedLayerId ? ([-1] as const) : ([-1, 1] as const)).map((side) => (
                    <polygon
                      key={side}
                      className={isLit ? "band band-on" : "band"}
                      points={bandPoints(cy, side)}
                      fill={`url(#band-${layer.id}-${side})`}
                    />
                  ))}
                  {compact ? (
                    // Squeezed planes leave no room for names; the cards above the map have them.
                    !focusedLayerId && (
                      <>
                        <rect
                          x={CX - HALF_W - 20}
                          y={cy - 68}
                          width="150"
                          height="50"
                          fill="transparent"
                        />
                        <text
                          fill={isLit ? "#ffffff" : layer.accent}
                          fontSize="14"
                          fontWeight="700"
                          {...HALO}
                        >
                          {twoLines(layer.title).map((line, i) => (
                            <tspan key={line} x={CX - HALF_W - 14} y={cy - 47 + i * 16}>
                              {line}
                            </tspan>
                          ))}
                        </text>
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
                  <text
                    x={CX - HALF_W - 52}
                    y={cy + (isLayerFocused ? -4 : 4) + labelShift}
                    textAnchor="end"
                    fill={isLit ? "#ffffff" : layer.accent}
                    fontSize="11.5"
                    fontWeight="700"
                    letterSpacing="0.06em"
                  >
                    {layer.title.toUpperCase()}
                  </text>
                  {isLayerFocused && (
                  <text
                    x={CX - HALF_W - 52}
                    y={cy + 12 + labelShift}
                    textAnchor="end"
                    fill={isLit ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.7)"}
                    fontSize="11"
                  >
                    {layer.question}
                  </text>
                  )}
                    </>
                  )}

                  {/* Right callout: Compact Breakdown */}
                  {!focusedLayerId && !compact && (
                    <>
                      <line
                        x1={CX + HALF_W + 14}
                        y1={cy}
                        x2={CX + HALF_W + 42}
                        y2={cy}
                        stroke={layer.accent}
                        strokeOpacity={isLit ? "1" : "0.5"}
                        strokeWidth="1"
                      />
                      <circle cx={CX + HALF_W + 42} cy={cy} r="3" fill={layer.accent} />
                      {loading && (
                        <g>
                          <rect className="sk" x={CX + HALF_W + 52} y={cy - 12} width="58" height="8" rx="3" />
                          <rect className="sk" x={CX + HALF_W + 52} y={cy + 4} width="150" height="8" rx="3" />
                        </g>
                      )}
                      {!loading && (() => {
                        const counts = new Map<string, number>();
                        let missingCount = 0;
                        for (const c of layer.cards) {
                          if (c.isBlankMeasure) missingCount++;
                          const key = (c.subtitle ?? "item").split("·")[0]?.trim().toLowerCase() || "item";
                          counts.set(key, (counts.get(key) ?? 0) + 1);
                        }
                        const breakdown = [...counts.entries()]
                          .sort((a, b) => b[1] - a[1])
                          .slice(0, 3)
                          .map(([k, n]) => `${n} ${k}`)
                          .join(" · ");
                        return (
                          <g
                            className={introDone ? undefined : "arrive"}
                            style={introDone ? undefined : { animationDelay: `${li * LAYER_STAGGER_MS}ms` }}
                          >
                            <text
                              x={CX + HALF_W + 52}
                              y={cy - 4 + labelShift}
                              textAnchor="start"
                              fill="rgba(255,255,255,0.88)"
                              fontSize="11"
                              fontWeight="600"
                            >
                              {layer.cards.length} items
                              {missingCount > 0 && (
                                <tspan fill="#ffffff"> · {missingCount} missing</tspan>
                              )}
                            </text>
                            <text
                              x={CX + HALF_W + 52}
                              y={cy + 12 + labelShift}
                              textAnchor="start"
                              fill={isLit ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.7)"}
                              fontSize="11"
                            >
                              {breakdown}
                            </text>
                          </g>
                        );
                      })()}
                    </>
                  )}
                </g>
              );
            })}

            {/* Suggested links of the selected node, thin and white, on no layer yet: not reviewed yet */}
            {selectedPlaced &&
              [...suggestedSlugs].map((slug) => {
                const from = selectedPlaced;
                const to = byId.get(slug);
                if (!to || to === from) return null;
                return (
                  <path
                    key={`suggested-${slug}`}
                    d={`M ${from.x} ${from.y} C ${from.x} ${(from.y + to.y) / 2}, ${to.x} ${(from.y + to.y) / 2}, ${to.x} ${to.y}`}
                    fill="none"
                    stroke="#ffffff"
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
              return (
                <g key={i} pointerEvents="none">
                  <defs>
                    <linearGradient
                      id={gradId}
                      gradientUnits="userSpaceOnUse"
                      x1={b.from.x}
                      y1={b.from.y}
                      x2={b.to.x}
                      y2={b.to.y}
                    >
                      <stop offset="0%" stopColor={fromColor} />
                      <stop offset="100%" stopColor={toColor} />
                    </linearGradient>
                  </defs>
                  <path
                    d={`M ${b.from.x} ${b.from.y} C ${b.from.x} ${(b.from.y + b.to.y) / 2}, ${b.to.x} ${(b.from.y + b.to.y) / 2}, ${b.to.x} ${b.to.y}`}
                    fill="none"
                    stroke={`url(#${gradId})`}
                    strokeWidth="1.5"
                    strokeOpacity="0.78"
                  />
                </g>
              );
            })}

            {/* Topmost label layer: floats above every translucent plane for 100% readability (no OS tooltip) */}
            <g style={{ pointerEvents: "none" }}>
              {litNodeIds.map((id) => {
                const n = byId.get(id);
                if (!n) return null;
                return (
                  <g key={`lit-${id}`} transform={`translate(${n.x}, ${n.y}) scale(${dotScale})`}>
                    <ellipse rx={16} ry={8.8} fill={n.card.color} fillOpacity="0.35" />
                    <ellipse rx={11} ry={6} fill="none" stroke="#ffffff" strokeWidth="1.6" />
                    <ellipse rx={5.6} ry={3.1} fill="#ffffff" />
                  </g>
                );
              })}
              {[selectedSlug, hoveredId, ...(litNodeIds.length <= 4 ? litNodeIds : [])]
                .filter((id, idx, arr): id is string => Boolean(id) && arr.indexOf(id) === idx)
                .map((id) => {
                  const n = byId.get(id);
                  if (!n) return null;
                  const label =
                    n.card.title.length > 30 ? `${n.card.title.slice(0, 30)}…` : n.card.title;
                  const pillW = Math.max(64, label.length * 6.5 + 16);
                  return (
                    <g
                      key={`top-label-${id}`}
                      transform={`translate(${n.x + 10 / zoom}, ${n.y - 10 / zoom}) scale(${1 / zoom})`}
                      style={{ transition: "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)" }}
                    >
                      <rect
                        x={0}
                        y={0}
                        width={pillW}
                        height={20}
                        rx={5}
                        fill="#16171d"
                        fillOpacity="0.96"
                        stroke="rgba(255,255,255,0.65)"
                        strokeOpacity="0.75"
                        strokeWidth="1"
                      />
                      <text x={8} y={13.5} fill="#ffffff" fontSize="11" fontWeight="700">
                        {label}
                      </text>
                    </g>
                  );
                })}
            </g>
          </svg>
          <div className="absolute bottom-1 right-1 flex items-center rounded-full border border-white/15 bg-[#16171d]/90 px-1 text-xs backdrop-blur">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoom <= 1}
              onClick={() => zoomBy(1 / 1.5)}
              className="w-8 rounded-full text-base text-white/85 enabled:hover:bg-white/10 disabled:opacity-40"
            >
              −
            </button>
            <button
              type="button"
              aria-label={`Zoom ${Math.round(zoom * 100)}%, reset`}
              onClick={resetZoom}
              className="min-w-12 rounded-full tabular-nums text-white/75 hover:bg-white/10 hover:text-white"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => zoomBy(1.5)}
              className="w-8 rounded-full text-base text-white/85 hover:bg-white/10"
            >
              +
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
