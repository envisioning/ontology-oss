import type { LinkName } from "./relations";

/**
 * What our words mean, in plain language. The only source: a definition is never written in a view.
 * A view shows a meaning where the word is used: under a shelf, beside a value, in the sentence.
 * A new shelf or link type does not compile without one. Pure data and functions, no React.
 */

export interface Term {
  word: string;
  means: string;
}

export const SHELF_HELP = {
  Challenges: "A problem the organization has to solve.",
  "Strategic Questions": "A decision that comes back often. The map should help to answer it.",
  KPIs: "Key performance indicators: the numbers the organization watches to see if it is on track.",
  "KPIs Without a Value": "Numbers worth watching that nobody has measured yet.",
  Offerings: "What the organization sells or provides.",
  Capabilities: "What the organization is good at doing.",
  Processes: "Work that is done in fixed steps, again and again.",
  Segments: "A group of customers with the same needs.",
  Occasions: "The moment when a customer needs something.",
  "Active Clients": "Organizations that buy now, or may buy soon.",
  "Past & Dormant": "Clients with no current work.",
  Channels: "How customers find and buy the offerings.",
  "Competitors & Players": "Other organizations in the same market.",
  "Emerging Technologies": "New technology that could change how the organization works.",
  Themes: "An outside change that several signals point to, such as a macrotrend.",
  Implications: "What a signal or a theme could change for this organization.",
  Signals: "An outside event, with a date and a source, that could change something on this map.",
  "Macro Context": "Laws, markets and other outside conditions that the organization cannot control.",
} as const;
export type ShelfName = keyof typeof SHELF_HELP;

export const LINK_HELP: Record<LinkName, string> = {
  part_of: "One item is a piece of a larger one.",
  serves: "An offering meets the needs of a customer.",
  sells_through: "Customers buy an offering through a channel.",
  made_with: "An offering needs this to exist.",
  uses: "The work needs this item.",
  feeds: "The result of one item goes into the next.",
  performed_by: "Who does the work.",
  owned_by: "Who is responsible.",
  member: "Who belongs to this part of the organization.",
  competes_with: "Both want the same customers.",
  constrained_by: "An outside condition sets a limit, such as a law or a shortage.",
  implemented_by: "Where the organization uses this technology today.",
  augments: "The technology makes something the organization has work better.",
  replaces: "The technology could take the place of something the organization has.",
  enables_new: "The technology makes something new possible.",
  touches: "A signal is about this item.",
  about: "A signal is about this technology.",
  groups: "The signals that point to the same outside change.",
  implies: "The signal, theme or technology that an implication comes from.",
  impacts: "What an implication could change.",
  measures: "The item that a KPI says something about.",
  watches: "The items that a watchlist follows the news for.",
};

export const WATCHLIST_HELP = "A topic that is checked for new signals.";
export const TO_VERIFY_HELP = "Items that nobody has confirmed with a source.";

/** What kind of thing an item is. Its type first, else its class on the map. */
const KIND_HELP: Record<string, string> = {
  Challenge: SHELF_HELP.Challenges,
  "Strategic question": SHELF_HELP["Strategic Questions"],
  KPI: "Key performance indicator: a number the organization watches to see if it is on track.",
  Technology: SHELF_HELP["Emerging Technologies"],
  Signal: SHELF_HELP.Signals,
  Theme: SHELF_HELP.Themes,
  Implication: SHELF_HELP.Implications,
  Watchlist: WATCHLIST_HELP,
  area: "A part of the organization with its own responsibility.",
  agent: "Software that does tasks with AI.",
  segment: SHELF_HELP.Segments,
  occasion: SHELF_HELP.Occasions,
  "client-organization": "An organization that buys, has bought or may buy.",
  "client-engagement": "One piece of work for one client.",
  "process-step": "One step of a process.",
  offering: "Something the organization sells or provides.",
  capability: "Something the organization is good at doing.",
  process: SHELF_HELP.Processes,
  resource: "Something the organization needs to do its work.",
  customer: "Somebody the organization works for.",
  channel: "A way for customers to find and buy the offerings.",
  player: "Another organization in the same market.",
  context: "An outside condition that the organization cannot control.",
};
/** Everybody knows these. */
const PLAIN_KINDS = new Set(["person", "people"]);

/** Nouns in a facts table, for search. "Owner" or "Date" needs no help. */
const LABEL_HELP: Record<string, string> = {
  Posture: "What to do with this technology now.",
  Relevance: "How much it matters to this organization.",
  Basis: "How we know this.",
  Expected: "When the effect is expected.",
  Confidence: "How sure we are that this will happen.",
  Signed: "The value of contracts that are signed.",
  Pipeline: "The value of offers that are not signed yet.",
  Engagements: "Pieces of work for this client.",
  Performers: "How many people or agents can do this work.",
};

