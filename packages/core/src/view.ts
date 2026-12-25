import { OUR_LIME, OUR_NAME, SYMBOL, WORDMARK } from "./signature.js";
import { PAGE_DARK, PAGE_LIGHT, subscribeToView } from "./subscribe.js";
import { LOW_TOP, trackOf } from "./track.js";
import { LOCKUP } from "./lockup.js";
import { linesOf, placeRelations } from "./relations.js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { briefPath } from "./brief.js";
import { type CompanyMapNode, loadCompanyMap } from "./company-map.js";
import { commitRepoChanges, loadOrgRepo, type OrgRepoSnapshot, writeJsonFile } from "./repo.js";
import { HALF, loadStrength, WEEKS, type Strength } from "./panel.js";
import { type Brief, type Sighting, VIEW_ID, type View } from "./schemas.js";
import { type Movement, movementOf } from "./sightings.js";
import type { ValidationIssue } from "./validate.js";

type Snap = Pick<OrgRepoSnapshot, "signals" | "views"> & { sightings?: Sighting[]; briefs?: Brief[] };
type Node = CompanyMapNode;
const pageOf = (n: Node) => n.sources?.find((s) => s.url)?.url;

/** Everything a view shows, copied out of the map: words, dates and sources. No ids, and nothing that was not chosen. */
export interface ViewPage {
  name: string;
  title: string;
  intro: string;
  language: string;
  draft: boolean;
  visibility?: View["visibility"];
  radar?: View["radar"];
  claim?: View["claim"];
  strength?: Strength;
  /** The twelve months of the sightings */
  window?: { from: string; to: string };
  slices: Array<{
    id?: string;
    /** The names of the measured tracks that belong to its changes */
    tracks?: string[];
    /** The briefs written for the readers of this slice, newest first. `path` is below the map */
    issues?: Array<{ date: string; title: string; path: string }>;
    title: string;
    short?: string;
    /** Its own, or one from the palette of the app */
    color?: string;
    intro?: string;
    changes: Array<{ date: string; title: string; what: string; matters: string; stage?: string; reach?: string; short?: string; place?: string; photo?: { url: string; page: string }; signal_id?: string; seen?: Array<{ date: string; title: string; url: string; place?: string; against: boolean }>; movement?: Movement; single?: boolean; sources: Array<{ url: string; title: string; excerpt?: string }> }>;
    ideas: Array<{ title: string; text: string; url: string }>;
  }>;
}

/** The last part of its address: "viw-futuros" is at /<map>/views/futuros, and after its release at /open/<map>/futuros. */
export function viewName(id: string): string {
  const name = VIEW_ID.exec(id)?.[1];
  if (!name) throw new Error(`"${id}" is not the id of a view`);
  return name;
}

const isPublic = (n: Node) => (n.visibility ?? "public") === "public" && pageOf(n) !== undefined;
const supporting = (s: OrgRepoSnapshot["signals"][number]) => s.sources.filter((x) => x.verdict === "supports");

