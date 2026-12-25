import type { ReactNode } from "react";
import { BusinessBlocks } from "./BusinessBlocks";
import { Count } from "./Count";
import { MapGuide } from "./Tour";
import { LangSwitch } from "./LangSwitch";
import { ThemeSwitch } from "./ThemeSwitch";
import { MapSwitch } from "./MapSwitch";
import { Name, Names } from "./Names";
import { NodeRow, ShowAll } from "./NodeRow";
import { Numbers } from "./Numbers";
import { type Expansion, SectionTitle } from "./SidebarLists";
import { SHELF_HELP, TO_VERIFY_HELP, VALUE_HELP, writeOut } from "./glossary";
import { lead, numberText, t } from "./i18n";
import { type Model, NEWEST_SIGNALS } from "./model";
import type { Nav } from "./nav";
import { sentenceCase } from "./search-index";
import { RelatedRow } from "./RelatedRow";
import { McpConnect } from "./McpConnect";
import { RepoLinks } from "./RepoLinks";
import { publicOnly } from "./welcome-tour";
import type { TechnologyRow } from "./technology";
import { UpcomingBlock } from "./Upcoming";
import { useSeen } from "./seen";
import { Updates } from "./Updates";
import { SignalRow } from "./SignalRow";
import { WhatsNew } from "./WhatsNew";

const NEWEST = NEWEST_SIGNALS;
/** Researched technologies on the Overview before "Show all", over every stance */
const MAIN_TECH = 4;
const SHOWN = 4;

interface OverviewProps {
  model: Model;
  loading: boolean;
  expansion: Expansion;
  onList: (list: Nav["list"]) => void;
  /** The question to the reader, last on the page */
  feedback?: ReactNode;
  /** Plays the welcome again; absent when the map has none */
  onWelcome?: () => void;
}

