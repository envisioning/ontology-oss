type Source = { url?: unknown; title?: unknown };

/** What a proposed map item says, where it comes from and when that was checked. */
export function MapItemDetail({ value }: { value: Record<string, unknown> }) {
  const sources = (Array.isArray(value.sources) ? (value.sources as Source[]) : []).filter(
    (s) => typeof s.url === "string" && /^https?:\/\//.test(s.url),
  );
  return (
    <>
      {typeof value.summary === "string" && (
        <p className="text-xs text-white/80 leading-relaxed">{value.summary}</p>
      )}
      {typeof value.internal === "string" && (
        <p className="text-xs text-white/65 leading-relaxed">Internal: {value.internal}</p>
      )}
      {sources.map((s) => (
        <a
          key={String(s.url)}
          href={String(s.url)}
          target="_blank"
          rel="noreferrer"
          className="block py-1 text-xs text-white/80 underline underline-offset-2 hover:text-white"
        >
          {String(s.title ?? s.url)} ↗
        </a>
      ))}
      {typeof value.verified_date === "string" && (
        <div className="text-[11px] font-mono text-white/65">Checked {value.verified_date}</div>
      )}
    </>
  );
}
