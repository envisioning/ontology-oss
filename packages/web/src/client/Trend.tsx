import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { barLabels, labelLeft, labelWidth, lineLabels } from "./bar-labels";
import { numberText } from "./i18n";
import { type Point, dateName, gapBefore, isMonthly, isYearly } from "./series";
import { INK } from "./palette";

/** The chart with its labels, in px */
const HEIGHT = 80;
/** Points closer than this are a line without dots. */
const DOTS = 7;

/** Shared active date across visible charts, so hovering one year highlights the same year on aligned charts. */
let activeDate: { date: string; owner: object } | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const getActiveDate = () => activeDate?.date ?? null;
const setActiveDate = (next: { date: string; owner: object } | null) => {
  if (activeDate?.date === next?.date && activeDate?.owner === next?.owner) return;
  activeDate = next;
  for (const fn of listeners) fn();
};

/** What the pointer reads off a chart, and how wide the chart is */
function useReading(points: readonly Point[], indexAt: (x: number, width: number) => number) {
  const chart = useRef<HTMLSpanElement>(null);
  const owner = useRef({});
  const [width, setWidth] = useState(0);
  const [localAt, setLocalAt] = useState<number | null>(null);
  const syncedDate = useSyncExternalStore(subscribe, getActiveDate, () => null);
  useLayoutEffect(() => {
    const el = chart.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const me = owner.current;
    return () => {
      if (activeDate?.owner === me) setActiveDate(null);
    };
  }, []);
  const pick = (next: number | null) => {
    setLocalAt(next);
    if (next === null) {
      if (activeDate?.owner === owner.current) setActiveDate(null);
    } else {
      const point = points[next];
      if (point) setActiveDate({ date: dateName(points, point), owner: owner.current });
    }
  };
  const syncedAt =
    localAt === null && syncedDate !== null
      ? points.findIndex((p) => dateName(points, p) === syncedDate)
      : -1;
  const at = localAt ?? (syncedAt >= 0 ? syncedAt : null);
  const under = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return indexAt(e.clientX - box.left, box.width || 1);
  };
  return {
    chart,
    width,
    at,
    reading: {
      // A finger has no hover: a tap shows the value, a second tap on it clears it.
      onPointerDown: (e: PointerEvent) => {
        if (e.pointerType !== "touch") return;
        const next = under(e);
        pick(next === at ? null : next);
      },
      onPointerMove: (e: PointerEvent) => e.pointerType !== "touch" && pick(under(e)),
      onPointerLeave: (e: PointerEvent) => e.pointerType !== "touch" && pick(null),
    },
  };
}

/** The date and the value under the pointer */
function Reading({ date, text, left, bottom }: { date: string; text: string; left: number; bottom: string }) {
  return (
    <span
      style={{ left, bottom }}
      className="pointer-events-none absolute z-10 whitespace-nowrap rounded-sm bg-raised px-1.5 py-1 font-mono text-[11px] leading-none text-ink/75"
    >
      {date} <span className="font-semibold text-ink">{text}</span>
    </span>
  );
}

/**
 * A KPI in time. The distance between two points is the time between them, and the height starts at zero,
 * so a small change looks small. The pointer reads every value. `labels` writes the values that matter and the dates.
 * `high` is the top of the scale when charts stand under each other and compare.
 * `span` aligns a shorter line chart onto a wider shared `[first, last]` timeline.
 */
export function Trend({
  points,
  color,
  labels = false,
  high,
  span,
}: {
  points: readonly Point[];
  color: string;
  labels?: boolean;
  high?: number;
  span?: readonly [Point, Point];
}) {
  if (points.length < 2) return null;
  return isMonthly(points) ? <Bars points={points} color={color} labels={labels} top={high} /> : <Line points={points} color={color} labels={labels} top={high} span={span} />;
}

