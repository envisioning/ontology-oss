import { type Expansion, SectionTitle } from "./SidebarLists";
import { ShowAll } from "./NodeRow";
import { Trend } from "./Trend";
import { numberText, t } from "./i18n";
import type { Model } from "./model";
import { type Measure, type NumberChart, chartsOf } from "./measures";
import { type Point, changeOf, dateName, isMonthly } from "./series";
import { useOpenName } from "./unfolding";

const CHARTS = 4;
const TILES = 6;
const BOX = "rounded-lg dense:rounded border border-ink/10 bg-raised";

const idOf = (m: Measure) => `measure:${m.metric}`;
/** The colour of what it measures, so a number about the market looks like the market on the map */
const colorOf = (model: Model, m: Measure) => model.row(m.node_id && model.has(m.node_id) ? m.node_id : idOf(m)).color;

/**
 * Shared `[first, last]` timeline for visible line charts, so charts with shorter recent histories
 * start at their own date instead of stretching to full width and misaligning with charts above.
 * Excludes multi-decade outliers (>5x median duration) and charts that would shrink below 20% width.
 */
function sharedSpan(charts: readonly NumberChart[]): Map<NumberChart, readonly [Point, Point]> {
  const timed = charts
    .filter((c) => c.inTime && !isMonthly(c.rows[0]!.points))
    .map((c) => {
      const pts = c.rows.flatMap((r) => r.points).sort((a, b) => a.at - b.at);
      return { chart: c, first: pts[0]!, last: pts[pts.length - 1]!, dur: pts[pts.length - 1]!.at - pts[0]!.at };
    })
    .filter((t) => t.dur > 0);
  if (timed.length < 2) return new Map();
  const durs = timed.map((t) => t.dur).sort((a, b) => a - b);
  const median = durs[Math.floor(durs.length / 2)]!;
  const group = timed.filter((t) => t.dur <= median * 5);
  if (group.length < 2) return new Map();
  const first = group.reduce((a, b) => (b.first.at < a.first.at ? b : a)).first;
  const last = group.reduce((a, b) => (b.last.at > a.last.at ? b : a)).last;
  const whole = last.at - first.at;
  if (whole <= 0) return new Map();
  const out = new Map<NumberChart, readonly [Point, Point]>();
  for (const t of group) {
    if (t.dur / whole >= 0.2) out.set(t.chart, [first, last]);
  }
  return out.size >= 2 ? out : new Map();
}

/** The numbers of the map: what moves in time and what compares first, then the single values. Each opens its KPI. */
export function Numbers({ model, expansion }: { model: Model; expansion: Expansion }) {
  const openName = useOpenName();
  const { charts, single } = chartsOf(model.payload);
  if (charts.length + single.length === 0) return null;
  const allCharts = expansion.isOpen("charts");
  const allTiles = expansion.isOpen("measures");
  const shown = allCharts ? charts : charts.slice(0, CHARTS);
  const spans = sharedSpan(shown);
  return (
    <section aria-label={t("Key numbers")}>
      <SectionTitle
        label={t("Key numbers")}
        count={charts.reduce((n, c) => n + c.rows.length, single.length)}
        note={t("Press a number to see where it comes from.")}
      />
      {charts.length > 0 && (
        <div className="grows space-y-1.5">
          {shown.map((c) =>
            c.group ? (
              <Compared key={c.group} chart={c} model={model} span={spans.get(c)} />
            ) : (
              <InTime key={c.rows[0]!.measure.metric} chart={c} model={model} span={spans.get(c)} />
            ),
          )}
        </div>
      )}
      {charts.length > CHARTS && (
        <ShowAll open={allCharts} count={charts.length} onPress={() => expansion.toggle("charts")} />
      )}
      {single.length > 0 && (
        <div className="mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-1.5">
          {(allTiles ? single : single.slice(0, TILES)).map((m) => (
            <button
              key={m.metric}
              type="button"
              onClick={() => openName(idOf(m))}
              className={`px-2.5 py-2 text-left transition-colors hover:border-ink/40 ${BOX}`}
            >
              <span className="block font-mono text-sm font-semibold leading-tight text-ink">
                {numberText(m.value ?? 0)} <span className="text-[11px] font-normal text-ink/65">{m.unit}</span>
              </span>
              <span className="mt-1 block text-[11px] leading-snug text-ink/80">{m.label}</span>
            </button>
          ))}
        </div>
      )}
      {single.length > TILES && (
        <ShowAll open={allTiles} count={single.length} onPress={() => expansion.toggle("measures")} />
      )}
    </section>
  );
}

