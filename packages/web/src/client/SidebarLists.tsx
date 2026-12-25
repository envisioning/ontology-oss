import { SignalRow } from "./SignalRow";
import { ReadAsPage, sectionsOf } from "./WhatsNew";
import { X } from "lucide-react";
import { wordIn } from "./palette";
import { type Period, inPeriod, monthName } from "./time";
import { type ReactNode, useState } from "react";
import { Count } from "./Count";
import { Dot } from "./Dot";
import { FLAT_ROW, FoldBody, foldHead } from "./Fold";
import { Chevron, NodeRow } from "./NodeRow";
import type { OntologyLayerDef } from "./LayersView";
import { licenseIsFor, offerIsFor } from "./commercial";
import { BRIEF_HELP, SHELF_HELP, VALUE_HELP, WATCHLIST_HELP, shelfHelp } from "./glossary";
import { lights } from "./light";
import type { Model } from "./model";
import { formatMoney } from "./node-facts";
import { Unfold } from "./Unfold";
import { Card, useCard, useCardOpen } from "./unfolding";
import { sentenceCase } from "./search-index";
import { shelfNameOf, shelvesOf } from "./shelves";
import { UpcomingBlock } from "./Upcoming";
import { t, tn } from "./i18n";
import { useSaved } from "./saved";

