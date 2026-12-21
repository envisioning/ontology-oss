import { type ReactNode, useEffect, useRef, useState } from "react";

/** Smoothly unfolds and folds a subsection in place, matching the canvas ease-out. */
export function Unfold({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const lastChildren = useRef(children);
  if (open) lastChildren.current = children;

  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setExpanded(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setExpanded(false);
    const timer = window.setTimeout(() => setMounted(false), 400);
    return () => window.clearTimeout(timer);
  }, [open]);

  return (
    <div
      className="unfold"
      data-open={expanded ? "" : undefined}
      onTransitionEnd={(e) => {
        if (!open && e.target === e.currentTarget && e.propertyName === "grid-template-rows") {
          setMounted(false);
        }
      }}
    >
      <div className="unfold-inner" inert={!open}>
        {open ? children : mounted ? lastChildren.current : null}
      </div>
    </div>
  );
}
