import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { MOVE_MS, usePresence } from "./motion";

/** Unfolds and folds a subsection in place, on the same spring as the canvas. */
export function Unfold({ open, children }: { open: boolean; children: ReactNode }) {
  const here = usePresence(open, MOVE_MS);
  const [expanded, setExpanded] = useState(open);
  const lastChildren = useRef(children);
  const box = useRef<HTMLDivElement>(null);
  if (open) lastChildren.current = children;

  // Reading the size makes the browser see it folded, so it moves in the same frame as the press.
  useLayoutEffect(() => {
    if (open) box.current?.getBoundingClientRect();
    setExpanded(open);
  }, [open]);

  return (
    <div ref={box} className="unfold" data-open={expanded ? "" : undefined}>
      <div className="unfold-inner" inert={!open}>
        {open ? children : here ? lastChildren.current : null}
      </div>
    </div>
  );
}
