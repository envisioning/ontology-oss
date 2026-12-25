import { sortableDay } from "./time";
import { NEUTRAL } from "./palette";
import { calloutsFor } from "./callouts";
import { buildAtlas, drawnNodes } from "./atlas-data";
import { type Business, type Lead, businessOf } from "./business";
import { type License, type Offer, leadsOf, licensesOf, offersOf, soldAs } from "./commercial";
import type { Place } from "./nav";
import { type Term, LINK_HELP, factTerms, kindTerm, readingOf, shortFormsIn, writeOut } from "./glossary";
import { type Fact, type Ref, type RowFact, addressIn, buildFacts } from "./node-facts";
import { lead, t as say } from "./i18n";
import { buildLayers } from "./ontology-layers";
import type { OrgGraphPayload, SourceRef, TechnologyResearch } from "./payload";
import { type RelationGroup, buildRelations } from "./relations";
import { buildRollups } from "./rollups";
import { buildSearchDocs, sentenceCase, withoutTag, wordDoc } from "./search-index";
import { isYearly, seriesOf } from "./series";
import { shelvesOf } from "./shelves";
import { technologyOf } from "./technology";

/** A row in any sidebar list. */
export interface Row {
  title: string;
  type?: string;
  color: string;
  badge?: string;
  badgeTone: "strong" | "plain";
  links: number;
  facts: RowFact[];
  summary?: string;
  /** Set when nobody has observed it yet, in English: "Assumption" */
  unproven?: string;
  /** A signal or an event that is coming up: it is drawn as a square, and it has no place on a layer */
  outside: boolean;
  /** What to light on the canvas */
  lightIds: string[];
}

/** The page of one item. Every id the app can link to has one. */
export interface Entry {
  id: string;
  title: string;
  /** In English, as code compares it */
  type: string;
  color: string;
  place: Place | null;
  /** First paragraph leads; the rest follows under it */
  text: string[];
  unproven?: string;
  outside: boolean;
  url?: string;
  /** A technology: what the research says about it today */
  research?: TechnologyResearch;
  /** Its readiness level */
  level?: number | null;
  table: Array<Fact & { warn?: boolean } & ReturnType<typeof readingOf>>;
  sources: SourceRef[];
  /** Why the sources hold */
  sourceNote?: string;
  licenses: License[];
  /** On an offering: the licences sold as it */
  sold: License[];
  offers: Offer[];
  leads: Lead[];
  groups: RelationGroup[];
  suggested: string[];
  /** Short forms that its text does not write out */
  shortForms: Term[];
}

export type Model = ReturnType<typeof buildModel>;

/** The signals the Overview calls newest. A technology linked to one of them comes first. */
export const NEWEST_SIGNALS = 4;

