import { Dot } from "./Dot";
import type { OntologyLayerDef } from "./LayersView";
import { useLight } from "./light";
import { FactText } from "./Names";
import { type NodeFacts, factsBeside } from "./node-facts";

interface StackViewProps {
  /** No data yet: draw the sections with placeholder cards */
  loading: boolean;
  layers: OntologyLayerDef[];
  selectedSlug: string | null;
  connectedSlugs: Set<string>;
  factsById: Map<string, NodeFacts>;
  typeOf: (id: string) => string | undefined;
  focusedLayerId: string | null;
  onFocusLayer: (layerId: string | null) => void;
  onSelectNode: (slug: string) => void;
}

export function StackView({
  loading,
  layers,
  selectedSlug,
  connectedSlugs,
  factsById,
  typeOf,
  focusedLayerId,
  onFocusLayer,
  onSelectNode,
}: StackViewProps) {
  const light = useLight();
  const litIds = new Set(light.ids);
  const hasSelection = Boolean(selectedSlug);
  const visibleLayers = focusedLayerId
    ? layers.filter((l) => l.id === focusedLayerId)
    : layers;

  return (
    <div className="h-full overflow-y-auto bg-[#16171d] px-6 py-5 space-y-3">
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-white tracking-wide">
            Operational Ontology Stack
          </h2>
          <p className="text-xs text-white/65">
            Open a layer, or pick a card to trace its links.
          </p>
        </div>
        {focusedLayerId && (
          <button
            type="button"
            onClick={() => onFocusLayer(null)}
            className="px-2.5 py-1 rounded-full border border-white/25 bg-white/10 text-white text-xs font-medium hover:bg-white/20"
          >
            ← All layers
          </button>
        )}
      </div>

      <div className="space-y-3">
        {visibleLayers.map((layer, idx) => (
          <div key={layer.id}>
            {idx > 0 && (
              <div className="flex justify-center -mt-2 mb-1">
                <div className="h-3 w-px bg-white/15" />
              </div>
            )}
            <section
              className="rounded-xl border border-white/10 bg-[#1b1c24] overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={focusedLayerId === layer.id}
                onClick={() => onFocusLayer(focusedLayerId === layer.id ? null : layer.id)}
                className="w-full flex items-center justify-between px-4 py-2.5 border-b border-white/5 bg-white/[0.02] hover:bg-white/[0.04] text-left"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded"
                    style={{ background: `${layer.accent}22`, color: layer.accent }}
                  >
                    L{layer.index}
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-white">
                    {layer.title}
                  </span>
                  {focusedLayerId === layer.id && (
                    <span className="text-xs text-white/65">{layer.question}</span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-white/65">
                  {loading ? "" : layer.cards.length}
                </span>
              </button>

              <div className="p-3 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2">
                {loading &&
                  ["a", "b", "c", "d"].map((k) => (
                    <div
                      key={k}
                      className="h-20 px-2.5 py-2.5 rounded-lg border border-white/10 bg-[#16171d] space-y-2"
                    >
                      <div className="sk h-2.5 w-3/4 rounded" />
                      <div className="sk h-2 w-1/2 rounded" />
                    </div>
                  ))}
                {layer.cards.map((card) => {
                  const isSelected = selectedSlug === card.id;
                  const isConnected = connectedSlugs.has(card.id);
                  const isLit = litIds.has(card.id);
                  const dimmed = hasSelection && !isSelected && !isConnected && !isLit;
                  const known = factsById.get(card.id);
                  const summary = known?.summary ?? card.summary;
                  const facts = [{ text: typeOf(card.id) ?? "" }, ...factsBeside(known?.facts, card.badge)].filter((f) => f.text);
                  return (
                    <div
                      key={card.id}
                      className={`relative text-left px-2.5 py-2 rounded-lg border text-xs transition-all ${
                        isSelected || isLit
                          ? "border-white/75 bg-white/10 text-white ring-1 ring-white/25"
                          : isConnected
                            ? "border-white/40 bg-white/10 text-white"
                            : card.isBlankMeasure
                              ? "border-white/30 bg-[#16171d] text-white/85 hover:border-white/50"
                              : "border-white/10 bg-[#16171d] text-white/85 hover:border-white/30"
                      } ${dimmed ? "opacity-50" : "opacity-100"}`}
                    >
                      <div className="flex items-start gap-1.5">
                        <Dot color={card.color} hollow={card.unproven} outside={card.outside} className="mt-1" />
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onSelectNode(card.id)}
                          className="row-main min-w-0 flex-1 font-medium leading-snug"
                        >
                          <span className="line-clamp-3">{card.title}</span>
                        </button>
                        {card.badge && (
                          <span
                            className={`shrink-0 font-mono text-[11px] ${
                              card.isBlankMeasure ? "text-white font-semibold" : "text-white/75"
                            }`}
                          >
                            {card.badge}
                          </span>
                        )}
                      </div>
                      {facts.length > 0 && (
                        <div className="mt-0.5 pl-3.5 text-[11px] leading-snug text-white/65">
                          {facts.map((f, i) => (
                            <span key={f.text}>
                              {i > 0 && " · "}
                              <FactText fact={f} onOpen={onSelectNode} />
                            </span>
                          ))}
                        </div>
                      )}
                      {summary && (
                        <div className="mt-0.5 ml-3.5 text-[11px] leading-snug text-white/75 line-clamp-2">
                          {summary}
                        </div>
                      )}
                      {card.signalPulse && (
                        <div className="mt-1 ml-3.5 text-[11px] leading-snug text-white/75 line-clamp-2">
                          ● {card.signalPulse}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ))}
      </div>
    </div>
  );
}
