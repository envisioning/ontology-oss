/**
 * First-party interaction & upsell funnel tracking (`POST /<slug>/event`) plus session engagement gating
 * so inline upsell prompts appear sparingly (only after genuine exploration, and at most once per session).
 * Safe in Node/SSR: guards `window` and `sessionStorage`.
 */

export type EventKind =
  | "card_open"
  | "view_switch"
  | "search"
  | "cta_view"
  | "cta_click"
  | "fix_click"
  | "invite_sent"
  | "welcome_complete";

const OPENS_KEY = "ontology:session-opens";
const CTA_SHOWN_KEY = "ontology:inline-cta-shown";
const CTA_DISMISSED_KEY = "ontology:inline-cta-dismissed";

/** Minimum distinct card opens in this session before an inline upsell strip may appear. */
export const INLINE_CTA_MIN_OPENS = 3;

const readSession = (key: string): string | null => {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeSession = (key: string, value: string) => {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {}
};

/** Record a card open in this session and return the updated count of distinct opened cards. */
export function noteCardOpen(id: string): number {
  const raw = readSession(OPENS_KEY) ?? "";
  const ids = raw ? raw.split(" ").filter(Boolean) : [];
  if (!ids.includes(id)) {
    ids.push(id);
    writeSession(OPENS_KEY, ids.slice(-40).join(" "));
  }
  return ids.length;
}

export function sessionOpenCount(): number {
  const raw = readSession(OPENS_KEY) ?? "";
  return raw ? raw.split(" ").filter(Boolean).length : 0;
}

/** Which question id (if any) claimed the single inline CTA slot in this session. */
export const inlineCtaClaimedBy = (): string | null => readSession(CTA_SHOWN_KEY);
export const claimInlineCta = (id: string) => {
  if (!readSession(CTA_SHOWN_KEY)) writeSession(CTA_SHOWN_KEY, id);
};
export const isInlineCtaDismissed = (): boolean => readSession(CTA_DISMISSED_KEY) === "1";
export const dismissInlineCta = () => writeSession(CTA_DISMISSED_KEY, "1");

/**
 * Fire-and-forget POST to `/<slug>/event` on deployed static maps (`VITE_STATIC_MODE === "1"`).
 * Never sends PII, never blocks navigation, and stays silent in local dev.
 */
export function trackEvent(kind: EventKind, place?: string, target?: string) {
  if (typeof window === "undefined" || import.meta.env.VITE_STATIC_MODE !== "1") return;
  const url = `${import.meta.env.BASE_URL}event`;
  const payload = JSON.stringify({
    kind,
    ...(place ? { place: place.slice(0, 40) } : {}),
    ...(target ? { target: target.slice(0, 80) } : {}),
  });
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon(url, blob)) return;
    }
  } catch {}
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}
