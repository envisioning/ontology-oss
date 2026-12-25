import { Search } from "lucide-react";
import { Count } from "./Count";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { t, tn } from "./i18n";
import { usePresence } from "./motion";
import {
  type SearchDoc,
  type SearchHit,
  indexDocs,
  matchRanges,
  queryTokens,
  search,
} from "./search-index";

const MAX_ROWS = 40;
const MAX_RECENT = 5;

export const SHORTCUT_LABEL =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

const recentKey = (orgSlug: string) => `ontology-recent:${orgSlug}`;

function readRecent(orgSlug: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(recentKey(orgSlug)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveRecent(orgSlug: string, id: string) {
  try {
    const next = [id, ...readRecent(orgSlug).filter((x) => x !== id)].slice(0, MAX_RECENT);
    localStorage.setItem(recentKey(orgSlug), JSON.stringify(next));
  } catch {
    // Storage can be blocked; search works without recents.
  }
}

function Highlighted({ text, tokens }: { text: string; tokens: string[] }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [from, to] of matchRanges(text, tokens)) {
    parts.push(text.slice(at, from));
    parts.push(
      <mark key={from} className="bg-transparent font-bold text-ink">
        {text.slice(from, to)}
      </mark>,
    );
    at = to;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgSlug: string;
  orgName: string;
  docs: SearchDoc[];
  onSelect: (doc: SearchDoc) => void;
  hrefFor: (doc: SearchDoc) => string;
}

export function CommandPalette({ open, onOpenChange, ...rest }: CommandPaletteProps) {
  // Capture phase: the radial view binds "/" and Escape on the window too.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
      const el = e.target instanceof HTMLElement ? e.target : null;
      const typing = el !== null && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      const isSlash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing && !open;
      if (!isK && !isSlash) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onOpenChange(isSlash || !open);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onOpenChange, open]);

  const here = usePresence(open);
  return here ? <PaletteDialog {...rest} open={open} onClose={() => onOpenChange(false)} /> : null;
}