/** A view may hold only verified signals and public items with a page behind them. A draft may wait for staged items. */
export function viewIssues(snap: Snap, nodes: Node[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const signals = new Map(snap.signals.map((s) => [s.id, s]));
  for (const view of snap.views) {
    const report = (severity: ValidationIssue["severity"], code: string, message: string) =>
      issues.push({ severity, code, entity_id: view.id, message: `View '${view.id}' ${message}` });
    const missing = view.status === "draft" ? "warning" : "error";
    if (view.status === "released" && !(view.released_by && view.released_at)) {
      report("error", "view_without_release", "is released, and does not say who released it and when.");
    }
    const shown = new Set(view.slices.flatMap((s) => s.changes.map((c) => c.signal_id)));
    for (const id of view.claim?.signal_ids ?? []) {
      if (!shown.has(id)) report("error", "view_claim_without_card", `makes a claim with signal '${id}', which it does not show.`);
    }
    const ids = view.slices.flatMap((s) => s.id ?? []);
    if (new Set(ids).size < ids.length) report("error", "view_same_address", "has two slices at one address.");
    if (ids.length > 0 && (ids.length < view.slices.length || view.radar)) {
      report("error", "view_half_pages", "gives an address to some of its slices, or has a radar too. A view is one page, or every slice is a page.");
    }
    for (const slice of view.slices) {
      if (slice.audience_id && !byId.has(slice.audience_id)) report("error", "view_missing_item", `is written for '${slice.audience_id}', which is not on the map.`);
      for (const { signal_id: id, stage, reach, photo } of slice.changes) {
        if (view.radar && !(view.radar.stage.steps.includes(stage ?? "") && view.radar.reach.steps.includes(reach ?? ""))) {
          report("error", "view_off_radar", `has no place on its radar for signal '${id}'.`);
        }
        const s = signals.get(id);
        if (!s) report(missing, "view_missing_item", `shows signal '${id}', which is not on the map.`);
        else if (photo && !s.sources.some((x) => x.url === photo.page)) {
          report("error", "view_photo_without_page", `has a photo for signal '${id}' from a page that is not one of its sources.`);
        } else if (s.grounding !== "verified" || supporting(s).length === 0) {
          // It is off the page by itself, so this asks for a decision and does not stop a build.
          report("warning", "view_unverified_signal", `leaves out signal '${id}', which is no longer verified.`);
        }
      }
      for (const { node_id: id } of slice.ideas) {
        const n = byId.get(id);
        if (!n) report(missing, "view_missing_item", `shows '${id}', which is not on the map.`);
        else if (!isPublic(n)) report("error", "view_private_item", `shows '${id}', which is not public or has no page behind it.`);
      }
    }
  }
  return issues;
}

/** What the reader gets. It starts empty and takes only what the view names, so a forgotten mark cannot leak. */
export function viewPage(
  view: View,
  signals: Snap["signals"],
  nodes: Node[],
  colors: readonly string[] = [],
  { sightings = [], briefs = [], strength, now = new Date() }: { sightings?: Sighting[]; briefs?: Brief[]; strength?: Strength; now?: Date } = {},
): ViewPage {
  const to = now.toISOString().slice(0, 10);
  const from = `${Number(to.slice(0, 4)) - 1}${to.slice(4)}`;
  const seenOf = (id: string) =>
    sightings.filter((x) => x.signal_id === id && x.date > from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const followedBy = (s: Snap["signals"][number], sources: Array<{ url: string }>) => {
    const seen = seenOf(s.id);
    return {
      seen: seen.map((x) => ({ date: x.date, title: x.title, url: x.url, place: x.place, against: x.stance === "against" })),
      movement: movementOf(seen, now),
      single: new Set([...sources, ...seen].map((x) => hostOf(x.url))).size === 1,
    };
  };
  // Who may not open the map sees only a brief that was sent and is public.
  const issuesFor = (id: string) =>
    briefs
      .filter((b) => b.audience_ids.includes(id) && (view.status === "draft" || (b.status === "sent" && b.visibility === "public")))
      .sort((a, b) => b.id.localeCompare(a.id))
      .map((b) => ({ date: b.date, title: b.title, path: briefPath(b.id) }));
  return {
    name: viewName(view.id),
    title: view.title,
    intro: view.intro,
    language: view.language,
    draft: view.status === "draft",
    visibility: view.visibility,
    radar: view.radar,
    claim: view.claim,
    strength: view.strength ? strength : undefined,
    window: view.sightings ? { from, to } : undefined,
    slices: view.slices.map((slice, n) => ({
      ...(slice.id ? { id: slice.id } : {}),
      ...(view.strength && strength
        ? { tracks: strength.tracks.filter((t) => t.signal_ids?.some((id) => slice.changes.some((c) => c.signal_id === id))).map((t) => t.name) }
        : {}),
      ...(slice.audience_id ? { issues: issuesFor(slice.audience_id) } : {}),
      color: slice.color ?? colors[n],
      short: slice.short,
      title: slice.title,
      intro: slice.intro,
      changes: slice.changes
        .flatMap((c) => {
          const s = signals.find((x) => x.id === c.signal_id);
          if (!s || s.grounding !== "verified" || supporting(s).length === 0) return [];
          const sources = supporting(s).map((x) => ({ url: x.url, title: x.title ?? new URL(x.url).hostname, excerpt: x.excerpt }));
          return [{ date: s.observed_at.slice(0, 10), title: c.title ?? s.title, what: c.what ?? s.summary, matters: c.matters, stage: c.stage, reach: c.reach, short: c.short, place: c.place, photo: c.photo, sources, signal_id: s.id, ...(view.sightings ? followedBy(s, sources) : {}) }];
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
      ideas: slice.ideas.flatMap((i) => {
        const n = nodes.find((x) => x.id === i.node_id);
        if (!n || !isPublic(n)) return [];
        return [{ title: i.title ?? n.title, text: i.text ?? String(n.summary ?? ""), url: pageOf(n)! }];
      }),
    })),
  };
}

export const viewPagesOf = (repoDir: string, colors?: readonly string[]): ViewPage[] => {
  const snap = loadOrgRepo(repoDir);
  const nodes = loadCompanyMap(repoDir)?.nodes ?? [];
  const strength = loadStrength(repoDir);
  return snap.views.map((v) => viewPage(v, snap.signals, nodes, colors, { sightings: snap.sightings, briefs: snap.briefs, strength }));
};

/**
 * The photo of each signal, from the views: somebody chose it there after looking at it. A signal without one has none,
 * and the map shows nothing in its place.
 */
export function photosOf(snap: Pick<OrgRepoSnapshot, "views" | "signals">): Map<string, { key: string; url: string; page: string }> {
  const cited = new Map(snap.signals.map((s) => [s.id, new Set(s.sources.map((x) => x.url))]));
  return new Map(
    snap.views.flatMap((v) => v.slices.flatMap((s) => s.changes.flatMap(({ signal_id: id, photo }) => (photo && cited.get(id)?.has(photo.page) ? [[id, { key: photoKey(photo.url), ...photo }] as const] : [])))),
  );
}

/**
 * A person of the organization releases a view. Its words are frozen then: a later edit on the map does not change
 * what the public reads until somebody releases it again.
 */
export function releaseView(repoDir: string, id: string, by: string, now = new Date()): View {
  const snap = loadOrgRepo(repoDir);
  const nodes = loadCompanyMap(repoDir)?.nodes ?? [];
  const view = snap.views.find((v) => v.id === id);
  if (!view) throw new Error(`No view ${id}`);
  const next: View = {
    ...view,
    status: "released",
    released_by: by,
    released_at: now.toISOString(),
    visibility: "public",
    slices: view.slices.map((slice) => ({
      ...slice,
      changes: slice.changes.map((c) => {
        const s = snap.signals.find((x) => x.id === c.signal_id);
        return { ...c, title: c.title ?? s?.title, what: c.what ?? s?.summary };
      }),
      ideas: slice.ideas.map((i) => {
        const n = nodes.find((x) => x.id === i.node_id);
        return { ...i, title: i.title ?? n?.title, text: i.text ?? (n?.summary ? String(n.summary) : undefined) };
      }),
    })),
  };
  const problems = viewIssues({ signals: snap.signals, views: [next] }, nodes).map((i) => i.message);
  const file = path.join(repoDir, "never-show.txt");
  const words = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").map((w) => w.trim()).filter(Boolean) : [];
  const text = JSON.stringify(viewPage(next, snap.signals, nodes)).toLowerCase();
  for (const w of words) if (text.includes(w.toLowerCase())) problems.push(`View '${id}' holds a word of never-show.txt.`);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  writeJsonFile(path.join(repoDir, "views", `${id}.json`), next);
  commitRepoChanges(repoDir, `View ${id} is released`);
  return next;
}

const WORDS = {
  en: { onMap: "See on the map", allOnMap: "These signals on the map", subject: "Subject", matters: "Why it matters", source: "Sources", ideas: "Ideas", changes: "What is changing", themes: "Themes", draft: "Draft, not released", image: "Image", against: "What speaks against it", seen: "Where it was seen", single: "One source only", movement: { several: "In several places", contested: "Contested", one: "In one place", quiet: "No recent reports" }, strength: "What is gaining strength", trend: { rising: "Gaining strength", steady: "Steady", falling: "Losing strength", few: "Too few stories to say" }, share: "The share of each subject in {n} culture stories from {r} newsrooms, {a} to {b}, against the same months a year before. Those two half years have the lighter ground behind the line.", stories: "{n story|stories} in {r newsroom|newsrooms}", before: "{n} a year before", isNew: "new", dispute: "criticism or a ban", pages: { map: "The whole map", inYear: "in one year", relations: "What goes together", relationsText: "A line joins two subjects that the same stories name, at least three times more often than chance. A larger circle has more stories. It does not say which came first.", together: "{n story|stories} name both", updates: "Get updates", offer: { by: "Made by", title: "Follow your own field like this", text: "Envisioning made this page. We do the same for organizations: we read the sources of your field, measure what gains strength, and tell each team what it changes for them.", button: "Get in touch", href: "https://www.envisioning.com/contact" }, home: "Overview", trends: "All trends", sources: "Sources", signals: "{n signal|signals}", issues: "Issues", intake: "What we read", intakeText: "{n newsroom|newsrooms}, every story they published from {a} to {b}. We read only sites that open their whole archive. Newsrooms that do not, television, radio and social networks are missing.", read: "stories read", inScope: "in scope", counted: "newsrooms counted", cited: "pages cited", steps: "Read and in scope, in steps of four weeks", perPlace: "Newsrooms by place", noPlace: "No single place", uncounted: "read, too few stories to count", leftOut: "{n} headlines are left out because they are about something else, such as a crime or an accident.", citedPages: "Pages cited on the signals", unit: "stories" } },
  de: { onMap: "Auf der Karte ansehen", allOnMap: "Diese Signale auf der Karte", subject: "Thema", matters: "Warum es wichtig ist", source: "Quellen", ideas: "Ideen", changes: "Was sich ändert", themes: "Themen", draft: "Entwurf, nicht freigegeben", image: "Bild", against: "Was dagegen spricht", seen: "Wo es gesehen wurde", single: "Nur eine Quelle", movement: { several: "An mehreren Orten", contested: "Umstritten", one: "An einem Ort", quiet: "Keine neuen Berichte" }, strength: "Was stärker wird", trend: { rising: "Wird stärker", steady: "Stabil", falling: "Wird schwächer", few: "Zu wenige Berichte" }, share: "Der Anteil jedes Themas an {n} Kulturberichten aus {r} Redaktionen, {a} bis {b}, gegenüber denselben Monaten im Vorjahr. Diese beiden Halbjahre sind hinter der Linie heller.", stories: "{n Bericht|Berichte} in {r Redaktion|Redaktionen}", before: "{n} im Vorjahr", isNew: "neu", dispute: "Kritik oder Verbot", pages: { map: "Die ganze Karte", inYear: "in einem Jahr", relations: "Was zusammengehört", relationsText: "Eine Linie verbindet zwei Themen, die in denselben Berichten vorkommen, mindestens dreimal so oft wie durch Zufall. Ein größerer Kreis steht für mehr Berichte. Was zuerst da war, sagt das Bild nicht.", together: "{n Bericht nennt|Berichte nennen} beide", updates: "Updates erhalten", offer: { by: "Von", title: "So können Sie auch Ihr eigenes Feld verfolgen", text: "Diese Seite ist von Envisioning. Das machen wir auch für Organisationen: Wir lesen die Quellen Ihres Felds, messen, was stärker wird, und sagen jedem Team, was sich für es ändert.", button: "Kontakt aufnehmen", href: "https://www.envisioning.com/contact" }, home: "Übersicht", trends: "Alle Trends", sources: "Quellen", signals: "{n Signal|Signale}", issues: "Ausgaben", intake: "Was wir lesen", intakeText: "{n Redaktion|Redaktionen}, jeder Bericht von {a} bis {b}. Wir lesen nur Seiten, deren ganzes Archiv offen ist. Andere Redaktionen, Fernsehen, Radio und soziale Netzwerke fehlen.", read: "gelesene Berichte", inScope: "zum Thema", counted: "gezählte Redaktionen", cited: "zitierte Seiten", steps: "Gelesen und zum Thema, in Schritten von vier Wochen", perPlace: "Redaktionen nach Ort", noPlace: "Ohne festen Ort", uncounted: "gelesen, zu wenige Berichte zum Zählen", leftOut: "{n} Überschriften zählen nicht mit, weil sie von etwas anderem handeln, etwa einem Verbrechen oder Unfall.", citedPages: "Zitierte Seiten der Signale", unit: "Berichte" } },
  nl: { onMap: "Bekijk op de kaart", allOnMap: "Deze signalen op de kaart", subject: "Onderwerp", matters: "Waarom dit telt", source: "Bronnen", ideas: "Ideeën", changes: "Wat er verandert", themes: "Thema's", draft: "Concept, niet vrijgegeven", image: "Beeld", against: "Wat ertegen spreekt", seen: "Waar het is gezien", single: "Maar één bron", movement: { several: "Op meer plekken", contested: "Omstreden", one: "Op één plek", quiet: "Geen recente berichten" }, strength: "Wat sterker wordt", trend: { rising: "Wordt sterker", steady: "Stabiel", falling: "Wordt zwakker", few: "Te weinig berichten" }, share: "Het aandeel van elk onderwerp in {n} cultuurberichten van {r} redacties, {a} tot {b}, tegenover dezelfde maanden een jaar eerder. Achter de lijn zijn die twee halve jaren lichter.", stories: "{n bericht|berichten} bij {r redactie|redacties}", before: "{n} een jaar eerder", isNew: "nieuw", dispute: "kritiek of een verbod", pages: { map: "De hele kaart", inYear: "in één jaar", relations: "Wat bij elkaar hoort", relationsText: "Een lijn verbindt twee onderwerpen die in dezelfde berichten staan, minstens drie keer zo vaak als bij toeval. Een grotere cirkel heeft meer berichten. Wat er eerst was, zegt het beeld niet.", together: "{n bericht noemt|berichten noemen} beide", updates: "Updates ontvangen", offer: { by: "Gemaakt door", title: "Volg zo ook je eigen vakgebied", text: "Deze pagina is van Envisioning. We doen dit ook voor organisaties: we lezen de bronnen van je vakgebied, meten wat sterker wordt en vertellen elk team wat er voor hen verandert.", button: "Neem contact op", href: "https://www.envisioning.com/contact" }, home: "Overzicht", trends: "Alle trends", sources: "Bronnen", signals: "{n signaal|signalen}", issues: "Edities", intake: "Wat we lezen", intakeText: "{n redactie|redacties}, elk bericht van {a} tot {b}. We lezen alleen sites met een volledig open archief. Andere redacties, televisie, radio en sociale media ontbreken.", read: "berichten gelezen", inScope: "over het onderwerp", counted: "redacties geteld", cited: "pagina’s geciteerd", steps: "Gelezen en over het onderwerp, in stappen van vier weken", perPlace: "Redacties per plaats", noPlace: "Zonder vaste plaats", uncounted: "gelezen, te weinig berichten om te tellen", leftOut: "{n} koppen tellen niet mee, omdat ze over iets anders gaan, zoals een misdaad of een ongeluk.", citedPages: "Geciteerde pagina’s van de signalen", unit: "berichten" } },
  pt: { onMap: "Ver no mapa", allOnMap: "Estes sinais no mapa", subject: "Assunto", matters: "Por que importa", source: "Fontes", ideas: "Ideias", changes: "O que está mudando", themes: "Temas", draft: "Rascunho, não publicado", image: "Imagem", against: "O que pesa contra", seen: "Onde foi visto", single: "Só uma fonte", movement: { several: "Em vários lugares", contested: "Contestado", one: "Num só lugar", quiet: "Sem relatos recentes" }, strength: "O que ganha força", trend: { rising: "Ganhando força", steady: "Estável", falling: "Perdendo força", few: "Poucas matérias para dizer" }, share: "A parte de cada assunto em {n} matérias de cultura de {r} redações, de {a} a {b}, contra os mesmos meses do ano anterior. Atrás da linha, esses dois semestres têm o fundo mais claro.", stories: "{n matéria|matérias} em {r redação|redações}", before: "{n} um ano antes", isNew: "novo", dispute: "crítica ou proibição", pages: { map: "O mapa inteiro", inYear: "em um ano", relations: "O que anda junto", relationsText: "Uma linha une dois assuntos que aparecem nas mesmas matérias, pelo menos três vezes mais do que por acaso. Quanto maior o círculo, mais matérias. O desenho não diz qual veio primeiro.", together: "{n matéria cita|matérias citam} os dois", updates: "Receber atualizações", offer: { by: "Feito por", title: "Acompanhe o seu setor assim", text: "Esta página é da Envisioning. Fazemos o mesmo para organizações: lemos as fontes do seu setor, medimos o que ganha força e contamos a cada equipe o que muda para ela.", button: "Fale com a gente", href: "https://www.envisioning.com/br/contato" }, home: "Início", trends: "Todas as tendências", sources: "Fontes", signals: "{n sinal|sinais}", issues: "Edições", intake: "O que lemos", intakeText: "{n redação|redações}, com tudo o que publicaram de {a} a {b}. Lemos só sites que abrem o arquivo inteiro. Ficam de fora as redações que não abrem, a televisão, o rádio e as redes sociais.", read: "matérias lidas", inScope: "dentro do tema", counted: "redações contadas", cited: "páginas citadas", steps: "Lidas e dentro do tema, a cada quatro semanas", perPlace: "Redações por estado", noPlace: "Sem estado fixo", uncounted: "lida, com poucas matérias para contar", leftOut: "{n} manchetes ficam de fora porque tratam de outra coisa, como um crime ou um acidente.", citedPages: "Páginas citadas nos sinais", unit: "matérias" } },
  et: { onMap: "Vaata kaardil", allOnMap: "Need signaalid kaardil", subject: "Teema", matters: "Miks see loeb", source: "Allikad", ideas: "Ideed", changes: "Mis muutub", themes: "Teemad", draft: "Mustand, avaldamata", image: "Pilt", against: "Mis räägib vastu", seen: "Kus seda nähti", single: "Ainult üks allikas", movement: { several: "Mitmes kohas", contested: "Vaidlustatud", one: "Ühes kohas", quiet: "Uusi teateid pole" }, strength: "Mis tugevneb", trend: { rising: "Tugevneb", steady: "Püsib", falling: "Nõrgeneb", few: "Liiga vähe lugusid" }, share: "Iga teema osa {n} kultuuriloos {r} toimetusest, {a} kuni {b}, võrreldes samade kuudega aasta varem. Need kaks poolaastat on joone taga heledama taustaga.", stories: "{n} lugu {r} toimetuses", before: "{n} aasta varem", isNew: "uus", dispute: "kriitika või keeld", pages: { map: "Kogu kaart", inYear: "aastaga", relations: "Mis käib koos", relationsText: "Joon ühendab kaht teemat, mida nimetavad samad lood, vähemalt kolm korda sagedamini kui juhuslikult. Suuremal ringil on rohkem lugusid. Kumb oli enne, seda pilt ei ütle.", together: "mõlemat nimetab {n} lugu", updates: "Telli teated", offer: { by: "Tegija:", title: "Jälgi nii ka oma valdkonda", text: "Selle lehe tegi Envisioning. Teeme sama organisatsioonidele: loeme teie valdkonna allikaid, mõõdame, mis tugevneb, ja ütleme igale meeskonnale, mis nende jaoks muutub.", button: "Võta ühendust", href: "https://www.envisioning.com/contact" }, home: "Ülevaade", trends: "Kõik trendid", sources: "Allikad", signals: "{n signaal|signaali}", issues: "Väljaanded", intake: "Mida me loeme", intakeText: "{n toimetus|toimetust}, kõik lood {a} kuni {b}. Loeme ainult saite, mille kogu arhiiv on avatud. Puuduvad suletud arhiiviga toimetused, televisioon, raadio ja sotsiaalmeedia.", read: "loetud lugu", inScope: "teema kohta", counted: "loendatud toimetust", cited: "tsiteeritud lehte", steps: "Loetud ja teemakohased, nelja nädala kaupa", perPlace: "Toimetused koha järgi", noPlace: "Ilma kindla kohata", uncounted: "loetud, loendamiseks liiga vähe lugusid", leftOut: "{n} pealkirja on välja jäetud, sest need räägivad muust, näiteks kuriteost või õnnetusest.", citedPages: "Signaalides tsiteeritud lehed", unit: "lugu" } },
};
type Words = (typeof WORDS)["en"];
const wordsOf = (language: string): Words => WORDS[language as keyof typeof WORDS] ?? WORDS.en;
/** `{n}` is the value, `{n story|stories}` the value with its word in the right number */
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)(?: ([^|}]+)\|([^}]+))?\}/g, (_, k: string, one?: string, more?: string) => `${values[k] ?? ""}${one ? ` ${values[k] === "1" ? one : more}` : ""}`);

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** The reader's system says light or dark: this page has no script, so it has no switch of its own. */
const LIGHT = "@media(prefers-color-scheme:light)";
const CSS = `:root{color-scheme:light dark;${PAGE_DARK};--mark:${OUR_LIME}}
${LIGHT}{:root{${PAGE_LIGHT};--mark:#7c9500}.logo svg{padding:10px;border-radius:8px;background:#1c1d23}.field .hub{fill:#1c1d23}}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:72px}
body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif}
a{color:inherit}a:focus-visible{outline:2px solid var(--ink);outline-offset:2px;border-radius:4px}
header,main{max-width:1120px;margin:0 auto;padding:0 24px}
header{padding-top:32px;padding-bottom:32px}.logo svg{display:block;height:56px;width:auto;max-width:100%}
h1{margin:32px 0 12px;font-size:clamp(30px,5vw,48px);line-height:1.1;font-weight:600;letter-spacing:-.02em;text-wrap:balance}
.intro{margin:0;max-width:62ch;font-size:18px;color:var(--ink-2)}.draft{margin:0 0 24px;font-weight:600}
nav{position:sticky;top:0;z-index:1;background:var(--ground);border-block:1px solid var(--line)}
nav ul{max-width:1120px;margin:0 auto;padding:0 12px;display:flex;overflow-x:auto;list-style:none}
nav a{display:flex;align-items:center;min-height:48px;padding:0 12px;white-space:nowrap;font-size:14px;color:var(--ink-2);text-decoration:none}
nav a:hover{color:var(--ink)}nav a[aria-current]{color:var(--ink);font-weight:600;box-shadow:inset 0 -3px var(--ink)}
.subjects{position:static;border:0}.subjects ul{flex-wrap:wrap;gap:8px;padding:16px 24px 0}.subjects a{min-height:44px;padding:0 14px;border-radius:22px;background:var(--card)}.subjects a:hover{background:var(--lift)}.subjects a[aria-current]{background:var(--ink);color:var(--ground);box-shadow:none}.next{display:flex;flex-wrap:wrap;gap:0 12px;margin:0;padding:0 0 56px}.to-map{display:inline-flex;align-items:center;min-height:44px;margin-top:8px;font-size:14px;color:var(--ink-2)}.to-map:hover{color:var(--ink)}
.up{display:inline-flex;align-items:center;min-height:44px;margin:0;font-size:15px;color:var(--ink-2);text-decoration:none}.up:hover{color:var(--ink);text-decoration:underline}
.more{display:inline-flex;align-items:center;min-height:48px;margin-top:24px;padding:0 20px;border-radius:8px;background:var(--lift);font-weight:500;text-decoration:none}.more:hover{background:var(--line)}
.doors{display:grid;gap:20px;margin:0;padding:48px 0;list-style:none}.doors a{display:flex;flex-direction:column;height:100%;overflow:hidden;border:1px solid var(--line);border-radius:10px;background:var(--card);text-decoration:none}.doors a:hover{border-color:var(--line-2)}.doors h2{font-size:22px;line-height:1.25}.doors p{margin:0 0 12px;color:var(--ink-2)}.doors small{margin-top:auto;font-size:14px;color:var(--ink-3)}
.issues{margin:40px 0 0;padding:0;list-style:none}.issues a{display:flex;gap:20px;align-items:center;min-height:52px;border-top:1px solid var(--line);text-decoration:none}.issues a:hover b{text-decoration:underline}.issues time{color:var(--ink-3);font-variant-numeric:tabular-nums}
.by{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 20px;max-width:1120px;margin:0 auto;padding:12px 24px;font-size:14px}.by>a:first-child{display:flex;align-items:center;gap:10px;min-height:44px;color:var(--ink-2);text-decoration:none}.by>a:first-child:hover{color:var(--ink)}.by>a>svg{width:164px;height:16px;color:var(--ink)}.by .more{min-height:44px;margin:0}
.ours{background:${OUR_LIME};color:#000}.ours:hover{background:color-mix(in srgb,${OUR_LIME} 90%,transparent)}.sign{display:flex;align-items:center;gap:10px;color:var(--ink)}.sign span{display:grid;place-items:center;width:28px;height:28px;border-radius:6px;background:${OUR_LIME};color:#000}.sign span svg{width:16px;height:16px}.sign>svg{width:auto;height:10px}
.offer{margin:0 0 64px;padding:32px;border:1px solid color-mix(in srgb,var(--mark) 50%,transparent);border-radius:14px;background:color-mix(in srgb,var(--mark) 7%,transparent)}.offer h2{margin-top:24px;font-size:clamp(26px,3.6vw,36px);text-wrap:balance}.offer p{margin:0;max-width:58ch;font-size:18px;color:var(--ink-2)}
.scroll{overflow-x:auto}.scroll:focus-visible{outline:2px solid var(--ink);outline-offset:4px}.net{display:block;width:100%;height:auto}.net line{stroke:var(--dim);stroke-linecap:round}.net circle{fill:var(--plain);stroke:var(--ground);stroke-width:2}.net text{fill:var(--ink);font-size:13px;text-anchor:middle;paint-order:stroke;stroke:var(--ground);stroke-width:4px;stroke-linejoin:round}.net a{text-decoration:none}.net a:is(:hover,:focus-visible) text{font-weight:600}.ties section:target h4{text-decoration:underline;text-underline-offset:4px}.ties a>span:first-child{min-width:0}.ties a{padding:8px 0}
.sums{display:grid;grid-template-columns:repeat(2,1fr);gap:24px;margin:24px 0 0;padding:0;list-style:none}.sums b{display:block;font-size:32px;line-height:1.2;font-weight:600;font-variant-numeric:tabular-nums}.sums span{color:var(--ink-3);font-size:14px}
.bars{display:flex;align-items:flex-end;gap:4px;height:180px}.bars div{position:relative;flex:1;border-radius:3px 3px 0 0;background:var(--dim)}.bars i{position:absolute;inset:auto 0 0;border-radius:3px 3px 0 0;background:var(--ink)}
.key{display:flex;flex-wrap:wrap;gap:4px 20px;margin:12px 0 0;font-size:14px;color:var(--ink-2)}.key i{display:inline-block;width:12px;height:12px;margin-right:8px;border-radius:3px}
.ends{display:flex;justify-content:space-between;margin-top:6px;font-size:12px;color:var(--ink-3);font-variant-numeric:tabular-nums}
.places{columns:1;gap:40px}.places section{break-inside:avoid;padding:0 0 20px}.places h4{margin:0 0 4px;font-size:16px}.places h4 small{font-weight:400;color:var(--ink-3)}.places ul{margin:0;padding:0;list-style:none}.places a{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:44px;border-top:1px solid var(--lift);font-size:15px;line-height:1.3;text-decoration:none}.places a:hover b{text-decoration:underline}.places b{font-weight:500}.places small{display:block;color:var(--ink-3);font-size:13px}.places span:last-child{flex:none;color:var(--ink-3);font-size:14px;font-variant-numeric:tabular-nums}
@media(min-width:640px){.doors{grid-template-columns:1fr 1fr}.places{columns:2}.sums{grid-template-columns:repeat(4,1fr)}}@media(min-width:1000px){.doors{grid-template-columns:repeat(3,1fr)}.places{columns:3}}
.slice{padding:56px 0;border-bottom:1px solid var(--line)}.slice:last-child{border:0}
h2{margin:0 0 8px;font-size:28px;line-height:1.2;font-weight:600;letter-spacing:-.01em}.slice>p{margin:0;max-width:62ch;color:var(--ink-2)}
.cols{display:grid;gap:40px;margin-top:32px}.cols h3{margin:0 0 16px;font-size:14px;font-weight:500;color:var(--ink-3)}
nav i{flex:none;width:8px;height:8px;margin-right:8px;border-radius:4px}
.cols>div{container-type:inline-size}.feed{display:grid;gap:20px}
article{display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--line);border-radius:10px;background:var(--card)}.body{display:flex;flex:1;flex-direction:column;padding:20px}article .facts{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin:0 0 6px;font-size:14px;color:var(--ink-3);font-variant-numeric:tabular-nums}
.facts i{display:grid;place-items:center;min-width:28px;height:28px;border-radius:14px;font-style:normal;font-weight:600}article:target .facts i{outline:2px solid var(--ink);outline-offset:2px}
.radar{padding:40px 0 48px;border-bottom:1px solid var(--line)}.field{display:block;width:100%;max-width:560px;margin:0 auto;overflow:visible}
.hub{fill:none}.ring{fill:none;stroke:var(--ink);stroke-opacity:.25}/* On a path every letter paints its outline over the one before, so what clears the ring is a text of its own */
.ring-name{fill:var(--ink-2);display:none}.clear{fill:var(--ground);stroke:var(--ground);stroke-width:12px}
.dot{--on:0;outline:0}.dot:is(:hover,:focus-visible){--on:1}.hit{stroke:transparent;stroke-width:30}.spoke{stroke-opacity:calc(.3 + var(--on)*.7)}.bubble{fill-opacity:calc(.45 + var(--on)*.4)}
.field text{font-size:24px}.entry{fill:var(--ink-2)}.entry .n{font-variant-numeric:tabular-nums}.dot:is(:hover,:focus-visible) .entry{fill:var(--ink)}.dot:focus-visible .entry{text-decoration:underline}.entry .name,.group{display:none}
.keys{display:grid;gap:28px 56px;margin-top:32px}.keys p{margin:0 0 12px;max-width:52ch;font-size:15px;color:var(--ink-2)}.radar h3{margin:0 0 8px;font-size:14px;font-weight:600}
.radar ul,.radar ol{margin:0;padding:0;list-style:none}.keys ul{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:14px;color:var(--ink-2)}.keys li{display:flex;align-items:center;gap:8px}.keys svg{width:26px;height:26px}
.groups{display:grid;gap:28px 40px;margin-top:40px!important}.groups b{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600}.groups i{flex:none;width:12px;height:12px;border-radius:6px}
.row{display:grid;grid-template-columns:28px 1fr;align-items:center;min-height:44px;margin:0 -8px;padding:6px 8px;border-radius:6px;color:var(--ink-2);font-size:15px;line-height:1.35;text-decoration:none}.row:hover{background:var(--lift);color:var(--ink)}.row span:first-child{font-variant-numeric:tabular-nums;color:var(--ink-3)}
h4{margin:4px 0 8px;font-size:20px;line-height:1.3;font-weight:600}article p{margin:0 0 12px;max-width:62ch}
article .why{margin:12px 0 16px;padding:12px 14px;border:1px solid var(--line);border-radius:8px;background:var(--ground);color:var(--ink-2);font-size:15px;line-height:1.45}.why b{display:block;margin-bottom:4px;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-3)}.facts b{padding:2px 9px;border-radius:12px;background:var(--line);color:var(--ink);font-weight:500}
.photo{position:relative;display:block;aspect-ratio:16/9;background:var(--lift);color:#fff;text-decoration:none}.photo:focus-visible{outline-offset:-4px}.photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.photo span{position:absolute;left:10px;bottom:10px;padding:2px 9px;border-radius:12px;background:rgb(22 23 29/.82);font-size:12px}
.quote{display:flex;align-items:center;aspect-ratio:16/9;margin:0;padding:24px;font-size:22px;line-height:1.35;font-weight:500;text-wrap:balance}
.src{display:grid;gap:8px;margin:auto 0 0;padding:4px 0 0;list-style:none}
.src a{display:flex;align-items:center;gap:12px;min-height:52px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--ground);font-size:14px;line-height:1.35;text-decoration:none}.src a:hover{border-color:var(--line-2);background:var(--lift)}
.src b{display:block;font-weight:500}.src small{display:block;font-size:12px;color:var(--ink-3)}
.icon{position:relative;flex:none;display:grid;place-items:center;width:32px;height:32px;overflow:hidden;border-radius:6px;background:var(--line);font-size:13px;font-weight:600;text-transform:uppercase}.icon:has(img){color:var(--ink-2)}.icon img{position:absolute;inset:0;width:32px;height:32px;padding:6px;background:var(--line)}
@container(min-width:720px){.feed{grid-template-columns:1fr 1fr}.lead{grid-column:1/-1;flex-direction:row}.lead>:first-child{flex:1.25;aspect-ratio:auto;min-height:380px}.lead>.body{flex:1;padding:28px}.lead>.body:first-child{min-height:0}.lead h4{font-size:26px;line-height:1.2}.lead .quote{font-size:28px;padding:36px}}
.ideas{margin:0;padding:0;list-style:none}.ideas a{display:block;padding:20px 0;border-top:1px solid var(--line);text-decoration:none}
.ideas b{display:block;font-weight:600}.ideas a:hover b{text-decoration:underline}.ideas span{color:var(--ink-2);font-size:15px}
.claim,.strength,.seen{padding:40px 0 48px;border-bottom:1px solid var(--line)}.claim h2{font-size:clamp(24px,3.4vw,34px);max-width:26ch;text-wrap:balance}.claim p,.strength>p{margin:0 0 20px;max-width:62ch;color:var(--ink-2)}
.claim ul.cards{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 32px;padding:0;list-style:none}.cards a{display:flex;align-items:center;min-height:44px;padding:8px 14px;border-radius:8px;background:var(--lift);font-size:14px;line-height:1.3;text-decoration:none}.cards a:hover{background:var(--line)}
.claim h3,.strength h3,.seen h3{margin:28px 0 8px;font-size:14px;font-weight:600}.claim .src{max-width:520px}
.measured{margin:8px 0 16px}.measured b{font-size:14px;font-weight:600}.measured small{display:block;font-size:13px;color:var(--ink-3);font-variant-numeric:tabular-nums}.measured .spark{margin:8px 0}
.track{border-top:1px solid var(--line)}.track summary{display:grid;grid-template-columns:1fr auto;align-items:center;gap:2px 20px;min-height:64px;padding:10px 8px;margin:0 -8px;border-radius:6px;cursor:pointer;list-style:none}.track summary::-webkit-details-marker{display:none}.track summary:hover{background:var(--card)}.track summary:focus-visible{outline:2px solid var(--ink)}
.track b{font-weight:600}.track small{display:block;font-size:13px;color:var(--ink-3);font-variant-numeric:tabular-nums}.times{font-size:22px;font-weight:600;font-variant-numeric:tabular-nums;text-align:right}.spark{grid-column:1/-1;display:block;width:100%;height:36px;overflow:visible}.spark path{fill:none;stroke:var(--ink);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}.spark rect{fill:var(--lift)}
.track p{margin:0 0 12px;max-width:62ch;color:var(--ink-2)}.track .src{padding:4px 0 20px}.few{margin:0;color:var(--ink-3);font-size:14px;max-width:80ch}
.line{display:grid;grid-template-columns:1fr;gap:0 24px;align-items:center;padding:4px 0;border-top:1px solid var(--lift)}.line>a{display:flex;align-items:center;min-height:36px;font-size:14px;text-decoration:none}.line>a:hover{text-decoration:underline}
.year{position:relative;height:32px;margin:0 14px}.year::before{content:"";position:absolute;inset:15.5px -14px auto;height:1px;background:var(--line)}.year a{position:absolute;top:2px;display:grid;place-items:center;width:28px;height:28px;margin-left:-14px;border-radius:14px}.year a:hover{background:var(--line)}.year i{width:12px;height:12px;border-radius:6px;background:var(--plain)}.year .no{background:var(--ground);border:3px solid var(--plain)}
.months{display:flex;justify-content:space-between;margin:0 14px 4px;font-size:12px;color:var(--ink-3);font-variant-numeric:tabular-nums}.legend{display:flex;align-items:center;gap:8px;margin:20px 0 0;font-size:14px;color:var(--ink-2)}.legend i{width:12px;height:12px;border:3px solid var(--plain);border-radius:6px}
@media(min-width:760px){.track summary{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) 88px}.spark{grid-column:auto;order:0}.times{order:1}.line,.scale{grid-template-columns:minmax(0,300px) 1fr}.scale{display:grid;gap:24px}.scale .months{grid-column:2}}
@media(min-width:640px){.keys,.groups{grid-template-columns:1fr 1fr}}@media(min-width:1000px){.field{margin:72px auto 150px;max-width:600px}.field text{font-size:15px}.ring-name,.group{display:block}.entry .name{display:inline}.group{fill:var(--ink);font-weight:600}.entry .n{fill:var(--ink-3)}.groups{grid-template-columns:repeat(3,1fr)}}
@media(min-width:900px){.cols.two{grid-template-columns:minmax(0,1.9fr) minmax(0,1fr);gap:56px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;

const PLAIN = "#d9d9de";
type Slice = ViewPage["slices"][number];
/** The colour of a theme, and the text on it: `themeColours` gives both a value for a dark and a light page. */
const colourOf = (view: ViewPage, s: Slice) => `var(--s${view.slices.indexOf(s)})`;
const onColour = (view: ViewPage, s: Slice) => `var(--on-s${view.slices.indexOf(s)})`;

const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** What a colour may weigh to keep a contrast of 3 on the light page (#f1f2f4) */
const LIGHT_MOST = (luminance(linear("#f1f2f4")) + 0.05) / 3.05 - 0.05;
/** The same colour for a light page: only darker, so an organization still knows its own. */
export function onLight(hex: string): string {
  const rgb = linear(hex);
  const share = Math.min(1, LIGHT_MOST / Math.max(luminance(rgb), 1e-6));
  return `#${rgb
    .map((c) => {
      const v = c * share;
      return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0");
    })
    .join("")}`;
}
function themeColours(view: ViewPage): string {
  const all = (of: (hex: string) => string) =>
    `:root{${view.slices.map((s, i) => { const c = of(s.color ?? PLAIN); return `--s${i}:${esc(c)};--on-s${i}:${inkOn(c)}`; }).join(";")}}`;
  return `${all((hex) => hex)}${LIGHT}{${all(onLight)}}`;
}
/** Text on a colour: the page's dark, or white where that reads better */
function inkOn(hex: string): string {
  // Where white and #16171d give the same contrast
  return luminance(linear(hex)) < 0.198 ? "#fff" : "#16171d";
}
/** Our radar: entries on their own spoke, a gap between groups, the mark of the organization in the open centre. */
const HUB = 92;
const RIM = 270;
const LABEL = RIM + 32;
/** The room at the top where the rings say what they are, and between two groups, in degrees and in spokes */
const AXIS = 58;
const GAP = 0.6;
/** The dot motif of www, `lib/design/dot-motif.ts`: a fixed opaque centre in a translucent bubble */
const DOT = 4.7;
const BUBBLE_ALPHA = 0.45;

/** The radar of a view as SVG and a list, both links to the change they stand for. No script. */
function renderRadar(view: ViewPage, symbol?: string): string {
  if (!view.radar) return "";
  const { stage, reach } = view.radar;
  const slices = view.slices.filter((s) => s.changes.length > 0);
  const colour = (s: Slice) => colourOf(view, s);
  const ringAt = (i: number) => HUB + ((RIM - HUB) * (i + 1)) / stage.steps.length;
  const bubble = (step?: string) => 10 + (Math.max(0, reach.steps.indexOf(step ?? "")) * 14) / (reach.steps.length - 1);
  const slots = slices.reduce((sum, s) => sum + 1 + s.changes.length, 0) + GAP * (slices.length - 1);
  const step = (360 - AXIS) / slots;
  let slot = 0;
  const nextAngle = () => AXIS / 2 + (slot++ + 0.5) * step;
  let n = 0;
  const groups = slices.map((s, i) => {
    if (i > 0) slot += GAP;
    return { s, angle: nextAngle(), changes: s.changes.map((c) => ({ ...c, n: ++n, angle: nextAngle() })) };
  });

  /** Text that runs out from the rim, never upside down */
  const atRim = (angle: number, r: number, inside: string, kind: string) =>
    angle > 180
      ? `<text class="${kind}" transform="rotate(${(angle + 90).toFixed(1)}) translate(${-r} 0)" dy=".35em" text-anchor="end">${inside}</text>`
      : `<text class="${kind}" transform="rotate(${(angle - 90).toFixed(1)}) translate(${r} 0)" dy=".35em">${inside}</text>`;
  const rings = stage.steps.map((name, i) => {
    const r = ringAt(i);
    const half = (AXIS / 2) * (Math.PI / 180);
    const [x, y] = [(r * Math.sin(half)).toFixed(1), (-r * Math.cos(half)).toFixed(1)];
    return `<circle class="ring" r="${r}"/><path id="ring${i}" d="M-${x} ${y}A${r} ${r} 0 0 1 ${x} ${y}" fill="none"/>${["ring-name clear", "ring-name"].map((kind) => `<text class="${kind}" dy=".35em" text-anchor="middle"><textPath href="#ring${i}" startOffset="50%">${esc(name)}</textPath></text>`).join("")}`;
  });
  const marks = groups.map(({ s, angle, changes }) => {
    const c = colour(s);
    const name = s.short ? atRim(angle, LABEL, esc(s.short), "group") : "";
    const dots = changes.map((x) => {
      const y = -ringAt(Math.max(0, stage.steps.indexOf(x.stage ?? "")));
      const text = `${x.angle > 180 && x.short ? `<tspan class="name">${esc(x.short)}&#160;&#160;</tspan>` : ""}<tspan class="n">${x.n}</tspan>${x.angle <= 180 && x.short ? `<tspan class="name">&#160;&#160;${esc(x.short)}</tspan>` : ""}`;
      return `<a href="#m${x.n}" aria-label="${x.n}. ${esc(x.title)}" class="dot d${x.n}"><g transform="rotate(${x.angle.toFixed(1)})"><path class="hit" d="M0 ${-HUB}V${-LABEL - 24}"/><path class="spoke" d="M0 ${-HUB}V${-RIM - 24}" stroke="${c}"/><circle class="bubble" cy="${y}" r="${bubble(x.reach)}" fill="${c}"/><circle cy="${y}" r="${DOT}" fill="${c}"/></g>${atRim(x.angle, LABEL, text, "entry")}</a>`;
    });
    return `${name}${dots.join("")}`;
  });
  const badge = symbol ? symbol.replace(/^<svg/, '<svg x="-52" y="-52" width="104" height="104" aria-hidden="true"') : "";

  const list = groups.map(({ s, changes }) =>
    `<li><b><i style="background:${colour(s)}"></i>${esc(s.title)}</b><ol>${changes
      .map((c) => `<li><a href="#m${c.n}" class="row r${c.n}"><span>${c.n}</span><span>${esc(c.title)}</span></a></li>`).join("")}</ol></li>`);
  const ringKey = stage.steps.map((name, i) =>
    `<li><svg viewBox="-14 -14 28 28" aria-hidden="true">${stage.steps.map((_, k) => `<circle r="${4 + (9 * k) / (stage.steps.length - 1)}" fill="none" stroke="${k === i ? "var(--ink)" : "var(--dim)"}" stroke-width="${k === i ? 2.5 : 1}"/>`).join("")}</svg>${esc(name)}</li>`);
  const sizeKey = reach.steps.map((name) =>
    `<li><svg viewBox="-25 -25 50 50" aria-hidden="true"><circle r="${bubble(name)}" fill="var(--plain)" fill-opacity="${BUBBLE_ALPHA}"/><circle r="${DOT}" fill="var(--plain)"/></svg>${esc(name)}</li>`);
  const key = (scale: { label: string; note?: string }, items: string[]) =>
    `<div><h3>${esc(scale.label)}</h3>${scale.note ? `<p>${esc(scale.note)}</p>` : ""}<ul>${items.join("")}</ul></div>`;
  // The entry and its row in the list light up together.
  const twins = groups.flatMap((g) => g.changes).map((c) => `.radar:has(.r${c.n}:is(:hover,:focus-visible)) .d${c.n}{--on:1}.radar:has(.d${c.n}:is(:hover,:focus-visible)) .r${c.n}{background:var(--lift);color:var(--ink)}`);
  return `<section class="radar"><style>${twins.join("")}</style>
