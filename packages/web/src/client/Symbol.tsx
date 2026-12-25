/** The mark of the organization in a small square, or the brand dot. Marks are drawn for a dark page (AGENTS.md), so on a light one they stand on a dark tile. The name stands next to it as text. An image, so nothing inside the file can run. */
export function OrgSymbol({ svg, className = "" }: { svg?: string; className?: string }) {
  // The shell, app and switcher all inherit the same clock from the document.
  // Keep the paths inside isolated images, as for any other organization mark.
  const parts = svg?.includes('data-forma="1"') ? [...svg.matchAll(/<g\b[^>]*>.*?<\/g>/gs)] : [];
  const frame = svg?.match(/^<svg\b[^>]*>/)?.[0];
  if (frame && parts.length) {
    return (
      <span aria-hidden="true" className={`on-dark grid h-6 w-6 shrink-0 ${className}`}>
        {parts.map(([group], index) => {
          const delay = Number(group.match(/animation-delay:(\d+)ms/)?.[1] ?? index * 85);
          const rotation = Number(group.match(/rotate\(([\d.-]+)/)?.[1] ?? 0);
          const part = group.replace(/ transform="rotate\([^"]+\)"/, "");
          const image = `${frame}${part}</svg>`;
          const [x = 6, y = 6] = (group.match(/data-seed="([\d. ]+)"/)?.[1] ?? "6 6").split(" ").map(Number);
          return (
            <img key={group} alt="" className="forma-part" src={`data:image/svg+xml,${encodeURIComponent(image)}`}
              style={{
                transform: `rotate(${rotation}deg)`,
                clipPath: `circle(clamp(0%, calc((var(--forma-time, 1400) - ${delay}) * 0.22%), 125%) at ${((x + 1) / 14) * 100}% ${((y + 1) / 14) * 100}%)`,
              }} />
          );
        })}
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center ${className}`}>
      {svg ? (
        <img alt="" src={`data:image/svg+xml,${encodeURIComponent(svg)}`} className="on-dark h-full w-full object-contain" />
      ) : (
        <span className="w-2.5 h-2.5 rounded-full bg-mark" />
      )}
    </span>
  );
}
