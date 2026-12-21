import { loadCompanyMap, resolveOrgRepoDir } from "@signals-ontology/core";
import type { buildOrgGraphPayload } from "./graph-payload.js";

type Payload = NonNullable<ReturnType<typeof buildOrgGraphPayload>>;

/** The payload without internal map items, what points at them, live client data and open proposals. */
export function toPublicPayload(homeDir: string, slug: string, payload: Payload) {
  const map = loadCompanyMap(resolveOrgRepoDir(homeDir, slug), { layer: "public" });
  const all = new Set((payload.company_map?.nodes ?? []).map((n) => String(n.id)));
  // An id that was never in the map stays: validation already reports it.
  const hidden = (id?: unknown) => typeof id === "string" && all.has(id) && !map?.nodeById.has(id);
  const prune = <T extends { target_node_ids?: string[] }>(x: T): T =>
    x.target_node_ids
      ? { ...x, target_node_ids: x.target_node_ids.filter((id) => !hidden(id)) }
      : x;
  return {
    ...payload,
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
    measures: payload.measures.filter((m) => !hidden(m.node_id)),
    technologies: payload.technologies.map((t) => ({
      ...t,
      owner_node_id: hidden(t.owner_node_id) ? undefined : t.owner_node_id,
      overlaps: t.overlaps?.filter((o) => !hidden(o.node_id)),
    })),
    signals: payload.signals.map(prune),
    implications: payload.implications
      .map(prune)
      .filter((i) => i.challenge_id || i.target_node_ids?.length),
    proposals: [],
  };
}
