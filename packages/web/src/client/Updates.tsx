import { PAGE_DARK, PAGE_LIGHT, SUBSCRIBE_PATH, subscribeForm } from "@signals-ontology/core/subscribe";
import { Mail } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { MAP } from "./address";
import { buzz } from "./haptics";
import { t, uiLang } from "./i18n";
import { useSeen } from "./seen";

type Every = "off" | "matters" | "week" | "month" | "quarter";
interface Choice {
  every: Every;
  /** The day of the next one, when the choice has a fixed day */
  next: string | null;
}

/** @words */
const CHOICES: ReadonlyArray<{ id: Every; name: string; note: string }> = [
  { id: "off", name: "No emails", note: "" },
  { id: "matters", name: "When it matters", note: "After a clear change or a few small ones, at most once a week" },
  { id: "week", name: "Every week", note: "On Monday" },
  { id: "month", name: "Every month", note: "On the first Monday" },
  { id: "quarter", name: "Every quarter", note: "On the first Monday of the quarter" },
];

const URL_OF = `${import.meta.env.BASE_URL}updates`;
/** `?updates`: the link in a mail opens the choice. Read once: the address loses it at the first move. */
export const askedForUpdates = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("updates");
let opened = false;

const ask = async (init?: RequestInit): Promise<Response> => {
  const res = await fetch(URL_OF, { ...init, headers: { accept: "application/json", "content-type": "application/json" } });
  // A sign-in that ran out answers with a page.
  if (res.redirected || !res.headers.get("content-type")?.includes("json")) throw new Error("no answer");
  return res;
};

/**
 * How often this reader gets an email about this map. A public map does not know an address, so it asks for one.
 * In the header, and beside the name on a phone.
 */