/** Years to name under a line: the first, the last, and round ones where there is room. Other dates only at the ends. */
function datesUnder(points: readonly Point[], xs: readonly number[], plot: number) {
  const end = points.length - 1;
  const name = (i: number) => dateName(points, points[i]!);
  const startX = xs[0] ?? 0;
  const endX = xs[end] ?? plot;
  const startWide = labelWidth(name(0));
  const endWide = labelWidth(name(end));
  const endLeft = Math.max(0, Math.min(plot - endWide, endX < plot ? endX - endWide / 2 : plot - endWide));
  const rawStart = Math.max(0, Math.min(plot - startWide, startX > 0 ? startX - startWide / 2 : 0));
  const startLeft = Math.max(0, Math.min(rawStart, endLeft - startWide - 6));
  const ends = [
    { text: name(0), left: startLeft },
    { text: name(end), left: endLeft },
  ];
  if (!isYearly(points) || plot <= 0) return ends;
  const [from, to] = [Number(name(0)), Number(name(end))];
  const spanWidth = endX - startX;
  if (spanWidth <= 0) return ends;
  const wide = labelWidth("2000");
  const step = [1, 2, 5, 10, 20, 50].find((n) => (n / (to - from)) * spanWidth >= wide * 2) ?? 100;
  const between = [];
  for (let year = Math.ceil(from / step) * step; year < to; year += step) {
    const left = startX + ((year - from) / (to - from)) * spanWidth - wide / 2;
    if (left > startLeft + startWide + 12 && left + wide + 12 < endLeft) between.push({ text: String(year), left });
  }
  return [ends[0]!, ...between, ends[1]!];
}

