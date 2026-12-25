import { numberText, t } from "./i18n";
import type { OrgGraphPayload } from "./payload";
import { momentOf } from "./time";

export interface Point {
  value: number;
  date: string;
  at: number;
}

/** The values of a KPI in time, one per date, oldest first. The last one logged for a date counts. */
export function seriesOf(payload: OrgGraphPayload | null, metric: string): Point[] {
  const byDate = new Map<number, Point>();
  for (const m of payload?.measures ?? []) {
    if (m.metric !== metric || m.value === null || m.status === "needs_baseline") continue;
    const at = momentOf(m.as_of);
    if (at !== null) byDate.set(at, { value: m.value, date: m.as_of, at });
  }
  return [...byDate.values()].sort((a, b) => a.at - b.at);
}

/** One value in every month, without a gap: a total per month, not a reading at a moment. */
export function isMonthly(points: readonly Point[]): boolean {
  const month = (p: Point) => Number(p.date.slice(0, 4)) * 12 + Number(p.date.slice(5, 7));
  return points.length > 1 && points.every((p, i) => i === 0 || month(p) - month(points[i - 1]!) === 1);
}

/** Every value is of a whole year. Its date is then the year, not the December it ends in. */
export const isYearly = (points: readonly Point[]) => points.length > 1 && points.every((p) => p.date.endsWith("-12-31"));

/** The date of a point as the chart writes it: "2019", or "2026-05" */
export const dateName = (points: readonly Point[], p: Point) => p.date.slice(0, isYearly(points) ? 4 : 7);

/** True when years are missing between this value and the one before it. The line there is a guess. */
export function gapBefore(points: readonly Point[], index: number): boolean {
  if (index < 1 || !isYearly(points)) return false;
  const step = (i: number) => Number(points[i]!.date.slice(0, 4)) - Number(points[i - 1]!.date.slice(0, 4));
  return step(index) > Math.min(...points.slice(1).map((_, i) => step(i + 1)));
}

const signed = (n: number) => {
  const digits = Math.abs(n) < 10 ? 1 : 0;
  const rounded = Number(n.toFixed(digits));
  return `${rounded > 0 ? "+" : ""}${numberText(rounded)}`;
};

/** How far it moved over the whole line, and since when. A share moves in points, everything else in percent. */
export function changeOf(points: readonly Point[], unit: string): string | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || first === last) return null;
  const since = dateName(points, first);
  if (unit.trim() === "%") return t("{n} points since {date}", { n: signed(last.value - first.value), date: since });
  // Through zero a percentage says nothing.
  if (first.value === 0 || first.value < 0 !== last.value < 0) return null;
  const n = signed(((last.value - first.value) / Math.abs(first.value)) * 100);
  return t("{n}% since {date}", { n, date: since });
}
