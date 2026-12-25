import { memo, useCallback, useMemo, useRef, useState } from "react";
import { CLOSED, type LayerCard, type OntologyLayerDef, byMouse, dotSize, openByLight } from "./LayersView";
import { tn } from "./i18n";
import { Count } from "./Count";
import { useSize } from "./layers-fit";
import { useLight } from "./light";
import { type StackSlot, fitStack } from "./stack-fit";
import { GROUND, INK, wordIn } from "./palette";

interface StackViewProps {
  loading: boolean;
  layers: OntologyLayerDef[];
  selectedSlug: string | null;
  connectedSlugs: Set<string>;
  highlightedNodeIds?: Set<string>;
  /** Nodes that pending proposals would link to the selected node */
  suggestedSlugs: Set<string>;
  focusedLayerId: string | null;
  focusedShelf: string | null;
  onFocusLayer: (layerId: string | null) => void;
  /** Null closes the open shelf */
  onFocusShelf: (layerId: string, shelf: string | null) => void;
  onSelectNode: (slug: string) => void;
}

const MOVES = "transform var(--move) var(--spring), opacity 220ms ease";

interface GridDotProps {
  card: LayerCard;
  cx: number;
  cy: number;
  /** Its box, from the middle of the dot */
  left: number;
  w: number;
  h: number;
  r: number;
  strength: number;
  chosen: boolean;
  ring: boolean;
  onHover: (id: string, on: boolean) => void;
  onPick: (id: string) => void;
}

/** One item in its place on the grid. The sidebar has every item as a button for the keyboard. */
const GridDot = memo(function GridDot({ card, cx, cy, left, w, h, r, strength, chosen, ring, onHover, onPick }: GridDotProps) {
  const fill = chosen ? INK : card.color;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the sidebar lists every node as a button
    <g
      style={{ transform: `translate(${cx}px, ${cy}px)`, transition: MOVES, pointerEvents: "auto", cursor: "pointer" }}
      opacity={strength}
      onPointerEnter={byMouse(() => onHover(card.id, true))}
      onPointerLeave={() => onHover(card.id, false)}
      onClick={(e) => {
        e.stopPropagation();
        onPick(card.id);
      }}
    >
      <rect x={left} y={-h / 2} width={w} height={h} fill="transparent" />
      {ring && <circle r={r + 3.5} fill={GROUND} stroke={INK} strokeWidth="1.3" />}
      <circle r={r} fill={card.unproven ? GROUND : fill} stroke={card.unproven ? fill : "none"} strokeWidth="1.5" />
    </g>
  );
});

/**
 * The planes of the isometric view laid flat: a row for each layer, a cell for each shelf, a dot for each item.
 * It shows how much is where and what links to what, all at once. The cards in the sidebar have the text.
 */