export const VALUE_HELP: Record<string, string> = {
  Observe: "Follow the news about it. Do nothing else yet.",
  Assess: "Find out if it is useful here.",
  Pilot: "Try it in one small project.",
  Invest: "Put money and people into it.",
  Internalize: "Learn to do it in-house.",
  Retire: "Stop using it.",
  Pass: "Looked at, and decided against.",
  Observed: "Seen in a source.",
  Assumption: "A guess that nobody has checked.",
  Inferred: "Worked out from other facts. No source says it directly.",
  Hypothesis: "We think so, but nobody has confirmed it.",
  Validated: "Checked and confirmed.",
  Verified: "The source was opened and it says this.",
  Pending: "The source has not been checked.",
  Rejected: "The source does not support this.",
  "Own source only": "Only the organization's own site says this.",
  Internal: "Only for the organization itself. Not in a public map.",
  Estimated: "An estimate. Nobody has measured it.",
  Simulated: "An example value, not a real figure.",
  "No value yet": "Nobody has measured this number yet.",
  "Compliance risk": "The organization could break a rule.",
  "Operational shift": "The way of working would have to change.",
  "Blind spot": "Something the organization may not be looking at.",
};

/** From least to most commitment. Retire and Pass are ways out, not steps. */
const POSTURE_STEPS = ["Observe", "Assess", "Pilot", "Invest", "Internalize"];

const TRL = "Technology readiness level, from 1 (an idea) to 9 (in everyday use).";
const TRL_LEVELS = [
  "The basic principle is known.",
  "There is an idea for how to use it.",
  "Early tests show the idea can work.",
  "It works in a lab.",
  "Parts of it work in realistic conditions.",
  "A prototype works in realistic conditions.",
  "A prototype works in real use.",
  "The finished product is tested and ready.",
  "It is in everyday use.",
];

interface ShortForm {
  /** The words it stands for, as they read in the middle of a sentence */
  long?: string;
  means: string;
  /** Known well enough to leave as it is in a text. Search still explains it. */
  common?: boolean;
}

/** Short forms in titles and texts. Case counts. Only those with one meaning in every organization. */
const SHORT_FORMS: Record<string, ShortForm> = {
  KPI: { means: KIND_HELP.KPI!, common: true },
  TRL: { long: "technology readiness level", means: TRL },
  MRR: { long: "monthly recurring revenue", means: "Monthly recurring revenue: income from subscriptions, per month." },
  ICP: { long: "ideal customer profile", means: "Ideal customer profile: the kind of customer that fits best." },
  RFP: { long: "request for proposal", means: "Request for proposal: a buyer asks suppliers for an offer." },
  FTE: { long: "full-time equivalent", means: "Full-time equivalent: the work of one person with a full-time job." },
  MCP: { long: "Model Context Protocol", means: "Model Context Protocol: a standard way for AI to use other software." },
  API: { means: "A way for one program to use another.", common: true },
  CMS: { long: "content management system", means: "Content management system: where texts and images are edited." },
  CRM: { long: "customer relationship management", means: "Customer relationship management: where client contacts and deals are kept." },
  SSO: { long: "single sign-on", means: "Single sign-on: one login for many programs." },
  OEM: { long: "original equipment manufacturer", means: "Original equipment manufacturer: the company that makes the hardware." },
  GPU: { long: "graphics processing unit", means: "Graphics processing unit: the chip that most AI runs on." },
  NPU: { long: "neural processing unit", means: "Neural processing unit: a chip made for AI." },
  HPC: { long: "high-performance computing", means: "High-performance computing: very large calculations on many computers." },
  UPS: { long: "uninterruptible power supply", means: "Uninterruptible power supply: batteries that take over when the power fails." },
  BESS: { long: "battery energy storage system", means: "Battery energy storage system." },
  CDU: { long: "coolant distribution unit", means: "Coolant distribution unit: pumps cooling liquid to the servers." },
  PPA: { long: "power purchase agreement", means: "Power purchase agreement: a long contract to buy electricity from one producer." },
  HVO: { long: "hydrotreated vegetable oil", means: "Hydrotreated vegetable oil: a renewable replacement for diesel." },
  EED: { long: "Energy Efficiency Directive", means: "Energy Efficiency Directive: the EU law on saving energy." },
  EPEX: { means: "The European exchange where electricity is traded." },
  MER: { means: "Milieueffectrapportage: the Dutch environmental impact assessment." },
  CBC: { means: "A contract to use less power when the Dutch grid is full." },
  CSC: { means: "A contract that lets the Dutch grid operator steer power use when the grid is full." },
  PUE: { long: "power usage effectiveness", means: "Power usage effectiveness: all power used, divided by the power for computers. 1.0 is perfect." },
  WUE: { long: "water usage effectiveness", means: "Water usage effectiveness: litres of water for each kWh used by the computers." },
  MW: { means: "Megawatt: one million watts of power.", common: true },
  "CET technicians": { long: "critical environment technicians", means: "Critical environment technicians: they keep power and cooling running." },
  MEP: { long: "mechanical, electrical and plumbing", means: "Mechanical, electrical and plumbing work." },
  EHS: { long: "environment, health and safety", means: "Environment, health and safety." },
  VR: { means: "Virtual reality: a headset shows a world of its own.", common: true },
  AR: { means: "Augmented reality: digital images on top of the real world.", common: true },
  XR: { long: "extended reality", means: "Extended reality: virtual and augmented reality together." },
  NPC: { long: "non-player character", means: "Non-player character: a game character that no person controls." },
  BCI: { long: "brain-computer interface", means: "Brain-computer interface: control by brain signals." },
};
const FORMS = Object.keys(SHORT_FORMS).join("|");
const SHORT_FORM = new RegExp(`\\b(${FORMS})s?\\b`, "g");
/** With the article before it, which follows the sound of the next word: "an RFP", "a request" */
const IN_TEXT = new RegExp(`(?:\\b([Aa])n? )?(?<![\\w/-])(${FORMS})(s?)(?![\\w/’'-])`, "g");
/** The long forms are English, so they stay out of a text in another language. */
const ENGLISH = /\b(the|and|with|from|for)\b/i;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const known = (word: string, means?: string): Term[] => (means ? [{ word, means }] : []);