<svg class="field" viewBox="-332 -332 664 664" role="group" aria-label="${esc(view.title)}">${rings.join("")}${badge && `<circle class="hub" r="${HUB - 14}"/>${badge}`}${marks.join("")}</svg>
<div class="keys">${key(stage, ringKey)}${key(reach, sizeKey)}</div>
<ul class="groups">${list.join("")}</ul></section>`;
}

/** The address of a photo on our own site. The Worker knows from `viewAssets` which picture it stands for. */
export const photoKey = (url: string) => createHash("sha256").update(url).digest("hex").slice(0, 16);
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

const letters = (s: string) => s.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");

/** "O Povo: Title" on opovo.com.br is the title and the name of its site. Without such a name the site is its address. */
function named({ url, title }: { url: string; title: string }): { site: string; title: string } {
  const host = hostOf(url);
  const [, site, rest] = /^([^:]{2,40}): (.+)$/s.exec(title) ?? [];
  return site && rest && letters(host).includes(letters(site)) ? { site, title: rest } : { site: host, title };
}

/** The only pictures and icons that the Worker fetches for the readers of these views, so it is no open proxy. */
export function viewAssets(views: ViewPage[], signals: ReadonlyArray<{ photo?: { key: string; url: string } }> = []): { photos: Record<string, string>; hosts: string[] } {
  const changes = views.flatMap((v) => v.slices.flatMap((s) => s.changes));
  return {
    photos: Object.fromEntries([...changes.flatMap((c) => (c.photo ? [[photoKey(c.photo.url), c.photo.url]] : [])), ...signals.flatMap((s) => (s.photo ? [[s.photo.key, s.photo.url]] : []))]),
    hosts: [
      ...new Set(
        [
          ...changes.flatMap((c) => c.sources),
          ...views.flatMap((v) => [...(v.claim?.against.sources ?? []), ...(v.strength?.tracks.flatMap((t) => t.pages) ?? [])]),
        ].map((x) => hostOf(x.url)),
      ),
    ].sort(),
  };
}

/** Where we speak ourselves, with the look of `FromUs` in the app. Only on our own maps. */
const SIGNATURE = `<b class="sign" role="img" aria-label="${OUR_NAME}"><span>${SYMBOL}</span>${WORDMARK}</b>`;

const plural = (language: string, n: number) => n.toLocaleString(language);

const timesOf = (t: Pick<Strength["tracks"][number], "before" | "ratio">, language: string) =>
  t.before === 0 ? wordsOf(language).isNew : `${t.ratio.toLocaleString(language, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}×`;

/** The share of a track over a year and a half */
function spark(series: readonly number[], least = 1): string {
  const top = Math.max(...series, least);
  const at = (v: number, i: number) => `${((i * 100) / (series.length - 1)).toFixed(1)} ${(34 - (v * 32) / top).toFixed(1)}`;
  const half = (100 * HALF) / WEEKS;
  const ground = [0, 100 - half].map((x) => `<rect x="${x.toFixed(1)}" y="-4" width="${half.toFixed(1)}" height="44"/>`).join("");
  return `<svg class="spark" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">${ground}<path d="M${series.map(at).join("L")}"/></svg>`;
}

