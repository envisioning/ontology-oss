import { Check, ChevronDown } from "lucide-react";
import { Fragment, type MouseEvent, useEffect, useId, useState } from "react";
import { MAP } from "./address";
import { t, uiLang } from "./i18n";
import { OrgSymbol } from "./Symbol";

interface MapLink {
  slug: string;
  path: string;
  name: string;
  symbol?: string | null;
  /** The name in other languages */
  names?: Record<string, string>;
  /** The kinds of map in the list, with a line between them. A demo is open to everyone. */
  group?: "private" | "ours" | "demo";
}

/** The maps this reader can switch to. The Worker decides (`switchTo` in `worker/maps.js`); the local dashboard has its own select. */
let asked: Promise<MapLink[]> | undefined;
const askMaps = (): Promise<MapLink[]> => {
  if (import.meta.env.VITE_STATIC_MODE !== "1") return Promise.resolve([]);
  asked ??= fetch(`${import.meta.env.BASE_URL}maps.json`, {
    headers: { accept: "application/json" },
  })
    .then(async (res) => (res.ok ? (((await res.json()) as { maps?: MapLink[] }).maps ?? []) : []))
    .catch(() => []);
  return asked;
};

/** The mark and name of the map. With other maps to go to, a button that lists them. */
export function MapSwitch({ name, symbol }: { name: string; symbol?: string }) {
  const [maps, setMaps] = useState<MapLink[]>([]);
  const id = useId();
  useEffect(() => {
    let gone = false;
    askMaps().then((list) => {
      if (!gone) setMaps(list);
    });
    return () => {
      gone = true;
    };
  }, []);

  if (!maps.some((m) => m.slug !== MAP)) {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <OrgSymbol svg={symbol} />
        <span className="truncate arrive max-md:whitespace-normal">{name}</span>
      </span>
    );
  }

  // Only among private maps does it say something that a map is a demo.
  const mixed = maps.some((m) => m.group !== "demo");

  // The list lies in the top layer, so it is placed under the button when that is pressed.
  const place = (e: MouseEvent<HTMLButtonElement>) => {
    const list = document.getElementById(id);
    const box = e.currentTarget.getBoundingClientRect();
    if (!list) return;
    // As wide as its class says, and never past the edge of a small screen
    const width = Math.min(320, window.innerWidth - 16);
    list.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - width - 8))}px`;
    list.style.top = `${box.bottom + 6}px`;
    list.style.maxHeight = `${window.innerHeight - box.bottom - 14}px`;
  };

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        onClick={place}
        className="-mx-2 flex min-h-10 min-w-0 md:min-h-9 items-center gap-2 rounded-md px-2 text-left hover:bg-ink/10"
      >
        <OrgSymbol svg={symbol} />
        <span className="truncate max-md:whitespace-normal">{name}</span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-ink/65" />
        <span className="sr-only">{t("Switch map")}</span>
      </button>
      <nav
        id={id}
        popover="auto"
        aria-label={t("Switch map")}
        // Escape closes this list only, not what is open on the map
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
        className="pop m-0 w-80 overflow-y-auto max-w-[calc(100vw-16px)] rounded-lg border border-ink/15 bg-raised p-1 text-sm font-medium text-ink shadow-xl"
      >
        {maps.map((m, i) => (
          <Fragment key={m.slug}>
            {i > 0 && m.group !== maps[i - 1]?.group && (
              <hr className="mx-2.5 my-1 border-ink/15" />
            )}
            <a
              href={m.path}
              aria-current={m.slug === MAP ? "page" : undefined}
              className="flex min-h-11 items-center gap-3 rounded-md px-2.5 py-1.5 leading-snug hover:bg-ink/10"
            >
              <OrgSymbol svg={m.symbol ?? undefined} />
              <span className="min-w-0 flex-1">{m.names?.[uiLang()] ?? m.name}</span>
              {mixed && m.group === "demo" && (
                <span className="shrink-0 text-xs font-normal text-ink/65">{t("Demo")}</span>
              )}
              {m.slug === MAP && <Check size={16} aria-hidden="true" className="shrink-0" />}
            </a>
          </Fragment>
        ))}
      </nav>
    </>
  );
}
