import { useEffect, useState } from "react";
import { t } from "./i18n";

interface Links {
  source: string | null;
  data: string | null;
}

const LINK =
  "inline-flex min-h-[44px] items-center gap-2 text-sm text-ink/85 underline decoration-ink/35 underline-offset-4 hover:text-ink";

/** GitHub's mark (Octicons, MIT). Both repos live there. */
const GitHubIcon = () => (
  <svg className="size-4 shrink-0" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

/** The repos behind this map. The hosted Worker decides which ones this reader gets; elsewhere there is nothing to link. */
export function RepoLinks() {
  const [links, setLinks] = useState<Links | null>(null);
  useEffect(() => {
    if (import.meta.env.VITE_STATIC_MODE !== "1") return;
    fetch(`${import.meta.env.BASE_URL}repo.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setLinks)
      .catch(() => {});
  }, []);
  if (!links?.source && !links?.data) return null;
  return (
    <p className="flex flex-wrap gap-x-5">
      {links.data && (
        <a className={LINK} href={links.data} target="_blank" rel="noreferrer">
          <GitHubIcon />
          {t("Open data")}
        </a>
      )}
      {links.source && (
        <a className={LINK} href={links.source} target="_blank" rel="noreferrer">
          <GitHubIcon />
          {t("Private repository")}
        </a>
      )}
    </p>
  );
}
