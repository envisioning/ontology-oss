import { X } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Tick, buzz } from "./haptics";
import { t, tn } from "./i18n";
import { holdLight } from "./light";
import type { Model } from "./model";
import { type Period, inPeriod, monthName, monthOf } from "./time";

/** How near to an edge of the period a press takes that edge, in pixels */
const GRIP = { mouse: 8, touch: 20 };
const DRAG_PX = 4;
/** The strip always shows this many months, up to the month of the data. */
const MONTHS = 12;

interface TimeStripProps {
  model: Model;
  period: Period | null;
  /** An open item, or the welcome, has the light of the map */
  quiet: boolean;
  onPeriod: (period: Period | null) => void;
  /** Shows what is in the period as a list */
  onList: () => void;
  onClose: () => void;
}

interface Drag {
  kind: "new" | "from" | "to" | "move";
  /** The month and the place where the press began */
  month: number;
  x: number;
  start: Period;
  moved: boolean;
}

/**
 * The last 12 months, up to the day of the data: what was seen in each, and what is expected. A period from a
 * link that lies outside them makes the strip longer. Null when the map has no signals.
 */
function monthsOf(model: Model, from?: number, to?: number) {
  const count = (dates: Array<string | undefined>) => {
    const out = new Map<number, number>();
    for (const d of dates) {
      const month = monthOf(d);
      if (month !== null) out.set(month, (out.get(month) ?? 0) + 1);
    }
    return out;
  };
  const seen = count(model.signalsByDate.map((s) => s.observed_at));
  const ahead = count(model.comingUp.map((u) => u.date));
  if (seen.size === 0) return null;
  const today = monthOf(model.payload?.built_at) ?? Math.max(...seen.keys());
  const last = Math.max(today, to ?? today);
  const first = Math.min(today - MONTHS + 1, from ?? today);
  const bars = Array.from({ length: last - first + 1 }, (_, i) => ({
    month: first + i,
    seen: seen.get(first + i) ?? 0,
    ahead: ahead.get(first + i) ?? 0,
  }));
  return { first, last, bars, most: Math.max(1, ...bars.map((b) => b.seen + b.ahead)) };
}

/**
 * Time under the map. Every month is as wide as the next, empty ones too. A drag chooses a period: the map
 * keeps what the signals and events of those months touch in the light, and the list of signals follows.
 */
