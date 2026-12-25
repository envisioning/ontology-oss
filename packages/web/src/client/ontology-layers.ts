import { latestMeasures, measureTitle } from "./measures";
import { LAYER, NEUTRAL, PAST, subLayerColor } from "./palette";
import { type DrawnNode, isDormantClient } from "./atlas-data";
import type { LayerCard, OntologyLayerDef } from "./LayersView";
import { numberText, t as say, tn } from "./i18n";
import { licenseTimeBadge, licensesOf, soldInDate } from "./commercial";
import { formatMoney, horizonOf } from "./node-facts";
import type { OrgGraphPayload } from "./payload";
import type { NodeRollup } from "./rollups";
import { sentenceCase, withoutTag } from "./search-index";

/** Money first, then the next renewal. */
function compactBadge(payload: OrgGraphPayload | null, node: DrawnNode): string | undefined {
  const { raw } = node;
  const parts: string[] = [];
  const money = formatMoney(soldInDate(payload, raw)?.signed ?? raw.signed ?? raw.pipeline);
  if (money) parts.push(money);
  const time = licensesOf(payload, node)
    .sort((a, b) => (a.ends_at ?? "9999").localeCompare(b.ends_at ?? "9999"))
    .map(licenseTimeBadge)
    .find(Boolean);
  if (time) parts.push(time);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** The six layers with everything on them. Without data: the same six, empty. */
export function buildLayers(
  payload: OrgGraphPayload | null,
  drawn: DrawnNode[],
  nodeRollups: Map<string, NodeRollup>,
): OntologyLayerDef[] {
  const byGroup = (codes: string[]) =>
    drawn.filter((n) => codes.includes(n.group));

  const signalPulseByNode = new Map<string, string>();
  const sigsByNode = new Map<string, Array<{ title: string; date: string }>>();
  for (const s of payload?.signals ?? []) {
    for (const nid of s.target_node_ids ?? []) {
      const list = sigsByNode.get(nid) ?? [];
      list.push({ title: s.title, date: s.observed_at ?? "" });
      sigsByNode.set(nid, list);
    }
  }
  for (const [nid, list] of sigsByNode) {
    list.sort((a, b) => b.date.localeCompare(a.date));
    const latest = list[0]!;
    const prefix = list.length > 1 ? tn(list.length, "{n} signal", "{n} signals") : say("Signal");
    const date = latest.date ? ` (${latest.date})` : "";
    signalPulseByNode.set(nid, `${prefix} · ${latest.title}${date}`);
  }

  const toNodeCard = (n: DrawnNode): LayerCard => ({
    id: n.id,
    title: n.title,
    subtitle: n.typeLabel,
    summary: n.raw.summary || undefined,
    signalPulse: signalPulseByNode.get(n.id),
    badge:
      nodeRollups.get(n.id)?.badge ??
      (n.group === "customer" || n.group === "offering" ? compactBadge(payload, n) : undefined),
    color: n.color,
    depth: n.depth === 1 ? 1 : 2,
    parentId: n.raw.part_of || undefined,
  });

  const intentCards: LayerCard[] = [
    ...(payload?.challenges ?? []).map((c): LayerCard => ({
      id: c.id,
      title: c.title,
      subtitle: `${c.kind ?? "challenge"} · ${c.priority} · ${c.status}`,
      shelf: c.kind === "goal" ? "Goals" : "Challenges",
      color: LAYER.intent,
    })),
    ...(payload?.competency_questions ?? []).map((cq): LayerCard => ({
      id: cq.id,
      title: cq.question,
      subtitle: `question · ${cq.category}`,
      shelf: "Strategic Questions",
      color: LAYER.intent,
    })),
    ...latestMeasures(payload).map((m): LayerCard => {
      const isBlank = m.value === null || m.status === "needs_baseline";
      return {
        id: `measure:${m.metric}`,
        title: measureTitle(m),
        subtitle: isBlank ? "no value yet" : "KPI",
        shelf: isBlank ? "KPIs Without a Value" : "KPIs",
        badge: isBlank ? say("No value yet") : `${numberText(m.value ?? 0)} ${m.unit}`,
        color: LAYER.intent,
        isBlankMeasure: isBlank,
      };
    }),
  ];

  const resourceCards = byGroup(["resource"]).map(toNodeCard);

  const capabilityOfferingCards: LayerCard[] = [
    ...byGroup(["offering"]).map((n): LayerCard => ({ ...toNodeCard(n), shelf: "Offerings" })),
    ...byGroup(["capability"]).map((n): LayerCard => ({ ...toNodeCard(n), shelf: "Capabilities" })),
    ...byGroup(["process"]).map((n): LayerCard => ({ ...toNodeCard(n), shelf: "Processes" })),
  ];

  const dormantClientCards: LayerCard[] = (payload?.company_map?.nodes ?? [])
    .filter(
      (n) => isDormantClient(n) && !(n.title ?? "").toLowerCase().includes("delete me"),
    )
    .map((n): LayerCard => ({
      id: n.id,
      title: n.title || n.id,
      subtitle: "past / dormant client",
      summary: n.summary || undefined,
      signalPulse: signalPulseByNode.get(n.id),
      shelf: "Past & Dormant",
      color: PAST,
    }));

  const customerCards: LayerCard[] = [
    ...byGroup(["customer"]).map((n): LayerCard => {
      const sub = n.typeLabel.toLowerCase();
      const shelf = sub.includes("segment")
        ? "Segments"
        : sub.includes("occasion")
          ? "Occasions"
          : "Active Clients";
      return { ...toNodeCard(n), shelf };
    }),
    ...dormantClientCards,
  ];

  const ecosystemCards: LayerCard[] = [
    ...byGroup(["channel"]).map((n): LayerCard => ({ ...toNodeCard(n), shelf: "Channels" })),
    ...byGroup(["player"]).map((n): LayerCard => ({ ...toNodeCard(n), shelf: "Competitors & Players" })),
    ...(payload?.technologies ?? []).map((t): LayerCard => {
      const trl = typeof t.metric1 === "number" ? `TRL ${t.metric1}` : null;
      const posture = t.posture ? say(sentenceCase(t.posture)) : null;
      const techBadge = [trl, posture].filter(Boolean).join(" · ") || undefined;
      return {
        id: t.tech_id,
        title: t.canonical_title || t.tech_id,
        subtitle: `emerging tech · ${t.posture ?? t.relevance}`,
        badge: nodeRollups.get(t.tech_id)?.badge ?? techBadge,
        shelf: "Emerging Technologies",
        color: LAYER.ecosystem,
      };
    }),
    ...(payload?.themes ?? []).map((t): LayerCard => ({
      id: t.id,
      title: t.title,
      subtitle: "theme",
      summary: t.subtitle,
      badge: tn(t.signal_ids.length, "{n} signal", "{n} signals"),
      shelf: "Themes",
      color: LAYER.ecosystem,
    })),
    // 1:1 signal-level implications stay attached to their signals in the feed;
    // only synthesized (theme-backed) implications earn a node on the ontology map.
    ...(payload?.implications ?? [])
      .filter((imp) => Boolean(imp.theme_id))
      .map((imp): LayerCard => ({
        id: imp.id,
        title: withoutTag(imp.impact_summary),
        subtitle: `implication · ${imp.direction} · ${horizonOf(imp.time_horizon)}`,
        shelf: "Implications",
        color: LAYER.ecosystem,
      })),
    // Signals stay a feed beside the map, except where there is no map for them to land on.
    ...(payload?.company_map?.nodes?.length ? [] : (payload?.signals ?? [])).map((s): LayerCard => ({
      id: s.id,
      title: s.title,
      subtitle: `signal · ${s.grounding}`,
      shelf: "Signals",
      color: NEUTRAL,
    })),
    ...byGroup(["context"]).map((n): LayerCard => ({ ...toNodeCard(n), shelf: "Macro Context" })),
  ];

  /** The shelf of a card stays English: it is a key in the code and the URL. `shelves.ts` names it. @words */
  const layers: OntologyLayerDef[] = [
    {
      id: "intent",
      index: 1,
      title: "Strategic Intent",
      question: "The 'Why' (Objectives & KPIs)",
      accent: LAYER.intent,
      cards: intentCards,
    },
    {
      id: "human",
      index: 2,
      title: "Human & Governance",
      question: "The 'Who' (Team, Roles & Governance)",
      accent: LAYER.human,
      cards: byGroup(["team_and_areas"]).map((n): LayerCard => ({ ...toNodeCard(n), shelf: n.raw.shelf })),
    },
    {
      id: "capabilities",
      index: 3,
      title: "Capabilities & Offerings",
      question: "The 'What & How' (Services, Products & Processes)",
      accent: LAYER.capabilities,
      cards: capabilityOfferingCards,
    },
    {
      id: "resources",
      index: 4,
      title: "Resources, Systems & Stack",
      question: "The 'With What' (Stack, Systems & Data)",
      accent: LAYER.resources,
      cards: resourceCards,
    },
    {
      id: "customers",
      index: 5,
      title: "Customers & Revenue",
      question: "The 'For Whom' (Clients, Licences & Segments)",
      accent: LAYER.customers,
      cards: customerCards,
    },
    {
      id: "ecosystem",
      index: 6,
      title: "Market & Ecosystem",
      question: "The 'Outside World' (Channels, Players & Context)",
      accent: LAYER.ecosystem,
      cards: ecosystemCards,
    },
  ];

  // Drop empty layers (e.g. Human & Governance on public ecosystem maps) and keep indices contiguous.
  // Give each sub-layer its own shade from the parent layer's OKLCH ramp (keeping PAST/NEUTRAL intact).
  return layers
    .filter((layer) => layer.cards.length > 0)
    .map((layer, idx) => ({
      ...layer,
      index: idx + 1,
      title: say(layer.title),
      question: say(layer.question),
      cards: layer.cards.map((card) => {
        if (card.color === PAST || card.color === NEUTRAL) return card;
        const shelfKey = card.shelf ?? ((card.subtitle ?? "").split("·")[0]?.trim() || "items");
        return { ...card, color: subLayerColor(layer.id, shelfKey) };
      }),
    }));
}
