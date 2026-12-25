import { Bookmark } from "lucide-react";
import type { ReactNode } from "react";
import { BriefItems } from "./BriefItems";
import { Name, Names } from "./Names";
import { NodeRow, RelationSection } from "./NodeRow";
import type { Expansion } from "./SidebarLists";
import { LiveRow, SectionTitle } from "./SidebarLists";
import type { Entry, Model } from "./model";
import { type License, licenseIsFor, offeringOf } from "./commercial";
import { formatMoney, hostOf } from "./node-facts";
import { t } from "./i18n";
import { CopyLink, itemLink } from "./CopyLink";
import { QuestionStep } from "./Tour";
import { fixMapHref, publicOnly } from "./welcome-tour";
import { GUEST } from "./nav";
import { useDepth, useGuest, useReveal } from "./unfolding";
import { sentenceCase } from "./search-index";
import { shelfName } from "./shelves";
import { Trend } from "./Trend";
import { Explainer } from "./Explainer";
import { Forecasts, ReadinessOverTime, TrlGlyph } from "./Research";
import { Photo } from "./Photo";
import { SourceLink, SourceList } from "./Sources";
import { InTheNews, newsOf } from "./WhatsNew";
import { changeOf, seriesOf } from "./series";
import { useSaved } from "./saved";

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
  l.ends_at && t(l.ends_at.slice(0, 10) < asOf ? "Ended {date}" : "Until {date}", { date: l.ends_at.slice(0, 10) });

/** Compact bookmark toggle for signed-in readers on gated maps. */
function SaveButton({ id }: { id: string }) {
  const saved = useSaved();
  if (!saved.canSave) return null;
  const isSaved = saved.ids.has(id);
  const label = isSaved ? t("Remove from saved") : t("Save item");
  return (
    <button
      type="button"
      aria-pressed={isSaved}
      aria-label={label}
      onClick={() => saved.toggle(id)}
      className={`inline-flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded border transition-colors ${
        isSaved
          ? "border-ink/25 bg-ink text-on-ink"
          : "border-ink/10 bg-raised text-ink/75 hover:border-ink/40 hover:text-ink"
      }`}
    >
      <Bookmark size={14} aria-hidden="true" fill={isSaved ? "currentColor" : "none"} />
    </button>
  );
}

