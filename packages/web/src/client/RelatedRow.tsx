import { Explainer } from "./Explainer";
import { Names } from "./Names";
import { Forecasts, ReadinessOverTime, TrlGlyph } from "./Research";
import { type Expansion, FoldRow } from "./SidebarLists";
import { readingOf } from "./glossary";
import { lead, t } from "./i18n";
import type { TechnologyResearch } from "./payload";
import type { RelatedTechnology } from "./technology";

/** A technology nobody has judged for this organization. It opens here with what the research says, like one on the map. */
export function RelatedRow({
  technology: { id, title, summary, near },
  research,
  color,
  expansion,
}: {
  technology: RelatedTechnology;
  research?: TechnologyResearch;
  color: string;
  expansion: Expansion;
}) {
  const row = `related:${id}`;
  const open = expansion.isOpen(row);
  const level = research?.level;
  const note = level === undefined ? undefined : readingOf("Readiness", `TRL ${level}`).note;
  const description = research?.description?.filter((p) => p !== summary);
  return (
    <div>
      <FoldRow
        open={open}
        onToggle={() => expansion.toggle(row)}
        dataRow={row}
        label={title}
        subtitle={summary}
        meta={level === undefined ? undefined : <span className="font-mono text-[11px] text-ink/75">{t("TRL {n} of 9", { n: level })}</span>}
      >
        {open && (
          <div className="space-y-4 p-1">
            {level !== undefined && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-snug">
                <TrlGlyph level={level} color={color} />
                <span className="font-medium text-ink">{t("TRL {n} of 9", { n: level })}</span>
                {note && <span className="text-ink/75">{t(note)}</span>}
              </p>
            )}
            <p className="text-xs leading-snug text-ink/75">
              <Names lead={lead("Close to")} names={[near]} />
            </p>
            {research?.explainer && (
              <Explainer file={research.explainer} text={research.explainer_text} title={title} color={color} />
            )}
            {description && description.length > 0 && (
              <div className="space-y-2 text-[13px] leading-relaxed break-words text-ink/85">
                {description.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            )}
            {research?.history?.length ? (
              <ReadinessOverTime id={row} history={research.history} level={level} color={color} expansion={expansion} />
            ) : null}
            {research?.forecasts?.length ? <Forecasts id={row} forecasts={research.forecasts} expansion={expansion} /> : null}
          </div>
        )}
      </FoldRow>
    </div>
  );
}
