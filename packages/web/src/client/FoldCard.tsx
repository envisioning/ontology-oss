import { type ReactNode, useState } from "react";
import { Unfold } from "./Unfold";

/** A card of text on the Overview that folds in place: a title, one line under it, and the text. */
export function FoldCard({
  title,
  note,
  mark,
  startOpen = false,
  className = "",
  children,
}: {
  title: string;
  note: ReactNode;
  mark?: ReactNode;
  startOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className={`rounded-lg border border-ink/10 bg-ink/[0.03] transition-colors hover:border-ink/20 ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-ink/[0.03]"
      >
        {mark}
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-ink">{title}</span>
          <span className="block text-[11px] leading-snug text-ink/65">{note}</span>
        </span>
        <span aria-hidden="true" className={`shrink-0 text-ink/65 transition-transform duration-[var(--move)] ease-spring ${open ? "rotate-90" : ""}`}>
          →
        </span>
      </button>
      <Unfold open={open}>{children}</Unfold>
    </div>
  );
}
