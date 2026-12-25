import { LOW_TOP, trackOf } from "@signals-ontology/core/track";
import { viewHref } from "./address";
import { t } from "./i18n";
import type { OrgGraphPayload } from "./payload";
import { Trend } from "./Trend";
import { momentOf } from "./time";

type Payload = OrgGraphPayload | null | undefined;

/** The page that tells what is new, for people who do not know the map. A draft shows only to who can open the map. */
export function newsOf(payload: Payload, signalId?: string) {
  const view = payload?.views?.find((v) => !v.draft) ?? payload?.views?.[0];
  if (!payload || !view) return null;
  const root = viewHref(payload.slug, view.name, view.draft);
  const slice = signalId ? view.slices.find((s) => s.id && s.changes.some((c) => c.signal_id === signalId)) : undefined;
  if (signalId && !slice) return null;
  const rising = (view.strength?.tracks ?? []).filter((x) => x.trend === "rising").map((x) => x.name);
  return { href: slice ? `${root}/${slice.id}` : root, title: slice?.title ?? view.title, intro: view.intro, language: view.language, rising };
}

/** The sections of that page, each with the signals it tells about. The list of signals has the same ones as a filter. */
export function sectionsOf(payload: Payload) {
  const news = newsOf(payload);
  const view = payload?.views?.find((v) => !v.draft) ?? payload?.views?.[0];
  if (!news || !view) return [];
  return view.slices.flatMap((s) => {
    const ids = new Set(s.changes.flatMap((c) => c.signal_id ?? []));
    return s.id && ids.size > 0 ? [{ id: s.id, name: s.short ?? s.title, title: s.title, href: `${news.href}/${s.id}`, language: view.language, ids }] : [];
  });
}

/** From the list of signals to the same signals as a page to read or to send on. It follows the chosen section. */
export function ReadAsPage({ payload, section }: { payload: Payload; section?: ReturnType<typeof sectionsOf>[number] }) {
  const news = newsOf(payload);
  if (!news) return null;
  const { href, title, language } = section ?? news;
  return (
    <a href={href} className="block rounded-lg bg-ink px-4 py-3 text-on-ink transition-colors hover:bg-ink/90">
      <span className="flex items-baseline justify-between gap-3 text-sm font-semibold leading-snug">
        {t("Read as a page")}
        <span aria-hidden="true">→</span>
      </span>
      <span lang={language} className="mt-0.5 block text-xs leading-snug">
        {title}
      </span>
    </a>
  );
}

/** The way from the map to that page. Shows nothing on a map without one. */
export function WhatsNew({ payload, className = "" }: { payload: Payload; className?: string }) {
  const news = newsOf(payload);
  if (!news) return null;
  return (
    <a href={news.href} className={`block rounded-lg bg-ink px-4 py-3 text-on-ink transition-colors hover:bg-ink/90 ${className}`}>
      <span className="flex items-baseline justify-between gap-3 text-sm font-semibold leading-snug">
        {t("See what is new")}
        <span aria-hidden="true">→</span>
      </span>
      <span lang={news.language} className="mt-0.5 block text-xs leading-snug">
        {news.rising.length > 0 ? news.rising.slice(0, 4).join(" · ") : news.intro}
      </span>
    </a>
  );
}

const TREND = {
  rising: () => t("Gaining strength"),
  steady: () => t("Steady"),
  falling: () => t("Losing strength"),
  few: () => t("Too few stories to say"),
};

/** The subject of a signal in the news of the last year and a half. The line is of the subject, so it says its name. */
export function InTheNews({ payload, signalId, color, labels = false }: { payload: Payload; signalId: string; color: string; labels?: boolean }) {
  const view = payload?.views?.find((v) => v.strength);
  const strength = view?.strength;
  const track = trackOf(signalId, strength?.tracks);
  const steps = strength?.intake?.steps;
  if (!track || steps?.length !== track.series.length) return null;
  const points = track.series.flatMap((value, i) => {
    const date = steps[i]!.from;
    const at = momentOf(date);
    return at === null ? [] : [{ value, date, at }];
  });
  const says = (
    <span>
      {t("Subject")}:{" "}
      <span lang={view?.language} className="font-semibold text-ink">
        {track.name}
      </span>{" "}
      · {TREND[track.trend]()}
    </span>
  );
  // In a list it is one quiet row: the words, and a small line at the end, at the same place in every card.
  if (!labels) {
    return (
      <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-ink/10 pt-2">
        {says}
        <span className="w-24 shrink-0">
          <Trend points={points} color={color} high={LOW_TOP} />
        </span>
      </div>
    );
  }
  return (
    <div className="text-xs leading-snug text-ink/75">
      {says}
      <Trend points={points} color={color} labels high={LOW_TOP} />
      <p className="mt-2">
        {t("{n} stories in half a year, {before} a year before. The line: stories for every 10,000 in the field of this map.", {
          n: track.recent,
          before: track.before,
        })}
      </p>
    </div>
  );
}