/** One line for each track: its share over a year and a half. The two half years that are compared have a lighter ground, because a line in two colours looks like data with holes. */
function renderStrength(view: ViewPage, source: (x: { url: string; title: string }) => string, shown?: { names?: string[]; trends?: Array<"rising" | "falling">; more?: string }): string {
  const { strength: s, language } = view;
  if (!s) return "";
  const w = wordsOf(language);
  const num = (n: number) => plural(language, n);
  const row = (t: Strength["tracks"][number]) => {
    const times = timesOf(t, language);
    return `<details class="track"><summary><span><b>${esc(t.name)}</b><small>${fill(w.stories, { n: num(t.recent), r: num(t.newsrooms) })}, ${fill(w.before, { n: num(t.before) })}</small></span>${spark(t.series)}<span class="times">${times}</span></summary>${t.note ? `<p>${esc(t.note)}</p>` : ""}
<ul class="src">${t.pages.map((p) => source({ url: p.url, title: p.title })).join("")}</ul></details>`;
  };
  const tracks = s.tracks.filter((t) => (!shown?.names || shown.names.includes(t.name)) && (!shown?.trends || (shown.trends as string[]).includes(t.trend)));
  if (tracks.length === 0) return "";
  const groups = (["rising", "steady", "falling"] as const).flatMap((trend) => {
    const rows = tracks.filter((t) => t.trend === trend);
    return rows.length ? [`<h3>${w.trend[trend]}</h3>${rows.map(row).join("")}`] : [];
  });
  const few = tracks.filter((t) => t.trend === "few");
  return `<section class="strength"><h2>${w.strength}</h2><p>${fill(w.share, { n: num(s.stories.recent), r: num(s.newsrooms), a: s.recent.from, b: s.recent.to })}</p>
${groups.join("\n")}${few.length ? `<h3>${w.trend.few}</h3><p class="few">${few.map((t) => esc(t.name)).join(" · ")}</p>` : ""}${shown?.more ?? ""}</section>`;
}