function PaletteDialog({
  open,
  orgSlug,
  orgName,
  docs,
  onSelect,
  hrefFor,
  onClose,
}: Omit<CommandPaletteProps, "onOpenChange"> & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [facet, setFacet] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  // A modal <dialog> traps focus, makes the page inert and gives focus back on close.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open) return;
    dialog?.showModal();
    inputRef.current?.focus();
    // Closed at once for the keyboard and the pointer; `.pop` lets it fade.
    return () => dialog?.close();
  }, [open]);

  // The keyboard of a phone lies over the page. The results end above it.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!open || !seen) return;
    const read = () => dialogRef.current?.style.setProperty("--seen", `${Math.round(seen.height)}px`);
    read();
    seen.addEventListener("resize", read);
    return () => seen.removeEventListener("resize", read);
  }, [open]);

  const index = useMemo(() => indexDocs(docs), [docs]);
  const tokens = useMemo(() => queryTokens(query), [query]);
  const hits = useMemo(() => search(index, query), [index, query]);

  const idle = useMemo<SearchHit[]>(() => {
    const byId = new Map(docs.map((d) => [d.id, d]));
    const recent = readRecent(orgSlug)
      .map((id) => byId.get(id))
      .filter((d): d is SearchDoc => d !== undefined);
    const layers = docs.filter((d) => d.type === "Layer" && !recent.includes(d));
    return [...recent, ...layers].map((doc) => ({ doc, score: 0 }));
  }, [docs, orgSlug]);

  const facets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { doc } of hits) {
      if (doc.facet) counts.set(doc.facet, (counts.get(doc.facet) ?? 0) + 1);
    }
    return [...counts];
  }, [hits]);

  // A filter that no longer has matches stops applying instead of showing nothing.
  const activeFacet = facet !== null && facets.some(([f]) => f === facet) ? facet : null;
  const isIdle = tokens.length === 0;
  const matched = isIdle ? idle : activeFacet ? hits.filter((h) => h.doc.facet === activeFacet) : hits;
  const rows = matched.slice(0, MAX_ROWS);
  const activeIndex = Math.min(active, Math.max(0, rows.length - 1));
  const activeId = rows[activeIndex]?.doc.id;

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the active row changes
  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const pickFacet = (next: string | null) => {
    setFacet(next);
    setActive(0);
    inputRef.current?.focus();
  };

  const choose = (doc: SearchDoc, newTab: boolean) => {
    saveRecent(orgSlug, doc.id);
    if (newTab) {
      window.open(hrefFor(doc), "_blank", "noopener");
      return;
    }
    onClose();
    onSelect(doc);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Nothing typed here may reach the graph's window shortcuts.
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.target !== inputRef.current) return;
    const step = (by: number) => {
      e.preventDefault();
      if (rows.length > 0) setActive((activeIndex + by + rows.length) % rows.length);
    };
    if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowUp") step(-1);
    else if (e.key === "Enter") {
      e.preventDefault();
      const hit = rows[activeIndex];
      if (hit) choose(hit.doc, e.metaKey || e.ctrlKey);
    } else if (e.key === "Tab" && !isIdle && facets.length > 1) {
      e.preventDefault();
      const order = [null, ...facets.map(([f]) => f)];
      const at = order.indexOf(activeFacet);
      pickFacet(order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length] ?? null);
    }
  };

  const chipClass = (on: boolean) =>
    `inline-flex shrink-0 items-center gap-1.5 px-2.5 rounded-full border text-xs transition-colors ${
      on
        ? "bg-ink border-ink text-on-ink font-semibold"
        : "bg-raised border-ink/15 text-ink/75 hover:border-ink/35 hover:text-ink"
    }`;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click on the backdrop closes; Escape does the same
    <dialog
      ref={dialogRef}
      aria-label={t("Search {org}", { org: orgName })}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="pop mx-auto mt-3 sm:mt-[12vh] mb-0 p-0 w-[calc(100vw-1.5rem)] max-w-[640px] rounded-xl border border-ink/15 bg-ground text-ink shadow-2xl overflow-hidden backdrop:bg-black/60"
    >
      <div className="flex flex-col max-h-[min(70vh,560px,calc(var(--seen,100vh)-24px))]">
        <div className="flex items-center gap-2.5 px-4 border-b border-ink/10 shrink-0">
          <Search size={16} className="text-ink/65 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId ? `${listId}-${activeIndex}` : undefined}
            aria-label={t("Search {org}", { org: orgName })}
            placeholder={t("Search {org}", { org: orgName })}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className="flex-1 min-w-0 h-12 bg-transparent text-base text-ink placeholder:text-ink/65 focus-visible:!outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close search")}
            className="shrink-0 px-2 rounded-md text-xs text-ink/65 hover:text-ink hover:bg-ink/10"
          >
            <span className="hidden sm:inline">Esc</span>
            <span className="sm:hidden text-base leading-none">×</span>
          </button>
        </div>

        {!isIdle && facets.length > 1 && (
          <fieldset
            aria-label={t("Filter results")}
            className="flex gap-1.5 px-3 py-2 overflow-x-auto border-b border-ink/10 shrink-0 min-w-0"
          >
            <button
              type="button"
              aria-pressed={activeFacet === null}
              onClick={() => pickFacet(null)}
              className={chipClass(activeFacet === null)}
            >
              {t("All")} <Count n={hits.length} on={activeFacet === null} />
            </button>
            {facets.map(([f, count]) => (
              <button
                key={f}
                type="button"
                aria-pressed={activeFacet === f}
                onClick={() => pickFacet(f)}
                className={chipClass(activeFacet === f)}
              >
                {f} <Count n={count} on={activeFacet === f} />
              </button>
            ))}
          </fieldset>
        )}

        <div
          id={listId}
          // biome-ignore lint/a11y/useSemanticElements: <select> cannot hold these rows
          role="listbox"
          tabIndex={-1}
          aria-label={t("Results")}
          className="flex-1 min-h-0 overflow-y-auto p-1.5"
        >
          {rows.map(({ doc, snippet }, i) => {
            const isActive = i === activeIndex;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the input owns the keyboard (combobox)
              // biome-ignore lint/a11y/useFocusableInteractive: options use aria-activedescendant
              <div
                key={doc.id}
                ref={isActive ? activeRowRef : undefined}
                id={`${listId}-${i}`}
                // biome-ignore lint/a11y/useSemanticElements: <option> cannot hold these rows
                role="option"
                aria-selected={isActive}
                onMouseMove={() => {
                  if (!isActive) setActive(i);
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => choose(doc, e.metaKey || e.ctrlKey)}
                className={`flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-lg cursor-pointer ${
                  isActive ? "bg-ink/10" : ""
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: doc.color }}
                  aria-hidden="true"
                />
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-sm text-ink">
                    <Highlighted text={doc.title} tokens={tokens} />
                  </span>
                  {(snippet || doc.crumb) && (
                    <span className="block truncate text-xs text-ink/65">
                      {snippet ? <Highlighted text={snippet} tokens={tokens} /> : doc.crumb}
                    </span>
                  )}
                </span>
                <span className="shrink-0 max-w-[40%] text-right text-[11px] leading-snug">
                  <span className="block truncate text-ink/75">{t(doc.type)}</span>
                  {doc.badge && <span className="block truncate text-ink/65">{doc.badge}</span>}
                </span>
              </div>
            );
          })}
        </div>
        <output
          className={rows.length > 0 ? "sr-only" : "block px-4 pb-6 pt-3 text-sm text-ink/75"}
        >
          {rows.length > 0 ? tn(matched.length, "{n} result", "{n} results") : t("No results.")}
        </output>

        <div className="hidden sm:flex items-center gap-4 px-4 py-2 border-t border-ink/10 text-[11px] text-ink/65 shrink-0">
          <span>↑↓ {t("Move")}</span>
          <span>↵ {t("Open")}</span>
          <span>{SHORTCUT_LABEL.startsWith("⌘") ? "⌘↵" : "Ctrl ↵"} {t("New tab")}</span>
          {!isIdle && facets.length > 1 && <span>Tab {t("Filter")}</span>}
        </div>
      </div>
    </dialog>
  );
}
