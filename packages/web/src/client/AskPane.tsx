import { ArrowUp, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Dot } from "./Dot";
import { t } from "./i18n";
import { lightHandlers, lights } from "./light";
import type { Model } from "./model";
import { type SearchDoc, fold, indexDocs, search } from "./search-index";

/** Items in one answer, and questions of the map to start from */
const MAX_FOUND = 6;
const MAX_QUESTIONS = 3;
/** An item stays in the answer when it scores at least this part of the best one */
const CLOSE = 0.45;
/** How much of a question of the map its best item has to cover before it is offered */
const COVERED = 0.35;

/** Words of a question that say nothing about its subject, in the languages of the app */
const EMPTY = new Set(
  `a an and are about can could do does for from has have how in into is it its me my of on or our should show tell that the their there these they this those to was we what when where which who whom why will with would you your
  aber als auch auf aus bei das dem den der des die ein eine einer für gibt haben hat ich ihr im ist kann mit nach oder sich sind über um und uns unser von warum was welche welcher welches wer werden wie wir wo zu zum zur
  aan bij dat de deze die dit een en er het heeft hoe ik in is kan met naar niet of om ons onze op over te uit van voor waar waarom wat we welke wie wij worden zijn
  ao aos as com como da das de do dos e em essa esse esta este eu já mais na nas no nos nossa nosso o onde os ou para pela pelo por porque quais qual quando que quem se ser seu sua são sobre tem um uma é
  ei ja kas kes kui kuidas kus ma me meie mida millal millised milline mis miks minu ning oma on see seda selle ta või üle`.split(/\s+/),
);

interface Turn {
  asked: string;
  /** Items of the map, best first */
  found: string[];
}

/**
 * The reader asks, the map answers with its own items: newest, coming up, what a question is linked to, or
 * what the words match. It never writes a sentence of its own, as nobody could check it.
 */
