/** The mark of the organization, or the brand dot. An image, so nothing inside the file can run. */
export function OrgSymbol({ svg, className = "" }: { svg?: string; className?: string }) {
  return (
    <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center ${className}`}>
      {svg ? (
        <img alt="" src={`data:image/svg+xml,${encodeURIComponent(svg)}`} className="h-full w-full object-contain" />
      ) : (
        <span className="w-2.5 h-2.5 rounded-full bg-accent" />
      )}
    </span>
  );
}