/** When each change was seen in the last twelve months, on one time line, and grouped by how it moves */
function renderSightings(view: ViewPage, only?: ViewPage["slices"][number]): string {
  if (!view.window) return "";
  const w = wordsOf(view.language);
  const start = Date.parse(view.window.from);
  const span = Date.parse(view.window.to) - start;
  let n = 0;
  const all = view.slices.flatMap((s) => s.changes.map((c) => ({ c, s, n: ++n, colour: colourOf(view, s) }))).filter((x) => !only || x.s === only);
  if (all.length === 0) return "";
  const row = ({ c, n, colour }: (typeof all)[number]) =>
    `<div class="line" style="--c:${colour}"><a href="#m${n}">${esc(c.short ?? c.title)}</a><div class="year">${(c.seen ?? [])
      .map((x) => {
        const label = esc([x.date, x.place, x.title, x.against ? w.dispute : ""].filter(Boolean).join(". "));
        return `<a href="${esc(x.url)}" style="left:${(((Date.parse(x.date) - start) * 100) / span).toFixed(1)}%" title="${label}" aria-label="${label}"><i${x.against ? ' class="no"' : ""}></i></a>`;
      })
      .join("")}</div></div>`;
  const groups = (["several", "contested", "one", "quiet"] as const).flatMap((m) => {
    const rows = all.filter((x) => x.c.movement === m);
    return rows.length ? [`<h3>${w.movement[m]}</h3>${rows.map(row).join("")}`] : [];
  });
  const months = [0, 1, 2, 3, 4].map((i) => `<span>${new Date(start + (span * i) / 4).toISOString().slice(0, 7)}</span>`).join("");
  return `<section class="seen"><h2>${w.seen}</h2><div class="scale"><div class="months">${months}</div></div>
${groups.join("\n")}<p class="legend"><i></i>${w.dispute}</p></section>`;
}

