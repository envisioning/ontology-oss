import { changeOf, seriesOf } from "./series";
import { soldInDate } from "./commercial";
import type { OrgGraphPayload } from "./payload";
import type { FactLabel } from "./glossary";
import { numberText, t as say, tn, uiLang } from "./i18n";
import { sentenceCase } from "./search-index";

/** The sites that sources come from, each once */
export const hostsOf = (sources?: ReadonlyArray<{ url?: string }>): string[] => [...new Set((sources ?? []).map((x) => hostOf(x.url) ?? ""))].filter(Boolean);

export interface Fact {
  /** In English, as code compares it. Left out of the table when empty: the item's page shows it another way */
  label: FactLabel | "";
  /** In the language on screen */
  value: string;
  /** The English of a value that is one of our own words, for its meaning in `glossary.ts` */
  word?: string;
  /** The item the value names */
  ref?: Ref;
  /** It names a page that stands under Sources, so the table leaves it out */
  listed?: boolean;
}

/** Another item, by name */
export interface Ref {
  id: string;
  title: string;
}

export interface RowFact {
  /** Ends with the title of `ref`, when it names an item */
  text: string;
  label?: FactLabel | "";
  value?: string;
  ref?: Ref;
}

export interface NodeFacts {
  /** Short metadata for a row, most useful first: "High relevance", "Checked 2026-12-19" */
  facts: RowFact[];
  /** The same metadata as label and value, for the item's own page */
  table: Fact[];
  /** Why it matters, in one or two lines */
  summary?: string;
  /** Why it still needs checking, in English: "Assumption". Not set when it was observed or has no status. */
  unproven?: string;
}

const day = (d?: string | null) => d?.slice(0, 10);

const SYMBOLS: Record<string, string> = { EUR: "€", GBP: "£", USD: "$", BRL: "R$" };

/** The whole amount, "€13,500": never "13.5k" */
export function formatMoney(amount: number | null | undefined, currency = "EUR"): string | null {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;
  const code = currency.toUpperCase();
  const symbol = SYMBOLS[code] ?? `${code} `;
  return `${symbol}${Math.round(amount).toLocaleString(uiLang(), { useGrouping: true })}`;
}

