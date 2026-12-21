import { type PointerEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from "react";

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** User zoom on top of a base view: `k` is the zoom, `cx`/`cy` the offset of the view centre. */
interface Camera {
  k: number;
  cx: number;
  cy: number;
}

const MAX_ZOOM = 6;
const DRAG_THRESHOLD_PX = 4;
const REST: Camera = { k: 1, cx: 0, cy: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Wheel, pinch, drag and button zoom for an SVG, by moving its viewBox. Resets when `resetKey` changes. */
export function usePanZoom(base: ViewRect, resetKey: string | null) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [cam, setCam] = useState<Camera>(REST);
  const baseRef = useRef(base);
  baseRef.current = base;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey is the trigger
  useEffect(() => setCam(REST), [resetKey]);

  /** Screen pixels per SVG unit at zoom 1, and the screen centre of the canvas. */
  const measure = useCallback(() => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    const b = baseRef.current;
    return {
      scale: Math.min(rect.width / b.w, rect.height / b.h),
      midX: rect.left + rect.width / 2,
      midY: rect.top + rect.height / 2,
    };
  }, []);

  const settle = useCallback((next: Camera): Camera => {
    const k = clamp(next.k, 1, MAX_ZOOM);
    if (k <= 1.001) return REST;
    const b = baseRef.current;
    const roomX = (b.w / 2) * (1 - 1 / k) + b.w * 0.1;
    const roomY = (b.h / 2) * (1 - 1 / k) + b.h * 0.1;
    return { k, cx: clamp(next.cx, -roomX, roomX), cy: clamp(next.cy, -roomY, roomY) };
  }, []);

  /** Zoom while the point under (clientX, clientY) stays where it is. Defaults to the centre. */
  const zoomBy = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const m = measure();
      if (!m) return;
      const dx = ((clientX ?? m.midX) - m.midX) / m.scale;
      const dy = ((clientY ?? m.midY) - m.midY) / m.scale;
      setCam((c) => {
        const k = clamp(c.k * factor, 1, MAX_ZOOM);
        const shift = 1 / c.k - 1 / k;
        return settle({ k, cx: c.cx + dx * shift, cy: c.cy + dy * shift });
      });
    },
    [measure, settle],
  );

  const panBy = useCallback(
    (dxPx: number, dyPx: number) => {
      const m = measure();
      if (!m) return;
      setCam((c) =>
        settle({
          k: c.k,
          cx: c.cx - dxPx / (m.scale * c.k),
          cy: c.cy - dyPx / (m.scale * c.k),
        }),
      );
    },
    [measure, settle],
  );

  // React attaches wheel listeners as passive, so preventDefault needs a native one.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const speed = e.ctrlKey ? 0.01 : 0.002;
      zoomBy(Math.exp(clamp(-px * speed, -0.4, 0.4)), e.clientX, e.clientY);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  const release = (e: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<SVGSVGElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (pointers.current.size === 0) dragged.current = false;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    },
    onPointerMove: (e: PointerEvent<SVGSVGElement>) => {
      const prev = pointers.current.get(e.pointerId);
      if (!prev) return;
      const now = { x: e.clientX, y: e.clientY };
      const others = [...pointers.current].filter(([id]) => id !== e.pointerId);
      const other = others[0]?.[1];
      if (other) {
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(now.x - other.x, now.y - other.y);
        dragged.current = true;
        pointers.current.set(e.pointerId, now);
        if (before > 0) zoomBy(after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
        return;
      }
      if (cam.k <= 1) return;
      if (!dragged.current) {
        if (Math.hypot(now.x - prev.x, now.y - prev.y) < DRAG_THRESHOLD_PX) return;
        dragged.current = true;
        // Capture only once it is a drag: capturing earlier would redirect plain clicks.
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      pointers.current.set(e.pointerId, now);
      panBy(now.x - prev.x, now.y - prev.y);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
    onClickCapture: (e: MouseEvent<SVGSVGElement>) => {
      if (!dragged.current) return;
      dragged.current = false;
      e.stopPropagation();
    },
  };

  const w = base.w / cam.k;
  const h = base.h / cam.k;
  const x = base.x + base.w / 2 + cam.cx - w / 2;
  const y = base.y + base.h / 2 + cam.cy - h / 2;

  return {
    svgRef,
    handlers,
    viewBox: `${x} ${y} ${w} ${h}`,
    zoom: cam.k,
    zoomBy,
    resetZoom: () => setCam(REST),
  };
}
