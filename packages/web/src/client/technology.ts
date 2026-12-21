import type { OrgGraphPayload } from "./payload";
import type { Ref } from "./node-facts";
import type { Relations } from "./relations";

/** Types of a resource that are technology the organization runs today. */
const IN_USE = new Set(["technology", "equipment-input", "tool", "supplier", "software", "system"]);
/** Nearest to a decision first */
const STANCES = ["invest", "pilot", "internalize", "assess", "observe", "retire", "pass"];
/** Links from a mapped technology to what the organization has */
const EFFECTS = new Set(["implemented_by", "augments", "replaces", "enables_new"]);
/** Below this the registry calls things related that a reader would not. */
const MIN_SCORE = 0.7;

export interface RelatedTechnology {
  id: string;
  title: string;
  summary: string;
  url: string;
  /** The mapped technology it is close to */
  near: Ref;
}

export interface TechnologyRow {
  id: string;
  /** "Upgrades CDU & liquid loops", or from the other end "Upgraded by Solid-State Batteries" */
  effects: Array<{ label: string; names: Ref[] }>;
}

export interface TechnologyView {
  inUse: TechnologyRow[];
  stances: Array<{ stance: string; rows: TechnologyRow[] }>;
  related: RelatedTechnology[];
}

const key = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const pageOf = (id: string) =>
  `https://www.envisioning.com/technologies/${id.replace(/^tech:/, "").replace(/-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, "")}`;

/**
 * Technology seen from both sides: what the organization runs, and what Envisioning's research says
 * acts on it. `related` is not on the map: nobody has judged it for this organization.
 */
export function technologyOf(
  payload: OrgGraphPayload | null,
  relations: Relations,
  titleOf: (id: string) => string,
  isOnMap: (id: string) => boolean,
): TechnologyView {
  const technologies = payload?.technologies ?? [];
  const effects = (id: string) =>
    relations
      .groupsOf(id)
      .filter((g) => EFFECTS.has(g.key.split(":")[0] ?? ""))
      .map((g) => ({ label: g.label, names: g.items.map((x) => ({ id: x.id, title: titleOf(x.id) })) }));
  const rowOf = (id: string): TechnologyRow => ({ id, effects: effects(id) });

  const inUse = (payload?.company_map?.nodes ?? [])
    .filter((n) => n.class === "resource" && IN_USE.has(n.type ?? "") && isOnMap(n.id))
    .map((n) => rowOf(n.id))
    // Where something acts on it, there is something to decide.
    .sort((a, b) => b.effects.length - a.effects.length);

  const rank = (s: string) => (STANCES.indexOf(s) + STANCES.length + 1) % (STANCES.length + 1);
  const byStance = new Map<string, TechnologyRow[]>();
  for (const t of technologies) {
    const stance = t.posture ?? "";
    byStance.set(stance, [...(byStance.get(stance) ?? []), rowOf(t.tech_id)]);
  }

  // The registry holds some technologies more than once, under nearly the same name.
  const taken = technologies.map((t) => key(t.canonical_title));
  const related: RelatedTechnology[] = [];
  const near = technologies
    .flatMap((t) => (t.adjacent_neighbors ?? []).map((a) => ({ ...a, near: { id: t.tech_id, title: t.canonical_title } })))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  for (const a of near) {
    const title = key(a.title);
    if ((a.score ?? 0) < MIN_SCORE || taken.some((t) => t.includes(title) || title.includes(t))) continue;
    taken.push(title);
    related.push({ id: a.tech_id, title: a.title, summary: a.summary, url: pageOf(a.tech_id), near: a.near });
  }

  return {
    inUse,
    stances: [...byStance]
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([stance, rows]) => ({ stance, rows })),
    related,
  };
}