const isWeb = (url?: string | null) => Boolean(url && /^https?:\/\//i.test(url));
const isEmptyValue = (v: string) => /^(€?0)$/.test(v);

/** Everything the app shows for one org, worked out once. Works without data: six empty layers. */
export function buildModel(
  payload: OrgGraphPayload | null,
  showArchived: boolean,
  orgs: Array<{ slug: string; name: string }>,
) {
  const facts = buildFacts(payload);
  const isUnproven = (id: string) => Boolean(facts.get(id)?.unproven);
  const outsideIds = new Set([
    ...(payload?.signals ?? []).map((s) => s.id),
    ...(payload?.upcoming ?? []).map((u) => u.id),
  ]);
  const drawn = drawnNodes(payload, showArchived);
  const rollups = buildRollups(payload);
  const layers = buildLayers(payload, drawn, rollups).map((layer) => ({
    ...layer,
    cards: layer.cards.map((c) => ({ ...c, unproven: isUnproven(c.id) })),
  }));
  const docs = buildSearchDocs(payload, layers, orgs);
  const docById = new Map(docs.map((d) => [d.id, d]));

  const places = new Map<string, Place>();
  for (const layer of layers) {
    for (const shelf of shelvesOf(layer)) {
      for (const card of shelf.cards) places.set(card.id, { layer: layer.id, shelf: shelf.label });
    }
  }
  const known = new Set(docs.filter((d) => d.target.kind === "node").map((d) => d.id));
  const relations = buildRelations(payload, (id) => known.has(id));
  // Size by links, the same in every view: among the cards, as the bars on the radial rim count them.
  const linksOnMap = (id: string) => relations.neighborsOf(id).filter((x) => places.has(x)).length;
  const cards = layers.flatMap((l) => l.cards);
  const linkCounts = new Map(cards.map((c) => [c.id, linksOnMap(c.id)]));
  const most = Math.max(1, ...linkCounts.values());
  for (const c of cards) c.hub = Math.sqrt((linkCounts.get(c.id) ?? 0) / most);
  const atlas = buildAtlas(layers, drawn, relations);
  const linkTypes = new Map(relations.linkTypes.map((t) => [`link:${t.type}`, t]));

  // Only the words this map uses.
  const words = new Map<string, Term & { nodeIds: string[] }>();
  const nodes = new Map((payload?.company_map?.nodes ?? []).map((n) => [n.id, n]));
  for (const d of docs) {
    if (!known.has(d.id)) continue;
    const node = nodes.get(d.id);
    const terms = [
      ...kindTerm(d.type, node ? [node.type ?? undefined, node.class ?? undefined] : [d.type]),
      ...(facts.get(d.id)?.table ?? []).flatMap((f) => factTerms(f.label, f.word ?? f.value)),
      ...shortFormsIn(`${d.title}\n${d.body}`),
    ];
    for (const t of terms) {
      const word = words.get(`word:${t.word}`) ?? { ...t, nodeIds: [] };
      words.set(`word:${t.word}`, word);
      if (!word.nodeIds.includes(d.id)) word.nodeIds.push(d.id);
    }
  }
  const technologies = new Map((payload?.technologies ?? []).map((t) => [t.tech_id, t]));
  const signals = new Map((payload?.signals ?? []).map((s) => [s.id, s]));
  const challenges = new Map((payload?.challenges ?? []).map((c) => [c.id, c]));
  const themes = new Map((payload?.themes ?? []).map((t) => [t.id, t]));
  const upcoming = new Map((payload?.upcoming ?? []).map((u) => [u.id, u]));
  /** The day the data was made: what is still ahead counts from it, never from the reader's clock. */
  const builtDay = (payload?.built_at ?? payload?.starlings_live?.synced_at ?? "").slice(0, 10);
  /** Expected events from the day of the data on, soonest first. A month counts from its first day. */
  const comingUp = [...upcoming.values()]
    .filter((u) => u.status === "expected" && (!builtDay || u.date >= builtDay.slice(0, u.date.length)))
    .sort((a, b) => a.date.localeCompare(b.date));
  const briefs = new Map((payload?.briefs ?? []).map((b) => [b.id, b]));
  const watchlists = new Map((payload?.watchlists ?? []).map((w) => [`watchlist:${w.id}`, w]));

  const callouts = calloutsFor(
    cards.map((c) => ({ id: c.id, title: c.title, unproven: c.unproven, node: nodes.get(c.id) })),
    {
      dependents: (id) => relations.dependentsOf(id).length,
      links: (id) => relations.neighborsOf(id).length,
      signals: (id) => relations.neighborsOf(id).filter((x) => signals.has(x)).length,
    },
  );

  const signalsByDate = [...signals.values()].sort((a, b) =>
    sortableDay(b.observed_at).localeCompare(sortableDay(a.observed_at)),
  );

  const technology = technologyOf(
    payload,
    relations,
    (id) => docById.get(id)?.title ?? id,
    (id) => places.has(id),
    signalsByDate.slice(0, NEWEST_SIGNALS).map((s) => s.id),
  );
  /** What a signal changes for this organization: "Opportunity: ..." */
  const meaningOf = (signalId: string): string[] =>
    (payload?.implications ?? [])
      .filter((i) => i.signal_id === signalId)
      .flatMap((i) => [
        `${say(sentenceCase(i.direction))}: ${withoutTag(i.impact_summary)}`,
        ...(i.changes ?? []).flatMap((c) => (known.has(c.node_id) ? [`${docById.get(c.node_id)?.title ?? c.node_id}: ${c.change}`] : [])),
      ]);

  const has = (id: string) => known.has(id) || linkTypes.has(id) || words.has(id);
  const listOf = (id: string): "map" | "signals" =>
    signals.has(id) || upcoming.has(id) || watchlists.has(id) || briefs.has(id) ? "signals" : "map";
  const neighborsOf = (id: string) => linkTypes.get(id)?.nodeIds ?? words.get(id)?.nodeIds ?? relations.neighborsOf(id);
  /** Where an item sits. A process step or an engagement is not drawn: it sits with its parent. */
  const placeOf = (id: string): Place | null => {
    const seen = new Set<string>();
    for (let at: string | null | undefined = id; at && !seen.has(at); at = nodes.get(at)?.part_of) {
      const place = places.get(at);
      if (place) return place;
      seen.add(at);
    }
    return null;
  };
  /** An item the map does not draw lights what it is linked to. */
  const lightIdsOf = (id: string) => (places.has(id) ? [id] : [id, ...neighborsOf(id)]);

  /** Only a name that leads somewhere is a way in. */
  const open = (ref?: Ref) => (ref && has(ref.id) ? ref : undefined);

  const row = (id: string): Row => {
    const doc = docById.get(id);
    return {
      title: doc?.title ?? id,
      type: doc && say(doc.type),
      color: doc?.color ?? NEUTRAL,
      badge: doc?.badge,
      badgeTone:
        rollups.get(id)?.badgeTone === "warn" || doc?.badge === say("No value yet") ? "strong" : "plain",
      links: relations.neighborsOf(id).length,
      facts: (facts.get(id)?.facts ?? []).map((f) => ({ ...f, ref: open(f.ref) })),
      summary: facts.get(id)?.summary ?? (doc?.type === "Watchlist" ? doc.body : undefined),
      unproven: facts.get(id)?.unproven,
      outside: outsideIds.has(id),
      lightIds: lightIdsOf(id),
    };
  };

  /** Links that pending proposals would add to this item. */
  const suggestedFor = (id: string): string[] => {
    const linked = new Set(relations.neighborsOf(id));
    const out = new Set<string>();
    for (const p of payload?.proposals ?? []) {
      if (p.status === "completed") continue;
      for (const item of p.items ?? []) {
        if (item.triage?.status !== "pending") continue;
        const v = item.value ?? {};
        const anchor = [v.challenge_id, v.tech_id, v.theme_id].find((x) => typeof x === "string");
        if (typeof anchor !== "string") continue;
        const targets = Array.isArray(v.target_node_ids) ? v.target_node_ids.map(String) : [];
        if (anchor === id) for (const t of targets) out.add(t);
        else if (targets.includes(id)) out.add(anchor);
      }
    }
    return [...out].filter((x) => x !== id && known.has(x) && !linked.has(x));
  };

  const textOf = (id: string): string[] => {
    const node = nodes.get(id);
    const tech = technologies.get(id);
    const watch = watchlists.get(id);
    const theme = themes.get(id);
    const parts = node
      ? [facts.get(id)?.summary, node.description]
      : tech
        ? [tech.org_context, tech.canonical_summary]
        : watch
          ? [watch.mandate, watch.why]
          : theme
            ? [theme.relevance, theme.summary]
          : [facts.get(id)?.summary];
    const paragraphs = parts.flatMap((p) => (p ?? "").split(/\n{2,}/)).map((p) => p.trim());
    return [...new Set(paragraphs)].filter((p) => p && p !== docById.get(id)?.title);
  };

  /** Every page the values of a KPI come from, newest first, with the dates of its values */
  const measureSources = (id: string): SourceRef[] | undefined => {
    if (!id.startsWith("measure:")) return undefined;
    const metric = id.slice("measure:".length);
    const points = seriesOf(payload, metric);
    const dates = new Map<string, string[]>();
    for (const m of payload?.measures ?? []) {
      const url = m.metric === metric && m.value !== null ? addressIn(m.source) : undefined;
      if (url) dates.set(url, [...(dates.get(url) ?? []), m.as_of]);
    }
    return [...dates]
      .map(([url, days]) => ({ url, days: days.sort() }))
      .sort((a, b) => (b.days.at(-1) ?? "").localeCompare(a.days.at(-1) ?? ""))
      .map(({ url, days }) => {
        const [from, to] = [days[0]!, days[days.length - 1]!].map((d) => d.slice(0, isYearly(points) ? 4 : 10)) as [string, string];
        return { url, date: from === to ? from : say("{from} to {to}", { from, to }) };
      });
  };

  const tableOf = (id: string): Entry["table"] => {
    const table: Entry["table"] = (facts.get(id)?.table ?? []).map((f) => ({ ...f, ref: open(f.ref) }));
    for (const chip of rollups.get(id)?.chips ?? []) {
      const stem = chip.label.replace(/, total$/, "");
      if (isEmptyValue(chip.value)) continue;
      if (table.some((f) => f.label === chip.label || (f.label === stem && f.value === chip.value))) {
        continue;
      }
      table.push({ label: chip.label, value: chip.value, warn: chip.tone === "warn" });
    }
    return table;
  };

  const entry = (id: string): Entry | null => {
    const linkType = linkTypes.get(id);
    if (linkType) {
      return {
        id,
        title: say(linkType.label),
        type: "Link type",
        color: NEUTRAL,
        outside: false,
        place: null,
        text: [say((LINK_HELP as Record<string, string>)[linkType.type] ?? ""), linkType.pairs.join(", ")].filter(Boolean),
        table: [{ label: "Links", value: String(linkType.count) }],
        sources: [],
        licenses: [],
        sold: [],
        offers: [],
        leads: [],
        groups: [
          {
            key: id,
            label: linkType.label,
            items: [...linkType.bySource].map(([source, targets]) => ({
              id: source,
              note: lead(linkType.label),
              names: targets.map((t) => ({ id: t, title: docById.get(t)?.title ?? t })),
            })),
          },
        ],
        suggested: [],
        shortForms: [],
      };
    }
    const word = words.get(id);
    if (word) {
      return {
        id,
        title: say(word.word),
        type: "Word",
        color: NEUTRAL,
        outside: false,
        place: null,
        text: [say(word.means)],
        table: [],
        sources: [],
        licenses: [],
        sold: [],
        offers: [],
        leads: [],
        groups: [{ key: id, label: "Used by", items: word.nodeIds.map((x) => ({ id: x })) }],
        suggested: [],
        shortForms: [],
      };
    }
    const doc = docById.get(id);
    if (!doc || !known.has(id)) return null;
    const node = nodes.get(id);
    const signal = signals.get(id);
    const watch = watchlists.get(id);
    const groups = [...relations.groupsOf(id)];
    if (watch) {
      const watched = new Set(watch.target_node_ids ?? []);
      const items = signalsByDate.filter((s) => s.target_node_ids?.some((t) => watched.has(t)));
      if (items.length > 0) {
        groups.push({ key: "seen", label: "Signals", items: items.map((s) => ({ id: s.id })) });
      }
    }
    const { text, left } = writeOut(doc.title, textOf(id));
    return {
      id,
      title: doc.title,
      type: doc.type,
      color: doc.color,
      place: placeOf(id),
      text,
      unproven: facts.get(id)?.unproven,
      outside: outsideIds.has(id),
      url: isWeb(node?.url) ? (node?.url ?? undefined) : undefined,
      research: payload?.research?.[id],
      level: technologies.get(id)?.metric1,
      table: tableOf(id).map((f) => ({ ...f, ...readingOf(f.label, f.word ?? f.value) })),
      sources: node?.sources ?? signal?.sources ?? upcoming.get(id)?.sources ?? challenges.get(id)?.sources ?? measureSources(id) ?? [themes.get(id)?.source].filter((x) => x !== undefined),
      sourceNote: signal?.grounding_rationale || undefined,
      licenses: node ? licensesOf(payload, node) : [],
      sold: node ? soldAs(payload, node) : [],
      offers: node ? offersOf(payload, node) : [],
      leads: node ? leadsOf(payload, node) : [],
      groups,
      suggested: suggestedFor(id),
      shortForms: left,
    };
  };

  /** The client a licence, an offer or a lead belongs to, when one item has that name. */
  const nodeFor = (match: (n: { id: string; title?: string }) => boolean) =>
    [...nodes.values()].find((n) => known.has(n.id) && match(n))?.id ?? null;

  return {
    payload,
    atlas,
    callouts,
    technology,
    meaningOf,
    layers,
    docs: [
      ...docs,
      ...[...words].map(([id, w]) => wordDoc(id, say(w.word), "Word", say(w.means))),
      ...relations.linkTypes.map((t) =>
        wordDoc(`link:${t.type}`, say(t.label), "Link type", say((LINK_HELP as Record<string, string>)[t.type] ?? "")),
      ),
    ],
    facts,
    signalsByDate,
    comingUp,
    /** Every dated event, also past and cancelled ones, by date */
    upcomingByDate: [...upcoming.values()].sort((a, b) => a.date.localeCompare(b.date)),
    builtDay,
    unprovenIds: docs.filter((d) => known.has(d.id) && isUnproven(d.id)).map((d) => d.id),
    watchlistIds: [...watchlists.keys()],
    /** The newest first */
    briefIds: [...briefs.values()].sort((a, b) => b.date.localeCompare(a.date)).map((b) => b.id),
    briefOf: (id: string) => briefs.get(id),
    has,
    listOf,
    placeOf,
    isDrawn: (id: string) => places.has(id),
    neighborsOf,
    row,
    entry,
    shelvesIn: (layer: string) => shelvesOf(layers.find((l) => l.id === layer) ?? layers[0]!).map((s) => s.label),
    idsIn: (p: Place) =>
      (shelvesOf(layers.find((l) => l.id === p.layer) ?? layers[0]!).find((s) => s.label === p.shelf)?.cards ?? []).map((c) => c.id),
    hasLayer: (id: string) => layers.some((l) => l.id === id),
    hasShelf: (p: Place) =>
      shelvesOf(layers.find((l) => l.id === p.layer) ?? layers[0]!).some((s) => s.label === p.shelf),
    nodeFor,
    /** How the organization itself is doing; null without live records */
    business: businessOf(payload, nodeFor) as Business | null,
    /** True when it says something about who buys or what is sold */
    touchesBusiness: (id: string) =>
      neighborsOf(id).some((x) => ["customer", "offering", "channel"].includes(nodes.get(x)?.class ?? "")),
  };
}
