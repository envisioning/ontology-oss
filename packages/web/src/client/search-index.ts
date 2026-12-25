import { latestMeasures, measureTitle } from "./measures";
import { INK, LAYER, NEUTRAL } from "./palette";
import { numberText, t as say } from "./i18n";
import type { OrgGraphPayload } from "./payload";
import type { OntologyLayerDef } from "./LayersView";
import { shelfNameOf } from "./shelves";

/**
 * Search over one org's whole ontology: what the graph draws, plus what it hides
 * (process steps, engagements, dormant clients, signals, watchlists, measures).
 * Pure functions, no React, so ranking can be checked from a script.
 */

export type SearchTarget =
  | { kind: "node"; slug: string }
  | { kind: "layer"; layerId: string }
  | { kind: "view"; view: "layers" | "radial" | "stack" }
  | { kind: "org"; slug: string };

export interface SearchDoc {
  id: string;
  target: SearchTarget;
  title: string;
  /** What it is, in English, as code compares it: "Service", "Signal", "Process step" */
  type: string;
  /** Where it sits: layer, then parent */
  crumb: string;
  /** Filter chip this belongs to; null for views and organizations */
  facet: string | null;
  color: string;
  badge?: string;
  body: string;
  keywords: string;
  boost: number;
}

export interface SearchHit {
  doc: SearchDoc;
  score: number;
  /** Text around the match, when the match is not in the title */
  snippet?: string;
}

const LAYER_BY_CLASS: Record<string, string> = {
  offering: "capabilities",
  capability: "capabilities",
  process: "capabilities",
  resource: "resources",
  customer: "customers",
  channel: "ecosystem",
  player: "ecosystem",
  context: "ecosystem",
};

