import { useState } from "react";
import { t } from "./i18n";
import { hostOf } from "./node-facts";
import type { SignalPhoto } from "./payload";

const LIVE = import.meta.env.VITE_STATIC_MODE === "1";
/** Through our own Worker, which makes it small, so the newsroom does not learn who reads the map */
const srcOf = (photo: SignalPhoto) => (LIVE ? `${import.meta.env.BASE_URL}photo/${photo.key}` : photo.url);

/** The photo of a signal with the page it comes from. A signal without one, or one that does not load, shows nothing.
 * In the welcome no name is a link, and the credit is left out when the page names that site already (`under`). */
export function Photo({ photo, under, className = "" }: { photo?: SignalPhoto; under?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!photo || failed) return null;
  const host = hostOf(photo.page);
  return (
    <figure className={className}>
      <img src={srcOf(photo)} alt="" decoding="async" onError={() => setFailed(true)} className="aspect-video w-full rounded-lg bg-ink/10 object-cover" />
      {host !== under && (
        <figcaption className="mt-1 text-[11px] leading-snug text-ink/65">
          {t("Image")}:{" "}
          {under === undefined ? (
            <a href={photo.page} target="_blank" rel="noreferrer noopener" className="name">
              {host}
            </a>
          ) : (
            host
          )}
        </figcaption>
      )}
    </figure>
  );
}

/** The same photo, small, beside the words of its signal in a list */
export function Thumb({ photo }: { photo?: SignalPhoto }) {
  const [failed, setFailed] = useState(false);
  if (!photo || failed) return null;
  return <img src={srcOf(photo)} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-[72px] w-24 shrink-0 rounded-md bg-ink/10 object-cover" />;
}
