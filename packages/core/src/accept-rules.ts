import type { OrgRepoSnapshot } from "./repo.js";
import { type ProposalItem, SignalSchema } from "./schemas.js";
import type { judgeQuotes } from "./skills/check-quotes.js";
import { numbersNotIn } from "./skills/collect-signals.js";

/**
 * The rules by which an agent accepts a staged item (decision 0007). Code checks what code can check: where a
 * claim comes from, who may read it and what it is tied to. Whether the claim says no more than its page,
 * and whether it matters to this organization, an agent reads before it runs this (docs/map-level.md).
 */
export interface AcceptContext {
  now: Date;
  /** The map as it is, so without anything that waits */
  accepted: Pick<OrgRepoSnapshot, "challenges" | "signals" | "implications">;
  /** The items of company-map.json */
  nodes: ReadonlyArray<{ id: string; visibility?: string; human_override?: unknown }>;
  /** Every item that waits, over all proposals */
  waiting: ProposalItem[];
  /** Of all signals that wait, from quotes.json */
  quotes: ReturnType<typeof judgeQuotes>;
  /** Technology ids of the registry */
  technologies: { has(id: string): boolean };
  /** Whether a text of the item holds a word from never-show.txt */
  hidden: (value: unknown) => boolean;
  /** Nobody but us can open the map, by its objective */
  onlyUs: boolean;
}

/** A signal older than this is history. The organization's own radar is exempt: its entries have no news date. */
const MAX_SIGNAL_AGE_DAYS = 365;

const text = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const hasPage = (v: Record<string, unknown>) =>
  list(v.sources).some((s) => /^https?:\/\//.test(text((s as { url?: unknown })?.url)));

/** Why the rules do not accept this item. An empty list: accept it. */
function whyHeld(item: ProposalItem, c: AcceptContext): string[] {
  const v = item.value;
  const why: string[] = [];
  const hold = (failed: unknown, reason: string) => {
    if (failed) why.push(reason);
  };
  const id = text(v.id);
  const staged = (type: ProposalItem["entity_type"]) =>
    c.waiting.filter((i) => i.entity_type === type).map((i) => text(i.value.id));
  const nodes = new Map(c.nodes.map((n) => [n.id, n]));
  const nodeIds = new Set([...nodes.keys(), ...staged("node")]);
  const challenges = new Map(c.accepted.challenges.map((x) => [x.id, x]));
  const signals = new Set([...c.accepted.signals.map((s) => s.id), ...staged("signal")]);
  const targets = list(v.target_node_ids).map(text);

  // What mz decided stays decided, and only mz shows an item to more people.
  const before =
    item.entity_type === "challenge"
      ? challenges.get(id)
      : item.entity_type === "node"
        ? nodes.get(id)
        : undefined;
  hold(before?.human_override, "a person set this item");
  const order = ["internal", "client", "public"];
  hold(
    before?.visibility &&
      v.visibility &&
      order.indexOf(text(v.visibility)) > order.indexOf(before.visibility),
    "it would be shown to more people than now",
  );

  const audience = text(v.visibility);
  if (item.entity_type === "node" || item.entity_type === "challenge") {
    const isNew = !before;
    hold(isNew && !audience, "no audience");
    // An inferred challenge is our reading and says so (`status: hypothesis`). A goal is what they said.
    const claim = item.entity_type === "node" || v.kind === "goal";
    hold(isNew && claim && audience !== "internal" && !hasPage(v), "no page behind it");
    hold(
      item.entity_type === "challenge" && isNew && v.kind !== "goal" && v.status !== "hypothesis" && !hasPage(v),
      "an inferred challenge that does not say it is a hypothesis",
    );
  }
  if (audience !== "internal" && !c.onlyUs) hold(c.hidden(v), "it holds a word from never-show.txt");
  hold(
    targets.some((t) => !nodeIds.has(t)),
    "it points at an item that is not on the map",
  );

  if (item.entity_type === "signal") {
    const s = SignalSchema.parse(v);
    hold(s.grounding !== "verified", "nobody checked it against its page");
    hold(
      !s.sources.some((x) => x.verdict === "supports" && (x.excerpt || (s.radar && x.shows))),
      "no quoted page",
    );
    hold(c.quotes.missing.some((q) => q.signal_id === s.id), "its quote is not on the page");
    hold(c.quotes.unchecked.some((q) => q.signal_id === s.id), "nobody looked up its quote");
    const age = (c.now.getTime() - Date.parse(s.observed_at)) / 86_400_000;
    hold(Number.isNaN(age), "no date");
    hold(age > MAX_SIGNAL_AGE_DAYS && !s.radar, "older than a year");
    hold(!targets.length && !s.touches_nothing, "it touches nothing on the map");
    hold(
      !s.touches_nothing &&
        ![...c.accepted.implications, ...c.waiting.filter((i) => i.entity_type === "implication").map((i) => i.value)]
          .some((i) => i.signal_id === s.id),
      "nothing says what it changes",
    );
    const said = s.sources.map((x) => `${x.title ?? ""} ${x.excerpt ?? ""} ${x.shows ?? ""}`).join(" ");
    const loose = numbersNotIn(`${s.title} ${s.summary}`, `${said} ${s.observed_at}`);
    hold(loose.length, `a number that its quote does not show: ${loose.join(", ")}`);
  }
  if (item.entity_type === "implication") {
    hold(!v.signal_id && !v.theme_id, "it follows from no signal or theme");
    hold(v.signal_id && !signals.has(text(v.signal_id)), "its signal is not on the map");
    hold(!targets.length && !v.challenge_id, "it changes nothing on the map");
  }
  if (item.entity_type === "technology") {
    hold(!c.technologies.has(text(v.tech_id)), "not in the technology registry");
    hold(!text(v.org_context), "it does not say why it matters here");
  }
  if (item.entity_type === "upcoming") hold(!hasPage(v), "no page behind it");
  return why;
}

/** What the rules accept, and what they hold with the reasons. An item that rests on a held one is held too. */
export function judgeStaged(c: AcceptContext): {
  accept: ProposalItem[];
  held: Array<{ item: ProposalItem; why: string[] }>;
} {
  let accept = c.waiting;
  const held: Array<{ item: ProposalItem; why: string[] }> = [];
  for (let before = -1; accept.length !== before; ) {
    before = accept.length;
    const waiting = accept;
    accept = waiting.filter((item) => {
      const why = whyHeld(item, { ...c, waiting });
      if (why.length) held.push({ item, why });
      return !why.length;
    });
  }
  return { accept, held };
}