export const sentenceCase = (s: string) => {
  const spaced = s.replace(/[-_]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** Some implications start with a machine tag such as "[ADD:increase]". */
export const withoutTag = (s: string) => s.replace(/^\[[^\]]*\]\s*/, "");

/** Lowercase without accents, so "sao paulo" finds "São Paulo". */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

const wordsOf = (folded: string) => folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function buildSearchDocs(
  payload: OrgGraphPayload | null,
  layers: OntologyLayerDef[],
  orgs: Array<{ slug: string; name: string }> = [],
): SearchDoc[] {
  if (!payload) return [];
  const docs: SearchDoc[] = [];
  const signalsFacet = say("Signals");
  const layerById = new Map(layers.map((l) => [l.id, l]));
  const cardById = new Map(layers.flatMap((l) => l.cards.map((c) => [c.id, { card: c, layer: l }])));
  const nodes = payload.company_map?.nodes ?? [];
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const titleOf = (id: string) => nodeById.get(id)?.title ?? "";

  const degree = new Map<string, number>();
  for (const l of payload.company_map?.links ?? []) {
    for (const id of [l.from ?? l.source, l.to ?? l.target]) {
      if (id) degree.set(id, (degree.get(id) ?? 0) + 1);
    }
  }

  // Licences and offers have no page of their own: they make their client findable.
  const commercial = new Map<string, string[]>();
  const addCommercial = (name: string, text: string) => {
    const key = fold(name.trim());
    if (key) commercial.set(key, [...(commercial.get(key) ?? []), text]);
  };
  for (const l of payload.starlings_live?.licenses ?? []) {
    addCommercial(l.client_name, `licence renewal ${l.offering?.title ?? ""}`);
  }
  for (const o of payload.starlings_live?.open_offers ?? []) {
    addCommercial(o.subject_title, `offer ${o.title}`);
  }

  for (const l of layers) {
    docs.push({
      id: `layer:${l.id}`,
      target: { kind: "layer", layerId: l.id },
      title: l.title,
      type: "Layer",
      crumb: l.question,
      facet: l.title,
      color: l.accent,
      badge: String(l.cards.length),
      body: "",
      keywords: `L${l.index} ${[...new Set(l.cards.map((c) => c.shelf ?? ""))].join(" ")}`,
      boost: 14,
    });
  }

  const hasNamedPeople = nodes.some((n) => n.type === "person");
  for (const n of nodes) {
    const title = n.title || n.id;
    // Same exclusions as the graph: test rows, and the group row when people are named.
    if (title.toLowerCase().includes("delete me")) continue;
    if (hasNamedPeople && n.type === "people") continue;
    const placed = cardById.get(n.id);
    const layer = placed?.layer ?? layerById.get(LAYER_BY_CLASS[n.class ?? ""] ?? "resources");
    const layerTitle = layer?.title ?? "";
    const parent = n.part_of ? titleOf(n.part_of) : "";
    const archived = n.status === "archived" || (n.summary ?? "").toLowerCase() === "archived";
    const minor = n.type === "process-step" || n.type === "client-engagement";
    const people = (n.people ?? []).map((p) => titleOf(typeof p === "string" ? p : (p.id ?? "")));
    const extra = n as { description?: string | null };
    docs.push({
      id: n.id,
      target: { kind: "node", slug: n.id },
      title,
      type: n.type_title || sentenceCase(n.type || n.class || "Node"),
      crumb: [layerTitle, parent].filter(Boolean).join(" › "),
      facet: layerTitle || null,
      color: placed?.card.color ?? layer?.accent ?? NEUTRAL,
      badge: archived ? say("Archived") : placed?.card.badge,
      body: [archived ? "" : n.summary, extra.description].filter(Boolean).join(" "),
      keywords: [
        placed?.card.shelf ?? "",
        placed ? shelfNameOf(placed.card) : "",
        n.class ?? "",
        n.responsible_name ?? "",
        ...people,
        ...(commercial.get(fold(title)) ?? []),
      ].join(" "),
      boost: (archived ? -20 : minor ? -8 : 4) + Math.min(8, degree.get(n.id) ?? 0),
    });
  }

  const intent = layerById.get("intent");
  const market = layerById.get("ecosystem");
  const targets = (ids?: string[]) => (ids ?? []).map(titleOf).filter(Boolean).join(" ");

  for (const c of payload.challenges) {
    docs.push({
      id: c.id,
      target: { kind: "node", slug: c.id },
      title: c.title,
      type: c.kind === "goal" ? "Goal" : "Challenge",
      crumb: intent?.title ?? "",
      facet: intent?.title ?? null,
      color: LAYER.intent,
      badge: say(sentenceCase(c.priority)),
      body: c.description,
      keywords: c.status,
      boost: 4,
    });
  }
  for (const q of payload.competency_questions ?? []) {
    docs.push({
      id: q.id,
      target: { kind: "node", slug: q.id },
      title: q.question,
      type: "Strategic question",
      crumb: intent?.title ?? "",
      facet: intent?.title ?? null,
      color: LAYER.intent,
      body: "",
      keywords: q.category,
      boost: 0,
    });
  }
  for (const m of latestMeasures(payload)) {
    docs.push({
      id: `measure:${m.metric}`,
      target: { kind: "node", slug: `measure:${m.metric}` },
      title: measureTitle(m),
      type: "KPI",
      crumb: intent?.title ?? "",
      facet: intent?.title ?? null,
      color: LAYER.intent,
      badge: m.value === null ? say("No value yet") : `${numberText(m.value ?? 0)} ${m.unit}`,
      body: m.note ?? "",
      keywords: `measure metric key performance indicator ${titleOf(m.node_id ?? "")}`,
      boost: 2,
    });
  }
  for (const t of payload.technologies) {
    const trl = typeof t.metric1 === "number" ? `TRL ${t.metric1}` : null;
    const posture = t.posture ? say(sentenceCase(t.posture)) : null;
    const overlapTitles = (t.overlaps ?? []).map((o) => titleOf(o.node_id)).filter(Boolean);
    docs.push({
      id: t.tech_id,
      target: { kind: "node", slug: t.tech_id },
      title: t.canonical_title || t.tech_id,
      type: "Technology",
      crumb: [market?.title, t.collection_label].filter(Boolean).join(" › "),
      facet: market?.title ?? null,
      color: LAYER.ecosystem,
      badge: [trl, posture].filter(Boolean).join(" · ") || undefined,
      body: [t.canonical_summary, t.org_context].filter(Boolean).join(" "),
      keywords: [
        "emerging tech",
        t.posture ?? "",
        t.owner_node_id ? titleOf(t.owner_node_id) : "",
        ...overlapTitles,
      ]
        .filter(Boolean)
        .join(" "),
      boost: 4,
    });
  }
  for (const s of payload.signals) {
    docs.push({
      id: s.id,
      target: { kind: "node", slug: s.id },
      title: s.title,
      type: "Signal",
      crumb: [signalsFacet, s.pocket ? say(sentenceCase(s.pocket)) : ""].filter(Boolean).join(" › "),
      facet: signalsFacet,
      color: NEUTRAL,
      badge: s.observed_at?.slice(0, 10),
      body: s.summary,
      keywords: `${targets(s.target_node_ids)} ${(s.sources ?? []).map((x) => x.title ?? "").join(" ")}`,
      boost: 2,
    });
  }
  for (const u of payload.upcoming ?? []) {
    docs.push({
      id: u.id,
      target: { kind: "node", slug: u.id },
      title: u.title,
      type: "Upcoming",
      crumb: [signalsFacet, say("Coming up")].join(" › "),
      facet: signalsFacet,
      color: NEUTRAL,
      badge: u.date,
      body: u.why,
      keywords: `coming up event ahead ${targets(u.target_node_ids)} ${(u.sources ?? []).map((x) => x.title ?? "").join(" ")}`,
      boost: 2,
    });
  }
  for (const t of payload.themes ?? []) {
    docs.push({
      id: t.id,
      target: { kind: "node", slug: t.id },
      title: t.title,
      type: "Theme",
      crumb: market?.title ?? "",
      facet: market?.title ?? null,
      color: LAYER.ecosystem,
      body: [t.subtitle, t.summary].filter(Boolean).join(" "),
      keywords: "macrotrend trend",
      boost: 4,
    });
  }
  for (const i of payload.implications) {
    docs.push({
      id: i.id,
      target: { kind: "node", slug: i.id },
      title: withoutTag(i.impact_summary),
      type: "Implication",
      crumb: market?.title ?? "",
      facet: market?.title ?? null,
      color: LAYER.ecosystem,
      badge: say(sentenceCase(i.direction)),
      body: "",
      keywords: targets(i.target_node_ids),
      boost: -2,
    });
  }
  for (const b of payload.briefs ?? []) {
    docs.push({
      id: b.id,
      target: { kind: "node", slug: b.id },
      title: b.title,
      type: "Brief",
      crumb: [signalsFacet, say("Briefs")].join(" › "),
      facet: signalsFacet,
      color: NEUTRAL,
      badge: b.date,
      body: b.items.map((i) => `${i.title} ${i.what}`).join(" "),
      keywords: `issue newsletter ${targets(b.audience_ids)}`,
      boost: 3,
    });
  }
  for (const w of payload.watchlists ?? []) {
    docs.push({
      id: `watchlist:${w.id}`,
      target: { kind: "node", slug: `watchlist:${w.id}` },
      title: w.title,
      type: "Watchlist",
      crumb: signalsFacet,
      facet: signalsFacet,
      color: NEUTRAL,
      body: w.mandate,
      keywords: targets(w.target_node_ids),
      boost: 3,
    });
  }

  for (const [view, title] of [
    ["layers", say("Isometric")],
    ["radial", say("Radial")],
    ["stack", say("Stack")],
  ] as const) {
    docs.push({
      id: `view:${view}`,
      target: { kind: "view", view },
      title,
      type: "View",
      crumb: "",
      facet: null,
      color: INK,
      body: "",
      keywords: "switch",
      boost: 0,
    });
  }
  for (const o of orgs) {
    if (o.slug === payload.slug) continue;
    docs.push({
      id: `org:${o.slug}`,
      target: { kind: "org", slug: o.slug },
      title: o.name,
      type: "Organization",
      crumb: "",
      facet: null,
      color: NEUTRAL,
      body: "",
      keywords: `switch ${o.slug}`,
      boost: 0,
    });
  }

  return docs;
}

/** A word or a link type. Its meaning shows in the results. It ranks first only for its exact name. */
export const wordDoc = (id: string, title: string, type: string, means: string): SearchDoc => ({
  id,
  target: { kind: "node", slug: id },
  title,
  type,
  crumb: means,
  facet: null,
  color: NEUTRAL,
  body: "",
  keywords: "",
  boost: -60,
});

interface IndexedDoc {
  doc: SearchDoc;
  title: string;
  titleWords: string[];
  compact: string;
  initials: string;
  metaWords: string[];
  bodyWords: string[];
}

export function indexDocs(docs: SearchDoc[]): IndexedDoc[] {
  return docs.map((doc) => {
    const title = fold(doc.title);
    const titleWords = wordsOf(title);
    return {
      doc,
      title,
      titleWords,
      compact: titleWords.join(""),
      initials: titleWords.map((w) => w[0]).join(""),
      metaWords: wordsOf(fold(`${doc.type} ${say(doc.type)} ${doc.crumb} ${doc.keywords}`)),
      bodyWords: wordsOf(fold(doc.body)),
    };
  });
}

/** Points for one typed word against one doc; 0 means no match. */
function strictScore(token: string, d: IndexedDoc): number {
  if (d.titleWords.includes(token)) return 100;
  if (d.titleWords.some((w) => w.startsWith(token))) return 80;
  if (token.length >= 2 && d.initials.startsWith(token)) return 65;
  if (token.length >= 3 && d.compact.includes(token)) return 55;
  if (d.metaWords.includes(token)) return 45;
  if (token.length >= 2 && d.metaWords.some((w) => w.startsWith(token))) return 38;
  if (token.length >= 3 && d.bodyWords.some((w) => w.startsWith(token))) return 20;
  return 0;
}

/**
 * Edits needed to turn `token` into the start of `word` (a swap of two letters is one
 * edit), so an unfinished word with a typo still matches.
 */
function prefixDistance(token: string, word: string): number {
  let beforePrev: number[] = [];
  let prev = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= token.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      const same = token[i - 1] === word[j - 1];
      let best = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && token[i - 1] === word[j - 2] && token[i - 2] === word[j - 1]) {
        best = Math.min(best, beforePrev[j - 2]! + 1);
      }
      row.push(best);
    }
    beforePrev = prev;
    prev = row;
  }
  return Math.min(...prev);
}