/** The first page: what matters on this map now. Everything here is an item of the map, or leads to one. */
export function Overview({ model, loading, expansion, onList, feedback, onWelcome }: OverviewProps) {
  const seen = useSeen();
  if (loading) return <Placeholder />;
  const { signalsByDate, technology, unprovenIds } = model;
  const about = writeOut("", [model.payload?.org?.summary ?? ""]).text[0] ?? "";
  const read = model.payload?.org?.latest_read;
  // Data published before sentences carried signals has none here.
  const readSentences = read?.sentences ?? [];
  const readTexts = writeOut("", readSentences.map((s) => s.text)).text;
  const confirmed = new Set((model.payload?.signals ?? []).filter((s) => s.grounding === "verified").map((s) => s.id));
  const questions = model.payload?.competency_questions ?? [];
  const goals = (model.payload?.challenges ?? []).filter((c) => c.kind === "goal");

  // With live records the page starts with the organization itself, and the outside world is what
  // touches it. Its technology is on the layers then. Without them the outside world leads.
  const business = model.business;
  const relevant = business ? signalsByDate.filter((s) => model.touchesBusiness(s.id)) : signalsByDate;
  // What the latest read already tells stands there, not here again.
  const told = new Set(readSentences.flatMap((r) => r.signal_ids));
  const newest = relevant.filter((s) => !told.has(s.id)).slice(0, NEWEST);
  const freshCount =
    signalsByDate.filter((s) => seen.isNew(s.observed_at)).length +
    model.upcomingByDate.filter((u) => seen.isNew(u.added_at)).length;
  const researchCount = technology.stances.reduce((n, s) => n + s.rows.length, 0);
  const researchOpen = expansion.isOpen("tech:research");

  /** A list that starts short and unfolds in place */
  const folding = <T,>(key: string, items: T[], render: (item: T) => ReactNode) => (
    <>
      <div className="grows space-y-1">{(expansion.isOpen(key) ? items : items.slice(0, SHOWN)).map(render)}</div>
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
        badge={stance ? row.badge?.replace(` · ${t(sentenceCase(stance))}`, "") : row.badge}
        facts={row.facts.filter((f) => f.label === "Owner")}
      >
        {effects.map((e) => (
          <Note key={e.label}>
            <Names lead={lead(e.label)} names={e.names} />
          </Note>
        ))}
      </NodeRow>
    );
  };

  return (
    <>
      <h2 tabIndex={-1} data-heading="" className="sr-only">
        {t("Overview")}
      </h2>
      {/* Wider screens have the name in the top bar. */}
      <div className="md:hidden flex items-center gap-2 text-base font-semibold leading-snug text-ink">
        <div className="min-w-0 flex-1">
          {model.payload?.org ? (
            <MapSwitch name={model.payload.org.name} symbol={model.payload.symbol} />
          ) : (
            <span className="sk inline-block h-4 w-40 rounded" aria-hidden="true" />
          )}
        </div>
        {import.meta.env.VITE_STATIC_MODE === "1" && <Updates />}
        <LangSwitch />
        <ThemeSwitch />
      </div>
      {business && <BusinessBlocks business={business} model={model} expansion={expansion} />}
      {about && !business && (
        <section aria-label={t("About")} className="md:!mt-0">
          <p
            className="text-[13px] leading-relaxed text-ink/85"
          >
            {about}
          </p>
          <MapGuide onWelcome={onWelcome} />
        </section>
      )}
      <WhatsNew payload={model.payload} />
      {!business && <Numbers model={model} expansion={expansion} />}

      {read && readSentences.length > 0 && (
        <section aria-label={t("Latest read")}>
          <SectionTitle label={t("Latest read")} note={read.as_of} />
          <div className="space-y-1">
            {readSentences.map((s, i) => {
              const [first, ...others] = s.signal_ids.filter(model.has);
              if (!first) {
                return (
                  <p
                    key={s.text}
                    className="rounded-lg dense:rounded border border-ink/10 bg-raised px-3 dense:px-2.5 py-2.5 dense:py-1.5 text-sm dense:text-xs font-medium leading-snug text-ink/85"
                  >
                    {readTexts[i]}
                  </p>
                );
              }
              // The card is the sentence; what it unfolds is the signal behind it.
              const row = model.row(first);
              return (
                <NodeRow
                  key={s.text}
                  id={first}
                  at={`latest read ${i}`}
                  {...row}
                  title={readTexts[i] ?? s.text}
                  wholeTitle
                  type={undefined}
                  links={0}
                  summary={undefined}
                  facts={row.facts?.filter((f) => f.label === "Date" || f.label === "From")}
                >
                  {others.length > 0 && (
                    <Note>
                      {t("Signal:")}
                      {others.map((id) => (
                        <span key={id} className="block py-1">
                          <Name to={{ id, title: model.row(id).title }} />
                        </span>
                      ))}
                    </Note>
                  )}
                  {[first, ...others].some((id) => !confirmed.has(id)) && (
                    <Note>{t("Not yet confirmed by a source")}</Note>
                  )}
                </NodeRow>
              );
            })}
          </div>
        </section>
      )}

      {freshCount > 0 && (
        <p className="text-sm font-semibold leading-snug text-ink" aria-live="polite">
          {t("{n} new since your last visit", { n: freshCount })}
        </p>
      )}

      {goals.length > 0 && (
        <section aria-label={t("Goals")}>
          <SectionTitle label={t("Goals")} count={goals.length} note={t(SHELF_HELP.Goals)} />
          {folding("goals", goals, (g) => (
            <NodeRow key={g.id} id={g.id} {...model.row(g.id)} />
          ))}
        </section>
      )}

      <UpcomingBlock model={model} items={model.comingUp} at="coming up" />

      {newest.length > 0 && (
        <section aria-label={t("Newest signals")}>
          <SectionTitle
            label={business ? t("Outside changes") : t("Newest signals")}
            count={signalsByDate.length}
            note={t(business ? "The newest signals about a client, an offering or a channel." : SHELF_HELP.Signals)}
          />
          <div className="space-y-1">
            {newest.map((s) => {
              const meaning = model.meaningOf(s.id);
              return (
                <SignalRow key={s.id} model={model} signal={s} at="newest" brief>
                  {meaning.length > 0 && meaning.map((m) => <p key={m}>{m}</p>)}
                </SignalRow>
              );
            })}
          </div>
          {signalsByDate.length > NEWEST && (
            <ShowAll count={signalsByDate.length} onPress={() => onList("signals")} />
          )}
        </section>
      )}

      {questions.length > 0 && (
        <section aria-label={t("Strategic questions")}>
          <SectionTitle label={t("Strategic questions")} count={questions.length} note={t(SHELF_HELP["Strategic Questions"])} />
          {folding("questions", questions, (q) => (
            <NodeRow
              key={q.id}
              id={q.id}
              {...model.row(q.id)}
              type={t(sentenceCase(q.category))}
              links={0}
              facts={[]}
            />
          ))}
        </section>
      )}

      {!business && technology.stances.length > 0 && (
        <section aria-label={t("From Envisioning research")}>
          <SectionTitle
            label={t("From Envisioning research")}
            count={researchCount}
          />
          <div className="space-y-2">
            {technology.stances.map(({ stance, rows }, i) => {
              // The first MAIN_TECH rows over all stances show; the rest unfold with "Show all".
              const before = technology.stances.slice(0, i).reduce((n, s) => n + s.rows.length, 0);
              const shown = researchOpen ? rows : rows.slice(0, Math.max(0, MAIN_TECH - before));
              if (shown.length === 0) return null;
              return (
                <div key={stance}>
                  <h4 className="py-1 text-[11px] leading-snug text-ink/75">
                    <span className="font-semibold text-ink">{t(stance ? sentenceCase(stance) : "No stance yet")}</span>
                    {VALUE_HELP[sentenceCase(stance)] && <span className="block">{t(VALUE_HELP[sentenceCase(stance)] ?? "")}</span>}
                  </h4>
                  <div className="space-y-1">{shown.map((r) => technologyRow(r, stance))}</div>
                </div>
              );
            })}
          </div>
          {/* Nobody judged these for this organization, so they wait behind "Show all". */}
          {researchOpen && technology.related.length > 0 && (
            <div className="page-in mt-2">
              <h4 className="py-1 text-[11px] font-semibold leading-snug text-ink">{t("Related, not assessed")}</h4>
              <div className="space-y-1">
                {technology.related.map((r) => (
                  <RelatedRow
                    key={r.id}
                    technology={r}
                    research={model.payload?.research?.[r.id]}
                    color={model.row(r.near.id).color}
                    expansion={expansion}
                  />
                ))}
              </div>
            </div>
          )}
          {researchCount + technology.related.length > MAIN_TECH && (
            <ShowAll open={researchOpen} count={researchCount + technology.related.length} onPress={() => expansion.toggle("tech:research")} />
          )}
        </section>
      )}

      {unprovenIds.length > 0 && (
        <button
          type="button"
          data-row="list:verify"
          onClick={() => onList("verify")}
          className="w-full px-3 dense:px-2.5 py-2.5 dense:py-1.5 rounded-lg dense:rounded border border-ink/10 bg-raised flex items-center justify-between text-left gap-2 text-sm dense:text-xs font-medium text-ink/85 transition-colors hover:border-ink/40"
        >
          <span>
            {t("To verify")}
            <span className="block text-xs dense:text-[11px] font-normal leading-snug text-ink/75">{t(TO_VERIFY_HELP)}</span>
          </span>
          <Count n={unprovenIds.length} />
        </button>
      )}
      {!loading && feedback}
      {!loading && <McpConnect isPublic={publicOnly(model.payload)} />}
      {!loading && <RepoLinks />}
    </>
  );
}

/** What the row is about here, under its name */
function Note({ children }: { children: ReactNode }) {
  return <span className="block pl-8 mt-0.5 text-xs dense:text-[11px] leading-snug text-ink/85">{children}</span>;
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
