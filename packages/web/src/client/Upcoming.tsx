import { Names } from "./Names";
import { NodeRow } from "./NodeRow";
import { SectionTitle } from "./SidebarLists";
import { t } from "./i18n";
import type { Model } from "./model";
import type { Upcoming } from "./payload";
import { useSeen } from "./seen";
import { useCard } from "./unfolding";

function UpcomingRow({
  model,
  item: u,
  at,
  isNew,
}: {
  model: Model;
  item: Upcoming;
  at: string;
  isNew: boolean;
}) {
  const { isOpen } = useCard(u.id, at);
  const row = model.row(u.id);
  const touched = (u.target_node_ids ?? [])
    .filter(model.has)
    .map((id) => ({ id, title: model.row(id).title, color: model.row(id).color }));
  return (
    <NodeRow
      id={u.id}
      at={at}
      {...row}
      type={undefined}
      links={0}
      facts={row.facts.filter((f) => f.label !== "Date" && f.label !== "From")}
      summary={undefined}
      mark={isNew ? t("New") : undefined}
    >
      {!isOpen && touched.length > 0 && (
        <span className="block mt-0.5 pl-8 text-xs dense:text-[11px] leading-snug text-ink/75">
          <Names lead={t("Touches:")} names={touched} />
        </span>
      )}
    </NodeRow>
  );
}

/** Dated events ahead. Each row says its date and title and unfolds its card: why, sources, what it touches. */
export function UpcomingBlock({
  model,
  items,
  at,
}: {
  model: Model;
  items: Upcoming[];
  at: string;
}) {
  const seen = useSeen();
  if (items.length === 0) return null;
  return (
    <section aria-label={t("Coming up")}>
      <SectionTitle label={t("Coming up")} count={items.length} note={t("Dated events ahead that matter here, soonest first.")} />
      <div className="space-y-1">
        {items.map((u) => (
          <UpcomingRow key={u.id} model={model} item={u} at={at} isNew={seen.isNew(u.added_at)} />
        ))}
      </div>
    </section>
  );
}
