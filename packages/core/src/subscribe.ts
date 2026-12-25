// The form with which anyone asks for the changes of a public page: a public map, or a released view (decision 0009).
// One form for both, as HTML that works without a script. It posts to our Worker (deploy/cloudflare/worker/subscribe.js),
// which decides whether the page is public and sends one email to confirm the address.
// No node imports here: the app in the browser draws the same form.

/** Where the form goes. Under /door, which Access leaves open. */
export const SUBSCRIBE_PATH = "/door/subscribe";
/** The answers a subscriber can choose. "off" is not one: every email has a link to stop. */
export const SUBSCRIBE_EVERY = ["matters", "week", "month", "quarter"] as const;
/** A field nobody sees. Only a script fills it. */
export const SUBSCRIBE_TRAP = "leave_blank";

type Every = (typeof SUBSCRIBE_EVERY)[number];
interface Words {
  title: string;
  email: string;
  often: string;
  pages: string;
  button: string;
  every: Record<Every, [name: string, note: string]>;
}

/** How often: the same words as in the app (`Updates.tsx` and its languages) */
const WORDS: Record<string, Words> = {
  en: {
    title: "Email updates",
    email: "Your email address",
    often: "How often",
    pages: "Which maps",
    button: "Subscribe",
    every: {
      matters: ["When it matters", "After a clear change or a few small ones, at most once a week"],
      week: ["Every week", "On Monday"],
      month: ["Every month", "On the first Monday"],
      quarter: ["Every quarter", "On the first Monday of the quarter"],
    },
  },
  de: {
    title: "Updates per E-Mail",
    email: "Ihre E-Mail-Adresse",
    often: "Wie oft",
    pages: "Welche Karten",
    button: "Abonnieren",
    every: {
      matters: ["Wenn es wichtig ist", "Nach einer deutlichen Veränderung oder mehreren kleinen, höchstens einmal pro Woche"],
      week: ["Jede Woche", "Am Montag"],
      month: ["Jeden Monat", "Am ersten Montag"],
      quarter: ["Jedes Quartal", "Am ersten Montag des Quartals"],
    },
  },
  nl: {
    title: "Updates per e-mail",
    email: "Je e-mailadres",
    often: "Hoe vaak",
    pages: "Welke kaarten",
    button: "Abonneren",
    every: {
      matters: ["Als het ertoe doet", "Na een duidelijke verandering of een paar kleine, hooguit één keer per week"],
      week: ["Elke week", "Op maandag"],
      month: ["Elke maand", "Op de eerste maandag"],
      quarter: ["Elk kwartaal", "Op de eerste maandag van het kwartaal"],
    },
  },
  pt: {
    title: "Atualizações por e-mail",
    email: "Seu e-mail",
    often: "Com que frequência",
    pages: "Quais mapas",
    button: "Assinar",
    every: {
      matters: ["Quando for importante", "Depois de uma mudança clara ou de algumas pequenas, no máximo uma vez por semana"],
      week: ["Toda semana", "Na segunda-feira"],
      month: ["Todo mês", "Na primeira segunda-feira"],
      quarter: ["Todo trimestre", "Na primeira segunda-feira do trimestre"],
    },
  },
  et: {
    title: "Teated e-postiga",
    email: "Sinu e-posti aadress",
    often: "Kui tihti",
    pages: "Millised kaardid",
    button: "Telli",
    every: {
      matters: ["Kui on midagi olulist", "Pärast üht selget muutust või mitut väikest, kõige rohkem kord nädalas"],
      week: ["Iga nädal", "Esmaspäeval"],
      month: ["Iga kuu", "Kuu esimesel esmaspäeval"],
      quarter: ["Iga kvartal", "Kvartali esimesel esmaspäeval"],
    },
  },
};
export const SUBSCRIBE_LANGUAGES = Object.keys(WORDS);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** The colours of the pages outside the app, dark and light. The tick stands on `--ink`. */
const tick = (colour: string) =>
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23${colour}' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m3.5 8.5 3 3 6-7'/%3E%3C/svg%3E")`;
export const PAGE_DARK = `--ground:#1c1d23;--card:#21222a;--lift:#30323c;--line:#393b46;--line-2:#8b8e9b;--dim:#5a5d6b;--ink:#e5e6ea;--ink-2:#cbccd3;--ink-3:#b4b6c0;--plain:#d9d9de;--tick:${tick("1c1d23")}`;
export const PAGE_LIGHT = `--ground:#f1f2f4;--card:#fafafb;--lift:#e4e6eb;--line:#d8dbe2;--line-2:#8a8d9a;--dim:#b9bcc7;--ink:#2a2b33;--ink-2:#43454f;--ink-3:#5b5e6b;--plain:#6b6e7b;--tick:${tick("fafafb")}`;

