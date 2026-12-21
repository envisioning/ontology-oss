import type { ReactNode } from "react";
import { Chevron, ShowAll } from "./NodeRow";
import { type Expansion, SectionTitle } from "./SidebarLists";
import { Unfold } from "./Unfold";
import { type Business, type BusinessRow, SOON_DAYS, type Stage, type Stat } from "./business";
import { lights } from "./light";
import type { Model } from "./model";
import { Card, useBody, useCard } from "./unfolding";

const SHOWN = 5;
const NONE: string[] = [];
const PIPELINE_HELP =
  "Each block is one lead, or one licence once signed. Red is stuck: no owner, no next step, a step that is overdue, or a step without a date and nothing for 14 days.";
/** One box on the Overview. What it opens into stays inside its border. */
const BOX = "rounded-lg md:rounded border bg-[#1e1f27] transition-colors";

/** Money, what needs someone and the pipeline. Every number opens the records behind it. */
export function BusinessBlocks({ business, model, expansion }: { business: Business; model: Model; expansion: Expansion }) {
  const { stats, needs, pipeline, stages, asOf } = business;
  const allNeeds = expansion.isOpen("needs");
  return (
    <>
      <section aria-label="Position" className="md:!mt-0">
        <Stats stats={stats} model={model} expansion={expansion} />
        <p className="mt-1.5 text-[11px] text-white/65">As of {asOf}</p>
      </section>

      {needs.length > 0 && (
        <section aria-label="Needs you">
          <SectionTitle label="Needs you" count={needs.length} />
          <Rows section="needs" rows={allNeeds ? needs : needs.slice(0, SHOWN)} model={model} />
          {needs.length > SHOWN && (
            <ShowAll open={allNeeds} count={needs.length} onPress={() => expansion.toggle("needs")} />
          )}
        </section>
      )}

      {stages.length > 0 && (
        <section aria-label={pipeline}>
          <SectionTitle label={pipeline} note={PIPELINE_HELP} />
          <div className="space-y-1">
            {stages.map((stage) => (
              <StageRow key={stage.label} stage={stage} model={model} expansion={expansion} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** The numbers. An open one takes the whole row and grows around what is behind it. */
function Stats({ stats, model, expansion }: { stats: Stat[]; model: Model; expansion: Expansion }) {
  const keyOf = (s: Stat) => `stat:${s.key}`;
  const at = stats.findIndex((s) => expansion.isOpen(keyOf(s)));
  const open = stats[at];
  // The open tile starts its row, so it grows where it is and its neighbour moves under it.
  const start = at - (at % 2);
  const ordered = open ? [...stats.slice(0, start), open, ...stats.slice(start).filter((s) => s !== open)] : stats;
  return (
    <div className="grid grid-cols-2 gap-1">
      {ordered.map((s) => (
        <StatTile
          key={s.key}
          stat={s}
          isOpen={s === open}
          model={model}
          onPress={() => {
            // One at a time, so the numbers stay close to each other.
            if (open && open !== s) expansion.toggle(keyOf(open));
            expansion.toggle(keyOf(s));
          }}
        />
      ))}
    </div>
  );
}

function StatTile({ stat, isOpen, model, onPress }: { stat: Stat; isOpen: boolean; model: Model; onPress: () => void }) {
  const parts = stat.parts ?? [];
  return (
    <div className={`flex flex-col ${BOX} ${isOpen ? "col-span-2 border-white/40" : "border-white/10 hover:border-white/40"}`}>
      <button
        type="button"
        aria-expanded={isOpen}
        {...lights({ ids: stat.itemId ? [stat.itemId] : idsOf(stat.rows) })}
        onClick={onPress}
        className="flex flex-1 flex-col justify-between gap-1 rounded-[inherit] px-3 md:px-2.5 py-2 text-left"
      >
        <span className="text-xs md:text-[11px] leading-snug text-white/75">{stat.label}</span>
        <span className="flex items-baseline justify-between gap-2">
          <span className={`text-lg font-semibold leading-tight ${stat.stuck ? "text-stuck" : "text-white"}`}>{stat.value}</span>
          <Chevron open={isOpen} />
        </span>
        {/* Open, the parts are the headings of the lists below. */}
        {!isOpen &&
          parts.map((p) => (
            <span key={p.title} className="flex justify-between gap-2 text-[11px] leading-snug text-white/75">
              <span className="min-w-0">{p.title}</span>
              {parts.length > 1 && <span className="shrink-0 font-mono">{p.value}</span>}
            </span>
          ))}
      </button>
      {/* Closed, it is gone at once: the tile is narrow again and cannot hold it. */}
      <div className={isOpen ? "" : "hidden"}>
        <Unfold open={isOpen}>
          <div className="px-3 md:px-2.5 pt-1 pb-2.5">
            <StatDetail stat={stat} model={model} />
          </div>
        </Unfold>
      </div>
    </div>
  );
}

/** What is behind a number: the item it is, or the records it adds up */
function StatDetail({ stat, model }: { stat: Stat; model: Model }) {
  const body = useBody();
  const section = `stat:${stat.key}`;
  if (stat.itemId) {
    return (
      <>
        <p className="pb-2 text-xs font-medium leading-snug text-white/85">{model.row(stat.itemId).title}</p>
        {body(stat.itemId)}
      </>
    );
  }
  if (stat.rows.length === 0) return <p className="text-xs text-white/75">None.</p>;
  if (!stat.parts?.length) return <Rows section={section} rows={stat.rows} model={model} />;
  return (
    <div className="space-y-2">
      {stat.parts.map((p) => (
        <section key={p.title} aria-label={p.title}>
          <h4 className="flex justify-between gap-2 py-1 text-[11px] font-semibold text-white">
            <span>{p.title}</span>
            <span className="font-mono font-normal text-white/75">{p.value}</span>
          </h4>
          <Rows section={section} rows={p.rows.map((r) => ({ ...r, offering: undefined }))} model={model} />
        </section>
      ))}
    </div>
  );
}

const idsOf = (rows: BusinessRow[]) => rows.flatMap((r) => r.item ?? NONE);

/** One stage. A bar has a part for each record in it; the parts that are stuck are red. */
function StageRow({ stage, model, expansion }: { stage: Stage; model: Model; expansion: Expansion }) {
  const key = `stage:${stage.label}`;
  const isOpen = expansion.isOpen(key);
  const warned = stage.rows.filter((r) => r.warn).length;
  return (
    <div className={`${BOX} ${isOpen ? "border-white/40" : "border-white/10 hover:border-white/40"}`}>
      <button
        type="button"
        aria-expanded={isOpen}
        {...lights({ ids: idsOf(stage.rows) })}
        onClick={() => expansion.toggle(key)}
        className="w-full rounded-[inherit] px-3 md:px-2.5 py-2 md:py-1.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm md:text-xs">
          <span className="min-w-0 flex-1 font-medium text-white/90">{stage.label}</span>
          {warned > 0 && (
            <span className={`text-[11px] font-semibold ${stage.unit === "lead" ? "text-stuck" : "text-white"}`}>
              {warned} {stage.unit === "lead" ? "stuck" : `${warned === 1 ? "ends" : "end"} within ${SOON_DAYS} days`}
            </span>
          )}
          {stage.total && <span className="font-mono text-[11px] text-white/75">{stage.total}</span>}
          <span className="text-[11px] text-white/75">
            {stage.rows.length} {stage.unit}
            {stage.rows.length === 1 ? "" : "s"}
          </span>
          <Chevron open={isOpen} />
        </span>
        <span aria-hidden="true" className="mt-1.5 flex gap-0.5">
          {[...stage.rows]
            .sort((a, b) => Number(a.warn ?? false) - Number(b.warn ?? false))
            .map((r) => (
              <span key={r.key} className={`h-1.5 w-3.5 min-w-0 rounded-sm ${r.stuck ? "bg-stuck" : r.warn ? "bg-white" : "bg-white/40"}`} />
            ))}
        </span>
      </button>
      <Unfold open={isOpen}>
        <div className="px-3 md:px-2.5 pt-1 pb-2.5">
          <Rows section={key} rows={stage.rows} model={model} />
        </div>
      </Unfold>
    </div>
  );
}

function Rows({ section, rows, model }: { section: string; rows: BusinessRow[]; model: Model }) {
  return (
    <div className="space-y-1">
      {rows.map((row) =>
        row.item ? (
          <OpenRow key={row.key} row={row} item={row.item} at={`${section}:${row.key}`} model={model} />
        ) : (
          <div key={row.key} className={ROW}>
            <RowHead row={row}>
              <span className="min-w-0 flex-1 font-medium leading-snug">{row.title}</span>
            </RowHead>
          </div>
        ),
      )}
    </div>
  );
}

const ROW =
  "relative rounded-lg md:rounded border border-white/10 bg-[#1e1f27] px-3 md:px-2.5 py-2.5 md:py-1.5 text-sm md:text-xs text-white/85";

/** A record whose client is on the map: it unfolds the client. */
function OpenRow({ row, item, at, model }: { row: BusinessRow; item: string; at: string; model: Model }) {
  const card = useCard(item, at);
  return (
    <Card card={card}>
      <div {...lights({ ids: model.row(item).lightIds })} className={`${ROW} transition-colors hover:border-white/40`}>
        <RowHead row={row} open={card.isOpen}>
          <button
            type="button"
            data-row={item}
            aria-expanded={card.isOpen}
            onClick={card.toggle}
            className="row-main min-w-0 flex-1 font-medium leading-snug"
          >
            {row.title}
          </button>
        </RowHead>
      </div>
    </Card>
  );
}

function RowHead({ row, open, children }: { row: BusinessRow; open?: boolean; children: ReactNode }) {
  return (
    <>
      <span className="flex items-start gap-2">
        {children}
        {row.amount && <span className="shrink-0 font-mono text-[11px] text-white/85">{row.amount}</span>}
        {open !== undefined && <Chevron open={open} />}
      </span>
      <span className="mt-0.5 flex items-start justify-between gap-3 text-xs md:text-[11px] leading-snug">
        <span className={`min-w-0 ${row.stuck ? "font-semibold text-stuck" : row.warn ? "font-semibold text-white/90" : "text-white/75"}`}>
          {row.offering && `${row.offering} · `}
          {row.reason}
        </span>
        {row.href && (
          <a href={row.href} target="_blank" rel="noreferrer" aria-label={`${row.title} in Starlings`} className="name shrink-0 text-white/75">
            Starlings <span aria-hidden="true">↗</span>
          </a>
        )}
      </span>
      {row.then && <span className="mt-0.5 block text-xs md:text-[11px] leading-snug text-white/75">{row.then}</span>}
      {row.note && <span className="mt-0.5 block text-xs md:text-[11px] leading-snug text-white/75">{row.note}</span>}
    </>
  );
}
