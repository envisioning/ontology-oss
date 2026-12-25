/**
 * The welcome: what a first visitor sees before the whole map. One rule for every organization, from its
 * data only: nobody writes or picks it, so it is as new as the data. No React, no window at the top level.
 */
import { MAP } from "./address";
import { t } from "./i18n";
import type { Ref } from "./node-facts";
import type { OrgGraphPayload } from "./payload";
import { verbOf } from "./relations";
import { withoutTag } from "./search-index";

/** At most this many changes play, items light up for one change, and topics stand on the first page */
export const MAX_CHANGES = 3;
export const MAX_TOUCHED = 4;
export const MAX_TOPICS = 3;
/** The look inside: this many layers, and items in each */
export const MAX_INSIDE = 2;
export const MAX_ITEMS = 3;
/** The market is what lies outside, so the look inside leaves it out */
const OUTSIDE_LAYER = "ecosystem";
/** Playing again takes other changes, from this many of the strongest */
const POOL = 15;
/** After this many days a change counts for half */
const HALF_LIFE_DAYS = 120;
/** A reader who comes back after this many days sees what is new since then */
export const AWAY_DAYS = 7;
const DAY = 86_400_000;
/** A change that answers a question the organization asked itself, one that we ask, and one that answers none */
const ANSWERS = { theirs: 2, ours: 1, none: 0.3 };
/** How sure we are of what it means here */
const SURE: Record<string, number> = { high: 1.3, medium: 1, low: 0.6 };

export interface TouchedItem extends Ref {
  color: string;
  layer: string;
}

export interface WelcomeChange {
  id: string;
  date: string;
  title: string;
  /** What happened */
  happened: string;
  /** What it means here */
  line?: string;
  source?: { host: string; href: string };
  photo?: Signal["photo"];
  /** The parts it reaches, with what becomes different for each */
  touches: Array<TouchedItem & { change?: string }>;
}

/** A look inside one layer: a few of its items, each with one of its links */
export interface WelcomeInside {
  layer: string;
  items: Array<TouchedItem & { summary: string; link?: { verb: string; to: TouchedItem } }>;
}

export interface Welcome {
  /** Two layers to look into before anything comes from outside: the top one, then the one the changes reach most. */
  inside: WelcomeInside[];
  /** What plays on the map, strongest first. Empty when the map has no changes yet. */
  changes: WelcomeChange[];
  /** What the map is about: the topics with the newest changes first, then its questions */
  topics: Array<{ id: string; title: string }>;
}

type Signal = OrgGraphPayload["signals"][number];
const LAYER_ORDER = ["intent", "human", "capabilities", "resources", "customers", "ecosystem"] as const;
const sum = (ns: number[]) => ns.reduce((a, n) => a + n, 0);

/** "news.example.co.uk" and "www.example.co.uk" are one publisher. */
const SECOND_LEVEL = new Set(["co", "com", "gov", "gob", "org", "net", "edu", "ac", "or"]);
const publisher = (url?: string): string | null => {
  try {
    const parts = new URL(url ?? "").hostname.toLowerCase().split(".");
    return parts.slice(SECOND_LEVEL.has(parts.at(-2) ?? "") ? -3 : -2).join(".");
  } catch {
    return null;
  }
};

/** Milliseconds of "2026-12-14", "2026-12" or "2026-Q2"; the start of the period. */
const timeOf = (date?: string): number => {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(date ?? "");
  const at = Date.parse(quarter ? `${quarter[1]}-${String(Number(quarter[2]) * 3 - 2).padStart(2, "0")}` : (date ?? "").slice(0, 10));
  return Number.isNaN(at) ? 0 : at;
};

/**
 * The changes to play. Only what others published: an organization knows its own news. Its own counts only
 * when the map has nothing else. What answers a question of the organization comes first, then what we are
 * sure of, then what is new, and no two on the same question if there is a choice.
 */
