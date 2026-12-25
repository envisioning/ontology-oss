import type { OrgGraphPayload } from "./payload";
import { type Point, seriesOf } from "./series";

export type Measure = NonNullable<OrgGraphPayload["measures"]>[number];

/** The newest row logged for every metric, in the order the map first wrote them */
export const latestMeasures = (payload: OrgGraphPayload | null): Measure[] => [
  ...new Map((payload?.measures ?? []).map((m) => [m.metric, m])).values(),
];

/** A KPI on its own. In a group its label is only the row ("Quest 3"), so the group goes before it. */
export const measureTitle = (m: Pick<Measure, "label" | "group">) => (m.group ? `${m.group}: ${m.label}` : m.label);

export interface NumberChart {
  /** Absent for one number over time */
  group?: string;
  rows: Array<{ measure: Measure; points: Point[] }>;
  /** Every row has a history */
  inTime: boolean;
  /** The highest value of all rows: they share one scale */
  high: number;
}

/**
 * What the numbers of a map can draw. A `group` of two or more is one comparison, highest first. A metric with a
 * history is a chart of its own. The rest are single values. The order is the order of the data.
 */
export function chartsOf(payload: OrgGraphPayload | null): { charts: NumberChart[]; single: Measure[] } {
  const known = latestMeasures(payload)
    .map((measure) => ({ measure, points: seriesOf(payload, measure.metric) }))
    .filter((r) => r.points.length > 0);
  const chart = (rows: NumberChart["rows"], group?: string): NumberChart => ({
    group,
    rows: group ? [...rows].sort((a, b) => b.points.at(-1)!.value - a.points.at(-1)!.value) : rows,
    inTime: rows.every((r) => r.points.length > 1),
    high: Math.max(...rows.flatMap((r) => r.points.map((p) => p.value))) || 1,
  });
  const charts: NumberChart[] = [];
  const single: Measure[] = [];
  const done = new Set<string>();
  for (const r of known) {
    const { group } = r.measure;
    const members = group ? known.filter((k) => k.measure.group === group) : [];
    if (group && members.length > 1) {
      if (!done.has(group)) charts.push(chart(members, group));
      done.add(group);
    } else if (r.points.length > 1) charts.push(chart([r]));
    else single.push({ ...r.measure, value: r.points[0]!.value, label: measureTitle(r.measure) });
  }
  return { charts, single };
}
