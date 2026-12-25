import { t } from "./i18n";

/** @words */
const LINES = [
  { label: "Depends on", width: 2.4, opacity: 1 },
  { label: "Related", width: 1, opacity: 0.6 },
];

/** What the lines and the rim bars of the radial view mean. */
export function RadialLegend() {
  return (
    <ul
      aria-label={t("Legend")}
      className="pointer-events-none absolute bottom-3 left-3 flex gap-3 md:block md:space-y-1 text-[11px] leading-none text-ink/65"
    >
      {LINES.map((l) => (
        <li key={l.label} className="flex items-center gap-2">
          <svg width="22" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="22" y2="4" stroke="currentColor" strokeWidth={l.width} strokeOpacity={l.opacity} />
          </svg>
          {t(l.label)}
        </li>
      ))}
      <li className="flex items-center gap-2">
        <svg width="22" height="10" aria-hidden="true">
          {[3, 10, 5, 7].map((h, i) => (
            <line key={h} x1={4 + i * 5} x2={4 + i * 5} y1="10" y2={10 - h} stroke="currentColor" strokeWidth="2" />
          ))}
        </svg>
        {t("Number of links")}
      </li>
      <li className="flex items-center gap-2">
        <svg width="22" height="10" aria-hidden="true">
          <rect x="7" y="1" width="8" height="8" fill="currentColor" />
        </svg>
        {t("Signal")}
      </li>
    </ul>
  );
}
