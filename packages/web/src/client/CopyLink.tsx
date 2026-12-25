import { Check, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { buzz } from "./haptics";
import { t } from "./i18n";
import type { OrgGraphPayload } from "./payload";

/** A small secondary button: at least 32px, 44px on touch through the floor in styles.css */
export const BUTTON_SMALL =
  "inline-flex min-h-[32px] items-center rounded border border-ink/15 px-2.5 text-xs font-semibold text-ink transition-colors hover:border-ink/40";

/** The public door of the map when it has one, else the map itself, with the item open. */
export function itemLink(payload: OrgGraphPayload | null, id: string): string {
  const token = payload?.org?.door?.token;
  if (token) {
    return `https://www.envisioning.com/map/for/${encodeURIComponent(token)}?item=${encodeURIComponent(id)}`;
  }
  return `${mapUrl(payload)}node/${encodeURIComponent(id)}`;
}

/** The address of this map, ending in a slash */
export function mapUrl(payload: OrgGraphPayload | null): string {
  if (typeof window === "undefined") return "";
  const base = import.meta.env.VITE_STATIC_MODE === "1" ? import.meta.env.BASE_URL : `/${payload?.slug ?? ""}/`;
  return `${window.location.origin}${base}`.replace(/([^:])\/{2,}/g, "$1/");
}

/** Copies a link and shows a check for a moment. */
export function CopyLink({ href }: { href: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const label = t(copied ? "Copied" : "Copy link");
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        navigator.clipboard
          ?.writeText(href)
          .then(() => {
            setCopied(true);
            buzz("done");
          })
          .catch(() => {});
      }}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-ink/15 text-ink/75 transition-colors hover:border-ink/40 hover:text-ink"
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
      <span className="sr-only" aria-live="polite">{label}</span>
    </button>
  );
}
