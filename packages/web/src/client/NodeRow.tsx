import type { ReactNode } from "react";
import { Dot } from "./Dot";
import { lights } from "./light";
import { FactText } from "./Names";
import { Card, useCard } from "./unfolding";
import { type RowFact, factsBeside } from "./node-facts";
import type { RelationGroup } from "./relations";

interface NodeRowProps {
  id: string;
  title: string;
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
  /** From outside the organization: a diamond */
  outside?: boolean;
  lightIds: string[];
  /** The section this row is in, where an item can have a row in more than one */
  at?: string;
  children?: ReactNode;
}

/** The one way the sidebar shows an item: full name, type, link count, metadata and summary. */
export function NodeRow({
  id,
  title,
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
  at = "",
  children,
}: NodeRowProps) {
  const card = useCard(id, at);
  const { isOpen } = card;
  const short = [type, links > 0 ? `${links} ${links === 1 ? "link" : "links"}` : null].filter(
    (x): x is string => Boolean(x),
  );
  const meta: RowFact[] = [
    ...short.map((text) => ({ text })),
    // An open card says the rest in its table.
    ...(isOpen ? [] : factsBeside(facts, badge)),
  ];
  const name = <span className="line-clamp-3">{title}</span>;
  return (
    <Card card={card}>
    <div
      {...lights({ ids: lightIds })}
      className={`relative w-full text-left px-3 md:px-2.5 py-2.5 md:py-1.5 rounded-lg md:rounded text-sm md:text-xs border transition-colors ${
        suggested
          ? "border-white/40 bg-[#1e1f27] text-white/85 hover:border-white/75"
          : `text-white/85 hover:border-white/40 ${
              isOpen ? "border-white/30 bg-[#1e1f27]" : "border-white/10 bg-[#1e1f27]"
            }`
      }`}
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
              badgeTone === "strong" ? "text-white font-semibold" : "text-white/65"
            }`}
          >
            {badge}
          </span>
        )}
        {card.isAbove ? (
          <span className="shrink-0 text-[11px] text-white/65">Open above ↑</span>
        ) : (
          <Chevron open={isOpen} />
        )}
      </span>
      {meta.length > 0 && (
        <span className="block pl-8 mt-0.5 text-xs md:text-[11px] leading-snug text-white/65">{meta.map((part, i) => (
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
        <span className={`ml-8 mt-0.5 text-xs md:text-[11px] leading-snug text-white/75 line-clamp-2 ${linked ? "max-md:hidden" : ""}`}>{summary}</span>
      )}
      {children}
    </div>
    </Card>
  );
}

/** Turns down when what it belongs to is open */
export function Chevron({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 text-xs text-white/65 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
    >
      ›
    </span>
  );
}

/** Unfolds a list or a text in place, or leads to the whole list. */
export function ShowAll({
  open,
  count,
  more = `Show all ${count}`,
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
      className="w-full rounded text-xs md:text-[11px] text-white/75 hover:bg-white/5 hover:text-white"
    >
      {open ? "Show less" : more}
    </button>
  );
}

const SHOWN = 4;

interface RelationSectionProps {
  group: RelationGroup;
  expanded: boolean;
  onToggle: () => void;
  /** The item that says what this link type means and lists every link of it */
  typeId?: string;
  /** The row open in this section, so folding the list never hides it */
  openId?: string | null;
  renderItem: (item: RelationGroup["items"][number]) => ReactNode;
}

/** One link type, read from the selected node: "Serves", "Used by". */
export function RelationSection({ group, expanded, onToggle, typeId, openId, renderItem }: RelationSectionProps) {
  const items = expanded ? group.items : group.items.filter((x, i) => i < SHOWN || x.id === openId);
  const light = lights({ ids: group.items.map((x) => x.id) });
  return (
    <section aria-label={group.label}>
      {typeId ? (
        <TypeHeading group={group} typeId={typeId} light={light} />
      ) : (
        <h3 {...light} className={HEADING}>
          <span>{group.label}</span>
          <span className={COUNT}>{group.items.length}</span>
        </h3>
      )}
      <div className="space-y-1">{items.map(renderItem)}</div>
      {group.items.length > SHOWN && (
        <ShowAll open={expanded} count={group.items.length} onPress={onToggle} />
      )}
    </section>
  );
}

const HEADING = "flex items-center justify-between py-1 text-xs font-semibold text-white";
const COUNT = "font-mono text-[11px] font-normal text-white/65";

/** The heading over the links. It unfolds what this link type means and where else the map has it. */
function TypeHeading({ group, typeId, light }: { group: RelationGroup; typeId: string; light: object }) {
  const card = useCard(typeId, `type:${group.key}`);
  return (
    <Card card={card}>
      <h3 {...light}>
        <button
          type="button"
          data-row={typeId}
          aria-expanded={card.isOpen}
          onClick={card.toggle}
          className={`${HEADING} box-content w-full -mx-2 px-2 rounded text-left hover:bg-white/5`}
        >
          <span className="flex items-center gap-1.5">
            {group.label} <Chevron open={card.isOpen} />
          </span>
          <span className={COUNT}>{group.items.length}</span>
        </button>
      </h3>
    </Card>
  );
}
