import { House, Layers, Network, Rss, Search } from "lucide-react";
import { Dot } from "./Dot";
import type { Model } from "./model";
import { type Nav, openList, showMap } from "./nav";

type Go = (move: (nav: Nav) => Nav) => void;

const LISTS = [
  ["overview", "Overview", House],
  ["map", "Layers", Layers],
  ["signals", "Signals", Rss],
] as const;

const LOOK = "flex-1 min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium";

/** The four screens of the phone and the search, in reach of the thumb. Wider screens have tabs and a top bar. */
export function PhoneBar({ nav, go, onSearch }: { nav: Nav; go: Go; onSearch: () => void }) {
  // The list to verify is part of the overview.
  const list = nav.list === "verify" ? "overview" : nav.list;
  const items = [
    ...LISTS.map(([id, label, Icon]) => ({
      label,
      Icon,
      on: !nav.onMap && list === id,
      move: (n: Nav) => showMap(openList(n, id), false),
    })),
    // What is open stays open, so the map shows where it is.
    { label: "Map", Icon: Network, on: nav.onMap, move: (n: Nav) => showMap(n, true) },
  ];
  return (
    <nav
      aria-label="Screens"
      className="md:hidden shrink-0 flex border-t border-white/10 bg-[#16171d] pb-[env(safe-area-inset-bottom)]"
    >
      {items.map(({ label, Icon, on, move }) => (
        <button
          key={label}
          type="button"
          aria-pressed={on}
          onClick={() => go(move)}
          className={`${LOOK} ${
            on ? "text-white" : "text-white/65"
          }`}
        >
          <Icon size={20} strokeWidth={on ? 2.4 : 1.8} aria-hidden="true" />
          {label}
        </button>
      ))}
      <button type="button" aria-haspopup="dialog" onClick={onSearch} className={`${LOOK} text-white/65`}>
        <Search size={20} strokeWidth={1.8} aria-hidden="true" />
        Search
      </button>
    </nav>
  );
}

/** On a phone, what is open on the map. A tap goes to its page. */
export function MapPeek({ model, nav, go }: { model: Model; nav: Nav; go: Go }) {
  const entry = nav.node ? model.entry(nav.node) : null;
  const layer = model.layers.find((l) => l.id === nav.layer);
  const open = entry
    ? { title: entry.title, note: entry.type, color: entry.color, hollow: Boolean(entry.unproven) }
    : layer
      ? { title: nav.shelf ?? layer.title, note: nav.shelf ? layer.title : layer.question, color: layer.accent, hollow: false }
      : null;
  if (!open) return null;
  return (
    <button
      type="button"
      onClick={() => go((n) => showMap(n, false))}
      className="md:hidden absolute inset-x-3 bottom-3 z-20 flex items-center gap-3 rounded-xl border border-white/20 bg-[#1e1f27] px-3.5 py-2.5 text-left shadow-lg"
    >
      <Dot color={open.color} hollow={open.hollow} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium leading-snug text-white line-clamp-2">{open.title}</span>
        <span className="block text-xs leading-snug text-white/65">{open.note}</span>
      </span>
      <span aria-hidden="true" className="text-white/75">
        →
      </span>
    </button>
  );
}
