import { BUTTON_SMALL, CopyLink, mapUrl } from "./CopyLink";
import { Names } from "./Names";
import { t } from "./i18n";
import type { Model } from "./model";
import type { Brief } from "./payload";

/** The items of a brief as its reader gets them, each with the signal it rests on. */
export function BriefItems({ brief, model }: { brief: Brief; model: Model }) {
  const href = `${mapUrl(model.payload)}${brief.path}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <a href={href} target="_blank" rel="noreferrer" className={BUTTON_SMALL}>
          {t("Open the page")}
        </a>
        <CopyLink href={href} />
      </div>
      <ol aria-label={brief.title} className="space-y-3">
        {brief.items.map((item) => (
          <li key={item.title} className="rounded-lg border border-ink/10 bg-raised px-3 py-2.5 space-y-2 text-[13px] leading-relaxed break-words">
            <div lang={brief.language} className="space-y-1">
              <h3 className="font-semibold leading-snug text-ink">{item.title}</h3>
              <p className="text-ink/90">{item.what}</p>
            </div>
            <Part label={t("What it means")} text={item.means} language={brief.language} />
            <Part label={t("What to do")} text={item.action} language={brief.language} />
            {item.by && <p className="text-xs font-semibold text-ink">{t("Until {date}", { date: item.by })}</p>}
            <p className="text-[11px] leading-snug text-ink/75">
              <Names lead={t("Follows from")} names={item.signal_ids.filter(model.has).map((id) => ({ id, title: model.row(id).title }))} />
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Part({ label, text, language }: { label: string; text: string; language: string }) {
  return (
    <div>
      <h4 className="text-[11px] text-ink/65">{label}</h4>
      <p lang={language} className="text-ink/90">
        {text}
      </p>
    </div>
  );
}