interface RenderOptions {
  mark?: string;
  symbol?: string;
  base?: string;
  /** The address of the view itself, for the links between its pages */
  root?: string;
  /** Our own map: the page then says that we make them for others too. Never on the page of a client. */
  ours?: boolean;
  /** The address of the map, when whoever reads the page may open it too */
  map?: string;
  /** The address of the site, for the share images. `images` gives the version of each: its page without one has none. */
  origin?: string;
  images?: Map<string, string>;
  /** What a subscription calls the released view: "open/<map>/<view>". Without it the page has no form. */
  follow?: string;
  /** Sibling feeds of this organization, filtered by visibility (public-only on /open/, all on /~/). Shown when > 1. */
  feeds?: readonly { name: string; title: string; href: string }[];
}

/** The view on one page. With an address for every slice, its front page: `renderViewPages` gives the others. */
export const renderView = (view: ViewPage, options: RenderOptions = {}): string => renderViewPages(view, options).get("")!;

/**
 * The pages of a view, by their address below it: "" is the first one. No link to the map, no script, and they say
 * when it is a draft. `mark` is the logo and `symbol` the square mark, as SVG. `base` is where our Worker gives its
 * photos and icons ("/<map>/"): without it the photos come from their own site, and a source has the first letter
 * of its site.
 *
 * With an address for every slice (decision 0011): a front page that says what moves now, a page for each slice, all
 * trends, and what was read.
 */
