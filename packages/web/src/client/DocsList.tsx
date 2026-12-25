import { t } from "./i18n";
import type { Model } from "./model";
import type { DocLink } from "./payload";

interface DocsListProps {
  model: Model;
  onSelectNode: (nodeId: string) => void;
}

const ROLE_ORDER: Array<{ role: DocLink["role"]; label: () => string; hint: () => string }> = [
  { role: "rule", label: () => t("Rules"), hint: () => t("Standards that govern how these nodes operate") },
  { role: "evidence", label: () => t("Evidence"), hint: () => t("Research, pricing baselines, and strategy memos backing nodes") },
  { role: "brief", label: () => t("Briefs"), hint: () => t("Reference documents that stay up to date") },
];

export function DocsList({ model, onSelectNode }: DocsListProps) {
  const links = model.payload?.doc_links ?? [];

  const nodeTitle = (nodeId: string) => {
    const entry = model.entry(nodeId);
    return entry?.title ?? nodeId;
  };

  return (
    <div className="space-y-5">
      {ROLE_ORDER.map(({ role, label, hint }) => {
        const items = links.filter((l) => l.role === role);
        if (items.length === 0) return null;
        return (
          <section key={role} className="space-y-2">
            <header className="px-1">
              <div className="flex items-baseline justify-between">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink/75">
                  {label()}
                </h2>
                <span className="font-mono text-[11px] text-ink/75">{items.length}</span>
              </div>
              <p className="text-[11px] text-ink/75">{hint()}</p>
            </header>
            <ul className="space-y-1.5">
              {items.map((doc, idx) => (
                <li
                  key={`${doc.node_id}-${doc.door}-${idx}`}
                  className="rounded-lg border border-ink/10 bg-ink/5 px-3 py-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-medium text-ink hover:underline leading-snug"
                    >
                      {doc.title} <span aria-hidden="true" className="text-ink/75 text-xs">↗</span>
                    </a>
                  </div>
                  {doc.path && (
                    <div className="font-mono text-[11px] text-ink/75">{doc.path}</div>
                  )}
                  {doc.note && (
                    <p className="text-xs text-ink/75 leading-relaxed">{doc.note}</p>
                  )}
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => onSelectNode(doc.node_id)}
                      className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-ink/5 px-2 py-0.5 text-[11px] text-ink/80 hover:border-ink/35 hover:bg-ink/10 hover:text-ink transition-colors"
                    >
                      <span>{nodeTitle(doc.node_id)}</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
