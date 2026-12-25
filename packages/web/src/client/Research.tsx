import type { Expansion } from "./SidebarLists";
import { SectionTitle } from "./SidebarLists";
import { SourceCard, SourceCards } from "./Sources";
import { t } from "./i18n";
import { hostOf } from "./node-facts";
import type { TechnologyResearch } from "./payload";
import { INK } from "./palette";

const SHOWN = 3;
const LEVELS = 9;

/** "2021", "2021-05" or "2021-05-04" as a number of years */
function yearOf(date: string): number {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return y + (m - 1) / 12 + (d - 1) / 365;
}

/** The nine steps of readiness as rising bars, filled up to its level: the same glyph as on www. */
export function TrlGlyph({ level, color }: { level: number; color: string }) {
  return (
    <span aria-hidden="true" className="inline-flex h-3 w-14 shrink-0 items-center gap-[2px]">
      {Array.from({ length: LEVELS }, (_, i) => (
        <span
          key={i + 1}
          className="w-full rounded-full bg-ink/15"
          style={i < level ? { height: `${Math.round(33 + (i / (LEVELS - 1)) * 67)}%`, backgroundColor: color } : { height: "33%" }}
        />
      ))}
    </span>
  );
}

/** When the technology reached each level, from the earliest event that shows it. */
export function ReadinessOverTime({
  id,
  history,
  level,
  color,
  expansion,
}: {
  id: string;
  history: NonNullable<TechnologyResearch["history"]>;
  /** Its level today, which can be above the last dated one */
  level?: number | null;
  color: string;
  expansion: Expansion;
}) {
  const events = [...history].sort((a, b) => a.reached_on.localeCompare(b.reached_on) || a.level - b.level);
  const first = events[0];
  if (!first) return null;
  const now = new Date().getUTCFullYear() + 1;
  const start = Math.floor(yearOf(first.reached_on));
  const x = (date: string) => ((yearOf(date) - start) / Math.max(1, now - start)) * 100;
  const y = (n: number) => 100 - ((n - 1) / (LEVELS - 1)) * 100;
  let top = 0;
  const steps = events.filter((e) => {
    if (e.level <= top) return false;
    top = e.level;
    return true;
  });
  const line = steps.map((e, i) => `${i === 0 ? "M" : "H"}${x(e.reached_on)}${i === 0 ? "," : "V"}${y(e.level)}`).join("");
  return (
    <section aria-label={t("Readiness over time")}>
      <SectionTitle label={t("Readiness over time")} count={events.length} />
      <div className="mb-1.5 px-1 py-1">
        <div aria-hidden="true" className="relative mx-1.5 mt-3 h-16">
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            <line x1="0" x2="100" y1="100" y2="100" stroke={INK} strokeOpacity="0.2" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            <path d={`${line}H100`} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {steps.map((e) => (
            <span key={e.level} style={{ left: `${x(e.reached_on)}%`, top: `${y(e.level)}%` }} className="absolute">
              <span style={{ backgroundColor: color }} className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" />
              <span className="absolute bottom-1.5 -translate-x-1/2 font-mono text-[11px] leading-none text-ink/90">{e.level}</span>
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="mt-1.5 flex justify-between font-mono text-[11px] leading-none text-ink/65">
          <span>{start}</span>
          <span>{now - 1}</span>
        </div>
        {typeof level === "number" && level > top && (
          <p className="mt-2 text-[11px] leading-snug text-ink/75">{t("No dated event yet for TRL {n}.", { n: level })}</p>
        )}
      </div>
      <SourceCards
        shown={1}
        id={`${id}:readiness`}
        expansion={expansion}
        cards={[...events].reverse().map((e) => (
          <li key={`${e.level}:${e.reached_on}`}>
            <SourceCard
              url={e.source.url}
              when={`${e.reached_on} · TRL ${e.level}`}
              title={e.event}
              meta={[e.source.title ?? hostOf(e.source.url), e.confidence === "low" && t("Weak evidence")]}
            />
          </li>
        ))}
      />
    </section>
  );
}

/** What a verdict of Hindsight says, in the words of a reader who does not know it */
function verdictText(verdict: string | null): string {
  switch (verdict) {
    case "hit":
      return t("It came true");
    case "partial":
      return t("It came true in part");
    case "miss":
      return t("It did not come true");
    case "persisted":
    case "renamed":
      return t("The publisher kept naming it");
    case "faded":
    case "recycled":
      return t("The publisher stopped naming it");
    default:
      return t("Not graded yet");
  }
}

/** Published forecasts about the technology, and what became of them. The reader stays on the map: no way out to our site. */
export function Forecasts({ id, forecasts, expansion }: { id: string; forecasts: NonNullable<TechnologyResearch["forecasts"]>; expansion: Expansion }) {
  // About this technology itself first, then those with a verdict, then the oldest.
  const rank = (f: (typeof forecasts)[number]) => (f.about.relation === "same" ? 0 : 2) + (f.verdict ? 0 : 1);
  const rows = [...forecasts].sort((a, b) => rank(a) - rank(b) || a.year - b.year);
  return (
    <section aria-label={t("What was expected")}>
      <SectionTitle label={t("What was expected")} count={rows.length} />
      <SourceCards
        shown={SHOWN}
        id={`${id}:forecasts`}
        expansion={expansion}
        cards={rows.map((f) => (
          <li key={f.url}>
            <SourceCard
              when={`${f.year} · ${verdictText(f.verdict)}`}
              title={f.statement}
              meta={[f.about.relation !== "same" && t("About {name}", { name: f.about.title })]}
            />
          </li>
        ))}
      />
    </section>
  );
}
