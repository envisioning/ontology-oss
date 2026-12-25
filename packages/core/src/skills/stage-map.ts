import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import { PanelSchema, panelFile } from "../panel.js";
import { resolveHomeDir, resolveOrgRepoDir } from "../paths.js";
import { stageProposal } from "../proposal.js";
import { loadTechRegistry } from "../registry.js";
import { commitRepoChanges, initOrgRepo, writeJsonFile } from "../repo.js";
import { addSightings } from "../sightings.js";
import {
  BriefSchema,
  ViewSchema,
  CompetencyQuestionsFileSchema,
  MeasureSchema,
  ProposalSchema,
  SightingSchema,
  UpcomingSchema,
} from "../schemas.js";

/**
 * One file with a whole first map, or an addition to one: proposals for a person to triage, and the
 * files beside them that are not triaged item by item.
 */
export const MapPayloadSchema = z
  .object({
    message: z.string().min(1),
    proposals: z.array(ProposalSchema).default([]),
    questions: CompetencyQuestionsFileSchema.shape.questions.optional(),
    watchlists: z.array(z.record(z.unknown())).optional(),
    measures: z.array(MeasureSchema).optional(),
    upcoming: z.array(UpcomingSchema).optional(),
    briefs: z.array(BriefSchema).optional(),
    views: z.array(ViewSchema).optional(),
    sightings: z.array(SightingSchema).optional(),
    /** The newsrooms and the tracks that measure strength (`panel/panel.json`) */
    panel: PanelSchema.optional(),
    /** { "pt": { "text as written": "translation" } } */
    translations: z.record(z.string().regex(/^[a-z]{2}$/), z.record(z.string().min(1))).optional(),
    /** Words that no edition for a reader outside our team may hold: people, prices, code names */
    never_show: z.array(z.string().min(2)).optional(),
  })
  .strict();
export type MapPayload = z.infer<typeof MapPayloadSchema>;

/** Stages the payload in the org's repo, which it creates when there is none. Accepts nothing. */
export function runStageMap(options: { orgSlug: string; payload: unknown; homeDir?: string }): {
  repo_dir: string;
  created: boolean;
  proposals: Array<{ id: string; items: number }>;
  commit: string | null;
} {
  const homeDir = resolveHomeDir(options.homeDir);
  const payload = MapPayloadSchema.parse(options.payload);
  const registry = loadTechRegistry(homeDir);
  if (!registry) throw new Error("No technology registry. Run: pnpm cli export-registry");
  const dir = resolveOrgRepoDir(homeDir, options.orgSlug);
  const created = !fs.existsSync(path.join(dir, ".git"));
  for (const p of payload.proposals) {
    if (fs.existsSync(path.join(dir, "proposals", `${p.id}.json`))) {
      throw new Error(`Proposal ${p.id} is there already. A second read of the same map gets its own id.`);
    }
  }
  if (created) initOrgRepo(dir);

  const proposals = payload.proposals.map((p) => {
    const staged = stageProposal(dir, p, registry);
    return { id: p.id, items: staged.proposal.items.length };
  });
  if (payload.questions?.length) {
    fs.writeFileSync(path.join(dir, "competency-questions.yaml"), YAML.stringify({ questions: payload.questions }));
  }
  if (payload.watchlists?.length) {
    fs.writeFileSync(
      path.join(dir, "watchlists.yaml"),
      YAML.stringify({ watchlists: payload.watchlists }, { aliasDuplicateObjects: false }),
    );
  }
  if (payload.measures?.length) {
    fs.appendFileSync(
      path.join(dir, "measures.jsonl"),
      `${payload.measures.map((m) => JSON.stringify(m)).join("\n")}\n`,
    );
  }
  for (const u of payload.upcoming ?? []) writeJsonFile(path.join(dir, "upcoming", `${u.id}.json`), u);
  for (const b of payload.briefs ?? []) {
    const file = path.join(dir, "briefs", `${b.id}.json`);
    const before = fs.existsSync(file) ? BriefSchema.parse(JSON.parse(fs.readFileSync(file, "utf8"))) : null;
    if (before && before.status !== "draft") throw new Error(`Brief ${b.id} is ${before.status}. Write a new one.`);
    if (b.status !== "draft") throw new Error(`Brief ${b.id}: a new brief is a draft until a person approves it.`);
    writeJsonFile(file, b);
  }
  for (const v of payload.views ?? []) {
    if (v.status !== "draft") throw new Error(`View ${v.id}: a view is a draft until a person releases it.`);
    const file = path.join(dir, "views", `${v.id}.json`);
    if (fs.existsSync(file) && ViewSchema.parse(JSON.parse(fs.readFileSync(file, "utf8"))).status === "released") {
      throw new Error(`View ${v.id} is released. Staging it would take it offline.`);
    }
    writeJsonFile(file, v);
  }
  addSightings(dir, payload.sightings ?? []);
  if (payload.panel) writeJsonFile(panelFile(dir), payload.panel);
  for (const [lang, words] of Object.entries(payload.translations ?? {})) {
    const file = path.join(dir, "translations", `${lang}.json`);
    const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    writeJsonFile(file, { ...before, ...words });
  }
  if (payload.never_show?.length) {
    const file = path.join(dir, "never-show.txt");
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
    const words = [...new Set([...before, ...payload.never_show].map((w) => w.trim()).filter(Boolean))];
    fs.writeFileSync(file, `${words.join("\n")}\n`);
  }
  return { repo_dir: dir, created, proposals, commit: commitRepoChanges(dir, payload.message) };
}
