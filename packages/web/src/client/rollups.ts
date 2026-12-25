import { TEAM_TYPES } from "./atlas-data";
import { licensesOf, soldInDate } from "./commercial";
import type { FactLabel } from "./glossary";
import { t as say, tn } from "./i18n";
import { formatMoney } from "./node-facts";
import type { OrgGraphPayload } from "./payload";

type RollupTone = "good" | "warn" | "sky" | "neutral";

export interface NodeRollup {
  badge?: string;
  badgeTone?: RollupTone;
  chips: Array<{ label: FactLabel; value: string; tone?: RollupTone }>;
}

/** Numbers an item gets from what it is linked to: clients of a segment, processes of a person. */
export function buildRollups(payload: OrgGraphPayload | null): Map<string, NodeRollup> {
  const map = new Map<string, NodeRollup>();
  if (!payload) return map;

  const cmNodes = payload.company_map?.nodes ?? [];
  const cmById = new Map(cmNodes.map((n) => [n.id, n]));
  const cmLinks = payload.company_map?.links ?? [];

  const adjOut = new Map<string, Array<{ id: string; kind: string }>>();
  const adjIn = new Map<string, Array<{ id: string; kind: string }>>();
  for (const l of cmLinks) {
    const from = l.from ?? l.source ?? "";
    const to = l.to ?? l.target ?? "";
    if (!from || !to) continue;
    const kind = (l.type ?? l.kind ?? "").toLowerCase();
    const outArr = adjOut.get(from) ?? [];
    outArr.push({ id: to, kind });
    adjOut.set(from, outArr);
    const inArr = adjIn.get(to) ?? [];
    inArr.push({ id: from, kind });
    adjIn.set(to, inArr);
  }

  const childrenByParent = new Map<string, typeof cmNodes>();
  for (const n of cmNodes) {
    if (!n.part_of) continue;
    const arr = childrenByParent.get(n.part_of) ?? [];
    arr.push(n);
    childrenByParent.set(n.part_of, arr);
  }

  for (const n of cmNodes) {
    const rawCls = n.class || "resource";
    const sub = n.type || rawCls;
    const cls = TEAM_TYPES.has(sub) ? "team_and_areas" : rawCls;
    const out = adjOut.get(n.id) ?? [];
    const inc = adjIn.get(n.id) ?? [];
    const kids = childrenByParent.get(n.id) ?? [];

    // 1. L5 · Segment
    if (sub === "segment") {
      const clientIds = new Set<string>();
      for (const k of kids) {
        if (k.type === "client-organization") clientIds.add(k.id);
      }
      for (const e of [...out, ...inc]) {
        const other = cmById.get(e.id);
        if (other?.type === "client-organization") clientIds.add(other.id);
      }
      let signedEur = 0;
      let pipelineEur = 0;
      for (const cid of clientIds) {
        const c = cmById.get(cid);
        signedEur += c?.signed ?? 0;
        pipelineEur += c?.pipeline ?? 0;
      }
      const clientCount = clientIds.size;
      const signedFmt = formatMoney(signedEur);
      const pipelineFmt = formatMoney(pipelineEur);
      const clientLabel = tn(clientCount, "{n} client", "{n} clients");
      const badge =
        clientCount > 0
          ? signedFmt
            ? `${clientLabel} · ${signedFmt}`
            : clientLabel
          : signedFmt ?? undefined;
      map.set(n.id, {
        badge,
        badgeTone: signedEur > 0 ? "good" : "neutral",
        chips: [
          { label: "Clients", value: String(clientCount), tone: clientCount > 0 ? "sky" : "neutral" },
          { label: "Signed, total", value: signedFmt ?? "€0", tone: signedEur > 0 ? "good" : "neutral" },
          { label: "Pipeline, total", value: pipelineFmt ?? "€0", tone: pipelineEur > 0 ? "sky" : "neutral" },
        ],
      });
      continue;
    }

    // 2. L5 · Client Organization
    if (sub === "client-organization") {
      const engIds = new Set<string>();
      for (const k of kids) {
        if (k.type === "client-engagement") engIds.add(k.id);
      }
      for (const e of [...out, ...inc]) {
        const other = cmById.get(e.id);
        if (other?.type === "client-engagement") engIds.add(other.id);
      }
      const matchingLicenses = licensesOf(payload, n);
      const renewalDates = matchingLicenses
        .map((l) => l.ends_at)
        .filter((d): d is string => Boolean(d))
        .sort();
      const earliestRenewal = renewalDates[0] ?? null;
      const signedFmt = formatMoney(n.signed);
      const pipelineFmt = formatMoney(n.pipeline);
      const badge =
        signedFmt ??
        (earliestRenewal ? say("Renews {date}", { date: earliestRenewal }) : undefined) ??
        (engIds.size > 0 ? tn(engIds.size, "{n} engagement", "{n} engagements") : undefined) ??
        pipelineFmt ??
        undefined;
      const chips: NodeRollup["chips"] = [];
      if (engIds.size > 0) {
        chips.push({ label: "Engagements", value: String(engIds.size), tone: "sky" });
      }
      if (matchingLicenses.length > 0) {
        chips.push({ label: "Active licences", value: String(matchingLicenses.length), tone: "good" });
      }
      if (earliestRenewal) {
        chips.push({ label: "Next renewal", value: earliestRenewal, tone: "warn" });
      }
      map.set(n.id, { badge, badgeTone: signedFmt ? "good" : earliestRenewal ? "warn" : "neutral", chips });
      continue;
    }

    // 3. L3 · Offering / Portfolio / Service
    if (rawCls === "offering" && sub !== "client-engagement") {
      const engIds = new Set<string>();
      const clientIds = new Set<string>();
      for (const k of kids) {
        if (k.type === "client-engagement") engIds.add(k.id);
      }
      for (const e of [...out, ...inc]) {
        const other = cmById.get(e.id);
        if (!other) continue;
        if (other.type === "client-engagement") engIds.add(other.id);
        if (other.type === "client-organization") clientIds.add(other.id);
      }
      let signedEur = n.signed ?? 0;
      let pipelineEur = n.pipeline ?? 0;
      for (const eid of engIds) {
        const eng = cmById.get(eid);
        signedEur += eng?.signed ?? 0;
        pipelineEur += eng?.pipeline ?? 0;
      }
      const sold = soldInDate(payload, n);
      if (sold) signedEur = sold.signed;
      const activeCount = sold?.clients ?? new Set([...clientIds, ...engIds]).size;
      const signedFmt = formatMoney(signedEur);
      const pipelineFmt = formatMoney(pipelineEur);
      const badge =
        signedFmt ??
        (activeCount > 0 ? tn(activeCount, "{n} client", "{n} clients") : undefined) ??
        pipelineFmt ??
        undefined;
      map.set(n.id, {
        badge,
        badgeTone: signedEur > 0 ? "good" : "neutral",
        chips: [
          { label: "Signed, total", value: signedFmt ?? "€0", tone: signedEur > 0 ? "good" : "neutral" },
          { label: "Pipeline, total", value: pipelineFmt ?? "€0", tone: pipelineEur > 0 ? "sky" : "neutral" },
          { label: "Active clients", value: String(activeCount), tone: activeCount > 0 ? "sky" : "neutral" },
        ],
      });
      continue;
    }

    // 4. L3 · Process
    if (rawCls === "process" && sub !== "process-step") {
      const stepCount = kids.filter((k) => k.type === "process-step").length;
      const performerIds = new Set<string>();
      for (const e of [...out, ...inc]) {
        if (e.kind === "performed_by") performerIds.add(e.id);
      }
      const performerCount = performerIds.size;
      const parts: string[] = [];
      if (stepCount > 0) parts.push(tn(stepCount, "{n} step", "{n} steps"));
      if (performerCount === 1) parts.push(say("1 performer"));
      const badge = parts.length > 0 ? parts.join(" · ") : undefined;
      const chips: NodeRollup["chips"] = [];
      if (stepCount > 0) {
        chips.push({ label: "Steps", value: String(stepCount), tone: "neutral" });
      }
      if (performerCount > 0) {
        chips.push({
          label: "Performers",
          value: performerCount === 1 ? say("Only one") : String(performerCount),
          tone: performerCount === 1 ? "warn" : "neutral",
        });
      }
      map.set(n.id, {
        badge,
        badgeTone: performerCount === 1 ? "warn" : "neutral",
        chips,
      });
      continue;
    }

    // 5. L2 · Person / Area / Agent
    if (cls === "team_and_areas") {
      const procIds = new Set<string>();
      for (const e of inc) {
        if (e.kind === "performed_by") procIds.add(e.id);
      }
      const processLoad = procIds.size;
      const titleLower = (n.title ?? "").trim().toLowerCase();
      const ownedOfferings = titleLower
        ? cmNodes.filter(
            (o) =>
              o.class === "offering" &&
              o.type !== "client-engagement" &&
              (o.responsible_name ?? "").trim().toLowerCase() === titleLower,
          ).length
        : 0;
      const badge =
        processLoad > 0
          ? tn(processLoad, "{n} process", "{n} processes")
          : ownedOfferings > 0
            ? tn(ownedOfferings, "{n} offering", "{n} offerings")
            : undefined;
      const chips: NodeRollup["chips"] = [];
      if (processLoad > 0) {
        chips.push({
          label: "Processes",
          value: String(processLoad),
          tone: processLoad >= 15 ? "warn" : "neutral",
        });
      }
      if (ownedOfferings > 0) {
        chips.push({ label: "Offerings owned", value: String(ownedOfferings), tone: "good" });
      }
      map.set(n.id, {
        badge,
        badgeTone: processLoad >= 15 ? "warn" : "neutral",
        chips,
      });
      continue;
    }

    // 7. L6 · Channel / Player
    if (rawCls === "channel" || rawCls === "player") {
      const sellsCount = new Set(
        [...out, ...inc].filter((e) => e.kind === "sells_through").map((e) => e.id),
      ).size;
      const competesCount = new Set(
        [...out, ...inc].filter((e) => e.kind === "competes_with").map((e) => e.id),
      ).size;
      const intel = (n as unknown as {
        signals_intel?: {
          move_type?: string;
          move_date?: string;
          last_move?: string;
          gap_vs_org?: string;
          gap_vs_envisioning?: string;
        };
      }).signals_intel;
      const linkedSignals = (payload.signals ?? []).filter((s) =>
        s.target_node_ids?.includes(n.id),
      ).length;
      const playerKids = kids.filter((k) => k.class === "player");
      const activePlayerKids = playerKids.filter((k) =>
        Boolean((k as unknown as { signals_intel?: unknown }).signals_intel),
      ).length;

      const badge =
        rawCls === "player" && intel?.move_type
          ? `${intel.move_type}${intel.move_date ? ` · ${intel.move_date}` : ""}`
          : rawCls === "player" && playerKids.length > 0
            ? say("{n} active", { n: `${activePlayerKids}/${playerKids.length}` })
            : rawCls === "channel" && sellsCount > 0
              ? tn(sellsCount, "{n} offering", "{n} offerings")
              : rawCls === "player" && competesCount > 0
                ? tn(competesCount, "{n} overlap", "{n} overlaps")
                : sellsCount > 0
                  ? tn(sellsCount, "{n} offering", "{n} offerings")
                  : competesCount > 0
                    ? tn(competesCount, "{n} overlap", "{n} overlaps")
                    : undefined;
      const chips: NodeRollup["chips"] = [];
      if (intel?.last_move) {
        chips.push({ label: "Last move", value: intel.last_move, tone: "sky" });
      }
      const competitiveGap = intel?.gap_vs_org ?? intel?.gap_vs_envisioning;
      if (competitiveGap) {
        chips.push({ label: "Gap", value: competitiveGap, tone: "good" });
      }
      if (playerKids.length > 0) {
        chips.push({
          label: "Competitors",
          value: `${say("{n} active", { n: activePlayerKids })} · ${say("{n} quiet", { n: playerKids.length - activePlayerKids })}`,
          tone: activePlayerKids > 0 ? "sky" : "neutral",
        });
      }
      if (linkedSignals > 0) {
        chips.push({ label: "Signals", value: String(linkedSignals), tone: "good" });
      }
      if (sellsCount > 0) {
        chips.push({ label: "Offerings", value: String(sellsCount), tone: "sky" });
      }
      if (competesCount > 0) {
        chips.push({ label: "Competes with", value: String(competesCount), tone: "warn" });
      }
      map.set(n.id, {
        badge,
        badgeTone: intel?.move_type ? "sky" : competesCount > 0 ? "warn" : "neutral",
        chips,
      });
    }
  }

  // 6. L4 · Canonical Technology
  for (const t of payload.technologies ?? []) {
    const sigCount = (payload.signals ?? []).filter((s) => s.tech_ids?.includes(t.tech_id)).length;
    const impCount = (payload.implications ?? []).filter((i) => i.tech_id === t.tech_id).length;
    const badge =
      sigCount > 0
        ? tn(sigCount, "{n} signal", "{n} signals")
        : impCount > 0
          ? tn(impCount, "{n} implication", "{n} implications")
          : undefined;
    const chips: NodeRollup["chips"] = [];
    if (sigCount > 0) chips.push({ label: "Signals", value: String(sigCount), tone: "good" });
    if (impCount > 0) chips.push({ label: "Implications", value: String(impCount), tone: "sky" });
    map.set(t.tech_id, { badge, badgeTone: sigCount > 0 ? "good" : "neutral", chips });
  }

  return map;
}