/** What unfolds under the row of an item: its text, its facts, why to believe it, what it is linked to. */
export function EntryPanel({ entry, model, expansion, openId, onTopic, action }: EntryPanelProps) {
  const saved = useSaved();
  const [lead, ...rest] = entry.text;
  const guest = useGuest();
  const depth = useDepth();
  const brief = model.briefOf(entry.id);
  const isQuestion = [...(model.payload?.challenges ?? []), ...(model.payload?.competency_questions ?? [])].some(
    (q) => q.id === entry.id,
  );
  const isTechnology = typeof entry.level === "number" || Boolean(entry.research);
  const signal = model.payload?.signals.find((s) => s.id === entry.id);
  const news = signal && newsOf(model.payload, signal.id);
  const description = entry.research?.description?.filter((p) => !entry.text.includes(p));
  return (
    <div className="space-y-4">
      {entry.unproven && (
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-semibold text-ink/90">{t("To verify")}: {t(entry.unproven).toLowerCase()}</p>
          <SaveButton id={entry.id} />
        </div>
      )}

      <Photo photo={signal?.photo} />
      {lead ? (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-2 text-[13px] leading-relaxed break-words">
            <div className="space-y-2">
              <p className="text-ink/90">{lead}</p>
              {rest.map((p) => (
                <p key={p} className="mt-2 text-ink/75">
                  {p}
                </p>
              ))}
            </div>
          </div>
          {!entry.unproven && <SaveButton id={entry.id} />}
        </div>
      ) : (
        !entry.unproven && saved.canSave && (
          <div className="float-right ml-2">
            <SaveButton id={entry.id} />
          </div>
        )
      )}
      {entry.shortForms.length > 0 && (
        <dl className="space-y-1 text-[11px] leading-snug text-ink/75 break-words">
          {entry.shortForms.map((form) => (
            <div key={form.word}>
              <dt className="inline font-semibold text-ink/90">{form.word}</dt>{" "}
              <dd className="inline">{t(form.means)}</dd>
            </div>
          ))}
        </dl>
      )}
      {action}

      {isTechnology && <TechnologyFacts entry={entry} />}

      {entry.research?.explainer && (
        <Explainer key={entry.id} file={entry.research.explainer} text={entry.research.explainer_text} title={entry.title} color={entry.color} />
      )}

      {description && (
        <div className="space-y-2 text-[13px] leading-relaxed break-words text-ink/85">
          {description.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}

      {signal && <InTheNews payload={model.payload} signalId={signal.id} color={entry.color} labels />}

      <History entryId={entry.id} color={entry.color} model={model} />

      {!isTechnology && entry.table.length > 0 && (
        <div className="flex items-start justify-between gap-2">
          <dl className="min-w-0 flex-1 grid grid-cols-[minmax(84px,auto)_1fr] gap-x-3 gap-y-1 text-xs leading-snug">
            {entry.table.map((f) => (
              <div key={f.label} className="contents">
                <dt className="text-ink/65">{f.label && t(f.label)}</dt>
                <dd className={`min-w-0 break-words ${f.warn ? "font-semibold text-ink" : "text-ink/90"}`}>
                  <FactValue fact={f} onTopic={entry.type === "Signal" ? onTopic : undefined} />
                  {f.step && <Steps {...f.step} />}
                  {f.note && <span className="block text-[11px] text-ink/75">{t(f.note)}</span>}
                </dd>
              </div>
            ))}
          </dl>
          {(entry.type === "Signal" || entry.type === "Upcoming") && (
            <CopyLink href={itemLink(model.payload, entry.id)} />
          )}
        </div>
      )}

      {entry.research?.history?.length ? (
        <ReadinessOverTime id={entry.id} history={entry.research.history} level={entry.level} color={entry.color} expansion={expansion} />
      ) : null}
      {entry.research?.forecasts?.length ? <Forecasts id={entry.id} forecasts={entry.research.forecasts} expansion={expansion} /> : null}

      {brief && <BriefItems brief={brief} model={model} />}

      <HomeLink entry={entry} model={model} />

      {news && (
        <p className="text-xs leading-snug text-ink/75">
          {t("Part of")}:{" "}
          <a href={news.href} lang={news.language} className="name">
            {news.title}
          </a>
        </p>
      )}

      {(entry.type === "Signal" || entry.type === "Upcoming") && (isTechnology || entry.table.length === 0) && (
        <CopyLink href={itemLink(model.payload, entry.id)} />
      )}

      {guest && <GuestRow id={guest} model={model} />}

      <SourceList id={entry.id} sources={entry.sources} note={entry.sourceNote} expansion={expansion} />

      {entry.licenses.length > 0 && (
        <section aria-label={t("Licences")}>
          <SectionTitle label={t("Licences")} count={entry.licenses.length} />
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
        <section aria-label={t("Licences sold")}>
          <SectionTitle label={t("Licences sold")} count={entry.sold.length} />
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
        <section aria-label={t("Open offers")}>
          <SectionTitle label={t("Open offers")} count={entry.offers.length} />
          <div className="space-y-1">
            {entry.offers.map((o) => (
              <LiveRow
                key={o.id}
                title={o.title}
                amount={formatMoney(o.total, o.currency)}
                note={o.status && t(sentenceCase(o.status))}
              />
            ))}
          </div>
        </section>
      )}

      {entry.leads.length > 0 && (
        <section aria-label={t("Leads")}>
          <SectionTitle label={t("Leads")} count={entry.leads.length} />
          <div className="space-y-1">
            {entry.leads.map((l) => (
              <LiveRow key={l.id} title={l.next_step ?? t("No next step")} amount={l.stage} note={l.owner ?? t("No owner")} />
            ))}
          </div>
        </section>
      )}

      <div className="pt-1 border-t border-ink/10 space-y-2">
        {entry.groups.length === 0 && <p className="pt-1 text-xs text-ink/65">{t("No links yet.")}</p>}
        {entry.groups.map((group) => {
          return (
          <RelationSection
            key={group.key}
            group={group}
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
                  badge={unproven ? t(sentenceCase(unproven)).toLowerCase() : row.badge}
                  badgeTone={unproven ? "strong" : row.badgeTone}
                  linked
                >
                  {note && (
                    <span className="block pl-8 mt-0.5 text-[11px] leading-snug text-ink/85">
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

      {/* Only on the question the reader opened themselves, and never on a map with our own records */}
      {depth < 2 && !model.business && isQuestion && (
        <QuestionStep
          id={entry.id}
          orgName={model.payload?.org?.name ?? ""}
          question={entry.title}
          publicOnly={publicOnly(model.payload)}
          fixHref={fixMapHref(model.payload?.org?.name ?? "")}
        />
      )}

      {entry.suggested.length > 0 && (
        <section aria-label={t("Suggested links")} className="pt-1 border-t border-ink/10">
          <SectionTitle label={t("Suggested, not reviewed")} count={entry.suggested.length} />
          <div className="space-y-1">
            {entry.suggested.map((id) => (
              <NodeRow key={id} id={id} at="suggested" {...model.row(id)} suggested />
            ))}
          </div>
        </section>
      )}

      {entry.url && <SourceLink source={{ url: entry.url, title: hostOf(entry.url) }} />}
    </div>
  );
}

/** What we say about a technology: its readiness as a glyph, the rest as pills. A judgement keeps its meaning under them. */
function TechnologyFacts({ entry }: { entry: Entry }) {
  const readiness = entry.table.find((f) => f.label === "Readiness");
  const pills = entry.table.filter((f) => f !== readiness);
  const meant = pills.filter((f) => f.note);
  if (entry.table.length === 0) return null;
  return (
    <div className="space-y-2.5 text-xs leading-snug">
      {readiness && typeof entry.level === "number" && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <TrlGlyph level={entry.level} color={entry.color} />
          <span className="font-medium text-ink">{readiness.value}</span>
          {readiness.note && <span className="text-ink/75">{t(readiness.note)}</span>}
        </p>
      )}
      {pills.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {pills.map((f) => (
            <li key={f.label} className="min-w-0 break-words rounded-full border border-ink/20 px-2.5 py-1 text-[11px] text-ink/90">
              {f.label && <span className="text-ink/65">{t(f.label)} </span>}
              <FactValue fact={f} />
            </li>
          ))}
        </ul>
      )}
      {meant.map((f) => (
        <p key={f.label} className="text-[11px] text-ink/75">
          <span className="font-semibold text-ink/90">{f.value}</span> {f.note && t(f.note)}
        </p>
      ))}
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
      className="-mx-2 px-2 rounded text-left text-[11px] text-ink/75 hover:bg-ink/5 hover:text-ink"
    >
      {t("Show in {place}", {
        place: [layer.title, entry.place?.shelf && shelfName(layer, entry.place.shelf)].filter(Boolean).join(", "),
      })} <span aria-hidden="true">›</span>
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
  if (fact.label === "Topic" && onTopic) {
    return (
      <button type="button" className="name" onClick={() => onTopic((fact.word ?? fact.value).toLowerCase().replaceAll(" ", "-"))}>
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
      <span className="sr-only">, {t("step {at} of {of}", { at, of })}</span>
      <span aria-hidden="true" className="my-1 flex max-w-[160px] gap-0.5">
        {Array.from({ length: of }, (_, i) => i + 1).map((n) => (
          <span key={n} className={`h-1 flex-1 rounded-full ${n <= at ? "bg-ink/75" : "bg-ink/15"}`} />
        ))}
      </span>
    </>
  );
}

/** A KPI in time, with its values and dates. Absent with one value only. */
function History({ entryId, color, model }: { entryId: string; color: string; model: Model }) {
  if (!entryId.startsWith("measure:")) return null;
  const metric = entryId.slice("measure:".length);
  const points = seriesOf(model.payload, metric);
  if (points.length < 2) return null;
  const unit = model.payload?.measures?.find((m) => m.metric === metric)?.unit ?? "";
  const change = changeOf(points, unit);
  return (
    <section aria-label={t("History")}>
      <div className="flex items-baseline justify-between gap-2 text-[11px] text-ink/75">
        <span>{change ?? t("History")}</span>
        {unit && <span className="font-mono">{unit}</span>}
      </div>
      <Trend points={points} color={color} labels />
    </section>
  );
}
