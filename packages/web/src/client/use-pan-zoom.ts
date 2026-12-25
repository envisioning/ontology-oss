import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { buzz } from "./haptics";
import { GLIDE_RATE, type Spring, createSpring } from "./motion";

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * User zoom on top of a base view: `u` is the part of the base that shows (1 / zoom), `cx`/`cy` the
 * offset of its centre. All three change in step, so the point under the fingers stays there on the way.
 */
interface Camera {
  u: number;
  cx: number;
  cy: number;
}

/** What the camera has to show: an open item and what it is linked to */
export interface Focus {
  id: string;
  /** From the centre of `view`, the item itself first */
  spots: ReadonlyArray<{ x: number; y: number }>;
  /** What the canvas shows at zoom 1 when everything stands still */
  view: ViewRect;
  /** Free space around the spots, for names */
  room: { x: number; y: number };
}

const MAX_ZOOM = 6;
/** Closer than this the camera does not go by itself. */
const FOCUS_ZOOM = 2.2;
/** A frame that shows nearly everything is no reason to move. */
const FOCUS_MIN = 1.12;
const DRAG_THRESHOLD_PX = 4;
const REST: Camera = { u: 1, cx: 0, cy: 0 };
/** Past its limits a pinch goes on, with this part of its strength, and springs back when it ends. */
const STRETCH = 0.35;
/** A finger that rested this long before it left does not throw the map. */
const FLICK_MS = 90;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const list = (c: Camera) => [c.u, c.cx, c.cy];

