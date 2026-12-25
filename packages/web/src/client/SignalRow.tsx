import type { ReactNode } from "react";
import { Dot } from "./Dot";
import { lead, t } from "./i18n";
import { lights } from "./light";
import type { Model } from "./model";
import { Name } from "./Names";
import { hostsOf } from "./node-facts";
import { Chevron } from "./NodeRow";
import { Thumb } from "./Photo";
import { useSeen } from "./seen";
import { Card, useCard } from "./unfolding";
import { InTheNews } from "./WhatsNew";

const HOSTS = 2;

/**
 * A signal in a list, always in the same order: when and who says so, what happened, how its subject moves, what it
 * touches. The photo stands beside the words. Open, it keeps its first line and its title, and the panel under it says the rest.
 */
export function SignalRow({
  model,
  signal,
  at = "",
  brief,
  children,
}: {
  model: Model;
  signal: Model["signalsByDate"][number];
  /** The section this row is in, where a signal can have a row in more than one */
  at?: string;
  /** Without its summary and what it touches: the list says something else about it */
  brief?: boolean;
  children?: ReactNode;
}) {
  const card = useCard(signal.id, at);
  const seen = useSeen();
  const { title, summary, color, unproven, lightIds } = model.row(signal.id);
  const { isOpen } = card;
  const hosts = hostsOf(signal.sources);
  const touched = brief ? [] : (signal.target_node_ids ?? []).filter(model.has);
  return (
    <Card card={card}>
      {(look) => (
        <div {...lights({ ids: lightIds })} className={`relative w-full px-3 dense:px-2.5 py-2.5 dense:py-2 text-left text-xs dense:text-[11px] leading-snug text-ink/75 ${look}`}>
          <div className="flex items-start gap-2">
            <span className="mt-1 flex w-6 shrink-0 items-center justify-center">
              <Dot color={color} hollow={Boolean(unproven)} outside />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-ink/65">
                {seen.isNew(signal.observed_at) && <span className="font-bold uppercase tracking-wide text-ink">{t("New")}</span>}
                <span className="whitespace-nowrap font-mono">{signal.observed_at?.slice(0, 10) ?? t("Undated")}</span>
                <span className="min-w-0 break-words">
                  {hosts.length > 0 ? hosts.slice(0, HOSTS).join(", ") : t("No source")}
                  {hosts.length > HOSTS && ` +${hosts.length - HOSTS}`}
                </span>
                {unproven && <span className="font-semibold text-ink/90">{t(unproven)}</span>}
              </p>
              <button
                type="button"
                data-row={signal.id}
                aria-expanded={isOpen}
                onClick={card.toggle}
                className="row-main block w-full text-sm dense:text-[13px] font-medium leading-snug text-ink"
              >
                {title}
              </button>
              {!isOpen && !brief && summary && summary !== title && <p className="line-clamp-2">{summary}</p>}
            </div>
            {!isOpen && <Thumb photo={signal.photo} />}
            {card.isAbove ? <span className="shrink-0 text-[11px] text-ink/65">{t("Open above")} ↑</span> : <Chevron open={isOpen} />}
          </div>
          {children && <div className="mt-1.5 pl-8 space-y-0.5 text-ink/85">{children}</div>}
          {!isOpen && <div className="pl-8"><InTheNews payload={model.payload} signalId={signal.id} color={color} /></div>}
          {!isOpen && touched.length > 0 && (
            <p className="mt-2 pl-8 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
              <span>{lead("Touches")}</span>
              {touched.map((id) => (
                <span key={id} className="inline-flex items-center gap-1.5">
                  <Dot color={model.row(id).color} />
                  <Name to={{ id, title: model.row(id).title }} />
                </span>
              ))}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
