import { type ReactNode, useState } from "react";
import { Dot } from "./Dot";
import { Names } from "./Names";
import { NodeRow } from "./NodeRow";
import type { OntologyLayerDef } from "./LayersView";
import { licenseIsFor, offerIsFor } from "./commercial";
import { SHELF_HELP, VALUE_HELP, WATCHLIST_HELP, shelfHelp } from "./glossary";
import { lights } from "./light";
import type { Model } from "./model";
import { formatMoney } from "./node-facts";
import { Unfold } from "./Unfold";
import { Card, useCard } from "./unfolding";
import { sentenceCase } from "./search-index";
import { shelvesOf } from "./shelves";

/** One shared folding tile used for every container level (Layer → Sub-layer → Group), matching NodeRow. */
function FoldRow({
  open,
  onToggle,
  dataRow,
  icon,
  label,
  subtitle,
  meta,
  light,
  sticky,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  dataRow: string;
  icon: ReactNode;
  label: string;
  subtitle?: string;
  meta?: ReactNode;
  light?: Record<string, unknown>;
  sticky?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        data-row={dataRow}
        {...light}
        onClick={onToggle}
        className={`w-full scroll-mt-14 md:scroll-mt-3 text-left flex items-start gap-2 px-3 md:px-2.5 py-2.5 md:py-1.5 border bg-[#1e1f27] transition-colors ${
          open
            ? `rounded-t-lg md:rounded-t rounded-b-none border-white/25 ${sticky ? "sticky top-0 z-10 shadow-sm shadow-black/40" : ""}`
            : "rounded-lg md:rounded border-white/10 hover:border-white/40"
        }`}
      >
        <span className="mt-0.5 flex w-6 shrink-0 items-center justify-center">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm md:text-xs font-medium leading-snug text-white">
            {label}
          </span>
          {subtitle && (
            <span className="mt-0.5 block text-xs md:text-[11px] font-normal leading-snug text-white/65">
              {subtitle}
            </span>
          )}
        </span>
        {meta !== undefined && (
          <span className="mt-0.5 shrink-0 font-mono text-[11px] text-white/65">{meta}</span>
        )}
        <span
          aria-hidden="true"
          className={`mt-0.5 shrink-0 text-xs text-white/65 transition-transform duration-200 ${
            open ? "rotate-90" : ""
          }`}
        >
          ›
        </span>
      </button>
      <Unfold open={open}>
        <div className="rounded-b-lg md:rounded-b border-x border-b border-white/10 bg-black/20 px-2 pt-2 pb-2 space-y-1">
          {children}
        </div>
      </Unfold>
    </>
  );
}

/** What the reader unfolded. Held by the sidebar, so it is still open after Back. */
export interface Expansion {
  isOpen: (key: string) => boolean;
  toggle: (key: string) => void;
}

export function SectionTitle({
  label,
  count,
  note,
}: {
  label: string;
  count?: number;
  /** What the items under it are */
  note?: string;
}) {
  const title = (
    <h3
      className="flex items-center justify-between py-1 text-xs font-semibold text-white"
    >
      <span>{label}</span>
      {count !== undefined && (
        <span className="font-mono text-[11px] font-normal text-white/65">{count}</span>
      )}
    </h3>
  );
  if (!note) return title;
  return (
    <>
      {title}
      <p className="mb-1.5 text-[11px] leading-snug text-white/75">{note}</p>
    </>
  );
}

interface LiveRowProps {
  title: string;
  /** What it is for, under the title */
  about?: string;
  amount?: string | null;
  note?: string | null;
}

const LIVE_LOOK =
  "w-full text-left px-3 md:px-2.5 py-2.5 md:py-1.5 rounded-lg md:rounded border border-white/10 bg-[#1e1f27] flex items-start justify-between gap-2 text-sm md:text-xs";

function LiveText({ title, about, amount, note }: LiveRowProps) {
  return (
    <>
      <span className="min-w-0 text-white/85 leading-snug">
        <span className="line-clamp-3">{title}</span>
        {about && <span className="block text-xs md:text-[11px] text-white/65">{about}</span>}
      </span>
      <span className="shrink-0 text-right font-mono text-[11px] leading-snug text-white/75">
        {amount && <span className="block">{amount}</span>}
        {note && <span className="block">{note}</span>}
      </span>
    </>
  );
}