function Line({
  points,
  color,
  labels,
  top = 0,
  span,
}: {
  points: readonly Point[];
  color: string;
  labels: boolean;
  top?: number;
  span?: readonly [Point, Point];
}) {
  const first = points[0]!;
  const end = points.length - 1;
  const last = points[end]!;
  const [spanFirst, spanLast] = span ?? [first, last];
  const low = Math.min(0, ...points.map((p) => p.value));
  const high = Math.max(0, top, ...points.map((p) => p.value));
  const x = (p: Point) => (p.at - spanFirst.at) / (spanLast.at - spanFirst.at || 1);
  const y = (value: number) => (value - low) / (high - low || 1);
  const texts = points.map((p) => numberText(p.value));
  const { chart, width, at, reading } = useReading(points, (px, wide) => {
    const share = px / wide;
    return points.reduce((best, p, i) => (Math.abs(x(p) - share) < Math.abs(x(points[best]!) - share) ? i : best), 0);
  });
  const xs = points.map((p) => x(p) * width);
  const place = (p: Point) => `${x(p) * 100},${100 - y(p.value) * 100}`;
  const zero = 100 - y(0) * 100;
  // Runs without missing years. Between two runs the line is faint and has no area.
  const runs: Point[][] = [];
  const gaps: Array<[Point, Point]> = [];
  points.forEach((p, i) => {
    if (i > 0 && !gapBefore(points, i)) runs[runs.length - 1]!.push(p);
    else {
      if (i > 0) gaps.push([points[i - 1]!, p]);
      runs.push([p]);
    }
  });
  const dotted = width === 0 || (xs[end]! - xs[0]!) / end >= DOTS;
  const shown = at === null ? undefined : points[at];
  const date = shown ? dateName(points, shown) : "";
  const picture = (
    <span
      ref={chart}
      aria-hidden="true"
      {...reading}
      style={{ height: labels ? HEIGHT : 28 }}
      className="relative block"
    >
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <line x1="0" x2="100" y1={zero} y2={zero} stroke={INK} strokeOpacity="0.2" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {gaps.map(([a, b]) => (
          <polyline key={a.at} points={`${place(a)} ${place(b)}`} fill="none" stroke={color} strokeOpacity="0.4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {runs.map((run) => (
          <g key={run[0]!.at}>
            <polygon points={`${x(run[0]!) * 100},${zero} ${run.map(place).join(" ")} ${x(run[run.length - 1]!) * 100},${zero}`} fill={color} fillOpacity="0.14" />
            <polyline points={run.map(place).join(" ")} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
      {shown && <span style={{ left: `${x(shown) * 100}%` }} className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-ink/35" />}
      {points.map(
        (p, i) =>
          (dotted || i === end || i === at) && (
            <span
              key={p.at}
              style={{ left: `${x(p) * 100}%`, bottom: `${y(p.value) * 100}%`, backgroundColor: i === at ? INK : color }}
              className={`pointer-events-none absolute -translate-x-1/2 translate-y-1/2 rounded-full ${i === at ? "h-2 w-2" : i === end ? "h-1.5 w-1.5" : "h-1 w-1"}`}
            />
          ),
      )}
      {labels &&
        !shown &&
        lineLabels(xs, points.map((p) => y(p.value) * HEIGHT), texts, width).map(({ index, left, bottom }) => (
          <span
            key={index}
            style={{ left, bottom }}
            className={`pointer-events-none absolute whitespace-nowrap font-mono text-[11px] leading-none ${index === end ? "font-semibold text-ink" : "text-ink/75"}`}
          >
            {texts[index]}
          </span>
        ))}
      {shown && at !== null && (
        <Reading
          date={date}
          text={texts[at]!}
          left={Math.max(0, Math.min(width - labelWidth(`${date} ${texts[at]}`) - 12, xs[at]! - labelWidth(`${date} ${texts[at]}`) / 2 - 6))}
          bottom={labels ? `calc(${y(Math.max(0, shown.value)) * 100}% + 8px)` : "calc(100% + 2px)"}
        />
      )}
    </span>
  );
  if (!labels) return <span className="mx-1 block">{picture}</span>;
  return (
    <div
      role="img"
      aria-label={points.map((p, i) => [dateName(points, p), texts[i]].join(": ")).join(", ")}
      className="px-1 pt-6"
    >
      {picture}
      <span aria-hidden="true" className="relative mt-2 block h-3">
        {width > 0 &&
          datesUnder(points, xs, width).map((d) => (
            <span key={d.text} style={{ left: d.left }} className="absolute whitespace-nowrap font-mono text-[11px] leading-none text-ink/65">
              {d.text}
            </span>
          ))}
      </span>
    </div>
  );
}

/** A total per month: one bar for each, from zero. The month under the pointer shows its value. */
function Bars({ points, color, labels, top = 0 }: { points: readonly Point[]; color: string; labels: boolean; top?: number }) {
  const high = Math.max(top || 1, ...points.map((p) => p.value));
  const share = (p: Point) => Math.max(0, p.value) / high;
  const end = points.length - 1;
  const texts = points.map((p) => numberText(p.value));
  const { chart, width, at, reading } = useReading(points, (x, wide) => Math.max(0, Math.min(end, Math.floor((x / wide) * points.length))));
  const shown = at === null ? undefined : points[at];
  const month = shown?.date.slice(0, 7) ?? "";
  const bars = (
    <span
      ref={chart}
      aria-hidden="true"
      {...reading}
      className={`relative flex items-end border-b border-ink/20 ${labels ? "h-20" : "h-7"}`}
    >
      {points.map((p, i) => (
        <span key={p.at} className="flex h-full min-w-0 flex-1 items-end px-px">
          <span
            style={{ height: `${share(p) * 100}%`, backgroundColor: color, opacity: i === (at ?? end) ? 1 : 0.6 }}
            className="block w-full rounded-t-sm"
          />
        </span>
      ))}
      {labels &&
        !shown &&
        barLabels(points.map((p) => p.value), texts, width).map(({ index, left, over }) => (
          <span
            key={index}
            style={{ left, bottom: `calc(${over * 100}% + 5px)` }}
            className={`pointer-events-none absolute whitespace-nowrap font-mono text-[11px] leading-none ${index === end ? "font-semibold text-ink" : "text-ink/75"}`}
          >
            {texts[index]}
          </span>
        ))}
      {shown && at !== null && (
        <Reading
          date={month}
          text={texts[at]!}
          left={labelLeft(at, points.length, `${month} ${texts[at]}`, width - 12)}
          bottom={labels ? `calc(${share(shown) * 100}% + 3px)` : "calc(100% + 2px)"}
        />
      )}
    </span>
  );
  if (!labels) return bars;
  return (
    <div role="img" aria-label={points.map((p, i) => [p.date.slice(0, 7), texts[i]].join(": ")).join(", ")} className="pt-5">
      {bars}
      <span aria-hidden="true" className="mt-1.5 flex justify-between font-mono text-[11px] leading-none text-ink/65">
        <span>{points[0]!.date.slice(0, 7)}</span>
        <span>{points[end]!.date.slice(0, 7)}</span>
      </span>
    </div>
  );
}
