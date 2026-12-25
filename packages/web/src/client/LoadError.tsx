import { t } from "./i18n";

export function LoadError() {
  return (
    <div role="alert" className="space-y-2 text-xs text-ink/85">
      <p>{t("Could not load the map.")}</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="px-3 rounded-full border border-ink/25 bg-ink/10 hover:bg-ink/20"
      >
        {t("Reload")}
      </button>
    </div>
  );
}
