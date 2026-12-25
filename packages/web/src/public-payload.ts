import { loadCompanyMap, resolveOrgRepoDir } from "@signals-ontology/core";
import type { buildOrgGraphPayload } from "./graph-payload.js";
import { translationsIn } from "./org-translations.js";

type Payload = NonNullable<ReturnType<typeof buildOrgGraphPayload>>;

/**
 * The payload cut for its reader, "client" or "public": without what they may not see, what points at it,
 * live records and open proposals. The rules are in decision 0004.
 */
export function toEdition(
  homeDir: string,
  slug: string,
  payload: Payload,
  edition: "client" | "public",
) {
  const seenBy = (x: unknown) => (x as { visibility?: string }).visibility;
  const isInternal = (x: unknown) =>
    seenBy(x) === "internal" || (edition === "public" && seenBy(x) === "client");
  const map = loadCompanyMap(resolveOrgRepoDir(homeDir, slug), { layer: edition });
  // An id that was never in the map stays: validation already reports it.
  const hiddenIds = new Set<unknown>(
    (payload.company_map?.nodes ?? [])
      .map((n) => String(n.id))
      .filter((id) => !map?.nodeById.has(id)),
  );
  const hidden = (id?: unknown) => hiddenIds.has(id);

  // What was learned inside stays with us, unless somebody marked it for this reader.
  const challenges = payload.challenges.filter(
    (c) => !isInternal(c) && (c.origin !== "internal_context" || c.visibility !== undefined),
  );
  for (const c of payload.challenges) if (!challenges.includes(c)) hiddenIds.add(c.id);
  const questions = payload.competency_questions.filter((q) => !isInternal(q));
  for (const q of payload.competency_questions) if (!questions.includes(q)) hiddenIds.add(q.id);
  const upcoming = payload.upcoming.filter((u) => !isInternal(u));
  for (const u of payload.upcoming) if (!upcoming.includes(u)) hiddenIds.add(u.id);
  // The log is append-only: one internal row hides the whole metric.
  const internalMetrics = new Set(
    payload.measures.filter((m) => isInternal(m) || hidden(m.node_id)).map((m) => m.metric),
  );
  for (const metric of internalMetrics) hiddenIds.add(metric);

  const prune = <T extends { target_node_ids?: string[] }>(x: T): T =>
    x.target_node_ids
      ? { ...x, target_node_ids: x.target_node_ids.filter((id) => !hidden(id)) }
      : x;
  const reported = <T extends { entity_id?: string }>(xs: T[]) =>
    xs.filter((x) => !hidden(x.entity_id));
  const pub = {
    ...payload,
    org: payload.org && {
      ...payload.org,
      inferred_assumptions: payload.org.inferred_assumptions.filter((a) => !isInternal(a)),
    },
    company_map: payload.company_map && {
      ...payload.company_map,
      nodes: (map?.nodes ?? []).map((n) => ({
        ...n,
        part_of: hidden(n.part_of) ? null : n.part_of,
        responsible: hidden(n.responsible) ? null : n.responsible,
      })),
      links: payload.company_map.links.filter((l) => !hidden(l.from) && !hidden(l.to)),
    },
    starlings_live: null,
    watchlists: payload.watchlists
      .filter((w) => !isInternal(w))
      .map((w) => prune(w as { target_node_ids?: string[] })),
    competency_questions: questions,
    measures: payload.measures.filter((m) => !internalMetrics.has(m.metric)),
    challenges: challenges.map(prune),
    technologies: payload.technologies.map((t) => ({
      ...t,
      owner_node_id: hidden(t.owner_node_id) ? undefined : t.owner_node_id,
      overlaps: t.overlaps?.filter((o) => !hidden(o.node_id)),
    })),
    signals: payload.signals.map(prune),
    upcoming: upcoming.map(prune),
    // The text of an implication for a hidden goal would tell what the goal is.
    implications: payload.implications
      .filter((i) => !hidden(i.challenge_id))
      .map(prune)
      .map((i) => ({ ...i, changes: i.changes?.filter((c) => !hidden(c.node_id)) }))
      .filter((i) => i.challenge_id || i.target_node_ids?.length),
    // A brief stays with our team until somebody says who may read it here.
    briefs: payload.briefs
      .filter((b) => b.visibility !== undefined && !isInternal(b))
      .map((b) => ({
        ...b,
        audience_ids: b.audience_ids.filter((id) => !hidden(id)),
        series_id: hidden(b.series_id) ? undefined : b.series_id,
      })),
    views: payload.views.filter((v) => !v.draft || (v.visibility !== undefined && !isInternal(v))),
    proposals: [],
    gaps: {
      ...payload.gaps,
      gaps: reported(payload.gaps.gaps).filter((g) => g.kind !== "pending_proposals"),
    },
    validation: { ...payload.validation, issues: reported(payload.validation.issues) },
  };
  return { ...pub, translations: translationsIn(pub, payload.translations) };
}