function fuzzyScore(token: string, d: IndexedDoc): number {
  if (token.length < 4) return 0;
  const limit = token.length >= 8 ? 2 : 1;
  const close = (w: string) =>
    w.length >= token.length - 1 &&
    (token.length >= 6 || w[0] === token[0]) &&
    prefixDistance(token, w) <= limit;
  if (d.titleWords.some(close)) return 40;
  if (d.metaWords.some(close)) return 15;
  return 0;
}

function snippetFor(body: string, tokens: string[]): string | undefined {
  const at = matchRanges(body, tokens)[0]?.[0];
  if (at === undefined) return undefined;
  if (at < 40) return body;
  const from = body.lastIndexOf(" ", at - 24) + 1;
  return `…${body.slice(from)}`;
}

export function search(index: IndexedDoc[], query: string): SearchHit[] {
  const phrase = fold(query).trim();
  const tokens = wordsOf(phrase);
  if (tokens.length === 0) return [];

  // Typo matching starts only for a word that nothing contains, so it never adds noise.
  const perToken = tokens.map((token) => {
    const strict = index.map((d) => strictScore(token, d));
    return strict.some((s) => s > 0) ? strict : index.map((d) => fuzzyScore(token, d));
  });

  const hits: SearchHit[] = [];
  index.forEach((d, i) => {
    let sum = 0;
    let onlyBody = false;
    for (const scores of perToken) {
      const s = scores[i]!;
      if (s === 0) return;
      if (s === 20) onlyBody = true;
      sum += s;
    }
    let score = sum / tokens.length + d.doc.boost - Math.min(8, d.title.length / 12);
    if (d.title === phrase) score += 120;
    else if (d.title.startsWith(phrase)) score += 40;
    else if (tokens.length > 1 && d.title.includes(phrase)) score += 25;
    hits.push({ doc: d.doc, score, snippet: onlyBody ? snippetFor(d.doc.body, tokens) : undefined });
  });
  return hits.sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title));
}

/** Character ranges of `text` to highlight: word starts first, else anywhere. */
export function matchRanges(text: string, tokens: string[]): Array<[number, number]> {
  // Fold unit by unit so positions still point into the original text.
  const folded = text
    .split("")
    .map((c) => fold(c)[0] ?? " ")
    .join("");
  const ranges: Array<[number, number]> = [];
  for (const token of tokens) {
    let at = -1;
    for (let i = folded.indexOf(token); i >= 0; i = folded.indexOf(token, i + 1)) {
      if (at < 0) at = i;
      if (i === 0 || !/[\p{L}\p{N}]/u.test(folded[i - 1]!)) {
        at = i;
        break;
      }
    }
    if (at >= 0) ranges.push([at, at + token.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [from, to] of ranges) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

export const queryTokens = (query: string) => wordsOf(fold(query));
