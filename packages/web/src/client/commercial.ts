import type { OrgGraphPayload } from "./payload";
import { t } from "./i18n";
import { fold } from "./search-index";

/**
 * Licences and offers carry names, not node ids. Only the same name is a match: a partial match
 * once put one client's offer on seventeen unrelated items.
 */
export const same = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b) && fold(a ?? "").trim() === fold(b ?? "").trim();

interface Named {
  id: string;
  title?: string;
}

type Live = NonNullable<OrgGraphPayload["starlings_live"]>;
export type License = Live["licenses"][number];
export type Offer = Live["open_offers"][number];

export const licenseIsFor = (l: License, n: Named) =>
  l.subject_id === n.id || same(l.client_name, n.title) || same(l.subject_title, n.title);

export const offerIsFor = (o: Offer, n: Named) =>
  same(o.subject_title, n.title) || same(o.title, n.title);

export const leadsOf = (payload: OrgGraphPayload | null, n: Named) =>
  (payload?.starlings_live?.leads ?? []).filter((l) => l.category === "open" && same(l.client_name, n.title));

export const licensesOf = (payload: OrgGraphPayload | null, n: Named) =>
  (payload?.starlings_live?.licenses ?? []).filter((l) => licenseIsFor(l, n));

/** The licences sold as this offering */
export const soldAs = (payload: OrgGraphPayload | null, n: Named) =>
  (payload?.starlings_live?.licenses ?? []).filter((l) => l.offering?.id === n.id);

export const isInDate = (l: License, today: string) =>
  (l.start_date ?? "") <= today && (!l.ends_at || l.ends_at >= today);

/**
 * What an offering earns per year and from how many clients, by the Overview's own rule: a licence
 * that ended does not count. Null when no licence names it, so the map's number stands.
 */
export function soldInDate(payload: OrgGraphPayload | null, n: Named) {
  const sold = soldAs(payload, n);
  if (sold.length === 0) return null;
  const list = sold.filter((l) => isInDate(l, payload?.starlings_live?.synced_at.slice(0, 10) ?? ""));
  return {
    signed: list.reduce((sum, l) => sum + (l.amount ?? 0), 0),
    clients: new Set(list.map((l) => l.client_name)).size,
  };
}

/** What a licence is for. A licence alone says nothing: one gives access to Signals, another keeps a radar online. */
export const offeringOf = (l: License) => l.offering?.title ?? t("No offering named");

export const offersOf = (payload: OrgGraphPayload | null, n: Named) =>
  (payload?.starlings_live?.open_offers ?? []).filter((o) => offerIsFor(o, n));

/** Honest temporal label for a licence based on its term and renewal_status (falls back to Renews YYYY-MM). */
export function licenseTimeBadge(l: License): string | null {
  const ym = l.ends_at?.slice(0, 7);
  if (l.renewal_status === "at_risk") return ym ? `${t("At risk")} · ${ym}` : t("At risk");
  if (l.renewal_status === "renewing") return ym ? `${t("Renewing")} · ${ym}` : t("Renewing");
  if (l.term === "evergreen") return t("Ongoing");
  if (l.term === "fixed" || l.renewal_status === "ending") return ym ? t("Ends {date}", { date: ym }) : t("Fixed-term");
  return ym ? t("Renews {date}", { date: ym }) : null;
}
