import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { t } from "./i18n";

const MCP_PUBLIC = "https://map.envisioning.com/mcp/public";
const MCP_PRIVATE = "https://map.envisioning.com/mcp";

export function mcpEndpoint(isPublic: boolean) {
  return isPublic ? MCP_PUBLIC : MCP_PRIVATE;
}

export function McpUrlBox({ isPublic }: { isPublic: boolean }) {
  const url = mcpEndpoint(isPublic);
  const [copied, setCopied] = useState(false);

  const copy = () => {
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  return (
    <div className="mt-2.5 flex items-center gap-1.5 rounded-md border border-ink/15 bg-ground px-2.5 py-1.5">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{url}</code>
      <button
        type="button"
        onClick={copy}
        aria-label={t(copied ? "Copied" : "Copy MCP URL")}
        className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs font-medium text-ink/80 transition-colors hover:bg-ink/10 hover:text-ink"
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        <span>{t(copied ? "Copied" : "Copy")}</span>
      </button>
    </div>
  );
}

/** Compact post-welcome card in the Overview sidebar for connecting an AI assistant over MCP. */
export function McpConnect({ isPublic }: { isPublic: boolean }) {
  if (import.meta.env.VITE_STATIC_MODE !== "1") return null;
  return (
    <details className="rounded-lg dense:rounded border border-ink/10 bg-raised px-3 dense:px-2.5 py-2.5 dense:py-2 text-sm dense:text-xs text-ink/85">
      <summary className="cursor-pointer list-none font-medium text-ink flex items-center justify-between gap-2">
        <span>{t("Connect an AI assistant (MCP)")}</span>
        <span className="font-mono text-[11px] font-normal text-ink/60">{t("Read-only")}</span>
      </summary>
      <p className="mt-2 text-xs leading-relaxed text-ink/80">
        {isPublic
          ? t("Add this URL in Claude, Claude Code, or Cursor to read public maps. No sign-in required.")
          : t("Add this URL in Claude, Claude Code, or Cursor. Sign in with your email when prompted to read the maps your account can open.")}
      </p>
      <McpUrlBox isPublic={isPublic} />
    </details>
  );
}