export function AskPane({
  model,
  onOpen,
  onClose,
  children,
}: {
  model: Model;
  onOpen: (id: string) => void;
  onClose: () => void;
  /** What waits for the reader above the questions */
  children?: ReactNode;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const docs = useMemo(
    () => model.docs.filter((d): d is SearchDoc & { target: { kind: "node"; slug: string } } => d.target.kind === "node" && !d.id.startsWith("word:")),
    [model.docs],
  );
  const index = useMemo(() => indexDocs(docs), [docs]);

  // Not by touch: the keyboard would cover the questions to start with.
  useEffect(() => {
    if (window.matchMedia("(hover: hover)").matches) input.current?.focus({ preventScroll: true });
  }, []);
  // In braces: in newer browsers it returns a promise, and React would call that to clean up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new answer comes into view
  useEffect(() => {
    if (turns.length > 0) end.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length]);

  const open = new Set((model.payload?.competency_questions ?? []).map((q) => q.id));
  /**
   * Items by the words of a question. A word that few items have says more than one that many have. `share`
   * is how much of the question the best item covers, from 0 to 1. Open questions are no answer.
   */
  const find = (question: string): { found: string[]; share: number } => {
    const words = [...new Set(fold(question).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !EMPTY.has(w)))];
    const scores = new Map<string, number>();
    let whole = 0;
    for (const word of words) {
      const hits = search(index, word).filter(({ doc }) => !open.has(doc.id));
      const weight = Math.log((docs.length + 1) / (hits.length + 1));
      whole += weight;
      // The order of the search decides between items with the same words.
      hits.forEach(({ doc }, at) => {
        const slug = doc.target.kind === "node" ? doc.target.slug : doc.id;
        scores.set(slug, (scores.get(slug) ?? 0) + weight * (1 - (0.3 * at) / hits.length));
      });
    }
    const ranked = [...scores].sort((a, b) => b[1] - a[1]);
    const best = ranked[0]?.[1] ?? 0;
    return {
      found: ranked.filter(([, score]) => score >= best * CLOSE).slice(0, MAX_FOUND).map(([id]) => id),
      share: whole > 0 ? best / whole : 0,
    };
  };

  // Only a question the map has something on.
  const questions = (model.payload?.competency_questions ?? [])
    .map((q) => ({ asked: q.question, ...find(q.question) }))
    .filter((q) => q.share >= COVERED)
    .slice(0, MAX_QUESTIONS);
  const starts: Turn[] = [
    { asked: t("What is new?"), found: model.signalsByDate.map((s) => s.id) },
    { asked: t("What is coming up?"), found: model.comingUp.map((u) => u.id) },
    ...questions,
  ].filter((s) => s.found.length > 0);

  const ask = (turn: Turn) => {
    setTurns((all) => [...all, { ...turn, found: turn.found.slice(0, MAX_FOUND) }]);
    setText("");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const asked = text.trim();
    if (asked) ask({ asked, found: find(asked).found });
  };
  const left = starts.filter((s) => !turns.some((x) => x.asked === s.asked));

  return (
    <aside
      id="review"
      aria-label={t("Ask the map")}
      {...lightHandlers}
      className="fixed inset-y-0 right-0 z-40 flex min-h-0 w-full flex-col border-l border-ink/10 bg-ground shadow-2xl md:w-[320px] min-[1100px]:static min-[1100px]:z-auto min-[1100px]:w-auto min-[1100px]:shadow-none"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-ink/10 py-2 pl-4 pr-2">
        <h2 className="text-sm font-semibold text-ink">{t("Ask the map")}</h2>
        <button
          type="button"
          aria-label={t("Close")}
          onClick={onClose}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink/75 hover:bg-ink/10 hover:text-ink"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-3" aria-live="polite">
        {children}
        {turns.map((turn, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: turns are only added
          <div key={i} className="page-in space-y-2">
            <p className="ml-6 w-fit max-w-full rounded-2xl rounded-br-md bg-ink/10 px-3 py-2 text-sm leading-snug text-ink dense:text-[13px] [margin-inline-start:auto]">
              {turn.asked}
            </p>
            {turn.found.length === 0 ? (
              <p className="px-1 text-sm text-ink/75 dense:text-[13px]">{t("Nothing on the map about this.")}</p>
            ) : (
              <ul className="space-y-1">
                {turn.found.map((id) => {
                  const row = model.row(id);
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => onOpen(id)}
                        {...lights({ ids: row.lightIds })}
                        className="flex w-full items-start gap-2.5 rounded-lg border border-ink/10 bg-raised px-3 py-2 text-left transition-colors hover:border-ink/40"
                      >
                        <Dot color={row.color} hollow={Boolean(row.unproven)} outside={row.outside} className="mt-[5px]" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium leading-snug text-ink dense:text-xs">{row.title}</span>
                          <span className="mt-0.5 block text-xs text-ink/65 dense:text-[11px]">
                            {[row.type, row.badge].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ))}
        {left.length > 0 && (
          <ul className="space-y-1.5" aria-label={t("Questions to start with")}>
            {left.map((s) => (
              <li key={s.asked}>
                <button
                  type="button"
                  onClick={() => ask(s)}
                  className="w-full rounded-2xl border border-ink/15 px-3 py-2 text-left text-sm leading-snug text-ink/85 transition-colors hover:border-ink/50 hover:text-ink dense:text-[13px]"
                >
                  {s.asked}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={submit} className="shrink-0 border-t border-ink/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="ask-field flex items-center gap-1.5 rounded-2xl border border-ink/20 bg-raised py-1 pl-3 pr-1">
          <input
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              onClose();
            }}
            aria-label={t("Ask the map")}
            placeholder={t("Ask a question")}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-ink/65"
          />
          <button
            type="submit"
            aria-label={t("Ask")}
            disabled={!text.trim()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-on-ink disabled:bg-ink/10 disabled:text-ink/65"
          >
            <ArrowUp size={16} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 px-1 text-[11px] leading-snug text-ink/65">{t("Finds items on this map. Written answers come later.")}</p>
      </form>
    </aside>
  );
}
