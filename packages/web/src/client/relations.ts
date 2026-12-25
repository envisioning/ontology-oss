import { t as translate } from "./i18n";
import type { OrgGraphPayload } from "./payload";

/**
 * Every typed link in an ontology, read from both ends. The sidebar, the canvas beams and the
 * link counts all use this, so they cannot disagree about what is linked or what it means.
 */

/** Link type -> [read from the source, read from the target]. The order is the display order. In English, as they are keys too: views translate them. @words */
const VERBS = {
  part_of: ["Part of", "Contains"],
  serves: ["Serves", "Served by"],
  sells_through: ["Sells through", "Sells"],
  made_with: ["Made with", "Used to make"],
  uses: ["Uses", "Used by"],
  expresses: ["Expresses", "Expressed in"],
  feeds: ["Feeds", "Fed by"],
  performed_by: ["Performed by", "Performs"],
  owned_by: ["Owned by", "Owns"],
  member: ["People", "Member of"],
  competes_with: ["Competes with", "Competes with"],
  constrained_by: ["Constrained by", "Constrains"],
  at_stage: ["At stage", "Now at this stage"],
  affects: ["Affects", "Affected by"],
  // Between public bodies
  coordinates: ["Coordinates", "Coordinated by"],
  linked_to: ["Attached to", "Has attached"],
  audits: ["Audits", "Audited by"],
  checks: ["Reviews acts of", "Acts reviewed by"],
  regulates: ["Regulates", "Regulated by"],
  appoints: ["Appoints members of", "Members appointed by"],
  approves_appointment: ["Approves appointments to", "Appointments approved by"],
  legislates_with: ["Legislates with", "Legislates with"],
  funds: ["Funds", "Funded by"],
  trains: ["Trains people from", "People trained by"],
  provides_evidence_to: ["Produces evidence for", "Uses evidence from"],
  operates_for: ["Runs systems for", "Systems run by"],
  delivers_with: ["Delivers with", "Delivers with"],
  implemented_by: ["Used in", "Runs on"],
  offered_by: ["Offered by", "Offers"],
  augments: ["Upgrades", "Upgraded by"],
  replaces: ["Displaces", "Displaced by"],
  enables_new: ["Unlocks", "Unlocked by"],
  touches: ["Touches", "Signals"],
  ahead: ["Touches", "Coming up"],
  about: ["About", "Signals"],
  groups: ["Groups", "Grouped in"],
  implies: ["Follows from", "Implies"],
  impacts: ["Impacts", "Impacted by"],
  advances: ["Works towards", "Reached through"],
  measures: ["Measures", "Measured by"],
  watches: ["Watches", "Watched by"],
  written_for: ["Written for", "Briefs"],
  issue_of: ["Issue of", "Issues"],
  tells: ["Tells about", "Told in"],
} satisfies Record<string, [string, string]>;
/** Each one has its meaning in `glossary.ts`. */
export type LinkName = keyof typeof VERBS;
const ORDER = Object.keys(VERBS);

/** One end needs the other to work. Every other type only says that two items are related. */
const DEPENDS = new Set([
  "sells_through",
  "made_with",
  "uses",
  "feeds",
  "performed_by",
  "constrained_by",
  "implemented_by",
]);

export interface RelationItem {
  id: string;
  /** Why the link exists, when the map says so */
  note?: string;
  /** Items the note goes on to name */
  names?: Array<{ id: string; title: string }>;
  /** "assumption" or "inferred": not observed */
  unproven?: string;
}

export interface RelationGroup {
  key: string;
  label: string;
  items: RelationItem[];
}

export interface LinkType {
  type: string;
  label: string;
  count: number;
  nodeIds: string[];
  /** Every link of this type: source -> targets */
  bySource: Map<string, string[]>;
  /** Most common "from class -> to class" pairs */
  pairs: string[];
}