const formsIn = (text: string) => [...new Set([...text.matchAll(SHORT_FORM)].map((m) => m[1]!))];

export const shortFormsIn = (text: string): Term[] =>
  formsIn(text).flatMap((w) => known(w, SHORT_FORMS[w]?.means));

/**
 * Writes a short form out where a text first uses it: "power usage effectiveness (PUE)".
 * `left` holds the ones that could not be written in place, such as those only in the title.
 */
export function writeOut(title: string, paragraphs: string[]): { text: string[]; left: Term[] } {
  const done = new Set<string>();
  const isWritten = (word: string, all: string) =>
    all.includes(`(${word})`) || all.toLowerCase().includes((SHORT_FORMS[word]?.long ?? word).toLowerCase());
  const all = paragraphs.join("\n");
  for (const word of formsIn(`${title}\n${all}`)) {
    const { long, common } = SHORT_FORMS[word]!;
    if (common || all.includes(`(${word})`) || (long && isWritten(word, `${title}\n${all}`))) done.add(word);
  }
  const text = paragraphs.map((p) =>
    ENGLISH.test(p)
      ? p.replace(IN_TEXT, (match, article: string | undefined, word: string, plural: string, at: number) => {
          const long = SHORT_FORMS[word]?.long;
          const before = p.slice(0, at);
          const inBrackets = before.lastIndexOf("(") > before.lastIndexOf(")");
          if (!long || done.has(word) || inBrackets) return match;
          done.add(word);
          const many = plural ? long.replace(/( for .*)?$/, "s$1") : long;
          const starts = !article && /(^|[.!?]\s+)$/.test(before);
          const a = article ? `${article}${/^[aeiou]/.test(long) && !/^uni/.test(long) ? "n" : ""} ` : "";
          return `${a}${starts ? capital(many) : many} (${word}${plural})`;
        })
      : p,
  );
  const left = formsIn(`${title}\n${all}`).filter((w) => !done.has(w));
  return { text, left: left.flatMap((w) => known(w, SHORT_FORMS[w]?.means)) };
}

export const shelfHelp = (name?: string): string | undefined =>
  name ? (SHELF_HELP as Record<string, string>)[name] : undefined;

/** `kinds`: the item's type, then its class. The first one that is known explains it. */
export function kindTerm(word: string, kinds: Array<string | undefined>): Term[] {
  if (kinds.some((k) => k && PLAIN_KINDS.has(k))) return [];
  const kind = kinds.find((k) => k && KIND_HELP[k]);
  return known(word, kind && KIND_HELP[kind]);
}

/** Both halves of a fact, for search: "Posture" and "Pilot". */
export function factTerms(label: string, value: string): Term[] {
  if (label === "Readiness") return known("TRL", TRL);
  return [...known(label, LABEL_HELP[label]), ...known(value, VALUE_HELP[value])];
}

/** What a value says, and how far along its scale it is. Shown under the value itself. */
export function readingOf(label: string, value: string): { note?: string; step?: { at: number; of: number } } {
  if (label === "Readiness") {
    const at = Math.round(Number(value.match(/[\d.]+/)?.[0]));
    const note = TRL_LEVELS[at - 1];
    return note ? { note, step: { at, of: TRL_LEVELS.length } } : {};
  }
  const at = label === "Posture" ? POSTURE_STEPS.indexOf(value) + 1 : 0;
  return { note: VALUE_HELP[value], step: at > 0 ? { at, of: POSTURE_STEPS.length } : undefined };
}