export function buildWelcome(
  payload: OrgGraphPayload | null,
  look: (id: string) => { title: string; color: string; layer: string } | null,
  host: (url?: string) => string | undefined,
  {
    played = [],
    only,
  }: {
    /** Already shown to this reader: others go first */
    played?: readonly string[];
    /** Leaves out the rest, such as everything before the last visit */
    only?: (s: Signal) => boolean;
  } = {},
): Welcome | null {
  if (!payload) return null;
  const implications = payload.implications ?? [];
  const home = publisher(payload.org?.url);
  const theirs = new Set((payload.challenges ?? []).filter((c) => c.origin === "internal_context").map((c) => c.id));
  const now = Date.parse(payload.built_at ?? "") || Math.max(0, ...payload.signals.map((s) => timeOf(s.observed_at)));

  const candidates = payload.signals.flatMap((signal) => {
    const own = implications.filter((i) => i.signal_id === signal.id);
    const ids = new Set([
      ...(signal.target_node_ids ?? []),
      ...own.flatMap((i) => [...(i.target_node_ids ?? []), ...(i.challenge_id ? [i.challenge_id] : [])]),
      ...(signal.tech_ids ?? []),
    ]);
    const all = [...ids].flatMap((id) => {
      const it = look(id);
      return it ? [{ id, ...it }] : [];
    });
    if (all.length === 0) return [];
    // One item of every layer first, so the change is seen to travel.
    const firsts = all.filter((x, i) => all.findIndex((y) => y.layer === x.layer) === i);
    const touches = [...firsts, ...all.filter((x) => !firsts.includes(x))].slice(0, MAX_TOUCHED);
    // The line that plays is the one that answers a question, theirs before ours, and then the surest.
    const answers = (i: (typeof own)[number]) => (!i.challenge_id ? ANSWERS.none : theirs.has(i.challenge_id) ? ANSWERS.theirs : ANSWERS.ours);
    const strength = (i: (typeof own)[number]) => answers(i) * (SURE[i.confidence ?? ""] ?? 1);
    const meaning = [...own].sort((a, b) => strength(b) - strength(a))[0];
    const age = Math.max(0, now - timeOf(signal.observed_at)) / DAY;
    return [
      {
        signal,
        touches,
        meaning,
        outside: !home || !(signal.sources ?? []).some((x) => publisher(x.url) === home),
        challenges: own.map((i) => i.challenge_id).filter(Boolean),
        score:
          0.5 ** (age / HALF_LIFE_DAYS) *
          (1 + 0.1 * firsts.length) *
          (meaning ? strength(meaning) : 0.1) *
          (signal.grounding === "verified" ? 1.2 : 1),
      },
    ];
  });
  type Candidate = (typeof candidates)[number];
  const ranked = candidates.sort((a, b) => b.score - a.score || (a.signal.id < b.signal.id ? -1 : 1));
  const outside = ranked.filter((c) => c.outside);
  const pool = (outside.length > 0 ? outside : ranked).filter((c) => !only || only(c.signal)).slice(0, POOL);

  const picked: Candidate[] = [];
  const sourceOf = (c: Candidate) => publisher(c.signal.sources?.[0]?.url);
  const worth = (c: Candidate) =>
    c.score *
    (played.includes(c.signal.id) ? 0.001 : 1) *
    picked.reduce(
      (w, p) =>
        w *
        (p.challenges.some((x) => c.challenges.includes(x)) ? 0.5 : 1) *
        (sourceOf(p) === sourceOf(c) ? 0.7 : 1) *
        (p.touches[0]?.id === c.touches[0]?.id ? 0.7 : 1),
      1,
    );
  while (picked.length < MAX_CHANGES) {
    const next = pool.filter((c) => !picked.includes(c)).sort((a, b) => worth(b) - worth(a))[0];
    if (!next) break;
    picked.push(next);
  }

  // What the map is about: first what something new happened to, then the open questions.
  const newestFor = (id: string, targets: readonly string[] = []) =>
    candidates.filter((c) => c.challenges.includes(id) || (c.signal.target_node_ids ?? []).some((x) => targets.includes(x))).sort((a, b) => timeOf(b.signal.observed_at) - timeOf(a.signal.observed_at))[0]
      ?.signal;
  const topics = [
    ...(payload.challenges ?? [])
      .map((c) => ({ id: c.id, title: c.title, signal: newestFor(c.id, c.target_node_ids) }))
      .sort((a, b) => timeOf(b.signal?.observed_at) - timeOf(a.signal?.observed_at)),
    ...(payload.competency_questions ?? []).map((q) => ({ id: q.id, title: q.question })),
  ]
    .filter((c) => look(c.id))
    .slice(0, MAX_TOPICS)
    .map(({ id, title }) => ({ id, title }));

  // What is inside: the items the changes will reach, then the ones with the most links.
  const reached = new Set(picked.flatMap((c) => c.touches.map((x) => x.id)));
  const links = (payload.company_map?.links ?? []).flatMap((l) => {
    const from = l.from ?? l.source;
    const to = l.to ?? l.target;
    return from && to && l.kind && l.kind !== "part_of" ? [{ from, to, kind: l.kind }] : [];
  });
  // Goals and challenges are not nodes of the company map, and without them the top layer has nothing to show.
  // What a change does to one also reaches the parts it names, so those are its links.
  const goals = (payload.challenges ?? []).map((c) => ({
    id: c.id,
    summary: c.description,
    links: [
      ...(c.target_node_ids ?? []).map((id) => ({ other: id, verb: verbOf("advances", true) })),
      ...implications.filter((i) => i.challenge_id === c.id).flatMap((i) => (i.target_node_ids ?? []).map((id) => ({ other: id, verb: verbOf("affects", false) }))),
    ],
  }));
  const parts = (payload.company_map?.nodes ?? []).map((n) => ({
    id: n.id,
    summary: n.summary,
    links: links.flatMap((l) => {
      const other = l.from === n.id ? l.to : l.to === n.id ? l.from : null;
      return other ? [{ other, verb: verbOf(l.kind, l.to === n.id) }] : [];
    }),
  }));
  const items = [...goals, ...parts].flatMap(({ id, summary, links: all }) => {
    const it = look(id);
    if (!it || !it.layer || it.layer === OUTSIDE_LAYER || !summary) return [];
    const own = all.flatMap(({ other, verb }) => {
      const at = look(other);
      return at ? [{ verb, to: { id: other, ...at } }] : [];
    });
    // A link to another layer says more than one to a neighbour.
    const link = own.find((l) => l.to.layer !== it.layer && l.to.layer !== OUTSIDE_LAYER) ?? own.find((l) => l.to.layer !== it.layer) ?? own[0];
    return [{ id, ...it, summary, link, weight: (reached.has(id) ? 100 : 0) + own.length }];
  });
  items.sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1));
  const rich = LAYER_ORDER.map((layer) => ({ layer, items: items.filter((x) => x.layer === layer).slice(0, MAX_ITEMS) })).filter((x) => x.items.length > 1);
  // The page before it goes down the layers, so the look inside starts at the top one. Then comes the fullest below it.
  const below = rich.slice(1).sort((a, b) => sum(b.items.map((x) => x.weight)) - sum(a.items.map((x) => x.weight)));
  const inside = [...rich.slice(0, 1), ...below.slice(0, MAX_INSIDE - 1)].map(({ layer, items: own }) => ({
    layer,
    items: own.map(({ weight: _, ...x }) => x),
  }));

  if (picked.length === 0 && topics.length === 0) return null;
  return {
    inside,
    changes: picked.map(({ signal, touches, meaning }) => {
      const page = (signal.sources ?? []).find((x) => host(x.url));
      // A part we can say nothing about is left out when there is something to say about others.
      const told = (meaning?.changes ?? []).flatMap(({ node_id, change }) => {
        const it = look(node_id);
        return it ? [{ id: node_id, ...it, change }] : [];
      });
      const reached = told.length > 0 ? told.slice(0, MAX_TOUCHED) : touches;
      return {
        id: signal.id,
        date: (signal.observed_at ?? "").slice(0, 10),
        title: signal.title,
        happened: signal.summary,
        line: meaning && withoutTag(meaning.impact_summary),
        source: page?.url ? { host: host(page.url) ?? "", href: page.url } : undefined,
        photo: signal.photo,
        touches: reached,
      };
    }),
    topics,
  };
}

