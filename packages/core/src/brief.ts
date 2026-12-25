import path from "node:path";
import { commitRepoChanges, loadOrgRepo, type OrgRepoSnapshot, writeJsonFile } from "./repo.js";
import { BRIEF_ID, type Brief, type Implication, type Signal, type Upcoming } from "./schemas.js";
import { type ValidationIssue, validateOrgRepo } from "./validate.js";

const DAY = 86_400_000;

/** What a brief says must be on the map, checked, and new to its reader. */
export function briefIssues(snap: OrgRepoSnapshot, nodeIds: Set<string> | null): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const signals = new Map(snap.signals.map((s) => [s.id, s]));
  const implications = new Map(snap.implications.map((i) => [i.id, i]));
  const upcoming = new Map(snap.upcoming.map((u) => [u.id, u]));
  for (const brief of snap.briefs) {
    const report = (severity: ValidationIssue["severity"], code: string, message: string) =>
      issues.push({ severity, code, entity_id: brief.id, message: `Brief '${brief.id}' ${message}` });

    for (const id of [...brief.audience_ids, ...(brief.series_id ? [brief.series_id] : [])]) {
      if (!nodeIds?.has(id)) report("error", "brief_missing_item", `names '${id}', which is not on the map.`);
    }
    if (brief.status !== "draft" && !(brief.approved_by && brief.approved_at)) {
      report("error", "brief_without_approval", `is ${brief.status}, and does not say who approved it and when.`);
    }
    const told = new Set(
      snap.briefs
        .filter((b) => b.id !== brief.id && b.date < brief.date && sharesReader(b, brief))
        .flatMap((b) => b.items.flatMap((i) => i.signal_ids)),
    );
    for (const item of brief.items) {
      for (const id of item.signal_ids) {
        const signal = signals.get(id);
        if (!signal) report("error", "brief_missing_item", `rests on signal '${id}', which is not on the map.`);
        else if (!isVerified(signal)) report("error", "brief_unverified_signal", `rests on signal '${id}', which is not verified.`);
        if (told.has(id)) report("warning", "brief_repeats_signal", `tells its reader about signal '${id}' a second time.`);
      }
      const imp = item.implication_id ? implications.get(item.implication_id) : undefined;
      if (item.implication_id && !imp) {
        report("error", "brief_missing_item", `names implication '${item.implication_id}', which is not on the map.`);
      } else if (imp && !item.signal_ids.includes(imp.signal_id ?? "")) {
        report("error", "brief_wrong_implication", `names implication '${imp.id}' of a signal that its item does not rest on.`);
      }
      if (item.upcoming_id && !upcoming.has(item.upcoming_id)) {
        report("error", "brief_missing_item", `names event '${item.upcoming_id}', which is not on the map.`);
      }
      if (item.by && item.by < brief.date.slice(0, item.by.length)) {
        report("error", "brief_date_passed", `goes out on ${brief.date} and asks for something by ${item.by}.`);
      }
    }
  }
  return issues;
}

const sharesReader = (a: Brief, b: Brief) => a.audience_ids.some((id) => b.audience_ids.includes(id));

const isVerified = (s: Signal) => s.grounding === "verified";

export interface BriefCandidate {
  signal: Signal;
  implication: Implication;
  /** Expected events on the items this signal touches, soonest first */
  upcoming: Upcoming[];
}

/**
 * What the next brief for one reader can hold: verified signals from the last `days` that somebody explained for
 * this reader and that no earlier brief told them. Those with a date ahead come first, then the newest.
 */
export function briefCandidates(
  snap: OrgRepoSnapshot,
  audienceId: string,
  options: { days?: number; today?: string } = {},
): BriefCandidate[] {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const since = new Date(Date.parse(today) - (options.days ?? 90) * DAY).toISOString().slice(0, 10);
  const told = new Set(
    snap.briefs.filter((b) => b.audience_ids.includes(audienceId)).flatMap((b) => b.items.flatMap((i) => i.signal_ids)),
  );
  const ahead = snap.upcoming
    .filter((u) => u.status === "expected" && u.date >= today.slice(0, u.date.length))
    .sort((a, b) => a.date.localeCompare(b.date));
  const touchedBy = (id: string) => snap.signals.filter((s) => s.target_node_ids?.includes(id)).length;
  const few = Math.max(1, Math.floor(snap.signals.length / 5));
  return snap.signals
    .filter((s) => isVerified(s) && !told.has(s.id) && s.observed_at >= since)
    .flatMap((signal) => {
      const implication = snap.implications.find(
        (i) => i.signal_id === signal.id && i.status !== "dismissed" && i.target_node_ids?.includes(audienceId),
      );
      if (!implication) return [];
      // Sharing an item that a great part of the signals touch, such as "rules", says nothing.
      const touched = new Set((signal.target_node_ids ?? []).filter((id) => id !== audienceId && touchedBy(id) <= few));
      return [{ signal, implication, upcoming: ahead.filter((u) => u.target_node_ids.some((id) => touched.has(id))) }];
    })
    .sort(
      (a, b) =>
        Number(b.upcoming.length > 0) - Number(a.upcoming.length > 0) ||
        b.signal.observed_at.localeCompare(a.signal.observed_at),
    );
}

