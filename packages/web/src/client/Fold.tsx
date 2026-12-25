import type { ReactNode } from "react";
import { Unfold } from "./Unfold";

/**
 * How everything in the sidebar nests, at every level: a head, and a body that hangs from it.
 * Closed, the head is a rounded box. Open, its bottom is square and joins the frame of the body.
 * Only this file shapes the two, so no level can look different. `check-ui.mjs` holds the others to it.
 */
export const foldHead = (open: boolean, strong = false) =>
  `border bg-raised transition-colors ${open ? "border-b-0 rounded-t-lg dense:rounded-t rounded-b-none" : "rounded-lg dense:rounded"} ${
    open
      ? strong
        ? "border-ink/50"
        : "border-ink/40"
      : strong
        ? "border-ink/40 hover:border-ink/75"
        : "border-ink/10 hover:border-ink/40"
  }`;

/** A row in the same list that has nothing to open */
export const FLAT_ROW = "rounded-lg dense:rounded border border-ink/10 bg-raised";

/** What unfolds inside an open card: same surface and border as its head, so the card reads as one expanded box. */
export function FoldBody({
  open,
  flush = false,
  strong = false,
  children,
}: {
  open: boolean;
  flush?: boolean;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <Unfold open={open}>
      {open && (
        <div
          className={`fold-body border-b ${strong ? "border-ink/50" : "border-ink/40"} bg-raised [--behind:rgb(var(--raised))] pt-1 pb-2.5 ${
            flush ? "" : "rounded-b-lg dense:rounded-b border-x"
          }`}
        >
          {children}
        </div>
      )}
    </Unfold>
  );
}
