import type { ReactNode } from "react";
import { Favicon } from "./Favicon";
import { ShowAll } from "./NodeRow";
import type { Expansion } from "./SidebarLists";
import { SectionTitle } from "./SidebarLists";
import { t } from "./i18n";
import { hostOf, siteOf } from "./node-facts";
import type { SourceRef } from "./payload";
import { sentenceCase } from "./search-index";

/** Longer lists than this start folded, so the links under them stay in reach. */
const SHOWN = 4;

/**
 * The one way a page outside the map shows, wherever it is listed: the icon of its site, a date where it has one,
 * what it is, whose it is, and what it shows. With a web address all of it is the link.
 */
export function SourceCard({
  url,
  site,
  when,
  title,
  meta,
  children,
}: {
  url?: string;
  /** Whose icon it has, when that is not the site of the address */
  site?: string;
  when?: string;
  title: string;
  meta?: Array<string | false | null | undefined>;
  children?: ReactNode;
}) {
  const href = /^https?:\/\//i.test(url ?? "") ? url : undefined;
  const host = site ?? hostOf(href);
  const line = meta?.filter(Boolean).join(" · ");
  const body = (
    <span className="min-w-0 flex-1 break-words">
      {when && <span className="mb-0.5 block font-mono text-[11px] leading-snug text-ink/75">{when}</span>}
      <span className="block text-xs font-medium leading-snug text-ink/90">{title}</span>
      {line && <span className="mt-0.5 block text-[11px] leading-snug text-ink/65">{line}</span>}
      {children && <span className="mt-0.5 block text-[11px] leading-snug text-ink/75">{children}</span>}
    </span>
  );
  const card = "flex items-start gap-2.5 rounded-md border border-ink/10 bg-card p-2";
  if (!href || !host) return <div className={card}>{body}</div>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`${card} transition-colors hover:border-ink/35 hover:bg-ink/10`}>
      <Favicon host={host} />
      {body}
      <span aria-hidden="true" className="text-xs text-ink/65">↗</span>
    </a>
  );
}

/** A source of an item */
export function SourceLink({ source }: { source: SourceRef }) {
  const { host, archived } = siteOf(source.url ?? "");
  const title = source.title || host || source.url || t("Untitled source");
  return (
    <SourceCard
      url={source.url}
      site={host}
      title={title}
      meta={[
        source.publisher ?? (host !== title && host),
        source.date,
        archived && t("Archived copy"),
        source.verdict && t(`${sentenceCase(source.verdict)} this`),
        source.checked_at && t("Checked {value}", { value: source.checked_at.slice(0, 10) }),
      ]}
    >
      {source.shows || source.excerpt}
    </SourceCard>
  );
}

/** Cards of pages, the first ones only until the reader asks for all */
export function SourceCards({ id, cards, shown = SHOWN, expansion }: { id: string; cards: ReactNode[]; shown?: number; expansion: Expansion }) {
  const open = expansion.isOpen(id);
  return (
    <>
      <ul className="grows space-y-1.5">{open ? cards : cards.slice(0, shown)}</ul>
      {cards.length > shown && <ShowAll open={open} count={cards.length} onPress={() => expansion.toggle(id)} />}
    </>
  );
}

/** Under every item with a source: the same heading, the same cards. */
export function SourceList({ id, sources, note, expansion }: { id: string; sources: SourceRef[]; note?: string; expansion: Expansion }) {
  if (sources.length === 0) return null;
  return (
    <section aria-label={t("Sources")}>
      <SectionTitle label={t("Sources")} count={sources.length} />
      {note && <p className="mb-1 text-[11px] leading-snug text-ink/75">{note}</p>}
      <SourceCards
        id={`${id}:sources`}
        expansion={expansion}
        cards={sources.map((s, i) => (
          <li key={`${s.url}:${s.title}:${i}`}>
            <SourceLink source={s} />
          </li>
        ))}
      />
    </section>
  );
}
