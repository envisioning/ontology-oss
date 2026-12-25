import { SourceLink } from "./Sources";
import type { SourceRef } from "./payload";

/** What a proposed map item says, where it comes from and when that was checked. */
export function MapItemDetail({ value }: { value: Record<string, unknown> }) {
  const sources = (Array.isArray(value.sources) ? (value.sources as SourceRef[]) : []).filter(
    (s) => typeof s.url === "string" && /^https?:\/\//.test(s.url),
  );
  return (
    <>
      {typeof value.summary === "string" && (
        <p className="text-xs text-ink/80 leading-relaxed">{value.summary}</p>
      )}
      {typeof value.internal === "string" && (
        <p className="text-xs text-ink/65 leading-relaxed">Internal: {value.internal}</p>
      )}
      {sources.map((s) => (
        <SourceLink key={s.url} source={s} />
      ))}
      {typeof value.verified_date === "string" && (
        <div className="text-[11px] font-mono text-ink/65">Checked {value.verified_date}</div>
      )}
    </>
  );
}