export function renderViewPages(view: ViewPage, { mark, symbol, base, root = "", ours, map, origin, images, follow, feeds }: RenderOptions = {}): Map<string, string> {
  const w = wordsOf(view.language);
  const pictured = view.slices.some((s) => s.changes.some((c) => c.photo));
  type Change = ViewPage["slices"][number]["changes"][number];
  /** What stands on top of a card: its photo, or the words of its page where there is none */
  const top = (c: Change, s: Slice) => {
    const { photo } = c;
    const from = photo && c.sources.find((x) => x.url === photo.page);
    if (photo && from) {
      const src = base ? `${base}photo/${photoKey(photo.url)}` : photo.url;
      return `<a class="photo" href="${esc(from.url)}"><img src="${esc(src)}" alt="" loading="lazy" decoding="async"><span>${w.image}: ${esc(named(from).site)}</span></a>`;
    }
    const words = c.sources.find((x) => x.excerpt)?.excerpt;
    return pictured && words ? `<blockquote class="quote" style="background:${colourOf(view, s)};color:${onColour(view, s)}">${esc(words)}</blockquote>` : "";
  };
  const card = (x: Change["sources"][number]) => {
    const host = hostOf(x.url);
    const { site, title } = named(x);
    const icon = base ? `<img src="${esc(base)}icon/${esc(host)}" alt="" loading="lazy">` : "";
    return `<li><a href="${esc(x.url)}"><span class="icon" aria-hidden="true">${esc(host[0] ?? "")}${icon}</span><span><b>${esc(title)}</b><small>${esc(site)}</small></span></a></li>`;
  };
  /** The measured subject of a change. The line is of the subject in the news, not of this one signal, so it says its name. */
  const measured = (c: Change) => {
    const t = trackOf(c.signal_id, view.strength?.tracks);
    if (!t) return "";
    const num = (n: number) => plural(view.language, n);
    return `<div class="measured"><b>${w.subject}: ${esc(t.name)}</b>${spark(t.series, LOW_TOP)}<small>${w.trend[t.trend]} · ${fill(w.stories, { n: num(t.recent), r: num(t.newsrooms) })}, ${fill(w.before, { n: num(t.before) })}</small></div>`;
  };
  const paged = view.slices.every((s) => s.id);
  /** A place in the list of signals of the map, only for a reader who may open it */
  const inMap = (rest: string) => (map ? `${map.replace(/\/$/, "")}/signals${rest}` : "");
  let at = 0;
  const cards = view.slices.flatMap((s) => s.changes.map((c) => ({ id: c.signal_id, n: ++at, name: c.title, page: paged ? `${root}/${s.id}` : "" })));
  const claim = view.claim && `<section class="claim"><h2>${esc(view.claim.title)}</h2><p>${esc(view.claim.text)}</p>
<ul class="cards">${cards.filter((c) => c.id && view.claim?.signal_ids.includes(c.id)).map((c) => `<li><a href="${esc(c.page)}#m${c.n}">${esc(c.name)}</a></li>`).join("")}</ul>
<h3>${w.against}</h3><p>${esc(view.claim.against.text)}</p><ul class="src">${view.claim.against.sources.map(card).join("")}</ul></section>`;
  let n = 0;
  const slices = view.slices.map((s, i) => {
    const changes = s.changes.map((c, at) => {
      const facts = [
        view.radar && `<i style="background:${colourOf(view, s)};color:${onColour(view, s)}">${n + 1}</i>`,
        c.place && `<span>${esc(c.place)}</span>`,
        `<time datetime="${esc(c.date)}">${esc(c.date)}</time>`,
        c.movement && `<span>${w.movement[c.movement]}</span>`,
        c.single && `<b>${w.single}</b>`,
        ...(view.radar ? [c.stage, c.reach].map((x) => `<span>${esc(x ?? "")}</span>`) : [c.stage && `<b>${esc(c.stage)}</b>`]),
      ];
      // With an odd number the first one takes the whole row, so no row has a hole.
      return `<article id="m${++n}"${at === 0 && s.changes.length % 2 ? ' class="lead"' : ""}>${top(c, s)}<div class="body"><p class="facts">${facts.filter(Boolean).join("")}</p>
<h4>${esc(c.title)}</h4>
<p>${esc(c.what)}</p>
<p class="why"><b>${w.matters}.</b> ${esc(c.matters)}</p>
${measured(c)}<ul class="src" aria-label="${w.source}">${c.sources.map(card).join("")}</ul>${map && c.signal_id ? `<a class="to-map" href="${esc(inMap(`/node/${encodeURIComponent(c.signal_id)}`))}">${w.onMap}</a>` : ""}</div></article>`;
    });
    const ideas = s.ideas.map((i) => `<li><a href="${esc(i.url)}"><b>${esc(i.title)}</b><span>${esc(i.text)}</span></a></li>`);
    const issues = s.issues?.length
      ? `<h3>${w.pages.issues}</h3><ul class="issues">${s.issues.map((x) => `<li><a href="${esc(`${base ?? ""}${x.path}`)}"><time datetime="${esc(x.date)}">${esc(x.date)}</time><b>${esc(x.title)}</b></a></li>`).join("")}</ul>`
      : "";
    return `<section class="slice" id="${i + 1}">${paged ? issues : `<h2>${esc(s.title)}</h2>
${s.intro ? `<p>${esc(s.intro)}</p>\n` : ""}${issues}`}<div class="cols${changes.length && ideas.length ? " two" : ""}">
${changes.length ? `<div>${ideas.length ? `<h3>${w.changes}</h3>` : ""}<div class="feed">${changes.join("\n")}</div></div>\n` : ""}${ideas.length ? `<div><h3>${w.ideas}</h3><ul class="ideas">${ideas.join("\n")}</ul></div>\n` : ""}</div></section>`;
  });
  // A draft shows the form as it will be, and it cannot be sent.
  const subscribe = view.draft ? subscribeToView(`open/draft/${view.name}`, view.language).replace('<button type="submit"', '<button type="submit" disabled') : subscribeToView(follow, view.language);
  const from = `utm_source=ontology&utm_medium=page&utm_campaign=${view.name}`;
  const offer = ours ? { ...w.pages.offer, href: `${w.pages.offer.href}?${from}` } : undefined;
  const home = `https://www.envisioning.com/${view.language === "pt" ? "br" : ""}?${from}`;
  type Link = { href: string; name: string; colour?: string; current?: boolean | "within" };
  const item = (l: Link) => `<li><a href="${esc(l.href)}"${l.current ? ` aria-current="${l.current === "within" ? "true" : "page"}"` : ""}>${esc(l.name)}</a></li>`;
  const feedNav =
    feeds && feeds.length > 1
      ? `<nav class="subjects" aria-label="Feeds"><ul>${feeds.map((f) => item({ href: f.href, name: f.title, current: f.name === view.name })).join("")}</ul></nav>\n`
      : "";
  const rssHref = `${origin ?? ""}${root}/feed.xml`;
  const shell = (page: { path: string; title: string; intro: string; up?: string; links: Link[]; subjects?: Link[]; main: string[] }) => `<!doctype html>
<html lang="${esc(view.language)}">
<head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.intro)}">
<link rel="alternate" type="application/rss+xml" title="${esc(view.title)}" href="${esc(rssHref)}">
${shareTags({ title: page.title, line: page.intro, site: view.title, language: view.language, address: origin && `${origin}${root}${page.path && `/${page.path}`}`, image: origin && images?.has(page.path) ? `${origin}${root}/${cardFile(page.path)}?v=${images.get(page.path)}` : undefined })}
${view.draft ? '<meta name="robots" content="noindex">\n' : ""}<style>${CSS}${themeColours(view)}</style></head>
<body>
<div class="by"><a href="${esc(home)}">${w.pages.offer.by} ${offer ? SIGNATURE : LOCKUP.replace("<svg", '<svg role="img" aria-label="Envisioning"')}</a>${offer ? `<a class="more ours" href="${esc(offer.href)}">${offer.button}</a>` : ""}</div>
${feedNav}<header>${view.draft ? `<p class="draft">${w.draft}</p>` : ""}${mark ? `<div class="logo">${mark}</div>` : ""}
${page.up ?? ""}<h1>${esc(page.title)}</h1>
<p class="intro">${esc(page.intro)}</p></header>
<nav aria-label="${esc(view.title)}"><ul>${page.links.map(item).join("")}${map ? `<li><a href="${esc(map)}">${w.pages.map}</a></li>` : ""}${subscribe ? `<li><a href="#subscribe"><b>${w.pages.updates}</b></a></li>` : ""}</ul></nav>
${page.subjects ? `<nav class="subjects" aria-label="${w.themes}"><ul>${page.subjects.map(item).join("")}</ul></nav>\n` : ""}<main>
${page.main.filter(Boolean).join("\n")}
${subscribe}
${offer ? `<section class="offer">${SIGNATURE}<h2>${offer.title}</h2><p>${offer.text}</p><a class="more ours" href="${esc(offer.href)}">${offer.button}</a></section>` : ""}
</main>
</body>
</html>
`;
  if (!paged) {
    const links = view.slices.map((s, i) => ({ href: `#${i + 1}`, name: s.short ?? s.title, colour: colourOf(view, s) }));
    return new Map([["", shell({ path: "", title: view.title, intro: view.intro, links, main: [claim ?? "", renderStrength(view, card), renderSightings(view), renderRadar(view, symbol), ...slices] })]]);
  }

  const p = w.pages;
  const related = (view.strength?.relations?.length ?? 0) > 0;
  const linksOn = (current: string): Link[] => [
    { href: root, name: p.home, current: current === "" || (view.slices.some((s) => s.id === current) && "within") },
    ...(view.strength ? [{ href: `${root}/trends`, name: p.trends, current: current === "trends" }] : []),
    ...(related ? [{ href: `${root}/relations`, name: p.relations, current: current === "relations" }] : []),
    { href: `${root}/sources`, name: p.sources, current: current === "sources" },
  ];
  /** The subjects stand one level below the pages, and only where the reader is among them */
  const subjectsOn = (current: string): Link[] =>
    view.slices.map((s) => ({ href: `${root}/${s.id}`, name: s.short ?? s.title, colour: colourOf(view, s), current: current === s.id }));
  const up = `<a class="up" href="${esc(root)}">${esc(view.title)}</a>`;
  const num = (n: number) => plural(view.language, n);
  const doors = view.slices.map((s) => {
    const c = s.changes.find((x) => x.photo) ?? s.changes[0];
    const { photo } = c ?? {};
    const words = c?.sources.find((x) => x.excerpt)?.excerpt;
    const picture = photo
      ? `<span class="photo"><img src="${esc(base ? `${base}photo/${photoKey(photo.url)}` : photo.url)}" alt="" loading="lazy" decoding="async"><span>${w.image}: ${esc(hostOf(photo.page))}</span></span>`
      : words ? `<span class="quote">${esc(words)}</span>` : "";
    return `<li><a href="${esc(`${root}/${s.id}`)}" style="--c:${colourOf(view, s)}">${picture}<span class="body"><h2>${esc(s.title)}</h2>${s.intro ? `<p>${esc(s.intro)}</p>` : ""}<small>${fill(p.signals, { n: num(s.changes.length) })}</small></span></a></li>`;
  });
  const more = (to: string, name: string) => `<a class="more" href="${esc(`${root}/${to}`)}">${esc(name)}</a>`;
  const cited = new Map<string, { url: string; title: string }>();
  for (const x of view.slices.flatMap((s) => s.changes.flatMap((c) => [...c.sources, ...(c.seen ?? [])]))) cited.set(x.url, x);
  const intake = view.strength?.intake;
  const sums = `<ul class="sums">${[
    ...(intake ? [[intake.stories, p.read], [intake.scope, p.inScope], [intake.newsrooms.filter((n) => n.counted).length, p.counted]] as const : []),
    [cited.size, p.cited] as const,
  ].map(([n, name]) => `<li><b>${num(n)}</b><span>${esc(name)}</span></li>`).join("")}</ul>`;
  const intro = intake ? fill(p.intakeText, { n: num(intake.newsrooms.length), a: intake.from, b: intake.to }) : p.citedPages;

  const pages = new Map<string, string>();
  pages.set("", shell({
    path: "", title: view.title, intro: view.intro, links: linksOn(""), subjects: subjectsOn(""),
    main: [
      claim ?? "",
      renderStrength(view, card, { trends: ["rising", "falling"], more: `${more("trends", p.trends)} ${related ? more("relations", p.relations) : ""}` }),
      `<ul class="doors">${doors.join("")}</ul>`,
      `<section class="strength"><h2>${p.intake}</h2>${intake ? `<p>${esc(intro)}</p>` : ""}${sums}${more("sources", p.sources)}</section>`,
    ],
  }));
  /** The end of a subject leads to the same signals on the map, and to the next subject */
  const next = (i: number) => {
    const to = view.slices[i + 1];
    const here = view.slices[i]!;
    const back = map && here.changes.some((c) => c.signal_id) ? `<a class="more" href="${esc(inMap(`?subject=${encodeURIComponent(here.id!)}`))}">${w.allOnMap}</a>` : "";
    return back || to ? `<p class="next">${back}${to ? more(to.id!, `${to.title} →`) : ""}</p>` : "";
  };
  view.slices.forEach((s, i) =>
    pages.set(s.id!, shell({
      path: s.id!, title: s.title, intro: s.intro ?? view.intro, up, links: linksOn(s.id!), subjects: subjectsOn(s.id!),
      main: [slices[i]!, renderSightings(view, s), renderStrength(view, card, { names: s.tracks ?? [] }), next(i)],
    })));
  if (view.strength) pages.set("trends", shell({ path: "trends", title: p.trends, intro: view.title, up, links: linksOn("trends"), main: [renderStrength(view, card)] }));
  if (related) pages.set("relations", shell({ path: "relations", title: p.relations, intro: p.relationsText, up, links: linksOn("relations"), main: [renderRelations(view)] }));
  pages.set("sources", shell({ path: "sources", title: p.sources, intro, up, links: linksOn("sources"), main: [`<section class="strength">${sums}</section>`, renderIntake(view), renderCited([...cited.values()], p.citedPages)] }));
  return pages;
}

/** The colour of the section that a track belongs to, or none */
const sectionOf = (view: ViewPage, name: string) => view.slices.find((s) => s.tracks?.includes(name));