/** The next step of a brief, in this order only: a person approves a draft, and an approved brief is sent. */
export function moveBrief(
  repoDir: string,
  id: string,
  step: { status: "approved"; by: string } | { status: "sent" },
  now = new Date(),
): Brief {
  const snap = loadOrgRepo(repoDir);
  const brief = snap.briefs.find((b) => b.id === id);
  if (!brief) throw new Error(`No brief ${id}`);
  const from = step.status === "approved" ? "draft" : "approved";
  if (brief.status !== from) throw new Error(`Brief ${id} is ${brief.status}, not ${from}`);
  const next: Brief =
    step.status === "approved"
      ? { ...brief, status: "approved", approved_by: step.by, approved_at: now.toISOString() }
      : { ...brief, status: "sent" };
  const file = path.join(repoDir, "briefs", `${id}.json`);
  writeJsonFile(file, next);
  const errors = validateOrgRepo(repoDir).issues.filter((i) => i.severity === "error" && i.entity_id === id);
  if (errors.length > 0) {
    writeJsonFile(file, brief);
    throw new Error(errors.map((e) => e.message).join("\n"));
  }
  commitRepoChanges(repoDir, `Brief ${id} is ${next.status}`);
  return next;
}

interface Words {
  means: string;
  action: string;
  by: string;
  source: string;
  draft: string;
  all: string;
}
const WORDS: Record<string, Words> = {
  en: { means: "What it means for you", action: "What to do", by: "By", source: "Source", draft: "Draft, not approved", all: "All issues" },
  de: { means: "Was das für Sie heißt", action: "Was Sie tun können", by: "Bis", source: "Quelle", draft: "Entwurf, nicht freigegeben", all: "Alle Ausgaben" },
  nl: { means: "Wat dit voor u betekent", action: "Wat u kunt doen", by: "Uiterlijk", source: "Bron", draft: "Concept, niet goedgekeurd", all: "Alle edities" },
  pt: { means: "O que muda para você", action: "O que fazer", by: "Até", source: "Fonte", draft: "Rascunho, não aprovado", all: "Todas as edições" },
  et: { means: "Mida see teile tähendab", action: "Mida teha", by: "Hiljemalt", source: "Allikas", draft: "Mustand, kinnitamata", all: "Kõik väljaanded" },
};
const wordsOf = (brief: Brief) => WORDS[brief.language] ?? WORDS.en!;

const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** The permalink of a brief below its map: readers first, then the issue, so "briefs/retail" is all of theirs. */
export function briefPath(id: string): string {
  const [, issue, readers] = BRIEF_ID.exec(id) ?? [];
  if (!issue || !readers) throw new Error(`"${id}" is not the id of a brief`);
  return `briefs/${readers}/${issue}`;
}

const page = (language: string, title: string, head: string, main: string) => `<!doctype html>
<html lang="${language}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escape(title)}</title>
${head}<body style="margin:0;background:#fff;color:#16171d;font:16px/1.55 system-ui,sans-serif">
<main style="max-width:600px;margin:0 auto;padding:32px 20px">
${main}
</main>
</body>
</html>
`;

/**
 * The brief as its reader gets it: one page that also works as a mail. Every item ends with its source and has its
 * own address, #1, #2. `nav` is what only the page on the web has: whose it is, and the way to the other issues.
 */
