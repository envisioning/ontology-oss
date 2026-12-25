import type { ReactNode } from "react";
import { Count } from "./Count";
import { Dot } from "./Dot";
import { t, tn } from "./i18n";
import { lights } from "./light";
import { FactText } from "./Names";
import { Card, useCard } from "./unfolding";
import { type RowFact, factsBeside } from "./node-facts";
import type { RelationGroup } from "./relations";

interface NodeRowProps {
  id: string;
  title: string;
  /** The title is a sentence to read, so it is never cut */
  wholeTitle?: boolean;
  /** What it is: "Service", "Core process" */
  type?: string;
  color: string;
  links?: number;
  /** Metadata after the type and link count */
  facts?: RowFact[];
  summary?: string;
  /** Set when nobody has observed it yet */
  unproven?: string;
  badge?: string;
  badgeTone?: "strong" | "plain";
  /** Not reviewed yet */
  suggested?: boolean;
  /** In a list of links. On a phone it keeps to its name, type and link count, so a long page stays short. */
  linked?: boolean;
  /** A signal or an event that is coming up: a square */
  outside?: boolean;
  lightIds: string[];
  /** A word after the name, such as "New": white and heavier, never a colour */
  mark?: string;
  /** The section this row is in, where an item can have a row in more than one */
  at?: string;
  children?: ReactNode;
}

/** The one way the sidebar shows an item: full name, type, link count, metadata and summary. */
export function NodeRow({
  id,
  title,
  wholeTitle,
  type,
  color,
  links = 0,
  facts,
  summary,
  unproven,
  badge,
  badgeTone = "plain",
  suggested,
  linked,
  outside,
  lightIds,
  mark,
  at = "",
  children,
}: NodeRowProps) {
  const card = useCard(id, at);
  const { isOpen } = card;
  const short = [type, links > 0 ? tn(links, "{n} link", "{n} links") : null].filter(
    (x): x is string => Boolean(x),
  );
  const meta: RowFact[] = [
    ...short.map((text) => ({ text })),
    // An open card says the rest in its table.
    ...(isOpen ? [] : factsBeside(facts, badge)),
  ];
  const name = (
    <span className={wholeTitle ? undefined : "line-clamp-3"}>
      {mark && <span className="mr-1.5 text-[11px] font-bold uppercase tracking-wide text-ink">{mark}</span>}
      {title}
    </span>
  );
  return (
    <Card card={card} strong={suggested}>
    {(look) => (
    <div
      {...lights({ ids: lightIds })}
      className={`relative w-full text-left px-3 dense:px-2.5 py-2.5 dense:py-1.5 text-sm dense:text-xs text-ink/85 ${look}`}
    >
      <span className="flex items-start gap-2">
        <span className="mt-1 flex w-6 shrink-0 items-center justify-center">
          <Dot color={color} hollow={Boolean(unproven)} outside={outside} />
        </span>
        <button
          type="button"
          data-row={id}
          aria-expanded={isOpen}
          onClick={card.toggle}
          className="row-main min-w-0 flex-1 font-medium leading-snug"
        >
          {name}
        </button>
        {badge && (
          <span
            className={`font-mono text-[11px] shrink-0 ${
              badgeTone === "strong" ? "text-ink font-semibold" : "text-ink/65"
            }`}
          >
            {badge}
          </span>
        )}
        {card.isAbove ? (
          <span className="shrink-0 text-[11px] text-ink/65">{t("Open above")} ↑</span>
        ) : (
          <Chevron open={isOpen} />
        )}
      </span>
      {meta.length > 0 && (
        <span className="block pl-8 mt-0.5 text-xs dense:text-[11px] leading-snug text-ink/65">{meta.map((part, i) => (
            <span key={part.text} className={linked && i >= short.length ? "max-md:hidden" : undefined}>
              {i > 0 && " · "}
              {/* A date never breaks over two lines */}
              <span className={/\d{4}-\d{2}-\d{2}$/.test(part.text) ? "whitespace-nowrap" : undefined}>
                <FactText fact={part} />
              </span>
            </span>
          ))}
        </span>
      )}
      {!isOpen && summary && summary !== title && (
        <span className={`ml-8 mt-0.5 text-xs dense:text-[11px] leading-snug text-ink/75 line-clamp-2 ${linked ? "max-md:hidden" : ""}`}>{summary}</span>
      )}
      {children}
    </div>
    )}
    </Card>
  );
}

/** Turns down when what it belongs to is open */
export function Chevron({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 text-xs text-ink/65 transition-transform duration-[var(--move)] ease-spring ${open ? "rotate-90" : ""}`}
    >
      ›
    </span>
  );
}

/** Unfolds a list or a text in place, or leads to the whole list. */
export function ShowAll({
  open,
  count,
  more = t("Show all {n}", { n: count ?? 0 }),
  onPress,
}: {
  /** Left out when it opens another page */
  open?: boolean;
  count?: number;
  more?: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onPress}
      className="w-full rounded text-xs dense:text-[11px] text-ink/75 hover:bg-ink/5 hover:text-ink"
    >
      {open ? t("Show less") : more}
    </button>
  );
}

const SHOWN = 4;

interface RelationSectionProps {
  group: RelationGroup;
  expanded: boolean;
  onToggle: () => void;
  /** The row open in this section, so folding the list never hides it */
  openId?: string | null;
  renderItem: (item: RelationGroup["items"][number]) => ReactNode;
}

/** One link type, read from the selected node: "Serves", "Used by". */
export function RelationSection({ group, expanded, onToggle, openId, renderItem }: RelationSectionProps) {
  const items = expanded ? group.items : group.items.filter((x, i) => i < SHOWN || x.id === openId);
  const light = lights({ ids: group.items.map((x) => x.id) });
  return (
    <section aria-label={t(group.label)}>
      <h3 {...light} className={HEADING}>
        <span>{t(group.label)}</span>
        <Count n={group.items.length} />
      </h3>
      <div className="grows space-y-1">{items.map(renderItem)}</div>
      {group.items.length > SHOWN && (
        <ShowAll open={expanded} count={group.items.length} onPress={onToggle} />
      )}
    </section>
  );
}

const HEADING = "flex items-center justify-between py-1 text-xs font-semibold text-ink";
