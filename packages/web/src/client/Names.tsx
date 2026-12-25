import { Fragment } from "react";
import type { Ref, RowFact } from "./node-facts";
import { Dot } from "./Dot";
import { useOpenName } from "./unfolding";

/** The name of another item inside a text. It unfolds in the card that names it, or does what the canvas asks for. */
export function Name({ to, onOpen }: { to: Ref; onOpen?: (id: string) => void }) {
  const unfold = useOpenName();
  const open = onOpen ?? unfold;
  return (
    <button type="button" className="name" onClick={() => open(to.id)}>
      {to.title}
    </button>
  );
}

/** `lead` goes through `lead()` of `i18n.ts`: "Upgrades A, B" with each name a way in. With a colour, each name has the dot of its layer. */
export function Names({ lead, names }: { lead?: string; names: Array<Ref & { color?: string }> }) {
  return (
    <>
      {lead && `${lead} `}
      {names.map((n, i) => (
        <Fragment key={n.id}>
          {i > 0 && ", "}
          {n.color ? (
            <span className="inline-flex items-baseline gap-1">
              <Dot color={n.color} className="inline-block translate-y-[-1px]" />
              <Name to={n} />
            </span>
          ) : (
            <Name to={n} />
          )}
        </Fragment>
      ))}
    </>
  );
}

/** One piece of metadata. The name in it, if any, comes last: "Owner Research". */
export function FactText({ fact, onOpen }: { fact: RowFact; onOpen?: (id: string) => void }) {
  if (!fact.ref) return <>{fact.text}</>;
  return (
    <>
      {fact.text.slice(0, -fact.ref.title.length)}
      <Name to={fact.ref} onOpen={onOpen} />
    </>
  );
}
