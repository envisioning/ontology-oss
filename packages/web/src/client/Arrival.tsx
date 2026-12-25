import { Bookmark, ChevronLeft, Mail, Pause, Play, Terminal } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Dot } from "./Dot";
import { McpUrlBox } from "./McpConnect";
import { OrgSymbol } from "./Symbol";
import { LangChoice } from "./LangSwitch";
import { holdLight } from "./light";
import { wantsStill } from "./motion";
import { LAYER, NEUTRAL } from "./palette";
import { numberText, t } from "./i18n";
import { Photo } from "./Photo";
import { LAYER_GUIDE, LayerList } from "./Tour";
import { trackEvent } from "./telemetry";
import type { Welcome, WelcomeChange, WelcomeInside } from "./welcome-tour";

/** The first change waits for the planes to be drawn. */
const START_MS = 700;
const STEP_MS = 700;
/** Each layer stays lit this long, so its row can be read */
const LAYER_MS = 1100;
/** A press this short turns the page. A longer one holds it. */
const TAP_MS = 250;

const ROUND =
  "flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-ink/25 text-ink transition-colors hover:border-ink/60";

/** The title and the text of a page */
const TITLE = "text-xl leading-tight md:text-2xl short:!text-xl";
const LINE = "mt-2 text-[15px] leading-normal md:mt-3 md:text-base md:leading-relaxed";
const SMALL = "text-xs font-semibold text-ink/75";

/** One page of the track. All pages play, wait and turn in the same way. */
type Page =
  | { kind: "note"; text: string }
  | { kind: "hello" }
  | { kind: "layers" }
  | { kind: "inside"; inside: WelcomeInside }
  | { kind: "change"; change: WelcomeChange }
  | { kind: "mcp" };

/** Time to read a page at an easy pace, and to watch what moves on the map */
const readingMs = (words: string, moves = 0) => 2500 + moves + words.split(/\s+/).filter(Boolean).length * 280;

/** Who wrote the note on a map. The same person and portrait as on www.envisioning.com. */
const AUTHOR = {
  name: "Michell Zappa",
  portrait: "https://media.envisioning.com/image/upload/www/site/team/michell-zappa-1015d774.jpg",
};

/** The full logo of the organization on its own, or its symbol. */
function Logo({ logo, symbol }: { logo?: string; symbol?: string }) {
  if (!logo) return symbol ? <OrgSymbol svg={symbol} className="!h-8 !w-8 md:!h-12 md:!w-12" /> : null;
  return (
    <img
      alt=""
      src={`data:image/svg+xml,${encodeURIComponent(logo)}`}
      className="on-dark h-8 max-w-[min(130px,calc(100vw-240px))] object-contain object-left md:h-14 md:max-w-[220px]"
    />
  );
}

/**
 * The first visit, one track of pages from start to end: whose map this is, its layers, a look inside two of them, then
 * a few changes from outside that travel over the map. The pages turn by themselves; a tap on the map or an arrow key
 * turns them too, and holding the map holds the page. It ends on the open map. After a while away it plays only what is
 * new since then.
 */