/** One shared folding tile used for every container level (Layer → Sub-layer → Group), matching NodeRow. */
export function FoldRow({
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
  icon?: ReactNode;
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
        className={`w-full scroll-mt-14 md:scroll-mt-3 text-left flex items-start gap-2 px-3 dense:px-2.5 py-2.5 dense:py-1.5 ${foldHead(open)} ${
          open && sticky ? "sticky top-0 md:-top-3 z-10 shadow-sm shadow-black/40" : ""
        }`}
      >
        {icon && <span className="mt-0.5 flex w-6 shrink-0 items-center justify-center">{icon}</span>}
        <span className="min-w-0 flex-1">
          <span className="block text-sm dense:text-xs font-medium leading-snug text-ink">
            {label}
          </span>
          {subtitle && (
            <span className="mt-0.5 block text-xs dense:text-[11px] font-normal leading-snug text-ink/65">
              {subtitle}
            </span>
          )}
        </span>
        {meta !== undefined && (
          <span className="flex shrink-0">{typeof meta === "number" ? <Count n={meta} /> : meta}</span>
        )}
        <span className="mt-0.5 flex shrink-0">
          <Chevron open={open} />
        </span>
      </button>
      <FoldBody open={open}>
        <div className="space-y-1">{children}</div>
      </FoldBody>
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
      className="flex items-center justify-between py-1 text-xs font-semibold text-ink"
    >
      <span>{label}</span>
      {count !== undefined && <Count n={count} />}
    </h3>
  );
  if (!note) return title;
  return (
    <>
      {title}
      <p className="mb-1.5 text-[11px] leading-snug text-ink/75">{note}</p>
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
  "w-full text-left px-3 dense:px-2.5 py-2.5 dense:py-1.5 flex items-start justify-between gap-2 text-sm dense:text-xs";

function LiveText({ title, about, amount, note }: LiveRowProps) {
  return (
    <>
      <span className="min-w-0 text-ink/85 leading-snug">
        <span className="line-clamp-3">{title}</span>
        {about && <span className="block text-xs dense:text-[11px] text-ink/65">{about}</span>}
      </span>
      <span className="shrink-0 text-right font-mono text-[11px] leading-snug text-ink/75">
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
      <div className={`${LIVE_LOOK} ${FLAT_ROW}`}>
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
      {(look) => (
      <button
        type="button"
        data-row={item}
        aria-expanded={card.isOpen}
        {...lights({ ids: lightIds })}
        onClick={card.toggle}
        className={`${LIVE_LOOK} ${look}`}
      >
        <LiveText {...text} />
      </button>
      )}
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
  onlySaved,
  onOnlySaved,
  onLayer,
  onShelf,
}: {
  model: Model;
  loading: boolean;
  openLayerId: string | null;
  openShelf: string | null;
  expansion: Expansion;
  onlySaved: boolean;
  onOnlySaved: (value: boolean) => void;
  onLayer: (id: string | null) => void;
  onShelf: (label: string | null) => void;
}) {
  const cardOpen = useCardOpen();
  const saved = useSaved();
  const [query, setQuery] = useState("");
  const [onlyUnproven, setOnlyUnproven] = useState(false);
  const savedLayerCount = model.layers.reduce(
    (sum, layer) => sum + layer.cards.filter((c) => saved.ids.has(c.id)).length,
    0,
  );
  const savedFilter = onlySaved && savedLayerCount > 0;
  const needle = query.trim().toLowerCase();
  const filtering = needle.length > 0 || onlyUnproven || savedFilter;

  const layers = filtering
    ? model.layers
        .map((layer) => ({
          ...layer,
          cards: layer.cards.filter((c) => {
            if (onlyUnproven && !c.unproven) return false;
            if (savedFilter && !saved.ids.has(c.id)) return false;
            if (!needle) return true;
            return [c.title, c.subtitle, c.badge, c.shelf, shelfNameOf(c), layer.title]
              .filter(Boolean)
              .some((text) => text!.toLowerCase().includes(needle));
          }),
        }))
        .filter((layer) => layer.cards.length > 0)
    : model.layers;

  const map = model.payload?.company_map;
  const size = [
    map?.nodes.length && tn(map.nodes.length, "{n} item", "{n} items"),
    map?.links.length && tn(map.links.length, "{n} link", "{n} links"),
    map?.as_of && t("as of {date}", { date: map.as_of.slice(0, 10) }),
  ].filter(Boolean);
  return (
    <>
      {!loading && (
        <div className="flex items-center gap-1.5">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Filter layers…")}
            aria-label={t("Filter layers")}
            className="min-w-0 flex-1 rounded-md border border-ink/10 bg-raised px-2.5 text-xs text-ink placeholder:text-ink/65 focus:border-ink/40"
          />
          {model.unprovenIds.length > 0 && (
            <button
              type="button"
              aria-pressed={onlyUnproven}
              onClick={() => setOnlyUnproven((v) => !v)}
              className={`shrink-0 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                onlyUnproven
                  ? "border-ink bg-ink text-on-ink font-semibold"
                  : "border-ink/10 bg-raised text-ink/75 hover:border-ink/40 hover:text-ink"
              }`}
            >
              {t("To verify")}
            </button>
          )}
          {savedLayerCount > 0 && (
            <button
              type="button"
              aria-pressed={savedFilter}
              onClick={() => onOnlySaved(!onlySaved)}
              className={`shrink-0 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                savedFilter
                  ? "border-ink bg-ink text-on-ink font-semibold"
                  : "border-ink/10 bg-raised text-ink/75 hover:border-ink/40 hover:text-ink"
              }`}
            >
              {t("Saved")} ({savedLayerCount})
            </button>
          )}
        </div>
      )}
      {filtering && layers.length === 0 && (
        <p className="text-xs text-ink/65">{t("No matching items.")}</p>
      )}
      <nav aria-label={t("Layers")} className="space-y-1.5">
        {layers.map((layer) => {
          const isOpen = !loading && (filtering || openLayerId === layer.id);
          return (
            <div key={layer.id} data-layer={layer.id}>
              <FoldRow
                open={isOpen}
                sticky={!cardOpen}
                onToggle={() => onLayer(openLayerId === layer.id ? null : layer.id)}
                dataRow={`layer:${layer.id}`}
                light={lights({ ids: layer.cards.map((c) => c.id), layerId: layer.id })}
                icon={
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[11px] font-bold leading-none"
                    style={{ background: `color-mix(in srgb, ${layer.accent} 13%, transparent)`, color: wordIn(layer.accent) }}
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

      {size.length > 0 && <p className="arrive text-[11px] text-ink/65">{size.join(" · ")}</p>}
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
      {all.length === 0 && <p className="text-xs text-ink/65">{t("Nothing here yet.")}</p>}
      <div className="space-y-1">
        {all.map((shelf) => {
          const isOpen = expandAll || openShelf === shelf.label || all.length === 1;
          const light = lights({
            ids: shelf.cards.map((c) => c.id),
            layerId: layer.id,
            shelf: shelf.label,
          });
          const help = shelfHelp(shelf.cards[0]?.shelf);
          const here = new Set(shelf.cards.map((c) => c.id));
          // Children whose parent is in the same shelf unfold inside that parent's NodeRow,
          // keeping one consistent fold model from Layer → Shelf → Group → Leaf.
          const roots = shelf.cards.filter((c) => !c.parentId || !here.has(c.parentId));
          const items = roots.map((card) => (
            <NodeRow key={card.id} id={card.id} {...model.row(card.id)} color={card.color}>
              {card.signalPulse && (
                <span className="mt-0.5 ml-8 text-[11px] leading-snug text-ink/75 line-clamp-2">
                  ● {card.signalPulse}
                </span>
              )}
            </NodeRow>
          ));
          return (
            <section key={shelf.label} aria-label={shelf.name}>
              {all.length === 1 ? (
                <div className="space-y-1">{items}</div>
              ) : (
                <FoldRow
                  open={isOpen}
                  onToggle={() => onShelf(isOpen ? null : shelf.label)}
                  dataRow={`shelf:${shelf.label}`}
                  icon={<Dot color={shelf.color} className="mt-0.5" />}
                  label={shelf.name}
                  subtitle={help && t(help)}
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
      label: t("Next renewals"),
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
      label: t("Offers sent"),
      rows: (live.open_offers ?? [])
        .filter((o) => o.raw_status === "sent" || o.raw_status === "viewed")
        .map((o) => ({
          id: o.id,
          title: o.subject_title || o.title,
          amount: formatMoney(o.total, o.currency),
          note: o.status && t(sentenceCase(o.status)),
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
              <div className="grows space-y-1">
                {(expansion.isOpen(key) ? rows : rows.slice(0, LIVE_SHOWN)).map(({ id, ...row }) => (
                  <LiveRow key={id} at={`${key}:${id}`} {...row} />
                ))}
              </div>
              {rows.length > LIVE_SHOWN && (
                <button
                  type="button"
                  aria-expanded={expansion.isOpen(key)}
                  onClick={() => expansion.toggle(key)}
                  className="w-full rounded text-[11px] text-ink/75 hover:bg-ink/5 hover:text-ink"
                >
                  {expansion.isOpen(key) ? t("Show less") : t("Show all {n}", { n: rows.length })}
                </button>
              )}
            </section>
          ),
      )}
    </>
  );
}

/** One filter of a list: all, or one of its parts. With fewer than two parts there is nothing to choose. */
function Chips({
  label,
  chips,
  chosen,
  onChoose,
}: {
  label: string;
  chips: Array<{ value: string | null; name: string; count: number; lang?: string }>;
  chosen: string | null;
  onChoose: (value: string | null) => void;
}) {
  if (chips.length < 3) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a filter, not a form
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {chips.map(({ value, name, count, lang }) => (
        <button
          key={value ?? ""}
          type="button"
          lang={lang}
          aria-pressed={chosen === value}
          onClick={() => onChoose(value)}
          className={`inline-flex items-center gap-1.5 px-2.5 rounded-full text-[11px] border ${
            chosen === value ? "border-ink bg-ink text-on-ink font-semibold" : "border-ink/15 bg-raised text-ink/75 hover:border-ink/40"
          }`}
        >
          {name} <Count n={count} on={chosen === value} />
        </button>
      ))}
    </div>
  );
}

/** Dated news from outside, newest first, with the items each one touches. */
export function SignalList({
  model,
  topic,
  period,
  onPeriod,
  onTopic,
  subject,
  onSubject,
  expansion,
}: {
  model: Model;
  topic: string | null;
  /** The months chosen under the map: only what is dated in them shows */
  period: Period | null;
  onPeriod: (period: Period | null) => void;
  onTopic: (topic: string | null) => void;
  /** The section of the page of this map that is chosen */
  subject: string | null;
  onSubject: (subject: string | null) => void;
  expansion: Expansion;
}) {
  const topicOf = (s: Model["signalsByDate"][number]) => s.pocket ?? "tech";
  const counts = new Map<string, number>();
  const dated = model.signalsByDate.filter((s) => inPeriod(period, s.observed_at));
  const sections = sectionsOf(model.payload);
  const section = sections.find((x) => x.id === subject);
  const inTime = section ? dated.filter((s) => section.ids.has(s.id)) : dated;
  for (const s of inTime) counts.set(topicOf(s), (counts.get(topicOf(s)) ?? 0) + 1);
  const topics = [...counts.keys()];
  const active = topic && topics.includes(topic) ? topic : null;
  const signals = inTime.filter((s) => !active || topicOf(s) === active);
  const showWatchlists = expansion.isOpen("watchlists");
  return (
    <>
      <h2 tabIndex={-1} data-heading="" className="text-base font-semibold leading-snug text-ink">
        {t("Signals")}
      </h2>
      <p className="!mt-1 text-xs leading-snug text-ink/75">{t(SHELF_HELP.Signals)}</p>
      {period && (
        <button
          type="button"
          onClick={() => onPeriod(null)}
          className="inline-flex items-center gap-1.5 rounded-full border border-ink bg-ink px-2.5 text-[11px] font-semibold text-on-ink"
        >
          <span className="sr-only">{t("Show all of the time")}: </span>
          {period[0] === period[1]
            ? monthName(period[0])
            : t("{from} to {to}", { from: monthName(period[0]), to: monthName(period[1]) })}
          <X size={13} aria-hidden="true" />
        </button>
      )}
      <UpcomingBlock model={model} items={model.upcomingByDate.filter((u) => inPeriod(period, u.date))} at="signals:upcoming" />
      {model.briefIds.length > 0 && (
        <section aria-label={t("Briefs")}>
          <SectionTitle label={t("Briefs")} count={model.briefIds.length} note={t(BRIEF_HELP)} />
          <div className="space-y-1">
            {model.briefIds.map((id) => (
              <NodeRow key={id} id={id} {...model.row(id)} type={undefined} links={0} />
            ))}
          </div>
        </section>
      )}
      {model.watchlistIds.length > 0 && (
        <section aria-label={t("Watchlists")}>
          <FoldRow
            open={showWatchlists}
            onToggle={() => expansion.toggle("watchlists")}
            dataRow="watchlists"
            label={t("Watchlists")}
            meta={model.watchlistIds.length}
          >
            <p className="py-1 text-[11px] leading-snug text-ink/75">{t(WATCHLIST_HELP)}</p>
            {model.watchlistIds.map((id) => (
              <NodeRow key={id} id={id} {...model.row(id)} type={undefined} />
            ))}
          </FoldRow>
        </section>
      )}
      <Chips
        label={t("Subject")}
        chosen={section?.id ?? null}
        onChoose={onSubject}
        chips={[
          { value: null, name: t("All"), count: dated.length },
          ...sections.map((x) => ({ value: x.id, name: x.name, count: dated.filter((s) => x.ids.has(s.id)).length, lang: x.language })),
        ]}
      />
      <Chips
        label={t("Topic")}
        chosen={active}
        onChoose={onTopic}
        chips={[{ value: null, name: t("All"), count: inTime.length }, ...topics.map((x) => ({ value: x, name: t(sentenceCase(x)), count: counts.get(x) ?? 0 }))]}
      />
      <ReadAsPage payload={model.payload} section={section} />
      {signals.length === 0 && <p className="text-xs text-ink/65">{period ? t("No signals in these months.") : t("No signals yet.")}</p>}
      <div className="space-y-1">
        {signals.map((s) => (
          <SignalRow key={s.id} model={model} signal={s} />
        ))}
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
      <h2 tabIndex={-1} data-heading="" className="text-base font-semibold leading-snug text-ink">
        {t("To verify")}
      </h2>
      {groups.size === 0 && <p className="text-xs text-ink/65">{t("Nothing to verify.")}</p>}
      {[...groups].map(([why, ids]) => (
        <section key={why} aria-label={t(why)}>
          <SectionTitle label={t(why)} count={ids.length} note={VALUE_HELP[why] && t(VALUE_HELP[why])} />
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

/** Items the signed-in reader bookmarked for later. */
export function SavedList({ model }: { model: Model }) {
  const saved = useSaved();
  const items = saved.items.filter((id) => model.has(id));
  const signalsById = new Map(model.signalsByDate.map((s) => [s.id, s]));
  return (
    <>
      <h2 tabIndex={-1} data-heading="" className="sr-only">
        {t("Saved")}
      </h2>
      {items.length === 0 ? (
        <p className="text-xs text-ink/65">{t("No saved items yet.")}</p>
      ) : (
        <div className="space-y-1">
          {items.map((id) => {
            const sig = signalsById.get(id);
            return sig ? (
              <SignalRow key={id} model={model} signal={sig} at="saved" />
            ) : (
              <NodeRow key={id} id={id} at="saved" {...model.row(id)} />
            );
          })}
        </div>
      )}
    </>
  );
}
