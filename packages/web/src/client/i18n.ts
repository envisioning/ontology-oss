import { DE } from "./lang/de";
import { ET } from "./lang/et";
import { NL } from "./lang/nl";
import { PT } from "./lang/pt";
import type { OrgGraphPayload } from "./payload";

export type UiLang = "en" | "de" | "et" | "nl" | "pt";

export const UI_LANGS: ReadonlyArray<{ id: UiLang; name: string }> = [
  { id: "en", name: "English" },
  { id: "de", name: "Deutsch" },
  { id: "et", name: "Eesti" },
  { id: "nl", name: "Nederlands" },
  { id: "pt", name: "Português" },
];
const WORDS: Partial<Record<UiLang, Record<string, string>>> = { de: DE, et: ET, nl: NL, pt: PT };

/** The map's own language (`language` in its `org.json`) when it has one, then English. It opens in the first: `opens_in` puts English there. */
export function langsOf(payload?: OrgGraphPayload | null): UiLang[] {
  const own = UI_LANGS.find((l) => l.id === payload?.org?.language)?.id;
  if (!own || own === "en") return ["en"];
  return payload?.org?.opens_in === "en" ? ["en", own] : [own, "en"];
}

const choiceKey = (slug: string) => `ontology:lang:${slug}`;
/** `?lang=et` in the link that opened the app. Read once: the address loses it at the first move. */
let asked = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("lang");

export function chooseLang(slug: string, lang: UiLang) {
  asked = lang;
  try {
    window.localStorage.setItem(choiceKey(slug), lang);
  } catch {
    // Storage off: the choice holds until the page closes.
  }
}

/** A map opens in the first of its languages. The other is on for a reader who chose it on this map, or whose link asks for it. The build draws the page by the same rule. */
export function detectLang(payload?: OrgGraphPayload | null): UiLang {
  const offered = langsOf(payload);
  if (!payload || typeof window === "undefined") return offered[0] ?? "en";
  let kept: string | null = null;
  try {
    kept = window.localStorage.getItem(choiceKey(payload.slug));
  } catch {
    // Storage off: the language of the map.
  }
  return offered.find((l) => l === (asked ?? kept)) ?? offered[0] ?? "en";
}

/** The language on screen. `App` sets it before anything under it draws, and draws all of it again on a change. */
let current: UiLang = "en";
export const setUiLang = (lang: UiLang) => {
  current = lang;
};
export const uiLang = () => current;

/**
 * Interface text in the language on screen; `{name}` takes a value. Only for what is shown: keys, shelves
 * and comparisons in the code stay English.
 */
export function t(text: string, vars?: Record<string, string | number>): string {
  const out = WORDS[current]?.[text] ?? text;
  return vars ? out.replace(/\{(\w+)\}/g, (all, k: string) => String(vars[k] ?? all)) : out;
}

/** A value as the reader writes it: "373,752", "2.57". Four digits stay together. */
export const numberText = (n: number) =>
  Math.abs(n) < 10_000 && uiLang() === "en" ? String(n) : n.toLocaleString(uiLang(), { maximumFractionDigits: 6, useGrouping: Math.abs(n) >= 10_000 });

/** A count with its noun: `tn(3, "{n} item", "{n} items")` */
export const tn = (n: number, one: string, many: string) => t(n === 1 ? one : many, { n });

/**
 * Words before a list of names: "Upgrades A, B". Estonian would have to inflect the names, so in the other
 * languages a colon stands between: "Täiustab: A, B".
 */
export const lead = (text: string) => (current === "en" ? text : `${t(text)}:`);

/** The org's own texts in the language on screen, from `translations/<lang>.json` in its repo. Sources stay as published. */
export function inLang(payload: OrgGraphPayload | null, lang: UiLang): OrgGraphPayload | null {
  const words = payload?.translations?.[lang];
  if (!payload || !words) return payload;
  const walk = (v: unknown, key = ""): unknown => {
    if (typeof v === "string" && key !== "shelf") return Object.hasOwn(words, v) ? words[v] : v;
    if (key === "shelf" || key === "sources" || key === "translations" || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => walk(x));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
  };
  return walk(payload) as OrgGraphPayload;
}
