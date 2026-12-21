import { soldInDate } from "./commercial";
import type { OrgGraphPayload } from "./payload";
import { sentenceCase } from "./search-index";

export interface Fact {
  /** Left out of the table when empty: the item's page shows it another way */
  label: string;
  value: string;
  /** The item the value names */
  ref?: Ref;
  /** Pages on the web the value names */
  links?: Array<{ title: string; href: string }>;
}

/** Another item, by name */
export interface Ref {
  id: string;
  title: string;
}

export interface RowFact {
  /** Ends with the title of `ref`, when it names an item */
  text: string;
  ref?: Ref;
}

export interface NodeFacts {
  /** Short metadata for a row, most useful first: "High relevance", "Checked 2026-12-19" */
  facts: RowFact[];
  /** The same metadata as label and value, for the item's own page */
  table: Fact[];
  /** Why it matters, in one or two lines */
  summary?: string;
  /** Why it still needs checking: "Assumption". Not set when it was observed or has no status. */
  unproven?: string;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const day = (d?: string | null) => d?.slice(0, 10);

const SYMBOLS: Record<string, string> = { EUR: "€", GBP: "£", USD: "$", BRL: "R$" };

export function formatMoney(amount: number | null | undefined, currency = "EUR"): string | null {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;
  const code = currency.toUpperCase();
  const symbol = SYMBOLS[code] ?? `${code} `;
  if (amount >= 1000) {
    const k = amount / 1000;
    return `${symbol}${k >= 100 ? Math.round(k) : Number(k.toFixed(1))}k`;
  }
  return `${symbol}${Math.round(amount)}`;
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

const HORIZONS: Record<string, string> = {
  "0-12m": "Within 12 months",
  "1-3y": "In 1 to 3 years",
  "3-5y": "In 3 to 5 years",
  "5y+": "In more than 5 years",
};
export const horizonOf = (code: string) => HORIZONS[code] ?? code;

const ORIGINS: Record<string, string> = {
  outside_in: "From public sources",
  internal_context: "From the team",
};

/** The metadata every view shows for an item, so no view shows less than another. */
export function buildFacts(payload: OrgGraphPayload | null): Map<string, NodeFacts> {
  const map = new Map<string, NodeFacts>();
  if (!payload) return map;
  const nodes = payload.company_map?.nodes ?? [];
  const titles = new Map(nodes.map((n) => [n.id, n.title || n.id]));
  type Entry = (Fact & { row: string }) | null;
  /** `row` is how it reads without its label beside it. No value, no fact. */
  const fact = (label: string, value?: string | null | false, row?: string): Entry =>
    value ? { label, value, row: row ?? `${label} ${value}` } : null;
  /** A value that is the name of an item. Without that item on the map it is plain text. */
  const named = (label: string, id?: string | null, title?: string | null): Entry => {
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
      facts: known.filter((e) => e.row).map((e) => ({ text: e.row, ref: e.ref })),
      table: known.filter((e) => e.label).map(({ row: _, ...f }) => f),
      summary: summary || undefined,
      unproven: unproven ? sentenceCase(status) : undefined,
    });
  };
  const sourceCount = (n = 0) => fact("", n > 0 && plural(n, "source"), plural(n, "source"));
  const alone = (label: string, value?: string | null | false) => fact(label, value, value || "");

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
        alone(
          "Status",
          archived
            ? "Archived"
            : n.status && n.status !== "active" && n.status !== "draft" && sentenceCase(n.status),
        ),
        alone("Basis", n.assertion_status && sentenceCase(n.assertion_status)),
        alone("Access", n.visibility === "internal" && "Internal"),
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
        fact("Priority", sentenceCase(c.priority), `${sentenceCase(c.priority)} priority`),
        alone("Status", sentenceCase(c.status)),
        alone("Origin", c.origin && (ORIGINS[c.origin] ?? sentenceCase(c.origin))),
      ],
      c.description,
      c.status === "hypothesis",
      c.status,
    );
  }
  for (const t of payload.themes ?? []) {
    put(
      t.id,
      [fact("From", t.shift?.from, ""), fact("To", t.shift?.to, ""), fact("Groups", plural(t.signal_ids.length, "signal"))],
      t.relevance ?? t.summary,
    );
  }
  for (const q of payload.competency_questions ?? []) {
    put(q.id, [
      alone("Category", sentenceCase(q.category)),
      fact(
        "Needs",
        q.min_verified_signals != null && plural(q.min_verified_signals, "verified signal"),
      ),
      fact("Up to", q.max_signal_age_days != null && `${plural(q.max_signal_age_days, "day")} old`),
    ]);
  }
  // The log is append-only, so the last row per metric is the current one.
  for (const m of payload.measures ?? []) {
    put(
      `measure:${m.metric}`,
      [
        fact("Value", m.value === null ? "No value yet" : `${m.value} ${m.unit}`, ""),
        named("About", m.node_id),
        alone("Status", m.status === "estimated" && "Estimated"),
        fact("Data", m.source && sentenceCase(m.source), m.source ? `${sentenceCase(m.source)} data` : ""),
        fact("As of", day(m.as_of)),
      ],
      m.note,
    );
  }
  for (const t of payload.technologies) {
    put(
      t.tech_id,
      [
        alone("Posture", t.posture && sentenceCase(t.posture)),
        named("Owner", t.owner_node_id),
        fact("Readiness", typeof t.metric1 === "number" && `TRL ${t.metric1} of 9`, `TRL ${t.metric1}`),
        fact("Relevance", sentenceCase(t.relevance), `${sentenceCase(t.relevance)} relevance`),
        alone("Collection", t.collection_label),
        alone("Status", t.status !== "active" && sentenceCase(t.status)),
      ],
      t.org_context || t.canonical_summary,
    );
  }
  const ownHost = hostOf(payload.org?.url);
  for (const s of payload.signals) {
    const hosts = [...new Set((s.sources ?? []).map((x) => hostOf(x.url) ?? ""))].filter(Boolean);
    // An organization's own page cannot prove that something happened outside it.
    const ownOnly =
      Boolean(ownHost) &&
      hosts.length > 0 &&
      hosts.every((h) => h === ownHost || h.endsWith(`.${ownHost}`));
    const from = fact("From", hosts.length > 0 ? hosts.join(", ") : "No source", hosts.length > 0 ? undefined : "No source");
    const links = hosts.map((h) => ({ title: h, href: (s.sources ?? []).find((x) => hostOf(x.url) === h)?.url ?? "" }));
    const check = ownOnly ? "Own source only" : sentenceCase(s.grounding);
    put(
      s.id,
      [
        alone("Topic", s.pocket && sentenceCase(s.pocket)),
        alone("Date", day(s.observed_at) ?? "Undated"),
        alone("Check", check),
        from && { ...from, links },
      ],
      s.summary,
      s.grounding !== "verified" || ownOnly,
      check,
    );
  }
  for (const i of payload.implications) {
    put(i.id, [
      alone("Direction", sentenceCase(i.direction)),
      alone("Expected", horizonOf(i.time_horizon)),
      fact("Confidence", sentenceCase(i.confidence), `${sentenceCase(i.confidence)} confidence`),
      alone("Status", i.status && sentenceCase(i.status)),
    ]);
  }
  return map;
}

/** Facts the badge already states are left out: no value appears twice in one row. */
export const factsBeside = (facts: RowFact[] = [], badge = ""): RowFact[] =>
  facts.filter(({ text: f }) => {
    const value = f.replace(/^(Owner|Signed|Pipeline) /, "");
    return !badge || (f !== badge && !badge.split(" · ").includes(value));
  });