export function Arrival({
  welcome,
  org,
  about,
  outside,
  first,
  pages: read,
  logo,
  symbol,
  note,
  back = false,
  leaving,
  onPlayed,
  onDone,
}: {
  welcome: Welcome;
  /** Whose map. It is said once, on the first page: after that the logo says it */
  org: string;
  /** What the subject of the map is. Only for a stranger, on a public demo: nobody needs to read who they are */
  about?: string;
  /** Nothing on it comes from a conversation */
  outside: boolean;
  /** How many public pages stand behind it */
  pages: number;
  logo?: string;
  symbol?: string;
  note?: string;
  /** The reader has been here before */
  back?: boolean;
  /** It has ended and fades out: the map has the keys and the light again */
  leaving: boolean;
  /** The page opened with it: it stands there at once */
  first?: boolean;
  /** This change is on the screen */
  onPlayed: (id: string) => void;
  onDone: () => void;
}) {
  const { changes, topics, inside } = welcome;
  const greeting = back ? undefined : note;
  const did = outside
    ? t("Envisioning read what the organization publishes and what others write about it. Then we looked for what is changing around it, and worked out what each change touches.")
    : t("Envisioning put our conversations next to what the organization publishes and what others write about it. Then we looked for what is changing around it, and worked out what each change touches.");
  const proof = read >= 10 ? t("The map links to {n} public pages, so you can check our work.", { n: numberText(read) }) : "";
  const how = t("Everything we found sits on one of these layers, and lines show what connects to what. When something changes in the world outside, at the bottom, you can follow it up to the clients, the work and the goals it reaches.");
  const pages = useMemo<Page[]>(
    () => [
      ...(greeting ? [{ kind: "note" as const, text: greeting }] : []),
      ...(back ? [] : [{ kind: "hello" as const }, { kind: "layers" as const }]),
      ...(back ? [] : inside.map((x) => ({ kind: "inside" as const, inside: x }))),
      ...changes.map((change) => ({ kind: "change" as const, change })),
      ...(!back && import.meta.env.VITE_STATIC_MODE === "1" ? [{ kind: "mcp" as const }] : []),
    ],
    [greeting, back, inside, changes],
  );
  const [at, setAt] = useState(0);
  /** How far the page has played on the map */
  const [step, setStep] = useState({ at: 0, n: 0 });
  // A new page starts from nothing in its first frame, not with the count of the page before it
  const lit = step.at === at ? step.n : 0;
  const [still] = useState(wantsStill);
  const [playing, setPlaying] = useState(!still);
  const [held, setHeld] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const page = pages[at];
  const last = at >= pages.length - 1;
  /** Before the first change stands what a change is */
  const changesNext = pages[at + 1]?.kind === "change" && page?.kind !== "change";

  const next = useCallback(() => (last ? onDone() : setAt((n) => n + 1)), [last, onDone]);
  const previous = useCallback(() => setAt((n) => Math.max(0, n - 1)), []);

  const recordedComplete = useRef(false);
  useEffect(() => {
    if (!leaving && last && pages.length > 0 && !recordedComplete.current) {
      recordedComplete.current = true;
      trackEvent("welcome_complete", back ? "back" : "first", String(pages.length));
    }
  }, [leaving, last, pages.length, back]);

  // The welcome takes the focus once. After that every page is announced, and the button keeps the focus.
  useEffect(() => title.current?.focus({ preventScroll: true }), []);

  /** Somebody who comes back to a map with nothing to play goes straight to it */
  const empty = pages.length === 0;
  useEffect(() => {
    if (empty && !leaving) onDone();
  }, [empty, leaving, onDone]);

  const steps =
    page?.kind === "layers"
      ? LAYER_GUIDE.length + 1
      : page?.kind === "inside"
        ? page.inside.items.length
        : page?.kind === "change"
          ? page.change.touches.length
          : 0;
  const stepMs = page?.kind === "layers" ? LAYER_MS : STEP_MS;
  const moves = steps > 0 ? START_MS + steps * stepMs : 0;

  // What the page shows lights up on the map, one after the other.
  const changeId = page?.kind === "change" ? page.change.id : undefined;
  useEffect(() => {
    if (changeId && !leaving) onPlayed(changeId);
  }, [changeId, leaving, onPlayed]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every page starts from nothing
  useEffect(() => {
    if (leaving) return;
    if (still) {
      setStep({ at, n: steps });
      return;
    }
    setStep({ at, n: 0 });
    const timers = Array.from({ length: steps }, (_, i) => window.setTimeout(() => setStep({ at, n: i + 1 }), START_MS + i * stepMs));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [at, steps, stepMs, still, leaving]);
  /** After the last one the whole map rests */
  const layer = page?.kind === "layers" ? LAYER_GUIDE[lit - 1]?.id : undefined;

  useEffect(() => {
    if (leaving || !page) return holdLight(null);
    if (page.kind === "change") holdLight({ ids: page.change.touches.slice(0, lit).map((x) => x.id), from: page.change.id });
    else if (page.kind === "layers") holdLight({ ids: [], layerId: layer, open: LAYER_GUIDE.map((l) => l.id) });
    else if (page.kind === "inside") {
      const ids = page.inside.items.slice(0, lit).map((x) => x.id);
      const open = [page.inside.layer];
      holdLight(ids.length > 0 ? { ids, alone: true, open } : { ids: [], layerId: page.inside.layer, open });
    } else holdLight(null);
  }, [page, lit, layer, leaving]);
  useEffect(() => () => holdLight(null), []);

  useEffect(() => {
    if (leaving) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const act = { Escape: onDone, ArrowRight: next, ArrowLeft: previous }[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [leaving, onDone, next, previous]);

  // On a phone the map gets the room above the words (`--welcome` in App.tsx).
  const words = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = words.current;
    if (!el) return;
    const root = document.documentElement.style;
    const read = () => root.setProperty("--welcome", `${el.offsetHeight}px`);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.removeProperty("--welcome");
    };
  }, []);

  const pressed = useRef(0);

  if (!page) return null;

  const h = (text: ReactNode, size = TITLE) => (
    <h2
      ref={title}
      tabIndex={-1}
      className={`${size} text-balance font-semibold leading-tight tracking-tight text-ink outline-none`}
    >
      {text}
    </h2>
  );
  const guide = page.kind === "inside" ? LAYER_GUIDE.find((l) => l.id === page.inside.layer) : undefined;
  const text =
    page.kind === "note"
      ? page.text
      : page.kind === "hello"
        ? [about, did, proof, ...topics.map((x) => x.title)].join(" ")
        : page.kind === "layers"
          ? how
          : page.kind === "inside"
            ? page.inside.items.map((x) => `${x.title} ${x.summary} ${x.link?.to.title ?? ""}`).join(" ")
            : page.kind === "mcp"
              ? "Connect your AI assistant over MCP read-only"
              : [page.change.title, page.change.happened, page.change.line, ...page.change.touches.map((x) => x.change)].join(" ");
  // The layers light up while the reader reads about them.
  const ms = readingMs(text, (page.kind === "layers" ? 4000 : moves) + (changesNext ? 5000 : 0));

  return (
    <section
      aria-label={t("Welcome")}
      className={`${first ? "" : "arrive-view"} pointer-events-none fixed inset-0 z-50 flex cursor-default select-none flex-col justify-end md:grid md:grid-cols-[var(--side)_1fr] md:grid-rows-[minmax(0,1fr)]`}
    >
      <div className="pointer-events-auto absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top)+4.5rem)] md:h-14 bg-ground">
        <div className="absolute right-3 top-[calc(env(safe-area-inset-top)+1.5rem)] md:top-3 z-10 flex items-center gap-1 md:right-4">
          <LangChoice />
          <button
            type="button"
            onClick={onDone}
            aria-label={t("Skip")}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink/10 text-base leading-none text-ink/80 hover:bg-ink/20 hover:text-ink"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </div>
      {/* The track: one bar for each page. The bar of this page is the clock that turns it. */}
      <div
        aria-hidden="true"
        className="absolute inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-20 flex gap-1 md:right-auto md:left-8 md:top-4 md:w-[calc(var(--side)-4rem)] short:!top-1.5"
      >
        {pages.map((p, i) => (
          <span key={p.kind === "change" ? p.change.id : p.kind === "inside" ? p.inside.layer : p.kind} className="h-[3px] flex-1 overflow-hidden rounded-full bg-ink/25">
            {i <= at && (
              <span
                key={i === at ? "now" : "read"}
                className={`block h-full w-full origin-left rounded-full bg-ink ${i === at && !still ? "filling" : ""}`}
                style={
                  i === at && !still
                    ? { animationDuration: `${ms}ms`, animationPlayState: playing && !held && !leaving ? "running" : "paused" }
                    : undefined
                }
                onAnimationEnd={() => i === at && !last && next()}
              />
            )}
          </span>
        ))}
      </div>
      {/* The map turns the page: on its left third back, on the rest on. Holding it holds the page. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-auto absolute inset-x-0 bottom-[var(--welcome,50%)] top-[calc(env(safe-area-inset-top)+4.5rem)] md:top-14 touch-manipulation select-none md:bottom-0 md:left-[var(--side)]"
        onPointerDown={(e) => {
          pressed.current = e.timeStamp;
          setHeld(true);
        }}
        onPointerUp={(e) => {
          setHeld(false);
          if (e.button !== 0 || e.timeStamp - pressed.current > TAP_MS) return;
          const box = e.currentTarget.getBoundingClientRect();
          if (e.clientX - box.left < box.width / 3) previous();
          else if (!last) next();
        }}
        onPointerCancel={() => setHeld(false)}
        onPointerLeave={() => setHeld(false)}
        onContextMenu={(e) => e.preventDefault()}
      />
      {/* On a phone every page has the same room, so the map keeps its size */}
      <div
        ref={words}
        className="pointer-events-auto z-10 flex flex-col bg-ground max-md:h-[56%] max-md:border-t max-md:border-ink/10 md:h-full md:min-h-0 md:border-r md:border-ink/10"
      >
        <div className="shrink-0 px-5 pt-3 md:px-8 md:pt-10 short:!pt-4">
          {/* On a phone it stands in the bar at the top, so the words keep the room */}
          <div className="max-md:fixed max-md:left-5 max-md:top-[calc(env(safe-area-inset-top)+1.75rem)] short:md:hidden">
            <Logo logo={logo} symbol={symbol} />
          </div>
          {back && <p className="text-[13px] font-semibold leading-snug text-ink md:mt-5 md:text-base short:!mt-0">{t("New since your last visit")}</p>}
        </div>
        <div
          key={at}
          aria-live="polite"
          className="min-h-0 flex-auto overflow-y-auto px-5 pt-3 pb-4 max-md:[mask-image:linear-gradient(#000_calc(100%-16px),transparent)] md:flex md:flex-col md:px-8 md:py-6 short:!py-2"
        >
          <div className={`${first && at === 0 ? "" : "page-in"} min-w-0 md:my-auto`}>
            {page.kind === "note" && (
              <figure>
                {h(t("Welcome"), "sr-only")}
                <blockquote className="whitespace-pre-line text-base leading-relaxed text-ink md:text-lg">{page.text}</blockquote>
                <figcaption className="mt-5 flex items-center gap-3 text-sm text-ink/75">
                  <img src={AUTHOR.portrait} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover object-top" />
                  <span>
                    {AUTHOR.name}, Envisioning
                  </span>
                </figcaption>
              </figure>
            )}
            {page.kind === "hello" && (
              <>
                {h(t("We mapped {org}", { org }), "text-2xl md:text-3xl short:!text-xl")}
                {about && <p className={`${LINE} text-ink`}>{about}</p>}
                <p className={`${LINE} text-ink`}>{did}</p>
                {proof && <p className={`${LINE} text-ink`}>{proof}</p>}
                {topics.length > 0 && (
                  <>
                    <h3 className={`${SMALL} mt-4 md:mt-7`}>{t("The topics we follow")}</h3>
                    <ul className="mt-1.5 space-y-1.5 md:mt-2 md:space-y-2">
                      {topics.map((x) => (
                        <li key={x.id} className="flex items-start gap-2.5 text-[15px] leading-snug text-ink md:text-base">
                          <Dot color={LAYER.intent} className="mt-[7px]" />
                          {x.title}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
            {page.kind === "layers" && (
              <>
                {h(t("How to read this map"))}
                <p className={`${LINE} text-ink/90`}>
                  {how}
                </p>
                <div className="mt-3 md:mt-5">
                  <LayerList lit={layer} watched />
                </div>
              </>
            )}
            {page.kind === "inside" && guide && (
              <>
                <div className="flex items-center gap-2.5">
                  <Dot color={guide.color} />
                  {h(t(guide.line))}
                </div>
                <ul className="mt-3 space-y-3 md:mt-5 md:space-y-4">
                  {page.inside.items.map((x, i) => (
                    <li
                      key={x.id}
                      className={`transition-opacity duration-[var(--move)] ease-[var(--spring)] ${i < lit ? "" : "opacity-0"}`}
                    >
                      <span className="block text-[15px] font-semibold leading-snug text-ink md:text-base">{x.title}</span>
                      <span className="block text-sm leading-snug text-ink/85">{x.summary}</span>
                      {x.link && (
                        <span className="mt-0.5 flex items-baseline gap-2 text-xs leading-snug text-ink/75">
                          {t(x.link.verb)}
                          <Dot color={x.link.to.color} />
                          <span className="min-w-0 text-ink">{x.link.to.title}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {page.kind === "change" && (
              <>
                <p className="flex items-center gap-2.5 text-xs text-ink/75">
                  <Dot color={NEUTRAL} outside />
                  <span className="tabular-nums">{page.change.date}</span>
                  {page.change.source?.host}
                </p>
                <div className="mt-1.5 md:mt-3">{h(page.change.title)}</div>
                <Photo photo={page.change.photo} under={page.change.source?.host ?? ""} className="mt-3 max-w-md md:mt-4" />
                <p className={`${LINE} text-ink/90`}>{page.change.happened}</p>
                <h3 className={`${SMALL} mt-4 border-t border-ink/10 pt-3 md:mt-6 md:pt-5`}>{t("What changes here")}</h3>
                {page.change.line && <p className="mt-1.5 text-[15px] font-semibold leading-snug text-ink md:text-base md:leading-normal">{page.change.line}</p>}
                <ul className="mt-3 space-y-2.5 pb-2 md:mt-4 md:space-y-3">
                  {page.change.touches.map((x, i) => (
                    <li
                      key={x.id}
                      className={`flex items-start gap-2.5 text-sm leading-snug transition-opacity duration-[var(--move)] ease-[var(--spring)] ${i < lit ? "" : "opacity-0"}`}
                    >
                      <Dot color={x.color} className="mt-[6px]" />
                      <span className="min-w-0">
                        <span className="block text-ink">{x.title}</span>
                        {x.change && <span className="block text-ink/85">{x.change}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {page.kind === "mcp" && (
              <>
                {h(t("Get more from this map"))}
                <div className="mt-4 space-y-4 md:mt-5 md:space-y-5">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-ink md:text-base">
                      <Terminal size={16} aria-hidden="true" className="shrink-0 text-ink/70" />
                      {t("Connect your AI assistant")}
                    </h3>
                    <p className="mt-1 text-sm leading-snug text-ink/80">
                      {outside
                        ? t("Read this map from Claude, Claude Code, or Cursor over MCP (read-only, no sign-in needed):")
                        : t("Read this map from Claude, Claude Code, or Cursor over MCP (read-only). Sign in with your work email when prompted:")}
                    </p>
                    <McpUrlBox isPublic={outside} />
                  </div>
                  <div className="border-t border-ink/10 pt-3.5 md:pt-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-ink md:text-base">
                      <Mail size={16} aria-hidden="true" className="shrink-0 text-ink/70" />
                      {t("Email updates")}
                    </h3>
                    <p className="mt-1 text-sm leading-snug text-ink/80">
                      {t("Subscribe from the top bar to get a short digest when new changes land on this map.")}
                    </p>
                  </div>
                  <div className="border-t border-ink/10 pt-3.5 md:pt-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-ink md:text-base">
                      <Bookmark size={16} aria-hidden="true" className="shrink-0 text-ink/70" />
                      {t("Save as favorite")}
                    </h3>
                    <p className="mt-1 text-sm leading-snug text-ink/80">
                      {t("Bookmark any item as you explore to keep your own shortlist of what matters most.")}
                    </p>
                  </div>
                </div>
              </>
            )}
            {changesNext && (
              <p className="mt-4 border-t border-ink/10 pt-3 text-sm leading-normal text-ink/90 md:mt-6 md:pt-4 md:text-base md:leading-relaxed">
                {t("Next come recent changes in the world around it, each with a date and a source. You see which parts of the map they touch.")}
              </p>
            )}
          </div>
        </div>
        {/* The same three buttons in the same place on every page */}
        <div className="flex shrink-0 items-center gap-2 px-5 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-8 md:pt-2 md:pb-8 short:!pb-3">
          <button type="button" aria-label={t("Back")} disabled={at === 0} onClick={previous} className={`${ROUND} disabled:opacity-40`}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          {!still && !last && (
            <button type="button" aria-label={t(playing ? "Pause" : "Play")} onClick={() => setPlaying((p) => !p)} className={ROUND}>
              {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            </button>
          )}
          <button
            type="button"
            onClick={next}
            className="min-h-[48px] min-w-0 flex-1 rounded-full bg-ink px-6 text-base font-semibold text-on-ink transition-colors hover:bg-ink/90"
          >
            {t(last ? "Open the map" : "Next")}
          </button>
        </div>
      </div>
    </section>
  );
}
