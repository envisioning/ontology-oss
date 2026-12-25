import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/**
 * One curve for everything that moves: a critically damped spring. It starts from rest, never
 * overshoots by itself, and takes over the speed of what it interrupts. `--spring` in styles.css is
 * the same curve, so a card in the sidebar and a plane on the canvas move as one.
 */
export const RATE = 16;
/** The spring is within 0.3% of its end. The same as `--move` in styles.css. */
export const MOVE_MS = 500;
/** How long an overlay takes to leave. The same as `--leave` in styles.css. */
export const LEAVE_MS = 200;
/** How fast a flick slows down, lower is longer */
export const GLIDE_RATE = 5.5;

/** Where the spring is after `ms`, from 0 to 1 */
export const springAt = (ms: number) => {
  const t = (RATE * ms) / 1000;
  return ms >= MOVE_MS ? 1 : 1 - (1 + t) * Math.exp(-t);
};

export const wantsStill = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface Spring {
  /** Goes to `target`, from where it is and as fast as it moves now */
  to: (target: readonly number[], how?: { rate?: number; velocity?: readonly number[] }) => void;
  /** Is at `target` at once */
  jump: (target: readonly number[]) => void;
  stop: () => void;
  readonly now: readonly number[];
}

/** Moves a list of numbers. `near` is, for each of them, the distance that nobody can see. */
export function createSpring(start: readonly number[], near: (i: number) => number, draw: (values: readonly number[]) => void): Spring {
  let now = [...start];
  let speed = now.map(() => 0);
  let goal = [...start];
  let rate = RATE;
  let frame = 0;
  let last = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    speed = now.map(() => 0);
  };
  const tick = (at: number) => {
    // The exact solution for this step, so a dropped frame or a 120 Hz screen gives the same movement.
    const t = Math.min(0.064, Math.max(0, (at - last) / 1000));
    last = at;
    const fade = Math.exp(-rate * t);
    let moving = false;
    now = now.map((x, i) => {
      const end = goal[i]!;
      const away = x - end;
      const push = speed[i]! + rate * away;
      const next = (away + push * t) * fade;
      speed[i] = (push - rate * (away + push * t)) * fade;
      if (Math.abs(next) > near(i) || Math.abs(speed[i]!) > near(i) * rate) moving = true;
      return end + next;
    });
    if (moving) frame = requestAnimationFrame(tick);
    else {
      now = [...goal];
      stop();
    }
    // Drawn in this frame. Without flushSync React draws after it, one frame late.
    flushSync(() => draw(now));
  };
  const jump = (target: readonly number[]) => {
    now = [...target];
    goal = [...target];
    stop();
    draw(now);
  };
  return {
    to(target, how) {
      if (wantsStill() || target.length !== now.length) return jump(target);
      goal = [...target];
      rate = how?.rate ?? RATE;
      if (how?.velocity) speed = [...how.velocity];
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
    jump,
    stop,
    get now() {
      return now;
    },
  };
}

/** True as long as something is open or still leaving, so it can fade out before it is gone. */
export function usePresence(open: boolean, ms = LEAVE_MS): boolean {
  const [here, setHere] = useState(open);
  if (open && !here) setHere(true);
  useEffect(() => {
    if (open) return;
    const id = window.setTimeout(() => setHere(false), ms);
    return () => window.clearTimeout(id);
  }, [open, ms]);
  return open || here;
}

/**
 * The white mark behind the chosen segment slides from the one before it. Put the ref on the group
 * and a `.thumb` in the segment that is on. It is in the markup, so the first paint has it too.
 */
export function useThumb<T extends HTMLElement>() {
  const group = useRef<T>(null);
  const last = useRef<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const thumb = group.current?.querySelector<HTMLElement>(".thumb");
    const button = thumb?.parentElement;
    if (!thumb || !button || !button.offsetWidth) {
      last.current = null;
      return;
    }
    const at = { x: button.offsetLeft, w: button.offsetWidth };
    const from = last.current;
    last.current = at;
    if (!from || from.x === at.x || wantsStill()) return;
    thumb.animate(
      [
        { transform: `translateX(${from.x - at.x}px)`, width: `${from.w}px` },
        { transform: "none", width: `${at.w}px` },
      ],
      { duration: MOVE_MS, easing: getComputedStyle(thumb).getPropertyValue("--spring") || "ease-out" },
    );
  });
  return group;
}
