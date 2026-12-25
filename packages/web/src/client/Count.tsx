import { useLayoutEffect, useRef, useState } from "react";
import { INK } from "./palette";

/** How many items: the one way the app shows a bare count. `on` is for a pressed white chip. */
export function Count({ n, on }: { n: number; on?: boolean }) {
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 align-middle font-mono text-[11px] font-medium leading-none ${
        on ? "bg-on-ink/10 text-on-ink" : "bg-ink/10 text-ink"
      }`}
    >
      {n}
    </span>
  );
}

/** Width of the same circle on the canvas, beside a name of this size */
export const countWidth = (n: number, size: number) =>
  Math.max(1.6, String(n).length * 0.6 + 0.75) * size;

/** The circle on the canvas. `x` is its left edge, `y` the baseline of the name beside it. */
export function CanvasCount({ n, x, y, size }: { n: number; x: number; y: number; size: number }) {
  const w = countWidth(n, size);
  const h = 1.6 * size;
  const middle = y - 0.36 * size;
  return (
    <>
      <rect x={x} y={middle - h / 2} width={w} height={h} rx={h / 2} fill={INK} fillOpacity="0.16" />
      <text
        x={x + w / 2}
        y={y}
        textAnchor="middle"
        fill={INK}
        fontFamily="monospace"
        fontSize={size}
        fontWeight="500"
      >
        {n}
      </text>
    </>
  );
}

/** The circle after a name that starts at `x`: the name is measured once, as its width depends on the font. */
export function CountAfter({
  name,
  n,
  x,
  y,
  size,
  mono,
}: { name: string; n: number; x: number; y: number; size: number; mono?: boolean }) {
  const ref = useRef<SVGTextElement>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another name has another width
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setRatio(el.getComputedTextLength() / size);
  }, [name]);
  return (
    <>
      <text
        ref={ref}
        x={x}
        y={y}
        fontSize={size}
        fontWeight="700"
        fontFamily={mono ? "monospace" : undefined}
        visibility="hidden"
      >
        {name}
      </text>
      {ratio !== null && <CanvasCount n={n} x={x + (ratio + 0.5) * size} y={y} size={size * 0.9} />}
    </>
  );
}
