import type { ReactNode } from "react";
import { Name, Names } from "./Names";
import { NodeRow, RelationSection, ShowAll } from "./NodeRow";
import type { Expansion } from "./SidebarLists";
import { LiveRow, SectionTitle } from "./SidebarLists";
import type { Entry, Model } from "./model";
import { type License, licenseIsFor, offeringOf } from "./commercial";
import { formatMoney, hostOf } from "./node-facts";
import type { SourceRef } from "./payload";
import { GUEST } from "./nav";
import { useDepth, useGuest, useReveal } from "./unfolding";
import { sentenceCase } from "./search-index";

/** Longer texts than this start folded, so the links under them stay in reach. */
const FOLD_AT = 400;
const SOURCES_SHOWN = 4;

interface EntryPanelProps {
  entry: Entry;
  model: Model;
  expansion: Expansion;
  /** The card that is open inside this one */
  openId: string | null;
  /** Opens the signals about one topic */
  onTopic: (topic: string) => void;
  /** What the local app can do with this item */
  action?: ReactNode;
}

/** "Until 2027-02-05", or "Ended …" as of the day of the records */
const untilOf = (l: License, asOf = "") =>
  l.ends_at && `${l.ends_at.slice(0, 10) < asOf ? "Ended" : "Until"} ${l.ends_at.slice(0, 10)}`;

