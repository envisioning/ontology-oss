import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import {
  type AuditEntry,
  AuditEntrySchema,
  type Challenge,
  ChallengeSchema,
  type CompetencyQuestionsFile,
  CompetencyQuestionsFileSchema,
  type Implication,
  ImplicationSchema,
  type Organization,
  OrganizationSchema,
  type Proposal,
  ProposalSchema,
  type RejectionEntry,
  RejectionEntrySchema,
  type Signal,
  SignalSchema,
  type Theme,
  ThemeSchema,
  type TechnologyRef,
  TechnologyRefSchema,
} from "./schemas.js";

export const ORG_SUBDIRS = [
  "challenges",
  "technologies",
  "signals",
  "themes",
  "implications",
  "proposals",
] as const;

export const DEFAULT_COMPETENCY_QUESTIONS: CompetencyQuestionsFile = {
  questions: [
    {
      id: "cq-001",
      category: "compliance_risk",
      question:
        "Which emerging technologies pose a 12-36 month compliance, security, or regulatory risk to our core operations?",
      required_entities: ["challenge", "technology", "signal", "implication"],
      min_verified_signals: 1,
      max_signal_age_days: 180,
    },
    {
      id: "cq-002",
      category: "opportunity",
      question:
        "Which non-obvious emerging technologies could unlock meaningful advantage on our priority challenges?",
      required_entities: ["challenge", "technology", "signal", "implication"],
      min_verified_signals: 1,
      max_signal_age_days: 180,
    },
  ],
};

function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function initOrgRepo(repoDir: string, org?: Organization): void {
  fs.mkdirSync(repoDir, { recursive: true });
  for (const sub of ORG_SUBDIRS) {
    fs.mkdirSync(path.join(repoDir, sub), { recursive: true });
  }

  const cqPath = path.join(repoDir, "competency-questions.yaml");
  if (!fs.existsSync(cqPath)) {
    fs.writeFileSync(cqPath, YAML.stringify(DEFAULT_COMPETENCY_QUESTIONS), "utf8");
  }

  const rejPath = path.join(repoDir, "rejections.jsonl");
  if (!fs.existsSync(rejPath)) fs.writeFileSync(rejPath, "", "utf8");

  const auditPath = path.join(repoDir, "audit.jsonl");
  if (!fs.existsSync(auditPath)) fs.writeFileSync(auditPath, "", "utf8");

  if (org) {
    fs.writeFileSync(path.join(repoDir, "org.json"), `${JSON.stringify(org, null, 2)}\n`, "utf8");
  }

  if (!fs.existsSync(path.join(repoDir, ".git"))) {
    runGit(repoDir, ["init", "-b", "main"]);
    runGit(repoDir, ["config", "user.name", "signals-ontology"]);
    runGit(repoDir, ["config", "user.email", "signals-ontology@local"]);
    runGit(repoDir, ["add", "."]);
    runGit(repoDir, ["commit", "-m", "chore: initialize organization ontology repo"]);
  }
}

export function commitRepoChanges(
  repoDir: string,
  message: string,
  trailers: Record<string, string | undefined> = {},
): string | null {
  runGit(repoDir, ["add", "."]);
  const status = runGit(repoDir, ["status", "--porcelain"]);
  if (!status) return null;

  const trailerLines = Object.entries(trailers)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}: ${v}`);
  const fullMessage =
    trailerLines.length > 0 ? `${message}\n\n${trailerLines.join("\n")}` : message;

  runGit(repoDir, ["commit", "-m", fullMessage]);
  return runGit(repoDir, ["rev-parse", "--short", "HEAD"]);
}

function readJsonFiles<T>(dir: string, parse: (raw: unknown) => T): T[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
      return parse(raw);
    });
}

function readJsonl<T>(filePath: string, parse: (raw: unknown) => T): T[] {
  if (!fs.existsSync(filePath)) return [];
  const text = fs.readFileSync(filePath, "utf8").trim();
  if (!text) return [];
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => parse(JSON.parse(line)));
}

export interface OrgRepoSnapshot {
  org: Organization | null;
  challenges: Challenge[];
  technologies: TechnologyRef[];
  signals: Signal[];
  themes: Theme[];
  implications: Implication[];
  proposals: Proposal[];
  competencyQuestions: CompetencyQuestionsFile;
  rejections: RejectionEntry[];
  audit: AuditEntry[];
}

export function loadOrgRepo(repoDir: string): OrgRepoSnapshot {
  const orgPath = path.join(repoDir, "org.json");
  const org = fs.existsSync(orgPath)
    ? OrganizationSchema.parse(JSON.parse(fs.readFileSync(orgPath, "utf8")))
    : null;

  const cqPath = path.join(repoDir, "competency-questions.yaml");
  const competencyQuestions = fs.existsSync(cqPath)
    ? CompetencyQuestionsFileSchema.parse(YAML.parse(fs.readFileSync(cqPath, "utf8")))
    : { questions: [] };

  return {
    org,
    challenges: readJsonFiles(path.join(repoDir, "challenges"), (r) => ChallengeSchema.parse(r)),
    technologies: readJsonFiles(path.join(repoDir, "technologies"), (r) =>
      TechnologyRefSchema.parse(r),
    ),
    signals: readJsonFiles(path.join(repoDir, "signals"), (r) => SignalSchema.parse(r)),
    themes: readJsonFiles(path.join(repoDir, "themes"), (r) => ThemeSchema.parse(r)),
    implications: readJsonFiles(path.join(repoDir, "implications"), (r) =>
      ImplicationSchema.parse(r),
    ),
    proposals: readJsonFiles(path.join(repoDir, "proposals"), (r) => ProposalSchema.parse(r)),
    competencyQuestions,
    rejections: readJsonl(path.join(repoDir, "rejections.jsonl"), (r) =>
      RejectionEntrySchema.parse(r),
    ),
    audit: readJsonl(path.join(repoDir, "audit.jsonl"), (r) => AuditEntrySchema.parse(r)),
  };
}

export function appendRejection(repoDir: string, entry: RejectionEntry): void {
  const valid = RejectionEntrySchema.parse(entry);
  fs.appendFileSync(path.join(repoDir, "rejections.jsonl"), `${JSON.stringify(valid)}\n`, "utf8");
}

export function appendAudit(repoDir: string, entry: AuditEntry): void {
  const valid = AuditEntrySchema.parse(entry);
  fs.appendFileSync(path.join(repoDir, "audit.jsonl"), `${JSON.stringify(valid)}\n`, "utf8");
}

export function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}