/** The frame around an item and its links */
function framed({ spots, view, room }: Focus): Camera {
  const xs = spots.map((s) => s.x);
  const ys = spots.map((s) => s.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const need = Math.max((right - left + 2 * room.x) / view.w, (bottom - top + 2 * room.y) / view.h);
  const u = clamp(need, 1 / FOCUS_ZOOM, 1);
  if (u > 1 / FOCUS_MIN) return REST;
  const edge = { x: (view.w / 2) * (1 - u), y: (view.h / 2) * (1 - u) };
  return { u, cx: clamp((left + right) / 2, -edge.x, edge.x), cy: clamp((top + bottom) / 2, -edge.y, edge.y) };
}

/**
 * Wheel, pinch, drag and button zoom for an SVG, by moving its viewBox. Goes back to rest when `resetKey` changes.
 * It moves to `focus` while the card opens and goes back when the card closes, unless the reader took the camera.
 */
export function usePanZoom(base: ViewRect, resetKey: string | null, visible: boolean, focus: Focus | null) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [cam, setCam] = useState<Camera>(REST);
  const baseRef = useRef(base);
  baseRef.current = base;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const trace = useRef<{ x: number; y: number; at: number }[]>([]);
  const atEdge = useRef(false);

  const springRef = useRef<Spring>(null);
  if (!springRef.current) {
    springRef.current = createSpring(list(REST), (i) => (i === 0 ? 0.0005 : 0.05), ([u, cx, cy]) => setCam({ u: u!, cx: cx!, cy: cy! }));
  }
  const spring = springRef.current;
  useEffect(() => () => spring.stop(), [spring]);
  /** Where the camera is now, also between two renders */
  const at = useCallback((): Camera => ({ u: spring.now[0]!, cx: spring.now[1]!, cy: spring.now[2]! }), [spring]);
  /** Where it is going, so that a second press on "+" adds to the first */
  const goal = useRef<Camera>(REST);

  const place = useCallback(
    (next: Camera) => {
      goal.current = next;
      spring.jump(list(next));
    },
    [spring],
  );
  const glide = useCallback(
    (next: Camera, how?: Parameters<Spring["to"]>[1]) => {
      goal.current = next;
      spring.to(list(next), how);
    },
    [spring],
  );

  const wasVisible = useRef(visible);
  wasVisible.current = visible;
  /** The reader zoomed or dragged. From then on the camera is theirs, until a layer opens or closes. */
  const taken = useRef(false);
  /** Where the camera was before it went to an item */
  const home = useRef<Camera | null>(null);
  const last = useRef<{ resetKey: string | null; id: string | null }>({ resetKey, id: null });
  useEffect(() => {
    const before = last.current;
    last.current = { resetKey, id: focus?.id ?? null };
    const go = wasVisible.current ? glide : place;
    const reset = before.resetKey !== resetKey;
    if (reset) {
      taken.current = false;
      home.current = REST;
    }
    if (!focus) {
      if (reset || (home.current && !taken.current)) go(home.current ?? REST);
      home.current = null;
      return;
    }
    if (taken.current && goal.current.u < 1) {
      // Zoomed in by hand: keep that zoom, and move only when the item is out of the picture.
      const { u, cx, cy } = goal.current;
      const { x, y } = focus.spots[0]!;
      const out = Math.abs(x - cx) > focus.view.w * u * 0.42 || Math.abs(y - cy) > focus.view.h * u * 0.42;
      if (before.id !== focus.id && out) go({ u, cx: x, cy: y });
      return;
    }
    // The same item in a canvas of another size, or its data came: be there, do not travel.
    if (before.id === focus.id && !reset) {
      const next = framed(focus);
      if (!taken.current && list(next).some((x, i) => x !== list(goal.current)[i])) place(next);
      return;
    }
    taken.current = false;
    home.current ??= goal.current;
    go(framed(focus));
  }, [focus, glide, place, resetKey]);
  const isGliding = useCallback(() => list(at()).some((x, i) => Math.abs(x - list(goal.current)[i]!) > 0.5), [at]);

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

  const within = useCallback((next: Camera): Camera => {
    const u = clamp(next.u, 1 / MAX_ZOOM, 1);
    if (u >= 0.999) return REST;
    const b = baseRef.current;
    const roomX = (b.w / 2) * (1 - u) + b.w * 0.1;
    const roomY = (b.h / 2) * (1 - u) + b.h * 0.1;
    return { u, cx: clamp(next.cx, -roomX, roomX), cy: clamp(next.cy, -roomY, roomY) };
  }, []);

  /** `from` zoomed while the point under (clientX, clientY) stays where it is. Defaults to the centre. */
  const zoomed = useCallback(
    (from: Camera, u: number, clientX?: number, clientY?: number): Camera => {
      const m = measure();
      if (!m) return from;
      const dx = ((clientX ?? m.midX) - m.midX) / m.scale;
      const dy = ((clientY ?? m.midY) - m.midY) / m.scale;
      return { u, cx: from.cx + dx * (from.u - u), cy: from.cy + dy * (from.u - u) };
    },
    [measure],
  );

  /** One step of zoom, as the buttons do */
  const zoomBy = useCallback(
    (factor: number) => {
      taken.current = true;
      const from = goal.current;
      const u = from.u / factor;
      if (u < 1 / MAX_ZOOM || u > 1) buzz("edge");
      glide(within(zoomed(from, clamp(u, 1 / MAX_ZOOM, 1))));
    },
    [glide, within, zoomed],
  );

  // React attaches wheel listeners as passive, so preventDefault needs a native one.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const speed = e.ctrlKey ? 0.01 : 0.002;
      const factor = Math.exp(clamp(-px * speed, -0.4, 0.4));
      taken.current = true;
      const from = at();
      place(within(zoomed(from, clamp(from.u / factor, 1 / MAX_ZOOM, 1), e.clientX, e.clientY)));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [at, place, within, zoomed]);

  const pinch = (factor: number, x: number, y: number) => {
    const from = at();
    const free = from.u / factor;
    const past = free > 1 || free < 1 / MAX_ZOOM;
    if (past && !atEdge.current) buzz("edge");
    atEdge.current = past;
    place(zoomed(from, past ? from.u / factor ** STRETCH : free, x, y));
  };

  const release = (e: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.delete(e.pointerId) || !dragged.current) return;
    if (pointers.current.size > 0) {
      trace.current = [];
      return;
    }
    atEdge.current = false;
    const m = measure();
    const now = performance.now();
    const recent = trace.current.filter((p) => now - p.at < FLICK_MS);
    trace.current = [];
    const [first, end] = [recent[0], recent[recent.length - 1]];
    const from = at();
    if (!m || from.u >= 1 || !first || !end || end.at - first.at < 8) return glide(within(from));
    const perSecond = (-1000 * from.u) / (m.scale * (end.at - first.at));
    const vx = (end.x - first.x) * perSecond;
    const vy = (end.y - first.y) * perSecond;
    glide(within({ u: from.u, cx: from.cx + vx / GLIDE_RATE, cy: from.cy + vy / GLIDE_RATE }), {
      rate: GLIDE_RATE,
      velocity: [0, vx, vy],
    });
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<SVGSVGElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (pointers.current.size === 0) {
        dragged.current = false;
        trace.current = [];
        // A finger on a moving map stops it.
        if (cam.u < 1) place(at());
      }
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    },
    onPointerMove: (e: PointerEvent<SVGSVGElement>) => {
      const prev = pointers.current.get(e.pointerId);
      if (!prev) return;
      const now = { x: e.clientX, y: e.clientY };
      const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(now.x - other.x, now.y - other.y);
        dragged.current = true;
        taken.current = true;
        pointers.current.set(e.pointerId, now);
        if (before > 0 && after > 0) pinch(after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
        return;
      }
      if (cam.u >= 1) return;
      if (!dragged.current) {
        if (Math.hypot(now.x - prev.x, now.y - prev.y) < DRAG_THRESHOLD_PX) return;
        dragged.current = true;
        taken.current = true;
        // Capture only once it is a drag: capturing earlier would redirect plain clicks.
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      pointers.current.set(e.pointerId, now);
      trace.current = [...trace.current.slice(-7), { ...now, at: performance.now() }];
      const m = measure();
      if (!m) return;
      const from = at();
      place(
        within({
          u: from.u,
          cx: from.cx - ((now.x - prev.x) * from.u) / m.scale,
          cy: from.cy - ((now.y - prev.y) * from.u) / m.scale,
        }),
      );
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

  const w = base.w * cam.u;
  const h = base.h * cam.u;
  const x = base.x + base.w / 2 + cam.cx - w / 2;
  const y = base.y + base.h / 2 + cam.cy - h / 2;

  return {
    svgRef,
    handlers,
    viewBox: `${x} ${y} ${w} ${h}`,
    zoom: 1 / cam.u,
    zoomBy,
    resetZoom: () => {
      taken.current = true;
      glide(REST);
    },
    isGliding,
  };
}