/** What unfolds under the row of an item: its text, its facts, why to believe it, what it is linked to. */
export function EntryPanel({ entry, model, expansion, openId, onTopic, action }: EntryPanelProps) {
  const textKey = `${entry.id}:text`;
  const isLong = entry.text.join("").length > FOLD_AT;
  const [lead, ...rest] = entry.text;
  const guest = useGuest();
  return (
    <div className="space-y-4">
      {entry.unproven && <p className="text-[11px] font-semibold text-white/90">To verify: {entry.unproven.toLowerCase()}</p>}

      {lead && (
        <div className="space-y-2 text-[13px] leading-relaxed break-words">
          <div className={isLong && !expansion.isOpen(textKey) ? "line-clamp-6" : "space-y-2"}>
            <p className="text-white/90">{lead}</p>
            {rest.map((p) => (
              <p key={p} className="mt-2 text-white/75">
                {p}
              </p>
            ))}
          </div>
          {isLong && (
            <ShowAll
              open={expansion.isOpen(textKey)}
              more="Read all"
              onPress={() => expansion.toggle(textKey)}
            />
          )}
        </div>
      )}
      {entry.shortForms.length > 0 && (
        <dl className="space-y-1 text-[11px] leading-snug text-white/75 break-words">
          {entry.shortForms.map((t) => (
            <div key={t.word}>
              <dt className="inline font-semibold text-white/90">{t.word}</dt>{" "}
              <dd className="inline">{t.means}</dd>
            </div>
          ))}
        </dl>
      )}
      {entry.url && <SourceLink source={{ url: entry.url, title: hostOf(entry.url) }} />}

      {action}

      {entry.table.length > 0 && (
        <dl className="grid grid-cols-[minmax(84px,auto)_1fr] gap-x-3 gap-y-1 text-xs leading-snug">
          {entry.table.map((f) => (
            <div key={f.label} className="contents">
              <dt className="text-white/65">{f.label}</dt>
              <dd className={`min-w-0 break-words ${f.warn ? "font-semibold text-white" : "text-white/90"}`}>
                <FactValue fact={f} onTopic={entry.type === "Signal" ? onTopic : undefined} />
                {f.step && <Steps {...f.step} />}
                {f.note && <span className="block text-[11px] text-white/75">{f.note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <HomeLink entry={entry} model={model} />

      {guest && <GuestRow id={guest} model={model} />}

      {entry.sources.length > 0 && (
        <section aria-label="Sources">
          <SectionTitle label={entry.type === "Signal" ? "Where it came from" : "Sources"} count={entry.sources.length} />
          {entry.sourceNote && (
            <p className="mb-1 text-[11px] leading-snug text-white/75">{entry.sourceNote}</p>
          )}
          <ul className="space-y-1.5">
            {(expansion.isOpen(`${entry.id}:sources`)
              ? entry.sources
              : entry.sources.slice(0, SOURCES_SHOWN)
            ).map((s, i) => (
              <li key={`${s.url}:${s.title}:${i}`}>
                <SourceLink source={s} />
              </li>
            ))}
          </ul>
          {entry.sources.length > SOURCES_SHOWN && (
            <ShowAll
              open={expansion.isOpen(`${entry.id}:sources`)}
              more={`Show all ${entry.sources.length}`}
              onPress={() => expansion.toggle(`${entry.id}:sources`)}
            />
          )}
        </section>
      )}

      {entry.licenses.length > 0 && (
        <section aria-label="Licences">
          <SectionTitle label="Licences" count={entry.licenses.length} />
          <div className="space-y-1">
            {entry.licenses.map((l) => (
              <LiveRow
                key={l.id}
                title={offeringOf(l)}
                item={l.offering?.id}
                at={`licence:${l.id}`}
                amount={formatMoney(l.amount, l.currency)}
                note={untilOf(l, model.business?.asOf)}
              />
            ))}
          </div>
        </section>
      )}
      {entry.sold.length > 0 && (
        <section aria-label="Licences sold">
          <SectionTitle label="Licences sold" count={entry.sold.length} />
          <div className="space-y-1">
            {entry.sold.map((l) => (
              <LiveRow
                key={l.id}
                title={l.client_name}
                item={model.nodeFor((n) => licenseIsFor(l, n))}
                at={`sold:${l.id}`}
                amount={formatMoney(l.amount, l.currency)}
                note={untilOf(l, model.business?.asOf)}
              />
            ))}
          </div>
        </section>
      )}
      {entry.offers.length > 0 && (
        <section aria-label="Offers">
          <SectionTitle label="Offers" count={entry.offers.length} />
          <div className="space-y-1">
            {entry.offers.map((o) => (
              <LiveRow
                key={o.id}
                title={o.title}
                amount={formatMoney(o.total, o.currency)}
                note={o.status}
              />
            ))}
          </div>
        </section>
      )}

      {entry.leads.length > 0 && (
        <section aria-label="Leads">
          <SectionTitle label="Leads" count={entry.leads.length} />
          <div className="space-y-1">
            {entry.leads.map((l) => (
              <LiveRow key={l.id} title={l.next_step ?? "No next step"} amount={l.stage} note={l.owner ?? "No owner"} />
            ))}
          </div>
        </section>
      )}

      <div className="pt-1 border-t border-white/10 space-y-2">
        {entry.groups.length === 0 && <p className="pt-1 text-xs text-white/65">No links yet.</p>}
        {entry.groups.map((group) => {
          const type = `link:${group.key.split(":")[0]}`;
          return (
          <RelationSection
            key={group.key}
            group={group}
            typeId={model.has(type) ? type : undefined}
            openId={openId}
            expanded={expansion.isOpen(`${entry.id}:${group.key}`)}
            onToggle={() => expansion.toggle(`${entry.id}:${group.key}`)}
            renderItem={({ id, note, names, unproven }) => {
              const row = model.row(id);
              return (
                <NodeRow
                  key={id}
                  id={id}
                  at={group.key}
                  {...row}
                  badge={unproven ?? row.badge}
                  badgeTone={unproven ? "strong" : row.badgeTone}
                  linked
                >
                  {note && (
                    <span className="block pl-8 mt-0.5 text-[11px] leading-snug text-white/85">
                      {names ? <Names lead={note} names={names} /> : note}
                    </span>
                  )}
                </NodeRow>
              );
            }}
          />
          );
        })}
      </div>

      {entry.suggested.length > 0 && (
        <section aria-label="Suggested links" className="pt-1 border-t border-white/10">
          <SectionTitle label="Suggested, not reviewed" count={entry.suggested.length} />
          <div className="space-y-1">
            {entry.suggested.map((id) => (
              <NodeRow key={id} id={id} at="suggested" {...model.row(id)} suggested />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** The way from a card that opened inside another one to its own place on the map */
function HomeLink({ entry, model }: { entry: Entry; model: Model }) {
  const reveal = useReveal();
  const depth = useDepth();
  const layer = model.layers.find((l) => l.id === entry.place?.layer);
  if (depth < 2 || !layer) return null;
  return (
    <button
      type="button"
      onClick={() => reveal(entry.id)}
      className="-mx-2 px-2 rounded text-left text-[11px] text-white/75 hover:bg-white/5 hover:text-white"
    >
      Show in {layer.title}
      {entry.place?.shelf && `, ${sentenceCase(entry.place.shelf.toLowerCase())}`} <span aria-hidden="true">›</span>
    </button>
  );
}

/** An item that opened here from its name in a text, or from a link, without a row of its own */
export function GuestRow({ id, model }: { id: string; model: Model }) {
  return (
    <div className="arrive">
      <NodeRow id={id} at={GUEST} {...model.row(id)} />
    </div>
  );
}

/** A value in the table. What it names opens: an item, a web page or the signals about a topic. */
function FactValue({
  fact,
  onTopic,
}: {
  fact: Entry["table"][number];
  onTopic?: (topic: string) => void;
}) {
  if (fact.ref) return <Name to={fact.ref} />;
  if (fact.links && fact.links.length > 0) {
    return fact.links.map((l, i) => (
      <span key={l.href}>
        {i > 0 && ", "}
        <a href={l.href} target="_blank" rel="noreferrer" className="name">
          {l.title}
        </a>
      </span>
    ));
  }
  if (fact.label === "Topic" && onTopic) {
    return (
      <button type="button" className="name" onClick={() => onTopic(fact.value.toLowerCase())}>
        {fact.value}
      </button>
    );
  }
  return <>{fact.value}</>;
}

/** How far along its scale a value is */
function Steps({ at, of }: { at: number; of: number }) {
  return (
    <>
      <span className="sr-only">, step {at} of {of}</span>
      <span aria-hidden="true" className="my-1 flex max-w-[160px] gap-0.5">
        {Array.from({ length: of }, (_, i) => i + 1).map((n) => (
          <span key={n} className={`h-1 flex-1 rounded-full ${n <= at ? "bg-white/75" : "bg-white/15"}`} />
        ))}
      </span>
    </>
  );
}

/** A source with a web address is one large link; without one it is plain text. */
function SourceLink({ source }: { source: SourceRef }) {
  const url = /^https?:\/\//i.test(source.url ?? "") ? source.url : undefined;
  const title = source.title || (url ? hostOf(url) : source.url) || "Untitled source";
  const host = url ? hostOf(url) : undefined;
  const meta = [
    source.publisher ?? (host !== title ? host : undefined),
    source.date,
    source.verdict && `${sentenceCase(source.verdict)} this`,
    source.checked_at && `Checked ${source.checked_at.slice(0, 10)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const body = (
    <>
      <span className={`block text-xs leading-snug ${url ? "text-white/90 underline decoration-white/35 underline-offset-2 group-hover:decoration-white" : "text-white/85"}`}>
        {title}
        {url && <span aria-hidden="true"> ↗</span>}
      </span>
      {meta && <span className="block text-[11px] leading-snug text-white/65">{meta}</span>}
      {(source.shows || source.excerpt) && (
        <span className="block text-[11px] leading-snug text-white/75">
          {source.shows || source.excerpt}
        </span>
      )}
    </>
  );
  if (!url) return <div className="py-1 break-words">{body}</div>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="group flex flex-col justify-center min-h-8 -mx-2 px-2 py-1 rounded hover:bg-white/5 break-words"
    >
      {body}
    </a>
  );
}
