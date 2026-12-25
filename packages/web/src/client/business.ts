import type { License, Offer } from "./commercial";
import { isInDate, licenseIsFor, offerIsFor, offeringOf, same } from "./commercial";
import { numberText, t, tn } from "./i18n";
import { formatMoney } from "./node-facts";
import type { OrgGraphPayload } from "./payload";
import { type Point, seriesOf } from "./series";

type Live = NonNullable<OrgGraphPayload["starlings_live"]>;
export type Lead = NonNullable<Live["leads"]>[number];

/** A licence that ends within this many days needs a renewal now. */
export const SOON_DAYS = 90;
const RUNWAY = "cash_runway_months";
const MRR = "signals_mrr_eur";

/** One record on the Overview: what it is, why it is here and where to act on it */
export interface BusinessRow {
  /** Names the record, so one client can be in several lists */
  key: string;
  title: string;
  /** The item on the map that it belongs to */
  item: string | null;
  amount?: string | null;
  /** Why it is in this list */
  reason: string;
  /** What to do about it, when that is known */
  then?: string | null;
  warn?: boolean;
  /** A lead that is stuck: the one thing that has the warning colour */
  stuck?: boolean;
  /** A remark from the record itself */
  note?: string | null;
  /** The record in Starlings */
  href?: string;
  /** What was bought. Rows with another offering are never in one list without its name. */
  offering?: string;
}

/** What was sold as one offering */
export interface OfferingPart {
  title: string;
  value: string;
  rows: BusinessRow[];
}

export interface Stat {
  key: string;
  label: string;
  value: string;
  rows: BusinessRow[];
  /** The same number by offering, the largest first */
  parts?: OfferingPart[];
  /** Set when the number is an item of the map itself */
  itemId?: string;
  /** The same number in time, the last one is `value` */
  series?: Point[];
  /** The number itself is a warning */
  stuck?: boolean;
}

export interface Stage {
  label: string;
  /** What one block of the bar is */
  unit: "lead" | "licence";
  rows: BusinessRow[];
  total?: string;
}

export interface Business {
  asOf: string;
  /** When the records were read, 24-hour local time */
  at: string;
  stats: Stat[];
  needs: BusinessRow[];
  /** The pipeline by name: "Signals pipeline" */
  pipeline: string;
  stages: Stage[];
}

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** "€101,200", or "€7,500 + CHF 33,300" when the records are in more than one currency */
function sumOf(records: Array<{ amount?: number | null; currency?: string }>): string {
  const sums = new Map<string, number>();
  for (const r of records) sums.set(r.currency ?? "EUR", (sums.get(r.currency ?? "EUR") ?? 0) + (r.amount ?? 0));
  return [...sums].map(([c, n]) => formatMoney(n, c)).filter(Boolean).join(" + ") || t("None");
}

/** The licence that takes over when this one ends */
export const renewalOf = (l: License, all: License[]) =>
  l.ends_at
    ? all.find(
        (x) =>
          x.id !== l.id &&
          same(x.client_name, l.client_name) &&
          x.start_date &&
          Math.abs(daysBetween(l.ends_at!, x.start_date)) <= 31,
      )
    : undefined;

/** Why a lead is stuck, in words, or null when it moves. Starlings decides it (`leadStuck` there), never this app. */
export function stuckBecause(lead: Lead): string | null {
  const has = (reason: string) => lead.stuck?.includes(reason);
  const missing = has("no_owner")
    ? t(has("no_next_step") ? "No owner and no next step" : "No owner")
    : has("no_next_step") && t("No next step");
  return (
    [
      has("overdue") && t("Overdue since {date}", { date: lead.next_step_due ?? "" }),
      has("no_activity") && (lead.last_activity
          ? t("Nothing since {date}, and no date for the next step", { date: lead.last_activity })
          : t("No activity, and no date for the next step")),
      missing,
    ]
      .filter(Boolean)
      .join(". ") || null
  );
}