/** Once on a page. `subscribeForm` brings it along, unless the page has several forms. */
export const SUBSCRIBE_CSS = `.subscribe{color:var(--ink)}.subscribe h2{margin:0 0 20px}.subscribe form{display:grid;gap:20px;max-width:720px;margin:0}
.subscribe .field-name,.subscribe legend{display:block;margin:0 0 6px;padding:0;font-size:14px;font-weight:500;color:var(--ink-2)}
.subscribe input[type=email]{display:block;box-sizing:border-box;width:100%;min-height:48px;padding:0 14px;border:1px solid var(--line-2);border-radius:8px;background:var(--ground);color:var(--ink);font:inherit;font-size:16px}
.subscribe fieldset{min-width:0;margin:0;padding:0;border:0}.subscribe .often{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:4px}
.subscribe .often label{display:flex;align-items:center;gap:12px;box-sizing:border-box;min-height:52px;padding:8px 12px;border-radius:8px;cursor:pointer}.subscribe .often label:hover{background:var(--lift)}.subscribe .often label:has(:checked){background:var(--line)}
.subscribe input[type=radio]{flex:none;box-sizing:border-box;width:18px;height:18px;min-height:0;margin:0;appearance:none;border:1px solid var(--ink-3);border-radius:9px;background:none;outline:0;cursor:pointer}.subscribe input[type=radio]:checked{border:6px solid var(--ink)}
.subscribe input[type=checkbox]{flex:none;box-sizing:border-box;width:18px;height:18px;min-height:0;margin:0;appearance:none;border:1px solid var(--ink-3);border-radius:4px;background:none;outline:0;cursor:pointer}.subscribe input[type=checkbox]:checked{border-color:var(--ink);background:var(--ink) var(--tick)}
.subscribe .often b{display:block;font-size:15px;font-weight:600;line-height:1.3}.subscribe .often small{display:block;font-size:13px;line-height:1.35;color:var(--ink-2)}
.subscribe button{justify-self:start;min-height:48px;padding:0 24px;border:0;border-radius:8px;background:var(--ink);color:var(--ground);font:inherit;font-size:16px;font-weight:600;cursor:pointer}.subscribe button:hover{background:var(--ink-2)}.subscribe button:disabled{opacity:.7}
.subscribe input[type=email]:focus-visible,.subscribe button:focus-visible,.subscribe .often label:has(:focus-visible){outline:2px solid var(--ink);outline-offset:2px}
.subscribe .trap{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}`;

interface FormOptions {
  /** The address of the page without the first slash: "jordan-petra", or "open/<map>/<view>" */
  page: string;
  language: string;
  title?: boolean;
  /** The pages the reader can choose from, `page` among them and ticked. Without it the form is about `page` alone. */
  pages?: { page: string; name: string }[];
  /** false: the page has SUBSCRIBE_CSS already */
  style?: boolean;
}

/** The form for one page, or for the ones the reader ticks */
export function subscribeForm({ page, language, title = true, pages, style = true }: FormOptions): string {
  const lang = Object.hasOwn(WORDS, language) ? language : "en";
  const w = WORDS[lang] as Words;
  const choices = SUBSCRIBE_EVERY.map((id) => {
    const [name, note] = w.every[id];
    return `<label><input type="radio" name="every" value="${id}"${id === "week" ? " checked" : ""}><span><b>${name}</b><small>${note}</small></span></label>`;
  });
  const which = pages
    ? `<fieldset><legend>${w.pages}</legend><div class="often">${pages
        .map((p) => `<label><input type="checkbox" name="page" value="${esc(p.page)}"${p.page === page ? " checked" : ""}><span><b>${esc(p.name)}</b></span></label>`)
        .join("")}</div></fieldset>`
    : "";
  return `<div class="subscribe">${style ? `<style>${SUBSCRIBE_CSS}</style>` : ""}${title ? `<h2>${w.title}</h2>` : ""}
<form method="post" action="${SUBSCRIBE_PATH}" aria-label="${w.title}">
${pages ? "" : `<input type="hidden" name="page" value="${esc(page)}">`}<input type="hidden" name="lang" value="${lang}">
<div class="trap" aria-hidden="true"><input type="text" name="${SUBSCRIBE_TRAP}" tabindex="-1" autocomplete="off"></div>
<label><span class="field-name">${w.email}</span><input type="email" name="email" required maxlength="254" autocomplete="email"></label>
${which}<fieldset><legend>${w.often}</legend><div class="often">${choices.join("")}</div></fieldset>
<button type="submit">${w.button}</button>
</form></div>`;
}

/**
 * The form at the end of a released view. `page` is its name for a subscription, "open/<map>/<view>". A draft and the
 * copy behind the door of the map have none and get nothing.
 */
export function subscribeToView(page: string | undefined, language: string): string {
  if (!/^open\/[a-z0-9-]+\/[a-z0-9-]+$/.test(page ?? "")) return "";
  return `<section id="subscribe" style="padding:48px 0 64px;border-top:1px solid var(--line)">${subscribeForm({ page: page as string, language })}</section>`;
}