/** Whether we may say that a map holds public knowledge only. */
export function publicOnly(payload: OrgGraphPayload | null): boolean {
  return (
    payload?.org?.sensitivity_policy === "public_only" &&
    !payload.starlings_live &&
    ![...(payload.company_map?.nodes ?? []), ...(payload.challenges ?? [])].some(
      (x) => x.visibility === "internal" || x.visibility === "client",
    )
  );
}

// A page only we can open: notes of a call, a mail, a file in our Drive
const OURS = /\/\/(notes\.granola\.ai|(mail|docs|drive)\.google\.com)\//;
const isPublicPage = (s: { url?: string }): boolean => !!s.url && !OURS.test(s.url);

/**
 * Whether something on the map was learned in a conversation. Only then we may say so.
 * `client` alone does not prove it: an item with a public page can be kept from the public too.
 */
export const fromTalks = (payload: OrgGraphPayload | null): boolean =>
  (payload?.challenges ?? []).some((c) => c.origin === "internal_context") ||
  [...(payload?.company_map?.nodes ?? []), ...(payload?.challenges ?? [])].some(
    (x) => x.visibility === "internal" || (x.visibility === "client" && !(x.sources ?? []).some(isPublicPage)),
  );

/** The public pages a map links to, each counted once */
export function pagesBehind(payload: OrgGraphPayload | null): number {
  const sources = [...(payload?.company_map?.nodes ?? []), ...(payload?.signals ?? [])].flatMap((x) => x.sources ?? []);
  return new Set(sources.flatMap((s) => (s.url && isPublicPage(s) ? [s.url.split("#")[0]] : []))).size;
}

