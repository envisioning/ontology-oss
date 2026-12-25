/** Dates as the data has them: a day, a month ("2026-05") or a quarter ("2026-Q2", which counts as its last month). */
export const sortableDay = (d = "") =>
  d.replace(/^(\d{4})-?Q([1-4])$/i, (_, year, q) => `${year}-${String(Number(q) * 3).padStart(2, "0")}-31`);

/** Months since year 0, so they can be counted. Null when the date names no month. */
export function monthOf(date?: string | null): number | null {
  const m = /^(\d{4})-(\d{2})/.exec(sortableDay(date ?? ""));
  const month = Number(m?.[2]);
  return m && month >= 1 && month <= 12 ? Number(m[1]) * 12 + month - 1 : null;
}

/** "2026-05" */
export const monthName = (month: number) => `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`;

/** Where a date stands in time, in ms. A month or a quarter counts from its last days, as a value "as of" it does. */
export function momentOf(date?: string | null): number | null {
  const month = monthOf(date);
  if (month === null) return null;
  const day = /^\d{4}-\d{2}-(\d{2})/.exec(date ?? "")?.[1];
  return day ? Date.UTC(Math.floor(month / 12), month % 12, Number(day)) : Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0);
}

/** From one month to another, both included */
export type Period = readonly [from: number, to: number];

export const periodText = ([from, to]: Period) => `${monthName(from)}..${monthName(to)}`;

export function parsePeriod(text?: string | null): Period | null {
  const [a, b, rest] = (text ?? "").split("..").map((x) => (/^\d{4}-\d{2}$/.test(x) ? monthOf(x) : null));
  return a == null || b == null || rest !== undefined || a > b ? null : [a, b];
}

/** True for everything when no period is chosen */
export function inPeriod(period: Period | null, date?: string | null): boolean {
  if (!period) return true;
  const month = monthOf(date);
  return month !== null && month >= period[0] && month <= period[1];
}
