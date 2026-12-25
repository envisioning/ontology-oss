import { Monitor, Moon, Sun } from "lucide-react";
import { t } from "./i18n";
import { type Taste, chooseTheme, useTaste } from "./theme";

const ICON = { system: Monitor, light: Sun, dark: Moon } as const;

/** Light, dark or as the system says, in the header and the phone's overview. The icon is what the reader chose. */
export function ThemeSwitch() {
  const taste = useTaste();
  const Icon = ICON[taste];
  return (
    <label className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ink/15 bg-raised text-ink/85 hover:border-ink/35 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-mark [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
      <Icon size={14} aria-hidden="true" />
      <select
        aria-label={t("Colours")}
        value={taste}
        onChange={(e) => chooseTheme(e.target.value as Taste)}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full opacity-0"
      >
        <option value="system">{t("As the system")}</option>
        <option value="light">{t("Light")}</option>
        <option value="dark">{t("Dark")}</option>
      </select>
    </label>
  );
}
