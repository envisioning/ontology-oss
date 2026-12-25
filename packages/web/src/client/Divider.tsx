import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import { buzz } from "./haptics";
import { t } from "./i18n";
import { MIN_MAP, MIN_REVIEW, MIN_SIDE, STEP, divide, divisionAt, divisionBeside, keepDivision, showPanels, useDivision } from "./panels";

/** How far a finger may move and still have pressed */
const PRESS_PX = 4;

/**
 * The edge between two parts of the screen. Drag it, or move it with the arrow keys; a double press gives
 * back the first width. It stays at the side of the screen when a part is hidden, to pull it out again.
 */
function Divider({
  className,
  label,
  value,
  min,
  max,
  onPlace,
  onStep,
  onPress,
  onReset,
}: {
  className: string;
  label: string;
  value: () => number;
  min: number;
  max: () => number;
  /** The pointer has moved this far from where the edge was */
  onPlace: (from: number, moved: number) => void;
  onStep: (way: -1 | 1) => void;
  onPress?: () => void;
  onReset: () => void;
}) {
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    document.documentElement.removeAttribute("data-dividing");
    keepDivision();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const way = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!way && !(e.key === "Enter" && onPress)) return;
    // The radial view steps through a layer on the arrow keys too.
    e.preventDefault();
    e.stopPropagation();
    if (way) onStep(way);
    else onPress?.();
    keepDivision();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be moved
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max()}
      aria-valuenow={value()}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a separator that moves is a control
      tabIndex={0}
      className={`divider ${className}`}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        onReset();
        keepDivision();
      }}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, from: value(), moved: false };
        document.documentElement.setAttribute("data-dividing", "");
      }}
      onPointerMove={(e) => {
        const at = drag.current;
        if (!at) return;
        const moved = e.clientX - at.x;
        if (!at.moved && Math.abs(moved) < PRESS_PX) return;
        at.moved = true;
        onPlace(at.from, moved);
      }}
      onPointerUp={() => {
        if (drag.current && !drag.current.moved) onPress?.();
        end();
      }}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span aria-hidden="true" className="divider-grip" />
    </div>
  );
}

const screen = () => (typeof window === "undefined" ? 1280 : window.innerWidth);
/** The width on the page: the wish of the reader, as far as the window allows */
const widthOf = (id: string, fallback: number) =>
  (typeof document !== "undefined" && document.getElementById(id)?.offsetWidth) || fallback;

/** Between the cards and the map */
export function SideDivider() {
  const { show } = useDivision();
  // The review stands beside the map, so it is not part of what the two divide.
  const total = () => {
    const review = document.getElementById("review");
    return screen() - (review && getComputedStyle(review).position === "static" ? review.offsetWidth : 0);
  };
  const place = (change: ReturnType<typeof divisionAt>) => {
    if (change.show && change.show !== show) buzz("edge");
    divide(change);
  };
  return (
    <Divider
      className="divider-side"
      label={t("Width of the sidebar")}
      min={0}
      max={screen}
      value={() => (show === "map" ? 0 : show === "cards" ? screen() : widthOf("cards", 345))}
      onPlace={(from, moved) => place(divisionAt(from + moved, total()))}
      onStep={(way) => place(divisionBeside(show, widthOf("cards", 345), total(), way))}
      // Where a side is hidden, a press is enough to have it back.
      onPress={show === "both" ? undefined : () => showPanels("both")}
      onReset={() => divide({ show: "both", side: null })}
    />
  );
}

/** Between the map and the pane to ask it (AskPane.tsx) */
export function ReviewDivider() {
  useDivision();
  const max = () => Math.max(MIN_REVIEW, screen() - MIN_SIDE - MIN_MAP);
  const value = () => widthOf("review", 290);
  const place = (px: number) => divide({ review: Math.round(Math.max(MIN_REVIEW, Math.min(px, max()))) });
  return (
    <Divider
      className="divider-review"
      label={t("Width of the questions")}
      min={MIN_REVIEW}
      max={max}
      value={value}
      onPlace={(from, moved) => place(from - moved)}
      onStep={(way) => place(value() - way * STEP)}
      onReset={() => divide({ review: null })}
    />
  );
}
