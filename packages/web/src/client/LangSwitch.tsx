import { Globe } from "lucide-react";
import { createContext, useContext } from "react";
import { UI_LANGS, type UiLang, t, uiLang } from "./i18n";

/** The languages of the map, and how to change the one of the whole app. `App` provides it. */
export const LangContext = createContext<{ offered: UiLang[]; change: (lang: UiLang) => void }>({ offered: [], change: () => {} });

/** The same choice on the welcome, where a stranger has to see it at once: every language by its name, nothing to open. */
export function LangChoice() {
  const { offered, change } = useContext(LangContext);
  if (offered.length < 2) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset brings its own box
    <div role="group" aria-label={t("Language")} className="flex shrink-0 items-center rounded-full border border-ink/25 bg-raised">
      {offered.map((id) => (
        <button
          key={id}
          type="button"
          lang={id}
          aria-pressed={id === uiLang()}
          onClick={() => change(id)}
          className={`h-8 rounded-full px-2.5 text-xs font-semibold transition-colors md:px-3.5 md:text-sm ${
            id === uiLang() ? "bg-ink text-on-ink" : "text-ink/85 hover:text-ink"
          }`}
        >
          {UI_LANGS.find((l) => l.id === id)?.name}
        </button>
      ))}
    </div>
  );
}

/** The language of the app, in the header and the phone's overview. Nothing on a map that is only in English. */
export function LangSwitch({ className = "" }: { className?: string }) {
  const { offered, change } = useContext(LangContext);
  if (offered.length < 2) return null;
  return (
    <label
      className={`relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-ink/15 bg-raised pl-2.5 text-xs text-ink/85 hover:border-ink/35 ${className}`}
    >
      <Globe size={14} aria-hidden="true" />
      <select
        aria-label={t("Language")}
        value={uiLang()}
        onChange={(e) => change(e.target.value as UiLang)}
        className="h-full cursor-pointer rounded-full bg-transparent pr-2 text-xs text-ink"
      >
        {offered.flatMap((id) => UI_LANGS.filter((l) => l.id === id)).map((l) => (
          <option key={l.id} value={l.id} lang={l.id} className="bg-raised text-ink">
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