/** Which practices the same stories name, as a net and as a list. No script: a circle under the pointer lights its links. */
function renderRelations(view: ViewPage): string {
  const strength = view.strength;
  if (!strength?.relations?.length) return "";
  const w = wordsOf(view.language);
  const net = placeRelations(strength);
  const at = new Map(net.nodes.map((n, i) => [n, i]));
  const lines = net.links.map((l) => `<line class="t${at.get(l.a)} t${at.get(l.b)}" x1="${l.a.x}" y1="${l.a.y}" x2="${l.b.x}" y2="${l.b.y}" stroke-width="${l.width}"/>`);
  const near = net.nodes.map((n) => new Set(net.links.flatMap((l) => (l.a === n ? [at.get(l.b)!] : l.b === n ? [at.get(l.a)!] : []))));
  const dots = net.nodes.map((n, i) => {
    const s = sectionOf(view, n.name);
    const words = linesOf(n.name).map((l, k) => `<text x="${n.x}" y="${(n.y + n.r + 16 + k * 15).toFixed(1)}">${esc(l)}</text>`).join("");
    return `<a href="#r${i}" class="n${i}"><circle cx="${n.x}" cy="${n.y}" r="${n.r}"${s ? ` style="fill:${colourOf(view, s)}"` : ""}/>${words}</a>`;
  });
  const lit = net.nodes.map((_, i) => {
    const on = `.net:has(.n${i}:is(:hover,:focus-visible))`;
    return `${on} a:not(.n${i}${[...near[i]!].map((k) => `,.n${k}`).join("")}){opacity:.2}${on} line:not(.t${i}){opacity:.1}${on} .t${i}{stroke:var(--ink)}`;
  });
  const keys = view.slices.filter((s) => net.nodes.some((n) => sectionOf(view, n.name) === s)).map((s) => `<span><i style="background:${colourOf(view, s)}"></i>${esc(s.short ?? s.title)}</span>`);
  const rows = net.nodes
    .map((n, i) => ({ n, i }))
    .sort((a, b) => a.n.name.localeCompare(b.n.name, view.language))
    .map(({ n, i }) => {
      const ties = strength.relations!.filter((x) => x.a === n.name || x.b === n.name);
      return `<section id="r${i}"><h4>${esc(n.name)}</h4><ul>${ties.map((x) => `<li><a href="${esc(x.page.url)}"><span><b>${esc(x.a === n.name ? x.b : x.a)}</b><small>${esc(x.page.newsroom)}: ${esc(x.page.title)}</small></span><span>${fill(w.pages.together, { n: plural(view.language, x.stories) })}</span></a></li>`).join("")}</ul></section>`;
    });
  return `<section class="strength"><style>${lit.join("")}</style><div class="scroll" tabindex="0" role="group" aria-label="${esc(w.pages.relations)}"><svg class="net" viewBox="0 0 ${net.width} ${net.height}" style="min-width:${Math.round(net.width * 0.8)}px"><g>${lines.join("")}</g>${dots.join("")}</svg></div>
${keys.length ? `<p class="key">${keys.join("")}</p>` : ""}</section>
<section class="strength"><div class="places ties">${rows.join("")}</div></section>`;
}

/** The name of the share image of a page, below the address of the view */
export const cardFile = (page: string) => `${page || "front"}.png`;

/** What a network shows when somebody shares the page */
export function shareTags({ title, line, site, language, address, image }: { title: string; line: string; site?: string; language: string; address?: string; image?: string }): string {
  const locale = { en: "en_US", de: "de_DE", nl: "nl_NL", pt: "pt_BR", et: "et_EE" }[language];
  const tag = (name: string, content?: string) => (content ? `<meta ${name.startsWith("og:") ? "property" : "name"}="${name}" content="${esc(content)}">` : "");
  return [
    tag("og:type", "website"), tag("og:title", title), tag("og:description", line), tag("og:site_name", site), tag("og:locale", locale), tag("og:url", address),
    ...(image ? [tag("og:image", image), tag("og:image:width", "1200"), tag("og:image:height", "630"), tag("og:image:alt", title), tag("twitter:card", "summary_large_image"), tag("twitter:image", image)] : [tag("twitter:card", "summary")]),
    tag("twitter:title", title), tag("twitter:description", line),
  ].filter(Boolean).join("\n");
}

/** What a share image draws for a page: its own data, or only its words */
export interface ViewCard {
  title: string;
  line: string;
  note: string;
  tracks?: Array<{ name: string; times: string; series: number[] }>;
  /** What the "×" of a track compares */
  caption?: string;
  net?: ReturnType<typeof placeRelations>;
  bars?: Array<{ all: number; part: number }>;
}

/** One card for each page of a view, by the same addresses as `renderViewPages` */
export function viewCards(view: ViewPage): Map<string, ViewCard> {
  const w = wordsOf(view.language);
  const p = w.pages;
  const s = view.strength;
  const pick = (names?: string[]) =>
    (s?.tracks ?? [])
      .filter((t) => t.trend !== "few" && t.trend !== "falling" && (names ? t.ratio > 1 && names.includes(t.name) : t.trend === "rising"))
      .slice(0, 3)
      .map((t) => ({ name: t.name, series: t.series, times: timesOf(t, view.language) }));
  const some = (names?: string[]) => (pick(names).length ? { tracks: pick(names), caption: p.inYear } : {});
  const cards = new Map<string, ViewCard>([["", { title: view.title, line: s && pick().length ? w.strength : view.intro, note: "", ...some() }]]);
  if (!view.slices.every((x) => x.id)) return cards;
  for (const x of view.slices) cards.set(x.id!, { title: x.title, line: x.intro ?? view.intro, note: view.title, ...some(x.tracks ?? []) });
  if (s) cards.set("trends", { title: p.trends, line: view.title, note: view.title, ...some() });
  if (s?.relations?.length) cards.set("relations", { title: p.relations, line: view.title, note: view.title, net: placeRelations(s, 1.12) });
  cards.set("sources", {
    title: p.sources,
    line: s?.intake ? `${plural(view.language, s.intake.stories)} ${p.read}` : view.title,
    note: view.title,
    ...(s?.intake ? { bars: s.intake.steps.map((x) => ({ all: x.stories, part: x.scope })) } : {}),
  });
  return cards;
}

/** What the panel read: how much, when, and each newsroom by place, also those with too few stories to count */
function renderIntake(view: ViewPage): string {
  const intake = view.strength?.intake;
  if (!intake) return "";
  const p = wordsOf(view.language).pages;
  const num = (n: number) => plural(view.language, n);
  const top = Math.max(1, ...intake.steps.map((s) => s.stories));
  const bars = intake.steps.map((s) => {
    const label = `${s.from}: ${num(s.stories)} ${p.read}, ${num(s.scope)} ${p.inScope}`;
    return `<div role="img" aria-label="${esc(label)}" title="${esc(label)}" style="height:${((s.stories * 100) / top).toFixed(1)}%"><i style="height:${((s.scope * 100) / Math.max(1, s.stories)).toFixed(1)}%"></i></div>`;
  });
  const places = new Map<string, typeof intake.newsrooms>();
  for (const n of intake.newsrooms) places.set(n.place ?? "", [...(places.get(n.place ?? "") ?? []), n]);
  const groups = [...places].sort(([a], [b]) => a.localeCompare(b)).map(([place, rooms]) =>
    `<section><h4>${esc(place || p.noPlace)} <small>${num(rooms.length)}</small></h4><ul>${rooms
      .sort((a, b) => b.scope - a.scope)
      .map((n) => `<li><a href="https://${esc(n.host)}"><span><b>${esc(n.name)}</b>${n.counted ? "" : `<small>${p.uncounted}</small>`}</span><span>${num(n.scope)}</span></a></li>`)
      .join("")}</ul></section>`);
  return `<section class="strength"><h3>${p.steps}</h3><div class="bars">${bars.join("")}</div><div class="ends"><span>${esc(intake.steps[0]?.from ?? "")}</span><span>${esc(intake.to)}</span></div>
<p class="key"><span><i style="background:var(--dim)"></i>${p.read}</span><span><i style="background:var(--ink)"></i>${p.inScope}</span></p><p style="margin-top:20px">${fill(p.leftOut, { n: num(intake.left_out) })}</p></section>
<section class="strength"><h3>${p.perPlace}</h3><div class="places">${groups.join("")}</div></section>`;
}

/** The sites behind the signals, with how many of their pages are cited */
function renderCited(pages: Array<{ url: string; title: string }>, title: string): string {
  const sites = new Map<string, number>();
  for (const x of pages) sites.set(hostOf(x.url), (sites.get(hostOf(x.url)) ?? 0) + 1);
  const rows = [...sites].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return `<section class="strength"><h3>${title}</h3><div class="places"><ul>${rows.map(([host, n]) => `<li><a href="https://${esc(host)}"><b>${esc(host)}</b><span>${n}</span></a></li>`).join("")}</ul></div></section>`;
}

/**
 * RSS 2.0 XML feed for a view (`.../feeds/<name>/feed.xml`).
 * Emits all signals across slices sorted newest-first, with summary and "Why it matters".
 */
export function renderViewRss(view: ViewPage, { root = "", origin = "" }: { root?: string; origin?: string } = {}): string {
  const w = wordsOf(view.language);
  const paged = view.slices.every((s) => s.id);
  const channelLink = `${origin}${root}`;
  const selfLink = `${origin}${root}/feed.xml`;
  let idx = 0;
  const entries = view.slices.flatMap((s) =>
    s.changes.map((c) => {
      const n = ++idx;
      const itemLink = paged && s.id ? `${origin}${root}/${s.id}#m${n}` : `${origin}${root}#m${n}`;
      const pubDate = Number.isNaN(Date.parse(c.date)) ? "" : new Date(c.date).toUTCString();
      const body = [c.what, `${w.matters}: ${c.matters}`].filter(Boolean).join("\n\n");
      return {
        date: c.date,
        xml: [
          "    <item>",
          `      <title>${esc(c.title)}</title>`,
          `      <link>${esc(itemLink)}</link>`,
          `      <guid isPermaLink="false">${esc(c.signal_id ?? itemLink)}</guid>`,
          pubDate ? `      <pubDate>${esc(pubDate)}</pubDate>` : "",
          `      <category>${esc(s.title)}</category>`,
          `      <description>${esc(body)}</description>`,
          "    </item>",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    }),
  );
  entries.sort((a, b) => b.date.localeCompare(a.date));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${esc(view.title)}</title>`,
    `    <link>${esc(channelLink)}</link>`,
    `    <atom:link href="${esc(selfLink)}" rel="self" type="application/rss+xml" />`,
    `    <description>${esc(view.intro)}</description>`,
    `    <language>${esc(view.language)}</language>`,
    ...entries.map((e) => e.xml),
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