/** "example.org" for a web address, undefined for anything else. */
export function hostOf(url?: string | null): string | undefined {
  if (!url || !/^https?:\/\//i.test(url)) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

/** A page kept by the Web Archive is still a page of its own site. */
export function siteOf(url: string): { host?: string; archived: boolean } {
  const original = /^https?:\/\/web\.archive\.org\/web\/[^/]+\/(https?:\/\/.+)$/i.exec(url)?.[1];
  return { host: hostOf(original ?? url), archived: Boolean(original) };
}

/** @words */
const HORIZONS: Record<string, string> = {
  "0-12m": "Within 12 months",
  "1-3y": "In 1 to 3 years",
  "3-5y": "In 3 to 5 years",
  "5y+": "In more than 5 years",
};
export const horizonOf = (code: string) => HORIZONS[code] ?? code;

/** How a fact reads without its label beside it. Without a line here the value says enough. A name comes last. @words */
const ROWS: Partial<Record<FactLabel | "", string>> = {
  "Part of": "Part of {value}",
  Owner: "Owner {value}",
  Signed: "Signed {value}",
  Pipeline: "Pipeline {value}",
  Checked: "Checked {value}",
  Priority: "{value} priority",
  Relevance: "{value} relevance",
  Confidence: "{value} confidence",
  Groups: "Groups {value}",
  Needs: "Needs {value}",
  "Up to": "Up to {value}",
  Change: "Change {value}",
  About: "About {value}",
  "As of": "As of {value}",
  From: "From {value}",
};

/** @words */
const ORIGINS: Record<string, string> = {
  outside_in: "From public sources",
  internal_context: "From the team",
};

/** The address in what a value says about where it comes from */
export const addressIn = (source?: string) => /https?:\/\/[^\s)>,;]+/i.exec(source ?? "")?.[0];

/** Where a number comes from: the site of an address, or its words. */
const dataFrom = (source?: string): (Fact & { row: string }) | null => {
  if (!source) return null;
  const href = addressIn(source);
  const { host } = siteOf(href ?? "");
  if (!href || !host) {
    const value = say(sentenceCase(source));
    return { label: "Data", value, row: say("{value} data", { value }) };
  }
  return { label: "Data", value: host, row: say("From {value}", { value: host }), listed: true };
};

/** The metadata every view shows for an item, so no view shows less than another. */
export function buildFacts(payload: OrgGraphPayload | null): Map<string, NodeFacts> {
  const map = new Map<string, NodeFacts>();
  if (!payload) return map;
  const nodes = payload.company_map?.nodes ?? [];
  const titles = new Map(nodes.map((n) => [n.id, n.title || n.id]));
  type Entry = (Fact & { row: string }) | null;
  /** `row` is how it reads without its label beside it. No value, no fact. */
  const fact = (label: FactLabel | "", value?: string | null | false, row?: string): Entry =>
    value ? { label, value, row: row ?? (ROWS[label] ? say(ROWS[label], { value }) : value) } : null;
  /** A value that is one of our own words: "high", "operational_shift" */
  const word = (label: FactLabel, code?: string | null | false, row?: string): Entry => {
    const english = code ? sentenceCase(code) : "";
    const entry = fact(label, say(english), row);
    return entry && { ...entry, word: english };
  };
  /** A value that is the name of an item. Without that item on the map it is plain text. */
  const named = (label: FactLabel, id?: string | null, title?: string | null): Entry => {
    const own = id ? titles.get(id) : undefined;
    const entry = fact(label, own ?? title);
    return entry && id && own ? { ...entry, ref: { id, title: own } } : entry;
  };
  const put = (
    id: string,
    entries: Entry[],
    summary?: string | null,
    unproven = false,
    status = "",
  ) => {
    const known = entries.filter((e) => e !== null);
    map.set(id, {
      facts: known.filter((e) => e.row).map((e) => ({ text: e.row, label: e.label, value: e.value, ref: e.ref })),
      table: known.filter((e) => e.label && !e.listed).map(({ row: _, ...f }) => f),
      summary: summary || undefined,
      unproven: unproven ? sentenceCase(status) : undefined,
    });
  };
  const sourceCount = (n = 0) => fact("", n > 0 && tn(n, "{n} source", "{n} sources"));

  for (const n of nodes) {
    const signed = formatMoney(soldInDate(payload, n)?.signed ?? n.signed);
    const pipeline = formatMoney(n.pipeline);
    const archived = (n.summary ?? "").toLowerCase() === "archived";
    put(
      n.id,
      [
        named("Part of", n.part_of),
        named("Owner", n.responsible, n.responsible_name),
        fact("Signed", signed),
        fact("Pipeline", pipeline),
        // "active" and "draft" hold for nearly every node, so they say nothing here.
        word("Status", archived ? "Archived" : n.status !== "active" && n.status !== "draft" && n.status),
        word("Basis", n.assertion_status),
        word("Access", n.visibility === "internal" && "Internal"),
        fact("Access", n.visibility === "client" ? say("Not public") : null),
        sourceCount(n.sources?.length),
        fact("Checked", day(n.verified_date)),
      ],
      archived ? null : n.summary,
      n.assertion_status === "assumption" || n.assertion_status === "inferred",
      n.assertion_status ?? "",
    );
  }
  for (const c of payload.challenges) {
    put(
      c.id,
      [
        word("Priority", c.priority),
        word("Status", c.status),
        word("Origin", c.origin && (ORIGINS[c.origin] ?? c.origin)),
        word("Access", c.visibility === "internal" && "Internal"),
        fact("Access", c.visibility === "client" ? say("Not public") : null),
      ],
      c.description,
      c.status === "hypothesis",
      c.status,
    );
  }
  for (const t of payload.themes ?? []) {
    put(
      t.id,
      [fact("From", t.shift?.from, ""), fact("To", t.shift?.to, ""), fact("Groups", tn(t.signal_ids.length, "{n} signal", "{n} signals"))],
      t.relevance ?? t.summary,
    );
  }
  for (const q of payload.competency_questions ?? []) {
    put(q.id, [
      word("Category", q.category),
      fact(
        "Needs",
        q.min_verified_signals != null && tn(q.min_verified_signals, "{n} verified signal", "{n} verified signals"),
      ),
      fact("Up to", q.max_signal_age_days != null && tn(q.max_signal_age_days, "{n} day old", "{n} days old")),
    ]);
  }
  // The log is append-only, so group by metric to keep the latest reading + historical trajectory.
  const measuresByMetric = new Map<string, NonNullable<OrgGraphPayload["measures"]>>();
  for (const m of payload.measures ?? []) {
    const list = measuresByMetric.get(m.metric) ?? [];
    list.push(m);
    measuresByMetric.set(m.metric, list);
  }
  for (const [metric, list] of measuresByMetric) {
    const m = list[list.length - 1]!;
    const points = list.filter((x) => x.value !== null && x.status !== "needs_baseline");
    const delta = changeOf(seriesOf(payload, metric), m.unit) ?? undefined;
    const history =
      points.length >= 2
        ? points.map((p) => `${(p.as_of ?? "").slice(0, 7) || "?"}: ${numberText(p.value ?? 0)}`).join(" → ") + ` ${m.unit}`
        : undefined;
    put(
      `measure:${metric}`,
      [
        m.value === null ? word("Value", "No value yet", "") : fact("Value", `${numberText(m.value)} ${m.unit}`, ""),
        fact("Change", delta),
        named("About", m.node_id),
        word("Status", m.status === "estimated" && "Estimated"),
        dataFrom(m.source),
        fact("As of", day(m.as_of)),
      ],
      m.note,
    );
  }
  for (const t of payload.technologies) {
    put(
      t.tech_id,
      [
        word("Posture", t.posture),
        named("Owner", t.owner_node_id),
        fact("Readiness", typeof t.metric1 === "number" && say("TRL {n} of 9", { n: t.metric1 }), `TRL ${t.metric1}`),
        word("Relevance", t.relevance),
        fact("Collection", t.collection_label),
        word("Status", t.status !== "active" && t.status),
      ],
      t.org_context || t.canonical_summary,
    );
  }
  const ownHost = hostOf(payload.org?.url);
  for (const s of payload.signals) {
    const hosts = hostsOf(s.sources);
    // An organization's own page cannot prove that something happened outside it.
    const ownOnly =
      Boolean(ownHost) &&
      hosts.length > 0 &&
      hosts.every((h) => h === ownHost || h.endsWith(`.${ownHost}`));
    const from = hosts.length > 0 ? fact("From", hosts.join(", ")) : word("From", "No source", say("No source"));
    const check = ownOnly ? "Own source only" : sentenceCase(s.grounding);
    put(
      s.id,
      [
        word("Topic", s.pocket),
        fact("Date", day(s.observed_at) ?? say("Undated")),
        word("Check", check),
        from && { ...from, listed: hosts.length > 0 },
      ],
      s.summary,
      s.grounding !== "verified" || ownOnly,
      check,
    );
  }
  for (const u of payload.upcoming ?? []) {
    const hosts = hostsOf(u.sources);
    const from = fact("From", hosts.length > 0 && hosts.join(", "));
    put(u.id, [
      fact("Date", u.date),
      word("Status", u.status !== "expected" && u.status),
      from && { ...from, listed: hosts.length > 0 },
    ], u.why);
  }
  for (const b of payload.briefs ?? []) {
    put(b.id, [
      fact("Date", b.date),
      word("Status", b.status),
      fact("Approved by", [b.approved_by, b.approved_at?.slice(0, 10)].filter(Boolean).join(", ")),
    ], b.intro);
  }
  for (const i of payload.implications) {
    put(i.id, [
      word("Direction", i.direction),
      fact("Expected", say(horizonOf(i.time_horizon))),
      word("Confidence", i.confidence),
      word("Status", i.status),
    ]);
  }
  return map;
}

/** Facts the badge already states are left out: no value appears twice in one row. */
export const factsBeside = (facts: RowFact[] = [], badge = ""): RowFact[] =>
  facts.filter(({ text, label, value: own = text }) => {
    const value = label === "Owner" || label === "Signed" || label === "Pipeline" ? own : text;
    return !badge || (text !== badge && !badge.split(" · ").includes(value));
  });