// What this browser remembers of the welcome, per map
const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Storage can be off. Then the welcome shows once per page load, never in a loop.
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
};
const seenKey = (slug: string) => `ontology:tour-seen:${slug}`;
const playedKey = (slug: string) => `ontology:played:${slug}`;

/** Whether the welcome opens: once per visitor of a map, and always with `?tour` in the address. */
export function shouldTour(search: string, seen: boolean): boolean {
  return new URLSearchParams(search).has("tour") || !seen;
}
export const tourSeen = (slug: string): boolean => read(seenKey(slug)) !== null;
export const markTourSeen = (slug: string) => write(seenKey(slug), "1");

/** The changes this reader has seen play, newest last */
export const playedChanges = (slug: string): string[] => (read(playedKey(slug)) ?? "").split(" ").filter(Boolean);
export function markPlayed(slug: string, id: string) {
  // One less than the pool holds: the ones seen longest ago come back first.
  const next = [...playedChanges(slug).filter((x) => x !== id), id].slice(1 - POOL);
  write(playedKey(slug), next.join(" "));
}

/** Where "Fix this map" writes to. Set per deploy with VITE_CONTACT_EMAIL; without it there is no button. */
export function fixMapHref(
  orgName: string,
  email = import.meta.env.VITE_CONTACT_EMAIL ?? "",
): string | null {
  const to = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null;
  const subject = encodeURIComponent(t("Corrections to the {org} map", { org: orgName }));
  const body = encodeURIComponent(
    [
      t("What is wrong or out of date:"),
      "",
      t("What is missing:"),
      "",
      t("The change that matters most to us right now:"),
      "",
    ].join("\n"),
  );
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

const ASKED_KEY = "ontology:asked";
/** Whether this reader has pressed the next step before. Then a question does not offer it again. */
export const hasAsked = (): boolean => read(ASKED_KEY) === "1";
export const markAsked = () => write(ASKED_KEY, "1");

/**
 * Where "Walk through your map with us" goes: a page on envisioning.com that knows which map the visitor read,
 * from which place in the app and at which question, so the request in Core carries them. Set per deploy with
 * VITE_PILOT_URL; without it there is no button.
 */
export function bookingHref(
  orgName: string,
  from: "overview" | "question" | "invite" = "overview",
  question = "",
  url = import.meta.env.VITE_PILOT_URL ?? "",
  slug = MAP ?? "",
): string | null {
  const base = url.trim();
  if (!/^https:\/\/\S+$/.test(base)) return null;
  const params = new URLSearchParams({ org: orgName, from });
  if (/^[a-z0-9-]{1,60}$/.test(slug)) params.set("map", slug);
  if (question) params.set("q", question.slice(0, 300));
  return `${base}?${params.toString()}`;
}