export function StackView({
  loading,
  layers,
  selectedSlug,
  connectedSlugs,
  highlightedNodeIds,
  suggestedSlugs,
  focusedLayerId: chosenLayerId,
  focusedShelf,
  onFocusLayer,
  onFocusShelf,
  onSelectNode,
}: StackViewProps) {
  const light = useLight();
  const focusedLayerId = chosenLayerId ?? openByLight(layers, light);
  const canvasRef = useRef<HTMLDivElement>(null);
  const size = useSize(canvasRef);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  /** A layer, or a layer and its shelf, under the pointer */
  const [hoveredCell, setHoveredCell] = useState<string | null>(null);

  const fit = useMemo(
    () => (size && size.w > 0 && size.h > 0 ? fitStack(size, layers, focusedLayerId, focusedShelf) : null),
    [size, layers, focusedLayerId, focusedShelf],
  );
  const byId = useMemo(() => new Map((fit?.slots ?? []).map((s) => [s.card.id, s])), [fit]);

  const hover = useCallback((id: string, on: boolean) => setHoveredId((was) => (on ? id : was === id ? null : was)), []);
  const pick = useRef(onSelectNode);
  pick.current = onSelectNode;
  const pickDot = useCallback((id: string) => pick.current(id), []);

  // A lit layer or shelf lights as a cell; single items get a ring and a name.
  const litIds = light.layerId ? [] : light.ids;
  const lit = new Set(litIds);
  const isLinked = (id: string) => connectedSlugs.has(id) || suggestedSlugs.has(id);
  const chosen = selectedSlug ? byId.get(selectedSlug) : undefined;
  const hasHighlight = (highlightedNodeIds?.size ?? 0) > 0;

  const strengthOf = (s: StackSlot) => {
    const id = s.card.id;
    if (id === selectedSlug || lit.has(id) || id === hoveredId) return 1;
    if (light.alone) return 0.18;
    if (selectedSlug) return isLinked(id) ? 1 : 0.18;
    if (hasHighlight) return highlightedNodeIds?.has(id) ? 1 : 0.18;
    if (!focusedLayerId) return 1;
    if (layers[s.layerIndex]?.id !== focusedLayerId) return CLOSED * 2;
    return focusedShelf && s.shelf !== focusedShelf ? 0.3 : 1;
  };

  const links = chosen
    ? [...new Set([...connectedSlugs, ...suggestedSlugs])].flatMap((id) => {
        const to = byId.get(id);
        return to && to !== chosen ? [{ to, suggested: !connectedSlugs.has(id) }] : [];
      })
    : [];
  // An item that shows its name in its cell needs no label over it.
  const labels = [...new Set([selectedSlug, hoveredId, ...(litIds.length <= 4 ? litIds : [])])].flatMap((id) => {
    const s = id ? byId.get(id) : undefined;
    return s && !s.named ? [s] : [];
  });

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: background click steps back, Escape does the same
    <div
      className="h-full w-full select-none overflow-hidden bg-ground p-3"
      onClick={() => {
        if (selectedSlug) onSelectNode("");
        else if (focusedLayerId) onFocusLayer(null);
      }}
    >
      <div ref={canvasRef} className="relative h-full w-full">
        {fit && (
          <>
            {/* The surfaces. One unit large and scaled, so only the transform moves. */}
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
              {fit.heads.map((b, li) => {
                const layer = layers[li]!;
                const on = hoveredCell === layer.id || (light.layerId === layer.id && !light.shelf);
                const open = focusedLayerId === layer.id;
                return (
                  <rect
                    key={layer.id}
                    width="1"
                    height="1"
                    fill={layer.accent}
                    fillOpacity={on || open ? 0.24 : focusedLayerId ? 0.05 : 0.12}
                    style={{ transform: `translate(${b.x}px, ${b.y}px) scale(${b.w}, ${b.h})`, transition: `${MOVES}, fill-opacity 160ms ease` }}
                  />
                );
              })}
              {fit.cells.map((c) => {
                const layer = layers[c.layerIndex]!;
                const key = `${layer.id}/${c.shelf.label}`;
                const on =
                  hoveredCell === key ||
                  hoveredCell === layer.id ||
                  (light.layerId === layer.id && (!light.shelf || light.shelf === c.shelf.label));
                const open = focusedLayerId === layer.id && (!focusedShelf || focusedShelf === c.shelf.label);
                return (
                  <rect
                    key={key}
                    width="1"
                    height="1"
                    fill={c.shelf.color}
                    fillOpacity={on ? 0.2 : open || !focusedLayerId ? 0.09 : 0.04}
                    style={{ transform: `translate(${c.x}px, ${c.y}px) scale(${c.w}, ${c.h})`, transition: `${MOVES}, fill-opacity 160ms ease` }}
                  />
                );
              })}
            </svg>

            {/* The names. Each one is a button as large as its surface. */}
            {fit.heads.map((b, li) => {
              const layer = layers[li]!;
              const open = focusedLayerId === layer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  aria-expanded={open}
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocusLayer(open ? null : layer.id);
                  }}
                  onPointerEnter={byMouse(() => setHoveredCell(layer.id))}
                  onPointerLeave={() => setHoveredCell(null)}
                  className={`still absolute left-0 top-0 flex overflow-hidden px-2 text-left ${
                    fit.wide ? `flex-col ${open ? "justify-start pt-2" : "justify-center"}` : "items-center gap-2"
                  }`}
                  style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h, minHeight: 0, transition: MOVES }}
                >
                  <span className="text-xs font-semibold leading-tight" style={{ color: open ? INK : wordIn(layer.accent) }}>
                    {layer.title}
                    {!loading && <> <Count n={layer.cards.length} /></>}
                  </span>
                  {open && <span className="text-[11px] leading-snug text-ink/75">{layer.question}</span>}
                </button>
              );
            })}
            {fit.cells.map((c) => {
              const layer = layers[c.layerIndex]!;
              const key = `${layer.id}/${c.shelf.label}`;
              const open = focusedLayerId === layer.id && focusedShelf === c.shelf.label;
              const label = `${c.shelf.name}, ${tn(c.shelf.cards.length, "{n} item", "{n} items")}`;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={open}
                  aria-label={label}
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocusShelf(layer.id, open ? null : c.shelf.label);
                  }}
                  onPointerEnter={byMouse(() => setHoveredCell(key))}
                  onPointerLeave={() => setHoveredCell(null)}
                  className="still absolute left-0 top-0 flex items-start overflow-hidden px-2 pt-1 text-left"
                  style={{ transform: `translate(${c.x}px, ${c.y}px)`, width: c.w, height: c.h, minHeight: 0, minWidth: 0, transition: MOVES }}
                >
                  {c.titled && (
                    <span className="whitespace-nowrap text-[11px] font-medium leading-tight" style={{ color: open ? INK : wordIn(c.shelf.color) }}>
                      {c.shelf.name} <Count n={c.shelf.cards.length} />
                    </span>
                  )}
                </button>
              );
            })}

            {/* The links, then the dots over their ends */}
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
              {chosen &&
                links.map(({ to, suggested }) => {
                  const mid = (chosen.cy + to.cy) / 2;
                  return (
                    <path
                      key={`${chosen.card.id}>${to.card.id}:${focusedLayerId}:${focusedShelf}`}
                      className={suggested ? "arrive-view" : "draw"}
                      pathLength={1}
                      d={`M ${chosen.cx} ${chosen.cy} C ${chosen.cx} ${mid}, ${to.cx} ${mid}, ${to.cx} ${to.cy}`}
                      fill="none"
                      stroke={suggested ? INK : layers[to.layerIndex]!.accent}
                      strokeWidth={suggested ? 1.2 : 1.5}
                      strokeOpacity={suggested ? 0.55 : 0.78}
                    />
                  );
                })}
              {fit.slots.map((s) => {
                const id = s.card.id;
                return (
                  <GridDot
                    key={id}
                    card={s.card}
                    cx={s.cx}
                    cy={s.cy}
                    left={s.x - s.cx}
                    w={s.w}
                    h={s.h}
                    r={Math.min(s.maxR, dotSize(s.card))}
                    strength={strengthOf(s)}
                    chosen={id === selectedSlug}
                    ring={id === selectedSlug || id === hoveredId || lit.has(id) || Boolean(highlightedNodeIds?.has(id))}
                    onHover={hover}
                    onPick={pickDot}
                  />
                );
              })}
            </svg>

            {fit.slots.map((s) =>
              s.named ? (
                <span
                  key={s.card.id}
                  aria-hidden="true"
                  className="arrive-view pointer-events-none absolute flex items-center text-[11px] leading-[13px]"
                  style={{ left: s.cx + 13, top: s.y, width: s.w - 26, height: s.h }}
                >
                  <span
                    className={`${s.h >= 39 ? "line-clamp-3" : "line-clamp-2"} transition-opacity ${
                      s.card.id === selectedSlug || s.card.id === hoveredId ? "text-ink" : "text-ink/85"
                    }`}
                    style={{ opacity: Math.max(0.45, strengthOf(s)) }}
                  >
                    {s.card.title}
                  </span>
                </span>
              ) : null,
            )}

            {labels.map((s) => {
              const toLeft = s.cx > size!.w / 2;
              return (
                <span
                  key={s.card.id}
                  aria-hidden="true"
                  className="arrive-view pointer-events-none absolute z-10 w-max max-w-[min(240px,48%)] rounded-[5px] border border-ink/50 bg-ground px-2 py-1 text-[11px] font-semibold leading-[13px] text-ink"
                  style={{
                    top: Math.max(0, Math.min(size!.h - 24, s.cy - 12)),
                    ...(toLeft ? { right: size!.w - s.cx + 14 } : { left: s.cx + 14 }),
                  }}
                >
                  {s.card.title}
                </span>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