export function Updates({ className = "" }: { className?: string }) {
  const { email, subscribe, ready } = useSeen();
  const offered = Boolean(email) || subscribe;
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await ask();
      if (!res.ok) throw new Error(String(res.status));
      setChoice((await res.json()) as Choice);
      setSaid(null);
    } catch {
      setSaid(t("This did not load. Try again."));
    }
  }, []);

  /** Under the button, and never past the edge of a small screen */
  const place = useCallback(() => {
    const at = button.current?.getBoundingClientRect();
    if (!at || !panel.current) return;
    const width = Math.min(340, window.innerWidth - 16);
    panel.current.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - width - 8))}px`;
    panel.current.style.top = `${at.bottom + 6}px`;
    panel.current.style.maxHeight = `${window.innerHeight - at.bottom - 14}px`;
  }, []);

  useEffect(() => {
    // The header and the phone both have the button; the one in the picture opens.
    if (!offered || !askedForUpdates || opened || !button.current?.offsetParent) return;
    opened = true;
    place();
    panel.current?.showPopover();
  }, [offered, place]);

  if (ready && !offered) return null;

  const choose = async (every: Every) => {
    const before = choice;
    setChoice({ every, next: null });
    setSaid(null);
    setBusy(true);
    try {
      const res = await ask({ method: "PUT", body: JSON.stringify({ every, lang: uiLang() }) });
      if (!res.ok) throw new Error(String(res.status));
      setChoice((await res.json()) as Choice);
      buzz("done");
    } catch {
      setChoice(before);
      setSaid(t("This was not saved. Try again."));
      buzz("failed");
    }
    setBusy(false);
  };

  const sendOne = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const res = await ask({ method: "POST" });
      if (!res.ok && res.status !== 429 && res.status !== 409) throw new Error(String(res.status));
      setSaid(res.ok ? t("Sent to {email}.", { email: email ?? "" }) : res.status === 429 ? t("We just sent you one.") : t("There is nothing to send yet."));
      buzz(res.ok ? "done" : "failed");
    } catch {
      setSaid(t("The email did not go out. Try again."));
      buzz("failed");
    }
    setBusy(false);
  };

  const on = choice !== null && choice.every !== "off";
  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        onClick={place}
        aria-label={t("Email updates")}
        className={`inline-flex h-8 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md px-2.5 text-xs text-ink/75 hover:bg-ink/10 hover:text-ink ${offered ? "" : "invisible"} ${className}`}
      >
        <Mail size={15} aria-hidden="true" />
        <span className="hidden lg:inline">{t("Email updates")}</span>
      </button>
      <section
        ref={panel}
        id={id}
        popover="auto"
        aria-label={t("Email updates")}
        onToggle={(e) => {
          if (e.newState === "open" && email) void load();
        }}
        // Escape closes this panel only, not what is open on the map
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
        className="pop m-0 w-[340px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-ink/15 bg-raised p-2 text-ink shadow-xl"
      >
        {subscribe ? <Subscribe /> : <>
        <div className="px-2.5 pb-2 pt-1.5">
          <h2 className="text-sm font-semibold leading-snug">{t("Email updates")}</h2>
          <p className="break-words text-xs leading-snug text-ink/65">{t("What changed on this map, sent to {email}", { email: email ?? "" })}</p>
        </div>
        <fieldset disabled={!choice || busy} className="m-0 border-0 p-0">
          <legend className="sr-only">{t("How often")}</legend>
          {CHOICES.map((c) => (
            <label
              key={c.id}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 hover:bg-ink/5 has-[:checked]:bg-ink/15 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink"
            >
              <input
                type="radio"
                name={id}
                value={c.id}
                checked={choice?.every === c.id}
                onChange={() => void choose(c.id)}
                // Drawn here: the browser fills one that is off with white. Off is an empty ring, on a heavy white one.
                className="!min-h-0 h-[18px] w-[18px] shrink-0 cursor-pointer appearance-none rounded-full border border-ink/50 bg-transparent outline-none checked:border-[6px] checked:border-ink"
              />
              <span className="min-w-0">
                <span className={`block text-sm leading-snug ${choice?.every === c.id ? "font-semibold text-ink" : "text-ink/85"}`}>{t(c.name)}</span>
                {c.note && <span className="block text-xs leading-snug text-ink/65">{t(c.note)}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="mt-2 space-y-2 border-t border-ink/10 px-2.5 pb-1.5 pt-2.5">
          <p className="text-xs leading-snug text-ink/85" aria-live="polite">
            {said ??
              (choice?.next
                ? t("Next one: {date}, if something changed.", { date: choice.next })
                : on
                  ? t("Nothing changed, no email.")
                  : t("You can stop them with one click in every email."))}
          </p>
          {on && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendOne()}
              className="w-full rounded-lg border border-ink/15 px-3 text-xs font-semibold text-ink hover:border-ink/40 disabled:opacity-70"
            >
              {t("Send me one now")}
            </button>
          )}
        </div>
        </>}
      </section>
    </>
  );
}

/** `--ink` and `--ground` are numbers in the app (`styles.css`) and colours in the form. Its own colours stand around it, in both themes. */
const FORM_COLOURS = `.subscribe-colours{${PAGE_DARK}}:root.light .subscribe-colours{${PAGE_LIGHT}}`;

/** The form of every public page (`subscribeForm`). It works without this script; here the answer takes its place. */
function Subscribe() {
  const [said, setSaid] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [form] = useState(() => ({ __html: `<style>${FORM_COLOURS}</style>${subscribeForm({ page: MAP ?? "", language: uiLang(), title: false })}` }));

  const submit = async (e: FormEvent<HTMLElement>) => {
    e.preventDefault();
    const target = e.target as HTMLFormElement;
    const button = target.querySelector("button");
    const body = new URLSearchParams([...new FormData(target)].map(([k, v]) => [k, String(v)]));
    if (button) button.disabled = true;
    setSaid(null);
    try {
      const res = await fetch(SUBSCRIBE_PATH, { method: "POST", body, headers: { accept: "application/json" } });
      const answer = (await res.json()) as { ok: boolean; message: string };
      setSaid(answer.message);
      setDone(answer.ok);
      buzz(answer.ok ? "done" : "failed");
    } catch {
      setSaid(t("This was not saved. Try again."));
      buzz("failed");
    }
    if (button) button.disabled = false;
  };

  return (
    <div className="px-2.5 pb-2 pt-1.5" onSubmit={(e) => void submit(e)}>
      <h2 className="text-sm font-semibold leading-snug">{t("Email updates")}</h2>
      <p className={`break-words text-sm leading-snug text-ink/85 ${said ? "py-2" : ""}`} aria-live="polite">
        {said}
      </p>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: our own form, without any text from a map */}
      {!done && <div className="subscribe-colours mt-2" dangerouslySetInnerHTML={form} />}
    </div>
  );
}
