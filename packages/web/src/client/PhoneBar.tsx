import { House, Layers, MessageCircle, Network, Rss, Search } from "lucide-react";
import { useRef } from "react";
import { Dot } from "./Dot";
import { Tick } from "./haptics";
import { t } from "./i18n";
import type { Model } from "./model";
import { type Nav, openList, showMap } from "./nav";
import { shelfName } from "./shelves";

type Go = (move: (nav: Nav) => Nav) => void;

/** @words */
const LISTS = [
  ["overview", "Overview", House],
  ["map", "Layers", Layers],
  ["signals", "Signals", Rss],
] as const;

const LOOK = "relative transition-colors flex-1 min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium";

/** The four screens of the phone, the search and the questions, in reach of the thumb. Wider screens have tabs and a top bar. */
export function PhoneBar({
  nav,
  go,
  onSearch,
  onAsk,
}: {
  nav: Nav;
  go: Go;
  onSearch: () => void;
  onAsk: () => void;
}) {
  // The list to verify is part of the overview.
  const list = nav.list === "verify" ? "overview" : nav.list;
  const items = [
    ...LISTS.map(([id, label, Icon]) => ({
      label: t(label),
      Icon,
      on: !nav.onMap && list === id,
      move: (n: Nav) => showMap(openList(n, id), false),
    })),
    // What is open stays open, so the map shows where it is.
    { label: t("Map"), Icon: Network, on: nav.onMap, move: (n: Nav) => showMap(n, true) },
  ];
  return (
    <nav
      aria-label={t("Screens")}
      className="md:hidden shrink-0 flex border-t border-ink/10 bg-ground pb-[env(safe-area-inset-bottom)]"
    >
      {items.map(({ label, Icon, on, move }) => (
        <button
          key={label}
          type="button"
          aria-pressed={on}
          onClick={() => go(move)}
          className={`${LOOK} ${
            on ? "text-ink" : "text-ink/65"
          }`}
        >
          <Icon size={20} strokeWidth={on ? 2.4 : 1.8} aria-hidden="true" />
          {label}
          <Tick />
        </button>
      ))}
      <button type="button" aria-haspopup="dialog" onClick={onSearch} className={`${LOOK} text-ink/65`}>
        <Search size={20} strokeWidth={1.8} aria-hidden="true" />
        {t("Search")}
        <Tick />
      </button>
      <button type="button" aria-expanded={nav.chat} onClick={onAsk} className={`${LOOK} text-ink/65`}>
        <MessageCircle size={20} strokeWidth={1.8} aria-hidden="true" />
        {t("Ask")}
        <Tick />
      </button>
    </nav>
  );
}

/** What is open on the map, when its card is out of sight: on a phone, or with the sidebar hidden. A tap goes to the card. */
export function MapPeek({ model, nav, onOpen }: { model: Model; nav: Nav; onOpen: () => void }) {
  const entry = nav.node ? model.entry(nav.node) : null;
  const layer = model.layers.find((l) => l.id === nav.layer);
  const open = entry
    ? { title: entry.title, note: t(entry.type), color: entry.color, hollow: Boolean(entry.unproven) }
    : layer
      ? { title: nav.shelf ? shelfName(layer, nav.shelf) : layer.title, note: nav.shelf ? layer.title : layer.question, color: layer.accent, hollow: false }
      : null;
  // What it showed stays in it while it slides away.
  const last = useRef(open);
  if (open) last.current = open;
  const shown = last.current;
  if (!shown) return null;
  return (
    <button
      type="button"
      inert={!open}
      data-on={open ? "" : undefined}
      onClick={onOpen}
      className="peek pane-peek absolute inset-x-3 bottom-3 z-20 mx-auto w-[calc(100%-1.5rem)] max-w-md flex items-center gap-3 rounded-xl border border-ink/20 bg-raised px-3.5 py-2.5 text-left shadow-lg"
    >
      <Dot color={shown.color} hollow={shown.hollow} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium leading-snug text-ink line-clamp-2">{shown.title}</span>
        <span className="block text-xs leading-snug text-ink/65">{shown.note}</span>
      </span>
      <span aria-hidden="true" className="text-ink/75">
        →
      </span>
      <Tick />
    </button>
  );
}