/** A licence or an offer. It unfolds the item it belongs to, when there is one. */
export function LiveRow({ item, at = "", lightIds, ...text }: LiveRowProps & { item?: string | null; at?: string; lightIds?: string[] }) {
  if (!item) {
    return (
      <div className={LIVE_LOOK}>
        <LiveText {...text} />
      </div>
    );
  }
  return <LiveCard item={item} at={at} lightIds={lightIds ?? []} {...text} />;
}

function LiveCard({ item, at, lightIds, ...text }: LiveRowProps & { item: string; at: string; lightIds: string[] }) {
  const card = useCard(item, at);
  return (
    <Card card={card}>
      <button
        type="button"
        data-row={item}
        aria-expanded={card.isOpen}
        {...lights({ ids: lightIds })}
        onClick={card.toggle}
        className={`${LIVE_LOOK} transition-colors hover:border-white/40`}
      >
        <LiveText {...text} />
      </button>
    </Card>
  );
}

/** Every layer of the map. Opening one unfolds it in place so it stays a subsection of the whole. */
export function MapList({
  model,
  loading,
  openLayerId,
  openShelf,
  expansion,
  onLayer,
  onShelf,
}: {
  model: Model;
  loading: boolean;
  openLayerId: string | null;
  openShelf: string | null;
  expansion: Expansion;
  onLayer: (id: string | null) => void;
  onShelf: (label: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [onlyUnproven, setOnlyUnproven] = useState(false);
  const needle = query.trim().toLowerCase();
  const filtering = needle.length > 0 || onlyUnproven;

  const layers = filtering
    ? model.layers
        .map((layer) => ({
          ...layer,
          cards: layer.cards.filter((c) => {
            if (onlyUnproven && !c.unproven) return false;
            if (!needle) return true;
            return [c.title, c.subtitle, c.badge, c.shelf, layer.title]
              .filter(Boolean)
              .some((text) => text!.toLowerCase().includes(needle));
          }),
        }))
        .filter((layer) => layer.cards.length > 0)
    : model.layers;

  const map = model.payload?.company_map;
  const size = [
    map?.nodes.length && `${map.nodes.length} items`,
    map?.links.length && `${map.links.length} links`,
    map?.as_of && `as of ${map.as_of.slice(0, 10)}`,
  ].filter(Boolean);
  return (
    <>
      {!loading && (
        <div className="flex items-center gap-1.5">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter layers…"
            aria-label="Filter layers"
            className="min-w-0 flex-1 rounded-md border border-white/10 bg-[#1e1f27] px-2.5 text-xs text-white placeholder:text-white/65 focus:border-white/40"
          />
          {model.unprovenIds.length > 0 && (
            <button
              type="button"
              aria-pressed={onlyUnproven}
              onClick={() => setOnlyUnproven((v) => !v)}
              className={`shrink-0 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                onlyUnproven
                  ? "border-white bg-white text-black font-semibold"
                  : "border-white/10 bg-[#1e1f27] text-white/75 hover:border-white/40 hover:text-white"
              }`}
            >
              To verify
            </button>
          )}
        </div>
      )}
      {filtering && layers.length === 0 && (
        <p className="text-xs text-white/65">No matching items.</p>
      )}
      <nav aria-label="Layers" className="space-y-1.5">
        {layers.map((layer) => {
          const isOpen = !loading && (filtering || openLayerId === layer.id);
          return (
            <div key={layer.id} data-layer={layer.id}>
              <FoldRow
                open={isOpen}
                sticky
                onToggle={() => onLayer(openLayerId === layer.id ? null : layer.id)}
                dataRow={`layer:${layer.id}`}
                light={lights({ ids: layer.cards.map((c) => c.id), layerId: layer.id })}
                icon={
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[11px] font-bold leading-none"
                    style={{ background: `${layer.accent}22`, color: layer.accent }}
                  >
                    L{layer.index}
                  </span>
                }
                label={layer.title}
                subtitle={layer.question}
                meta={
                  loading ? (
                    <span className="sk inline-block h-2.5 w-4 rounded" aria-hidden="true" />
                  ) : (
                    layer.cards.length
                  )
                }
              >
                <LayerList
                  model={model}
                  layer={layer}
                  shelf={openShelf}
                  expandAll={filtering}
                  expansion={expansion}
                  onShelf={onShelf}
                />
              </FoldRow>
            </div>
          );
        })}
      </nav>

      {size.length > 0 && <p className="arrive text-[11px] text-white/65">{size.join(" · ")}</p>}
    </>
  );
}

/** One layer: its shelves, each of which unfolds its items. A layer with one shelf shows the items at once. */
export function LayerList({
  model,
  layer,
  shelf: openShelf,
  expandAll = false,
  expansion,
  onShelf,
}: {
  model: Model;
  layer: OntologyLayerDef;
  shelf: string | null;
  expandAll?: boolean;
  expansion: Expansion;
  onShelf: (label: string | null) => void;
}) {
  const all = shelvesOf(layer);
  return (
    <>
      {all.length === 0 && <p className="text-xs text-white/65">Nothing here yet.</p>}
      <div className="space-y-1">
        {all.map((shelf) => {
          const isOpen = expandAll || openShelf === shelf.label || all.length === 1;
          const light = lights({
            ids: shelf.cards.map((c) => c.id),
            layerId: layer.id,
            shelf: shelf.label,
          });
          const help = shelfHelp(shelf.cards[0]?.shelf);
          const shelfTitle = sentenceCase(shelf.label.toLowerCase());
          const here = new Set(shelf.cards.map((c) => c.id));
          // Children whose parent is in the same shelf unfold inside that parent's NodeRow,
          // keeping one consistent fold model from Layer → Shelf → Group → Leaf.
          const roots = shelf.cards.filter((c) => !c.parentId || !here.has(c.parentId));
          const items = roots.map((card) => (
            <NodeRow key={card.id} id={card.id} {...model.row(card.id)} color={card.color}>
              {card.signalPulse && (
                <span className="mt-0.5 ml-8 text-[11px] leading-snug text-white/75 line-clamp-2">
                  ● {card.signalPulse}
                </span>
              )}
            </NodeRow>
          ));
          return (
            <section key={shelf.label} aria-label={shelf.label}>
              {all.length === 1 ? (
                <div className="space-y-1">{items}</div>
              ) : (
                <FoldRow
                  open={isOpen}
                  onToggle={() => onShelf(isOpen ? null : shelf.label)}
                  dataRow={`shelf:${shelf.label}`}
                  icon={<Dot color={shelf.color} className="mt-0.5" />}
                  label={shelfTitle}
                  subtitle={help}
                  meta={shelf.cards.length}
                  light={light}
                >
                  {items}
                </FoldRow>
              )}
            </section>
          );
        })}
      </div>
      {layer.id === "customers" && (
        <Unfold open={!openShelf}>
          <div className="pt-3 space-y-3">
            <LiveLists model={model} expansion={expansion} />
          </div>
        </Unfold>
      )}
    </>
  );
}

const LIVE_SHOWN = 4;

/** Renewals, sent offers and the funnel sit with the customers they are about. */
function LiveLists({
  model,
  expansion,
}: {
  model: Model;
  expansion: Expansion;
}) {
  const live = model.payload?.starlings_live;
  if (!live) return null;
  const link = (id: string | null) =>
    ({ item: id, lightIds: id ? model.row(id).lightIds : [] });
  const lists = [
    {
      key: "live:renewals",
      label: "Next renewals",
      rows: [...(live.licenses ?? [])]
        .sort((a, b) => (a.ends_at ?? "9999").localeCompare(b.ends_at ?? "9999"))
        .map((l) => ({
          id: l.id,
          title: l.client_name,
          about: l.offering?.title,
          amount: formatMoney(l.amount, l.currency),
          note: l.ends_at?.slice(0, 10),
          ...link(model.nodeFor((n) => licenseIsFor(l, n))),
        })),
    },
    {
      key: "live:offers",
      label: "Offers sent",
      rows: (live.open_offers ?? [])
        .filter((o) => o.raw_status === "sent" || o.raw_status === "viewed")
        .map((o) => ({
          id: o.id,
          title: o.subject_title || o.title,
          amount: formatMoney(o.total, o.currency),
          note: o.status,
          ...link(model.nodeFor((n) => offerIsFor(o, n))),
        })),
    },
  ];
  return (
    <>
      {lists.map(
        ({ key, label, rows }) =>
          rows.length > 0 && (
            <section key={key} aria-label={label}>
              <SectionTitle label={label} count={rows.length} />
              <div className="space-y-1">
                {(expansion.isOpen(key) ? rows : rows.slice(0, LIVE_SHOWN)).map(({ id, ...row }) => (
                  <LiveRow key={id} at={`${key}:${id}`} {...row} />
                ))}
              </div>
              {rows.length > LIVE_SHOWN && (
                <button
                  type="button"
                  aria-expanded={expansion.isOpen(key)}
                  onClick={() => expansion.toggle(key)}
                  className="w-full rounded text-[11px] text-white/75 hover:bg-white/5 hover:text-white"
                >
                  {expansion.isOpen(key) ? "Show less" : `Show all ${rows.length}`}
                </button>
              )}
            </section>
          ),
      )}
    </>
  );
}

/** Dated news from outside, newest first, with the items each one touches. */
export function SignalList({
  model,
  topic,
  onTopic,
  expansion,
}: {
  model: Model;
  topic: string | null;
  onTopic: (topic: string | null) => void;
  expansion: Expansion;
}) {
  const topicOf = (s: Model["signalsByDate"][number]) => s.pocket ?? "tech";
  const counts = new Map<string, number>();
  for (const s of model.signalsByDate) counts.set(topicOf(s), (counts.get(topicOf(s)) ?? 0) + 1);
  const topics = [...counts.keys()];
  const active = topic && topics.includes(topic) ? topic : null;
  const signals = model.signalsByDate.filter((s) => !active || topicOf(s) === active);
  const showWatchlists = expansion.isOpen("watchlists");
  const chips: Array<[string | null, string, number]> = [
    [null, "All", model.signalsByDate.length],
    ...topics.map((t): [string, string, number] => [t, sentenceCase(t), counts.get(t) ?? 0]),
  ];
  return (
    <>
      <h2 tabIndex={-1} data-heading="" className="text-base font-semibold leading-snug text-white">
        Signals
      </h2>
      <p className="!mt-1 text-xs leading-snug text-white/75">{SHELF_HELP.Signals}</p>
      {model.watchlistIds.length > 0 && (
        <section aria-label="Watchlists">
          <button
            type="button"
            aria-expanded={showWatchlists}
            onClick={() => expansion.toggle("watchlists")}
            className="w-full px-2.5 py-1.5 rounded border border-white/10 bg-[#1e1f27] hover:border-white/40 flex items-center justify-between gap-2 text-xs font-medium text-white/90"
          >
            <span>Watchlists</span>
            <span className="font-mono text-[11px] text-white/65">
              {model.watchlistIds.length} <span aria-hidden="true">{showWatchlists ? "−" : "+"}</span>
            </span>
          </button>
          {showWatchlists && (
            <div className="mt-1 space-y-1">
              <p className="py-1 text-[11px] leading-snug text-white/75">{WATCHLIST_HELP}</p>
              {model.watchlistIds.map((id) => (
                <NodeRow key={id} id={id} {...model.row(id)} type={undefined} />
              ))}
            </div>
          )}
        </section>
      )}
      {topics.length > 1 && (
        // biome-ignore lint/a11y/useSemanticElements: a filter, not a form
        <div role="group" aria-label="Topic" className="flex flex-wrap gap-1">
          {chips.map(([value, label, count]) => (
            <button
              key={label}
              type="button"
              aria-pressed={active === value}
              onClick={() => onTopic(value)}
              className={`px-2.5 rounded-full text-[11px] border ${
                active === value
                  ? "border-white bg-white text-black font-semibold"
                  : "border-white/15 bg-[#1e1f27] text-white/75 hover:border-white/40"
              }`}
            >
              {label} {count}
            </button>
          ))}
        </div>
      )}
      {signals.length === 0 && <p className="text-xs text-white/65">No signals yet.</p>}
      <div className="space-y-1">
        {signals.map((s) => {
          const touched = (s.target_node_ids ?? []).filter(model.has).map((id) => ({ id, title: model.row(id).title }));
          return (
            <NodeRow
              key={s.id}
              id={s.id}
              {...model.row(s.id)}
              type={undefined}
              links={0}
            >
              {touched.length > 0 && (
                <span className="block mt-0.5 pl-8 text-[11px] leading-snug text-white/75">
                  <Names lead="Touches" names={touched} />
                </span>
              )}
            </NodeRow>
          );
        })}
      </div>
    </>
  );
}

/** Items nobody has observed yet, grouped by why. The same items are rings on the canvas. */
export function VerifyList({ model }: { model: Model }) {
  const groups = new Map<string, string[]>();
  for (const id of model.unprovenIds) {
    const why = model.row(id).unproven ?? "";
    groups.set(why, [...(groups.get(why) ?? []), id]);
  }
  return (
    <>
      <h2 tabIndex={-1} data-heading="" className="text-base font-semibold leading-snug text-white">
        To verify
      </h2>
      {groups.size === 0 && <p className="text-xs text-white/65">Nothing to verify.</p>}
      {[...groups].map(([why, ids]) => (
        <section key={why} aria-label={why}>
          <SectionTitle label={why} count={ids.length} note={VALUE_HELP[why]} />
          <div className="space-y-1">
            {ids.map((id) => (
              <NodeRow key={id} id={id} {...model.row(id)} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