const sentence = (s: string) => {
  const t = s.replace(/[-_]+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function verbOf(type: string, incoming: boolean): string {
  const pair = (VERBS as Record<string, [string, string]>)[type];
  if (pair) return pair[incoming ? 1 : 0];
  return incoming ? `${sentence(type)} (from)` : sentence(type);
}

interface Link extends Omit<RelationItem, "id"> {
  type: string;
  from: string;
  to: string;
}

function allLinks(payload: OrgGraphPayload): Link[] {
  const out: Link[] = [];
  const seen = new Set<string>();
  const add = (type: string, from?: string | null, to?: string | null, extra: Partial<Link> = {}) => {
    if (!type || !from || !to || from === to) return;
    const key = `${type}|${from}|${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ type, from, to, ...extra });
  };
  for (const l of payload.company_map?.links ?? []) {
    const status = l.assertion_status;
    add(l.type ?? l.kind ?? "", l.from ?? l.source, l.to ?? l.target, {
      note: l.note || undefined,
      unproven: status === "assumption" || status === "inferred" ? status : undefined,
    });
  }
  for (const n of payload.company_map?.nodes ?? []) {
    add("part_of", n.id, n.part_of);
    add("owned_by", n.id, n.responsible);
    for (const p of n.people ?? []) add("member", n.id, typeof p === "string" ? p : p.id);
  }
  // A company outside the organization does not run a technology for it: it offers it.
  const outside = new Set(
    (payload.company_map?.nodes ?? []).filter((n) => n.class === "player").map((n) => n.id),
  );
  for (const t of payload.technologies) {
    add("owned_by", t.tech_id, t.owner_node_id);
    for (const o of t.overlaps ?? []) {
      const type = o.kind === "implemented_by" && outside.has(o.node_id) ? "offered_by" : o.kind;
      add(type, t.tech_id, o.node_id, { note: o.note || undefined });
    }
  }
  for (const s of payload.signals) {
    for (const id of s.target_node_ids ?? []) add("touches", s.id, id);
    for (const id of s.tech_ids) add("about", s.id, id);
  }
  for (const u of payload.upcoming ?? []) {
    for (const id of u.target_node_ids ?? []) add("ahead", u.id, id);
  }
  for (const t of payload.themes ?? []) {
    for (const id of t.signal_ids) add("groups", t.id, id);
  }
  for (const i of payload.implications) {
    add("implies", i.id, i.signal_id);
    add("implies", i.id, i.theme_id);
    add("implies", i.id, i.tech_id);
    add("impacts", i.id, i.challenge_id);
    for (const id of i.target_node_ids ?? []) add("impacts", i.id, id);
  }
  for (const c of payload.challenges) {
    for (const id of c.target_node_ids ?? []) add("advances", id, c.id);
  }
  for (const m of payload.measures ?? []) add("measures", `measure:${m.metric}`, m.node_id);
  for (const w of payload.watchlists ?? []) {
    for (const id of w.target_node_ids ?? []) add("watches", `watchlist:${w.id}`, id);
  }
  for (const b of payload.briefs ?? []) {
    for (const id of b.audience_ids) add("written_for", b.id, id);
    add("issue_of", b.id, b.series_id);
    for (const i of b.items) {
      for (const id of i.signal_ids) add("tells", b.id, id);
      add("tells", b.id, i.implication_id);
      add("tells", b.id, i.upcoming_id);
    }
  }
  return out;
}

export interface Relations {
  groupsOf: (id: string) => RelationGroup[];
  neighborsOf: (id: string) => string[];
  /** One of the two needs the other */
  dependent: (a: string, b: string) => boolean;
  /** Items that need this one */
  dependentsOf: (id: string) => string[];
  linkTypes: LinkType[];
}

/** `known` decides which ends exist for the reader; links to anything else are left out. */
export function buildRelations(
  payload: OrgGraphPayload | null,
  known: (id: string) => boolean,
): Relations {
  const byNode = new Map<string, Map<string, RelationGroup>>();
  const types = new Map<
    string,
    { count: number; ids: Set<string>; pairs: Map<string, number>; bySource: Map<string, string[]> }
  >();
  const classOf = new Map((payload?.company_map?.nodes ?? []).map((n) => [n.id, n.class ?? ""]));

  const dependencies = new Set<string>();
  const dependents = new Map<string, Set<string>>();
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");

  const put = (id: string, type: string, incoming: boolean, item: RelationItem) => {
    const label = verbOf(type, incoming);
    const groups = byNode.get(id) ?? new Map<string, RelationGroup>();
    byNode.set(id, groups);
    const group = groups.get(label) ?? { key: `${type}:${incoming}`, label, items: [] };
    groups.set(label, group);
    if (!group.items.some((x) => x.id === item.id)) group.items.push(item);
  };

  for (const { type, from, to, note, unproven } of payload ? allLinks(payload) : []) {
    if (!known(from) || !known(to)) continue;
    if (DEPENDS.has(type)) {
      dependencies.add(pairKey(from, to));
      // "A uses B": A needs B. "A feeds B" reads the other way.
      const [needs, needed] = type === "feeds" ? [to, from] : [from, to];
      dependents.set(needed, (dependents.get(needed) ?? new Set()).add(needs));
    }
    put(from, type, false, { id: to, note, unproven });
    put(to, type, true, { id: from, note, unproven });
    const t = types.get(type) ?? { count: 0, ids: new Set(), pairs: new Map(), bySource: new Map() };
    types.set(type, t);
    t.count++;
    t.ids.add(from).add(to);
    t.bySource.set(from, [...(t.bySource.get(from) ?? []), to]);
    const a = classOf.get(from);
    const b = classOf.get(to);
    if (a && b) {
      const pair = `${translate(sentence(a))} → ${translate(sentence(b)).toLowerCase()}`;
      t.pairs.set(pair, (t.pairs.get(pair) ?? 0) + 1);
    }
  }

  const rank = (type: string) => {
    const i = ORDER.indexOf(type);
    return i < 0 ? ORDER.length : i;
  };
  const groupsOf = (id: string) =>
    [...(byNode.get(id)?.values() ?? [])].sort((a, b) => {
      const [ta = "", ia] = a.key.split(":");
      const [tb = "", ib] = b.key.split(":");
      return rank(ta) - rank(tb) || Number(ia === "true") - Number(ib === "true");
    });
  return {
    groupsOf,
    neighborsOf: (id) => [...new Set(groupsOf(id).flatMap((g) => g.items.map((x) => x.id)))],
    dependent: (a, b) => dependencies.has(pairKey(a, b)),
    dependentsOf: (id) => [...(dependents.get(id) ?? [])],
    linkTypes: [...types]
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([type, t]) => ({
        type,
        label: verbOf(type, false),
        count: t.count,
        nodeIds: [...t.ids],
        bySource: t.bySource,
        pairs: [...t.pairs]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([p]) => p),
      })),
  };
}
