interface DotProps {
  color: string;
  /** Nobody has observed this yet: a ring in place of a filled dot */
  hollow?: boolean;
  /** An event outside, such as a signal: a square in place of a dot */
  outside?: boolean;
  className?: string;
}

/** The mark for one item, the same shape as on the canvas. */
export function Dot({ color, hollow, outside, className = "" }: DotProps) {
  return (
    <span
      className={`box-border w-2 h-2 shrink-0 ${outside ? "" : "rounded-full"} ${className}`}
      style={hollow ? { border: `1.5px solid ${color}` } : { background: color }}
    />
  );
}
