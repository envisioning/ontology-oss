import type { ReactNode } from "react";
import { BusinessBlocks } from "./BusinessBlocks";
import { OrgSymbol } from "./Symbol";
import { Name, Names } from "./Names";
import { NodeRow, ShowAll } from "./NodeRow";
import { type Expansion, SectionTitle } from "./SidebarLists";
import { SHELF_HELP, TO_VERIFY_HELP, VALUE_HELP, writeOut } from "./glossary";
import type { Model } from "./model";
import type { Nav } from "./nav";
import { sentenceCase } from "./search-index";
import type { TechnologyRow } from "./technology";

const NEWEST = 4;
const SHOWN = 4;
const TRACES = 3;
/** A longer text about the organization starts folded, so what changed stays on the first screen. */
const FOLD_AT = 320;

interface OverviewProps {
  model: Model;
  loading: boolean;
  expansion: Expansion;
  onList: (list: Nav["list"]) => void;
}

/** The first page: what matters on this map now. Everything here is an item of the map, or leads to one. */
export function Overview({ model, loading, expansion, onList }: OverviewProps) {
  if (loading) return <Placeholder />;
  const { callouts, signalsByDate, technology, unprovenIds } = model;
  const about = writeOut("", [model.payload?.org?.summary ?? ""]).text[0] ?? "";
  const isLong = about.length > FOLD_AT;
  const questions = model.payload?.competency_questions ?? [];

  // With live records the page starts with the organization itself, and the outside world is what
  // touches it. Its technology is on the layers then. Without them the outside world leads.
  const business = model.business;
  const relevant = business ? signalsByDate.filter((s) => model.touchesBusiness(s.id)) : signalsByDate;
  const newest = relevant.slice(0, NEWEST);

  // Up to TRACES concrete signal -> technology -> challenge chains so a first-time reader can see how the map works.
  const traces = (() => {
    if (business) return [];
    const imps = (model.payload?.implications ?? []).filter(
      (i) => i.status !== "rejected" && i.signal_id && i.tech_id && i.challenge_id,
    );
    const seenChallenges = new Set<string>();
    const picked: typeof imps = [];
    for (const imp of imps) {
      if (picked.length >= TRACES) break;
      if (imp.challenge_id && !seenChallenges.has(imp.challenge_id)) {
        seenChallenges.add(imp.challenge_id);
        picked.push(imp);
      }
    }
    for (const imp of imps) {
      if (picked.length >= TRACES) break;
      if (!picked.includes(imp)) picked.push(imp);
    }
    return picked.map((imp) => ({
      id: imp.id,
      direction: imp.direction,
      horizon: imp.time_horizon,
      summary: imp.impact_summary,
      signal: { id: imp.signal_id!, title: model.row(imp.signal_id!).title },
      tech: { id: imp.tech_id!, title: model.row(imp.tech_id!).title },
      challenge: { id: imp.challenge_id!, title: model.row(imp.challenge_id!).title },
    }));
  })();

  /** A list that starts short and unfolds in place */
  const folding = <T,>(key: string, items: T[], render: (item: T) => ReactNode) => (
    <>
      <div className="space-y-1">{(expansion.isOpen(key) ? items : items.slice(0, SHOWN)).map(render)}</div>
      {items.length > SHOWN && (
        <ShowAll open={expansion.isOpen(key)} count={items.length} onPress={() => expansion.toggle(key)} />
      )}
    </>
  );

  const technologyRow = ({ id, effects }: TechnologyRow, stance = "") => {
    const row = model.row(id);
    return (
      <NodeRow
        key={id}
        id={id}
        at={`technology:${stance}`}
        {...row}
        type={undefined}
        links={0}
        summary={undefined}
        // The heading above already names the stance.
        badge={stance ? row.badge?.replace(` · ${sentenceCase(stance)}`, "") : row.badge}
        facts={row.facts.filter((f) => f.text.startsWith("Owner "))}
      >
        {effects.map((e) => (
          <Note key={e.label}>
            <Names lead={e.label} names={e.names} />
          </Note>
        ))}
      </NodeRow>
    );
  };

  return (
    <>
      <h2 tabIndex={-1} data-heading="" className="sr-only">
        Overview
      </h2>
      {/* Wider screens have the name in the top bar. */}
      <p className="md:hidden flex items-center gap-2 text-base font-semibold leading-snug text-white">
        <OrgSymbol svg={model.payload?.symbol} />
        {model.payload?.org?.name ?? <span className="sk inline-block h-4 w-40 rounded" aria-hidden="true" />}
      </p>
      {business && <BusinessBlocks business={business} model={model} expansion={expansion} />}
      {about && !business && (
        <section aria-label="About" className="md:!mt-0">
          <p
            className={`text-[13px] leading-relaxed text-white/85 ${
              isLong && !expansion.isOpen("about") ? "line-clamp-4" : ""
            }`}
          >
            {about}
          </p>
          {isLong && (
            <ShowAll open={expansion.isOpen("about")} more="Read all" onPress={() => expansion.toggle("about")} />
          )}
        </section>
      )}

      {traces.length > 0 && (
        <section aria-label="Follow a trace">
          <SectionTitle
            label="Follow a trace"
            note="Each trace links an outside signal to a technology and the strategic challenge it moves. Click any step to light it up on the map."
          />
          <div className="space-y-1.5">
            {traces.map((t) => (
              <div
                key={t.id}
                className="px-3 md:px-2.5 py-2.5 md:py-2 rounded-lg md:rounded border border-white/10 bg-[#1e1f27] space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-white/55">
                  <span>{sentenceCase(t.direction)}</span>
                  <span className="font-mono">{t.horizon}</span>
                </div>
                <p className="text-xs leading-snug text-white/85">
                  <span className="text-white/50">Signal: </span>
                  <Name to={t.signal} />
                </p>
                <p className="text-xs leading-snug text-white/85">
                  <span className="text-white/50">↳ Tech: </span>
                  <Name to={t.tech} />
                </p>
                <p className="text-xs leading-snug text-white/85">
                  <span className="text-white/50">↳ Challenge: </span>
                  <Name to={t.challenge} />
                </p>
                <p className="text-[11px] leading-snug text-white/65 line-clamp-2 pt-0.5">{t.summary}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {newest.length > 0 && (
        <section aria-label="Newest signals">
          <SectionTitle
            label={business ? "Outside changes" : "Newest signals"}
            note={business ? "The newest signals about a client, an offering or a channel." : SHELF_HELP.Signals}
          />
          <div className="space-y-1">
            {newest.map((s) => {
              const row = model.row(s.id);
              return (
                <NodeRow
                  key={s.id}
                  id={s.id}
                  at="newest"
                  {...row}
                  type={undefined}
                  links={0}
                  facts={row.unproven ? [{ text: row.unproven }] : []}
                  summary={undefined}
                >
                  {model.meaningOf(s.id).map((m) => (
                    <Note key={m}>{m}</Note>
                  ))}
                </NodeRow>
              );
            })}
          </div>
          {signalsByDate.length > NEWEST && (
            <ShowAll count={signalsByDate.length} onPress={() => onList("signals")} />
          )}
        </section>
      )}

      {!business && technology.inUse.length > 0 && (
        <section aria-label="Technology in use">
          <SectionTitle label="Technology in use" count={technology.inUse.length} />
          {folding("tech:use", technology.inUse, (r) => technologyRow(r))}
        </section>
      )}

      {!business && technology.stances.length > 0 && (
        <section aria-label="From Envisioning research">
          <SectionTitle
            label="From Envisioning research"
            count={technology.stances.reduce((n, s) => n + s.rows.length, 0)}
          />
          <div className="space-y-2">
            {technology.stances.map(({ stance, rows }) => (
              <div key={stance}>
                <h4 className="py-1 text-[11px] leading-snug text-white/75">
                  <span className="font-semibold text-white">{stance ? sentenceCase(stance) : "No stance yet"}</span>
                  {VALUE_HELP[sentenceCase(stance)] && <span className="block">{VALUE_HELP[sentenceCase(stance)]}</span>}
                </h4>
                {folding(`tech:${stance}`, rows, (r) => technologyRow(r, stance))}
              </div>
            ))}
          </div>
        </section>
      )}

      {!business && technology.related.length > 0 && (
        <section aria-label="Related, not assessed">
          <SectionTitle label="Related, not assessed" count={technology.related.length} />
          {folding("tech:related", technology.related, (t) => (
            <div
              key={t.id}
              className="relative px-3 md:px-2.5 py-2.5 md:py-1.5 rounded-lg md:rounded border border-white/10 bg-[#1e1f27] transition-colors hover:border-white/40"
            >
              <a
                href={t.url}
                target="_blank"
                rel="noreferrer"
                className="row-main block text-sm md:text-xs font-medium leading-snug text-white/85"
              >
                {t.title} <span aria-hidden="true">↗</span>
              </a>
              <span className="block mt-0.5 text-xs md:text-[11px] leading-snug text-white/65">
                Close to <Name to={t.near} />
              </span>
              <span className="mt-0.5 text-xs md:text-[11px] leading-snug text-white/75 line-clamp-2">{t.summary}</span>
            </div>
          ))}
        </section>
      )}

      {callouts.length > 0 && (
        <section aria-label="Stands out">
          <SectionTitle label="Stands out" />
          <div className="space-y-1">
            {callouts.map((c) => (
              <NodeRow
                key={c.slug}
                id={c.slug}
                at="stands out"
                {...model.row(c.slug)}
                links={0}
                facts={[]}
                summary={undefined}
                badge={undefined}
              >
                <Note>{c.fact}</Note>
              </NodeRow>
            ))}
          </div>
        </section>
      )}

      {questions.length > 0 && (
        <section aria-label="Strategic questions">
          <SectionTitle label="Strategic questions" count={questions.length} note={SHELF_HELP["Strategic Questions"]} />
          {folding("questions", questions, (q) => (
            <NodeRow
              key={q.id}
              id={q.id}
              {...model.row(q.id)}
              type={sentenceCase(q.category)}
              links={0}
              facts={[]}
            />
          ))}
        </section>
      )}

      {unprovenIds.length > 0 && (
        <button
          type="button"
          data-row="list:verify"
          onClick={() => onList("verify")}
          className="w-full px-3 md:px-2.5 py-2.5 md:py-1.5 rounded-lg md:rounded border border-white/10 bg-[#1e1f27] flex items-center justify-between gap-2 text-sm md:text-xs font-medium text-white/85 transition-colors hover:border-white/40"
        >
          <span>
            To verify
            <span className="block text-xs md:text-[11px] font-normal leading-snug text-white/75">{TO_VERIFY_HELP}</span>
          </span>
          <span className="font-mono text-[11px] text-white/75">{unprovenIds.length}</span>
        </button>
      )}
    </>
  );
}

/** What the row is about here, under its name */
function Note({ children }: { children: ReactNode }) {
  return <span className="block pl-8 mt-0.5 text-xs md:text-[11px] leading-snug text-white/85">{children}</span>;
}

function Placeholder() {
  return (
    <div aria-hidden="true" className="space-y-2">
      {["a", "b", "c", "d", "e"].map((k) => (
        <span key={k} className="sk block h-16 rounded-lg" />
      ))}
    </div>
  );
}