export function TimeStrip({ model, period, quiet, onPeriod, onList, onClose }: TimeStripProps) {
  const axis = useMemo(() => monthsOf(model, period?.[0], period?.[1]), [model, period]);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  // While a finger is down. Only the period it leaves behind goes to `nav`.
  const [live, setLiveState] = useState<Period | null>(null);
  // The finger can leave before React has drawn its last month.
  const lastLive = useRef<Period | null>(null);
  const setLive = (next: Period | null) => {
    lastLive.current = next;
    setLiveState(next);
  };

  const dragging = live !== null;
  const now = live ?? period;
  const from = now?.[0];
  const to = now?.[1];
  const shown = useMemo<Period | null>(() => (from === undefined || to === undefined ? null : [from, to]), [from, to]);
  const { signals, events } = useMemo(() => {
    const span: Period | null = shown ?? (axis && [axis.first, axis.last]);
    return {
      signals: model.signalsByDate.filter((s) => inPeriod(span, s.observed_at)),
      events: model.comingUp.filter((u) => inPeriod(span, u.date)),
    };
  }, [axis, model, shown]);

  useEffect(() => {
    if (!axis || !shown || (quiet && !dragging)) return;
    holdLight({ ids: [...new Set([...signals, ...events].flatMap((x) => model.row(x.id).lightIds))], alone: true });
    return () => holdLight(null);
  }, [axis, dragging, events, model, quiet, shown, signals]);

  if (!axis) return null;
  const { first, last, bars, most } = axis;
  const total = last - first + 1;
  const left = (month: number) => `${((month - first) / total) * 100}%`;
  const [a, b] = shown ? [Math.max(first, shown[0]), Math.min(last, shown[1])] : [first, last];

  /** All of the time is no choice. */
  const choose = (next: Period) => onPeriod(next[0] <= first && next[1] >= last ? null : next);
  const within = (month: number) => Math.max(first, Math.min(last, month));
  const monthAt = (x: number) => {
    const box = track.current?.getBoundingClientRect();
    return box?.width ? within(first + Math.floor(((x - box.left) / box.width) * total)) : first;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.pointerType === "mouse" && e.button !== 0) || drag.current) return;
    const box = e.currentTarget.getBoundingClientRect();
    const month = monthAt(e.clientX);
    const grip = e.pointerType === "touch" ? GRIP.touch : GRIP.mouse;
    const away = (edge: number) => Math.abs(e.clientX - (box.left + ((edge - first) / total) * box.width));
    let kind: Drag["kind"] = "new";
    if (shown) {
      const [toLeft, toRight] = [away(a), away(b + 1)];
      if (Math.min(toLeft, toRight) <= grip) kind = toLeft < toRight ? "from" : "to";
      else if (month >= a && month <= b) kind = "move";
    }
    drag.current = { kind, month, x: e.clientX, start: [a, b], moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.x) < DRAG_PX) return;
    d.moved = true;
    const month = monthAt(e.clientX);
    const [s, f] = d.start;
    let next: Period;
    if (d.kind === "new") next = [Math.min(d.month, month), Math.max(d.month, month)];
    else if (d.kind === "from") next = [Math.min(month, f), f];
    else if (d.kind === "to") next = [s, Math.max(month, s)];
    else {
      const by = Math.max(first - s, Math.min(last - f, month - d.month));
      next = [s + by, f + by];
    }
    const was = lastLive.current;
    if (was && was[0] === next[0] && was[1] === next[1]) return;
    buzz("select");
    setLive(next);
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const chosen = lastLive.current;
    setLive(null);
    if (d.moved) {
      if (chosen) choose(chosen);
      return;
    }
    // A press without a drag takes one month; a second press on it lets go.
    buzz("select");
    if (period && a === b && d.month === a) onPeriod(null);
    else choose([d.month, d.month]);
  };
  const onPointerCancel = () => {
    drag.current = null;
    setLive(null);
  };

  const onKeyDown = (edge: "from" | "to") => (e: KeyboardEvent) => {
    const at = edge === "from" ? a : b;
    const steps: Record<string, number> = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      PageDown: at - 12,
      PageUp: at + 12,
      Home: first,
      End: last,
    };
    const step = steps[e.key];
    if (step === undefined) return;
    e.preventDefault();
    choose(edge === "from" ? [Math.min(within(step), b), b] : [a, Math.max(within(step), a)]);
  };

  // The first month in full, a January by its year, the others by their number. A long strip names only the years.
  const names = bars.flatMap(({ month }, i) => {
    const text = monthName(month);
    if (month % 12 === 0) return [{ month, text: text.slice(0, 4) }];
    if (i === 0) return [{ month, text: bars[1]?.month === undefined || bars[1].month % 12 === 0 ? text.slice(5) : text }];
    return total > MONTHS || i === 1 ? [] : [{ month, text: text.slice(5) }];
  });
  const what = [
    tn(signals.length, "{n} signal", "{n} signals"),
    events.length > 0 && t("{n} coming up", { n: events.length }),
  ]
    .filter(Boolean)
    .join(", ");
  const when = a === b ? monthName(a) : t("{from} to {to}", { from: monthName(a), to: monthName(b) });

  return (
    <section aria-label={t("Signals over time")} className="short:hidden shrink-0 select-none border-t border-ink/10 px-3 pb-2 pt-1">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            // The list has older signals too: it follows the months that this line counts.
            if (!shown && signals.length < model.signalsByDate.length) onPeriod([first, last]);
            onList();
          }}
          className="relative -ml-2 min-w-0 truncate rounded-md px-2 text-left text-xs text-ink/75 hover:bg-ink/5 hover:text-ink"
        >
          <span className={shown ? "font-semibold text-ink" : ""}>{when}</span>
          <span aria-live="polite" className="ml-2">
            {what}
          </span>
          <Tick />
        </button>
        {shown && (
          <button
            type="button"
            onClick={() => onPeriod(null)}
            className="relative shrink-0 rounded-md px-2 text-xs text-ink/75 hover:bg-ink/10 hover:text-ink"
          >
            {t("Show all of the time")}
            <Tick />
          </button>
        )}
        <button
          type="button"
          aria-label={t("Close")}
          onClick={onClose}
          className="relative ml-auto inline-flex w-8 shrink-0 items-center justify-center rounded-md text-ink/75 hover:bg-ink/10 hover:text-ink"
        >
          <X size={15} aria-hidden="true" />
          <Tick />
        </button>
      </div>
      <div
        ref={track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        className="group relative h-11 cursor-crosshair touch-none"
      >
        {shown && (
          <div
            style={{ left: left(a), width: `${((b - a + 1) / total) * 100}%` }}
            className="absolute inset-y-0 cursor-grab rounded bg-ink/10 active:cursor-grabbing"
          />
        )}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-4 top-1 flex items-end">
          {bars.map((x) => (
            <span
              key={x.month}
              className={`flex h-full min-w-0 flex-1 flex-col justify-end gap-px px-px transition-opacity ${
                x.month >= a && x.month <= b ? "" : "opacity-35"
              }`}
            >
              {x.ahead > 0 && (
                // Not seen yet, so it is an outline, as on the map
                <span style={{ height: `${(x.ahead / most) * 100}%` }} className="mx-auto w-full max-w-4 rounded-[1px] border border-ink/75" />
              )}
              {x.seen > 0 && (
                <span style={{ height: `${(x.seen / most) * 100}%` }} className="mx-auto w-full max-w-4 rounded-[1px] bg-ink/75" />
              )}
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-4 border-b border-ink/20" />
        {names.map((y) => (
          <span
            key={y.month}
            aria-hidden="true"
            style={{ left: left(y.month) }}
            className="pointer-events-none absolute bottom-0 font-mono text-[11px] leading-none text-ink/65"
          >
            {y.text}
          </span>
        ))}
        {(["from", "to"] as const).map((edge) => (
          <span
            key={edge}
            role="slider"
            tabIndex={0}
            aria-label={edge === "from" ? t("From month") : t("To month")}
            aria-valuemin={edge === "from" ? first : a}
            aria-valuemax={edge === "from" ? b : last}
            aria-valuenow={edge === "from" ? a : b}
            aria-valuetext={monthName(edge === "from" ? a : b)}
            onKeyDown={onKeyDown(edge)}
            style={{ left: left(edge === "from" ? a : b + 1) }}
            className={`absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize rounded ${shown ? "" : "pointer-events-none"}`}
          >
            {shown && <span aria-hidden="true" className="absolute inset-y-2 left-1/2 w-[3px] -translate-x-1/2 rounded-full bg-ink" />}
          </span>
        ))}
      </div>
    </section>
  );
}