export function renderBrief(
  brief: Brief,
  snap: Pick<OrgRepoSnapshot, "signals">,
  nav?: { from: string; allHref: string },
): string {
  const w = wordsOf(brief);
  const items = brief.items.map((item, n) => {
    const sources = item.signal_ids.flatMap(
      (id) => snap.signals.find((s) => s.id === id)?.sources.filter((s) => s.verdict === "supports") ?? [],
    );
    const links = sources.map((s) => {
      const host = new URL(s.url).hostname.replace(/^www\./, "");
      return `<a href="${escape(s.url)}" style="color:inherit">${escape(s.title ?? host)}</a>`;
    });
    const title = nav
      ? `<a href="#${n + 1}" style="color:inherit;text-decoration:none">${escape(item.title)}</a>`
      : escape(item.title);
    return `<section id="${n + 1}" style="padding:24px 0;border-top:1px solid #d9d9de">
<h2 style="margin:0 0 8px;font-size:20px;line-height:1.3">${title}</h2>
<p style="margin:0 0 16px">${escape(item.what)}</p>
<h3 style="margin:0;font-size:14px">${w.means}</h3>
<p style="margin:0 0 16px">${escape(item.means)}</p>
<h3 style="margin:0;font-size:14px">${w.action}</h3>
<p style="margin:0">${escape(item.action)}</p>
${item.by ? `<p style="margin:16px 0 0;font-weight:700">${w.by} ${item.by}</p>\n` : ""}${
      links.length > 0 ? `<p style="margin:16px 0 0;font-size:14px">${w.source}: ${links.join(", ")}</p>\n` : ""
    }</section>`;
  });
  const about = escape(brief.intro ?? brief.items.map((i) => i.title).join(". "));
  const head = `<meta name="description" content="${about}">
<meta property="og:title" content="${escape(brief.title)}">
<meta property="og:description" content="${about}">
<meta property="og:type" content="article">
${brief.status === "draft" ? '<meta name="robots" content="noindex">\n' : ""}`;
  const bar = nav
    ? `<nav style="display:flex;justify-content:space-between;align-items:center;gap:16px;margin:0 0 32px;font-size:14px"><span>${escape(nav.from)}</span><a href="${escape(nav.allHref)}" style="color:inherit;padding:12px 0">${w.all}</a></nav>\n`
    : "";
  return page(
    brief.language,
    brief.title,
    head,
    `${bar}${brief.status === "draft" ? `<p style="margin:0 0 16px;font-size:14px;font-weight:700">${w.draft}</p>\n` : ""}<p style="margin:0;font-size:14px">${brief.date}</p>
<h1 style="margin:4px 0 16px;font-size:28px;line-height:1.2">${escape(brief.title)}</h1>
${brief.intro ? `<p style="margin:0 0 24px">${escape(brief.intro)}</p>\n` : ""}${items.join("\n")}`,
  );
}

/**
 * Every brief page of one map, by its path below `base` ("/austria/retail/"): one page per issue, the issues of each group of
 * readers, and all issues. Made from the data the reader may have, so a brief that is left out there has no page.
 */
export function briefPages(
  data: { org?: { name: string } | null; signals: Signal[]; briefs?: Brief[] },
  base: string,
): Map<string, string> {
  const pages = new Map<string, string>();
  const from = data.org?.name ?? "";
  const lists = new Map<string, Brief[]>();
  const newestFirst = [...(data.briefs ?? [])].sort((a, b) => b.id.localeCompare(a.id));
  for (const brief of newestFirst) {
    const path = briefPath(brief.id);
    const group = path.slice(0, path.lastIndexOf("/"));
    pages.set(path, renderBrief(brief, data, { from, allHref: `${base}${group}` }));
    for (const list of ["briefs", group]) lists.set(list, [...(lists.get(list) ?? []), brief]);
  }
  for (const [path, briefs] of lists) {
    const w = wordsOf(briefs[0]!);
    const rows = briefs.map(
      (b) => `<li lang="${b.language}" style="border-top:1px solid #d9d9de"><a href="${base}${briefPath(b.id)}" style="display:block;padding:16px 0;color:inherit;text-decoration:none"><span style="display:block;font-size:14px">${b.date}${b.status === "draft" ? `, ${wordsOf(b).draft}` : ""}</span><span style="font-size:20px;font-weight:700;line-height:1.3">${escape(b.title)}</span></a></li>`,
    );
    pages.set(
      path,
      page(
        WORDS[briefs[0]!.language] ? briefs[0]!.language : "en",
        `${w.all}, ${from}`,
        '<meta name="robots" content="noindex">\n',
        `<p style="margin:0;font-size:14px">${escape(from)}</p>
<h1 style="margin:4px 0 16px;font-size:28px;line-height:1.2">${w.all}</h1>
<ul style="margin:0;padding:0;list-style:none">
${rows.join("\n")}
</ul>`,
      ),
    );
  }
  return pages;
}