/**
 * How the organization itself is doing: money, what needs someone, and the pipeline. Null without
 * live records. "Today" is the day of those records, never the day of reading.
 */
export function businessOf(payload: OrgGraphPayload | null, nodeFor: (match: (n: { id: string; title?: string }) => boolean) => string | null): Business | null {
  const live = payload?.starlings_live;
  if (!live) return null;
  const today = live.synced_at.slice(0, 10);
  const link = (path: string) => (live.home ? `${live.home}/work/${path}` : undefined);

  const licenses = live.licenses ?? [];
  const inDate = licenses.filter((l) => isInDate(l, today));
  const ended = licenses.filter((l) => l.ends_at && l.ends_at < today && !renewalOf(l, licenses));
  const ending = inDate.filter(
    (l) => l.ends_at && daysBetween(today, l.ends_at) <= SOON_DAYS && !renewalOf(l, licenses),
  );
  const licenseRow = (l: License): BusinessRow => {
    const next = renewalOf(l, licenses);
    const isOver = Boolean(l.ends_at && l.ends_at < today);
    return {
      key: `licence:${l.id}`,
      title: l.client_name,
      item: nodeFor((n) => licenseIsFor(l, n)),
      amount: formatMoney(l.amount, l.currency),
      reason: isOver
        ? t("Ended {date}", { date: l.ends_at ?? "" })
        : next
          ? t("Renewed until {date}", { date: next.ends_at ?? "" })
          : l.ends_at
            ? t("Ends {date}", { date: l.ends_at })
            : t("No end date"),
      warn: isOver || ending.includes(l),
      offering: l.offering?.title,
      note: isOver || ending.includes(l) ? l.note : null,
      href: l.subject_id ? link(`organization/${l.subject_id}`) : undefined,
    };
  };

  // An offer whose deal already has a licence was accepted, whatever its status still says.
  const openOffers = (live.open_offers ?? []).filter(
    (o) =>
      (!o.valid_until || o.valid_until.slice(0, 10) >= today) &&
      !licenses.some((l) => l.lead_id && l.lead_id === o.lead_id && (l.start_date ?? "") >= (o.updated_at ?? "").slice(0, 10)),
  );
  const isOut = (o: Offer) => o.status === "sent" || o.status === "viewed";
  const out = openOffers.filter(isOut);
  const drafts = openOffers.filter((o) => o.status === "draft");
  const offerRow = (o: Offer): BusinessRow => ({
    key: `offer:${o.id}`,
    title: o.subject_title || o.title,
    item: nodeFor((n) => offerIsFor(o, n)),
    amount: formatMoney(o.total, o.currency),
    reason: [
      t(isOut(o) ? "Offer out, no answer yet" : "Offer not sent"),
      o.valid_until && t("valid until {date}", { date: o.valid_until.slice(0, 10) }),
    ].filter(Boolean).join(", "),
    warn: !isOut(o),
    note: o.subject_title ? o.title : null,
    href: link(`offers/${o.id}`),
  });

  const leads = (live.leads ?? []).filter((l) => l.category !== "lost");
  const open = leads.filter((l) => l.category === "open");
  const leadRow = (l: Lead): BusinessRow => {
    const stuck = l.category === "open" ? stuckBecause(l) : null;
    const next = l.next_step ? t("Next: {step}", { step: l.next_step }) : null;
    return {
      key: `lead:${l.id}`,
      title: l.client_name || l.title,
      item: nodeFor((n) => same(l.client_name, n.title)),
      reason: stuck ?? (next || t("Signed")),
      then: stuck ? next : null,
      warn: Boolean(stuck),
      stuck: Boolean(stuck),
      note: l.owner,
      href: link(`lead/${l.id}`),
    };
  };
  const stuck = open.filter((l) => stuckBecause(l));

  const licenceStat = (key: string, label: string, list: License[]): Stat => {
    const sorted = [...list].sort(byMoney);
    // Records synced before licences had an offering have nothing to split by.
    const parts = !list.some((l) => l.offering) ? [] : [...new Set(sorted.map(offeringOf))]
      .map((title) => ({ title, of: sorted.filter((l) => offeringOf(l) === title) }))
      .sort((a, b) => total(b.of) - total(a.of))
      .map(({ title, of }) => ({ title, value: sumOf(of), rows: of.map(licenseRow) }));
    return { key, label, value: sumOf(list), rows: sorted.map(licenseRow), parts };
  };
  const total = (list: License[]) => list.reduce((n, l) => n + (l.amount ?? 0), 0);
  const byMoney = (a: { amount?: number | null }, b: { amount?: number | null }) => (b.amount ?? 0) - (a.amount ?? 0);
  // Money first, the largest on top; then what is overdue, the longest on top.
  const needs = [
    ...[
      ...[...ended, ...ending].map((l) => ({ amount: l.amount, row: licenseRow(l) })),
      ...[...out, ...drafts].map((o) => ({ amount: o.total, row: offerRow(o) })),
    ].sort(byMoney).map((x) => x.row),
    ...[...stuck]
      .sort((a, b) => (a.next_step_due ?? "9999").localeCompare(b.next_step_due ?? "9999"))
      .map(leadRow),
  ];

  const runway = [...(payload.measures ?? [])].reverse().find((m) => m.metric === RUNWAY && m.value !== null);
  const mrr = seriesOf(payload, MRR);
  const stats: Stat[] = [
    ...(mrr.length > 0
      ? [{
          key: "mrr",
          label: t("Signals per month"),
          value: formatMoney(mrr[mrr.length - 1]!.value) ?? "€0",
          rows: [],
          itemId: `measure:${MRR}`,
          series: mrr,
        }]
      : []),
    ...(runway
      ? [{
          key: "runway",
          label: t("Cash runway"),
          value: `${numberText(runway.value ?? 0)} ${runway.unit}`,
          rows: [],
          itemId: `measure:${RUNWAY}`,
        }]
      : []),
    licenceStat("signed", t("Signed per year, in date"), inDate),
    licenceStat("ended", t("Ended, not renewed"), ended),
    licenceStat("ending", t("Ends within {n} days", { n: SOON_DAYS }), ending),
    { key: "out", label: t("Offers out"), value: sumOf(out.map((o) => ({ amount: o.total, currency: o.currency }))), rows: out.map(offerRow) },
    ...(live.leads
      ? [{ key: "stuck", label: t("Leads that are stuck"), value: t("{n} of {all}", { n: stuck.length, all: open.length }), rows: stuck.map(leadRow), stuck: stuck.length > 0 }]
      : []),
  ];

  const order = Object.keys(live.funnel?.stages ?? {});
  const labels = [...new Set([...order, ...leads.map((l) => l.stage)])];
  const stages: Stage[] = labels
    .map((label) => ({ label, unit: "lead" as const, rows: leads.filter((l) => l.stage === label).map(leadRow) }))
    .filter((s) => s.rows.length > 0);
  // A pipeline ends in the clients of what it sells. Who bought something else did not come through it.
  const won = inDate.filter((l) => l.offering && l.offering.id === live.funnel?.offering?.id);
  if (stages.length > 0 && won.length > 0) {
    stages.push({
      label: t("Client"),
      unit: "licence",
      rows: [...won].sort(byMoney).map((l) => ({ ...licenseRow(l), offering: undefined })),
      total: sumOf(won),
    });
  }
  const read = new Date(live.synced_at);
  const at = `${String(read.getHours()).padStart(2, "0")}:${String(read.getMinutes()).padStart(2, "0")}`;
  return { asOf: today, at, stats, needs, pipeline: live.funnel?.pipeline_label ? t("{name} pipeline", { name: live.funnel.pipeline_label }) : t("Pipeline"), stages };
}