/** One number over time, on the full width. The head opens it; the chart itself is read with the pointer. */
function InTime({ chart, model, span }: { chart: NumberChart; model: Model; span?: readonly [Point, Point] }) {
  const openName = useOpenName();
  const { measure, points } = chart.rows[0]!;
  const last = points[points.length - 1]!;
  const change = changeOf(points, measure.unit);
  return (
    <div className={BOX}>
      <button
        type="button"
        onClick={() => openName(idOf(measure))}
        className="block w-full rounded-[inherit] px-3 dense:px-2.5 pt-2 text-left"
      >
        <span className="block text-sm dense:text-xs font-medium leading-snug text-ink/90">{measure.label}</span>
        <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
          <span className="font-mono text-lg font-semibold leading-tight text-ink">
            {numberText(last.value)} <span className="text-[11px] font-normal text-ink/65">{measure.unit}</span>
          </span>
          {change && <span className="text-[11px] leading-snug text-ink/80">{change}</span>}
        </span>
      </button>
      <div className="px-3 dense:px-2.5 pb-2.5">
        <Trend points={points} color={colorOf(model, measure)} labels span={span} />
      </div>
    </div>
  );
}

/** Where a history stands in the time of its whole comparison, so the same month is under the same month */
function placeIn(points: readonly Point[], first: Point, last: Point) {
  const monthly = isMonthly(points);
  // A bar fills its month; a point on a line has no width.
  const at = (p: Point) => (monthly ? Number(p.date.slice(0, 4)) * 12 + Number(p.date.slice(5, 7)) : p.at);
  const whole = at(last) - at(first) + (monthly ? 1 : 0) || 1;
  return {
    marginLeft: `${((at(points[0]!) - at(first)) / whole) * 100}%`,
    marginRight: `${((at(last) - at(points[points.length - 1]!)) / whole) * 100}%`,
  };
}

/** Numbers of one kind side by side, all on one scale: a small chart each when they have a history, a bar when not */
function Compared({ chart, model, span: shared }: { chart: NumberChart; model: Model; span?: readonly [Point, Point] }) {
  const openName = useOpenName();
  const { rows, high } = chart;
  const every = rows.flatMap((r) => r.points).sort((a, b) => a.at - b.at);
  const [first, last] = [every[0]!, every[every.length - 1]!];
  const named = rows[0]!.points;
  const span = chart.inTime ? t("{from} to {to}", { from: dateName(named, first), to: dateName(named, last) }) : last.date.slice(0, 10);
  const lineSpan = shared ?? [first, last];
  return (
    <div className={`px-3 dense:px-2.5 py-2 ${BOX}`}>
      <h4 className="text-sm dense:text-xs font-medium leading-snug text-ink/90">{chart.group}</h4>
      <p className="mb-1 text-[11px] leading-snug text-ink/75">{[rows[0]!.measure.unit, span].filter(Boolean).join(" · ")}</p>
      {rows.map(({ measure, points }) => {
        const value = points[points.length - 1]!.value;
        const color = colorOf(model, measure);
        return (
          <button
            key={measure.metric}
            type="button"
            onClick={() => openName(idOf(measure))}
            className="-mx-1 block min-h-8 w-[calc(100%+0.5rem)] rounded px-1 py-1 text-left transition-colors hover:bg-ink/5"
          >
            <span className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-[11px] leading-snug text-ink/85">{measure.label}</span>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-ink">{numberText(value)}</span>
            </span>
            {chart.inTime ? (
              isMonthly(points) ? (
                <span style={placeIn(points, first, last)} className="block">
                  <Trend points={points} color={color} high={high} />
                </span>
              ) : (
                <Trend points={points} color={color} high={high} span={lineSpan} />
              )
            ) : (
              <span aria-hidden="true" className="block h-2.5">
                <span
                  style={{ width: `${(Math.max(0, value) / high) * 100}%`, backgroundColor: color }}
                  className="block h-full min-w-px rounded-sm"
                />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
