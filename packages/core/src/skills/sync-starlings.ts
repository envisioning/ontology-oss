import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir, resolveOrgRepoDir } from "../paths.js";
import { commitRepoChanges, initOrgRepo, writeJsonFile } from "../repo.js";
import { callMcpTool, normalizeStarlingsLive, SIGNALS_MRR, signalsMrr, type StarlingsLiveSnapshot, stripMeetings } from "./starlings-live.js";

export type { StarlingsLiveSnapshot } from "./starlings-live.js";

export interface SyncStarlingsOptions {
  orgSlug: string;
  homeDir?: string;
  repoDir?: string;
  fromDir?: string;
  /** The ontology Worker's read of Starlings (`POST /internal/<slug>/starlings`), with ONTOLOGY_SYNC_TOKEN */
  fromUrl?: string;
  mcpUrl?: string;
  mcpToken?: string;
  /** The workspace in the browser. Taken from `mcpUrl` when left out. */
  starlingsHome?: string;
  publishLabs?: boolean;
  dryRun?: boolean;
  push?: boolean;
}


export interface SyncStarlingsResult {
  orgSlug: string;
  repoDir: string;
  source: "mcp" | "local_dir" | "worker";
  companyMapPath: string;
  starlingsLivePath: string;
  activeLicensesCount: number;
  openOffersCount: number;
  changed: boolean;
  committed: boolean;
  commitSha: string | null;
  pushed: boolean;
  dryRun: boolean;
}


/** Nothing but the time of the sync differs */
function sameRecords(filePath: string, next: StarlingsLiveSnapshot): boolean {
  if (!fs.existsSync(filePath)) return false;
  const now = JSON.parse(fs.readFileSync(filePath, "utf8")) as StarlingsLiveSnapshot;
  return JSON.stringify({ ...now, synced_at: "" }) === JSON.stringify({ ...next, synced_at: "" }) &&
    now.synced_at?.slice(0, 10) === next.synced_at.slice(0, 10);
}

/**
 * `measures.jsonl` with the monthly MRR as the licences have it now, so a corrected date corrects its months.
 * Every other measure stays as it is. Null when there is nothing to write.
 */
function measuresWithMrr(filePath: string, licensesRaw: unknown, today: string): string | null {
  const mrr = signalsMrr(licensesRaw, today);
  if (mrr.length === 0) return null;
  const now = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const others = now.split("\n").filter((line) => line.trim() && JSON.parse(line).metric !== SIGNALS_MRR);
  const next = `${[...others, ...mrr.map((row) => JSON.stringify(row))].join("\n")}\n`;
  return next === now ? null : next;
}

function readLocalJson(dir: string, fileName: string): unknown {
  const filePath = path.join(dir, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required Starlings dump file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}


function fileMatchesJson(filePath: string, data: unknown): boolean {
  if (!fs.existsSync(filePath)) return false;
  const expected = `${JSON.stringify(data, null, 2)}\n`;
  const actual = fs.readFileSync(filePath, "utf8");
  return actual === expected;
}

export async function runSyncStarlingsSkill(
  options: SyncStarlingsOptions,
): Promise<SyncStarlingsResult> {
  const homeDir = resolveHomeDir(options.homeDir);
  const repoDir = options.repoDir ?? resolveOrgRepoDir(homeDir, options.orgSlug);
  const mcpUrl = options.mcpUrl ?? process.env.STARLINGS_MCP_URL;
  const mcpToken = options.mcpToken ?? process.env.STARLINGS_API_TOKEN;
  const dryRun = Boolean(options.dryRun);

  let source: "mcp" | "local_dir" | "worker";
  let workerHome: string | null = null;
  let companyMapRaw: unknown;
  let licensesRaw: unknown;
  let offersRaw: unknown;
  let funnelRaw: unknown;

  if (options.fromDir) {
    source = "local_dir";
    const dir = path.resolve(options.fromDir);
    companyMapRaw = readLocalJson(dir, "company-map.json");
    licensesRaw = readLocalJson(dir, "licenses.json");
    offersRaw = readLocalJson(dir, "offers.json");
    funnelRaw = readLocalJson(dir, "funnel.json");
  } else if (options.fromUrl) {
    source = "worker";
    const token = process.env.ONTOLOGY_SYNC_TOKEN;
    if (!token) throw new Error("sync-starlings --from-url needs ONTOLOGY_SYNC_TOKEN in the environment.");
    const res = await fetch(options.fromUrl, { method: "POST", headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`The ontology Worker answered ${res.status} for ${options.fromUrl}`);
    const raw = (await res.json()) as { home?: string; company_map: unknown; licenses: unknown; offers: unknown; funnel: unknown };
    workerHome = raw.home ?? null;
    companyMapRaw = raw.company_map;
    licensesRaw = raw.licenses;
    offersRaw = raw.offers;
    funnelRaw = raw.funnel;
  } else if (mcpUrl) {
    source = "mcp";
    [companyMapRaw, licensesRaw, offersRaw, funnelRaw] = await Promise.all([
      callMcpTool(mcpUrl, mcpToken, "company_map", {}, 1),
      callMcpTool(mcpUrl, mcpToken, "license_list", { limit: 100 }, 2),
      callMcpTool(mcpUrl, mcpToken, "offer_list", { limit: 100 }, 3),
      callMcpTool(mcpUrl, mcpToken, "signals_funnel", {}, 4),
    ]);
  } else {
    throw new Error(
      "sync-starlings requires --from-dir <dir>, --from-url <url> or --mcp-url <url> (or STARLINGS_MCP_URL env var).",
    );
  }

  const companyMap = stripMeetings(companyMapRaw);
  const starlingsLive = normalizeStarlingsLive(
    options.starlingsHome ?? workerHome ?? (mcpUrl ? new URL(mcpUrl).origin : null),
    companyMap,
    licensesRaw,
    offersRaw,
    funnelRaw,
  );

  const companyMapPath = path.join(repoDir, "company-map.json");
  const starlingsLivePath = path.join(repoDir, "starlings-live.json");

  const measuresPath = path.join(repoDir, "measures.jsonl");
  const measures = measuresWithMrr(measuresPath, licensesRaw, starlingsLive.synced_at.slice(0, 10));

  if (dryRun) {
    const unchanged =
      measures === null &&
      fileMatchesJson(companyMapPath, companyMap) &&
      sameRecords(starlingsLivePath, starlingsLive);
    return {
      orgSlug: options.orgSlug,
      repoDir,
      source,
      companyMapPath,
      starlingsLivePath,
      activeLicensesCount: starlingsLive.licenses.length,
      openOffersCount: starlingsLive.open_offers.length,
      changed: !unchanged,
      committed: false,
      commitSha: null,
      pushed: false,
      dryRun: true,
    };
  }

  if (!fs.existsSync(path.join(repoDir, ".git"))) {
    initOrgRepo(repoDir);
  }

  writeJsonFile(companyMapPath, companyMap);
  if (!sameRecords(starlingsLivePath, starlingsLive)) writeJsonFile(starlingsLivePath, starlingsLive);

  if (measures !== null) fs.writeFileSync(measuresPath, measures, "utf8");

  const status = execFileSync("git", ["status", "--porcelain"], {
    cwd: repoDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

  if (!status) {
    return {
      orgSlug: options.orgSlug,
      repoDir,
      source,
      companyMapPath,
      starlingsLivePath,
      activeLicensesCount: starlingsLive.licenses.length,
      openOffersCount: starlingsLive.open_offers.length,
      changed: false,
      committed: false,
      commitSha: null,
      pushed: false,
      dryRun: false,
    };
  }

  const commitSha = commitRepoChanges(repoDir, "Sync from Starlings", {
    Actor: "sync-starlings",
  });

  let pushed = false;
  if (options.push && commitSha) {
    execFileSync("git", ["push"], {
      cwd: repoDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    pushed = true;
  }

  return {
    orgSlug: options.orgSlug,
    repoDir,
    source,
    companyMapPath,
    starlingsLivePath,
    activeLicensesCount: starlingsLive.licenses.length,
    openOffersCount: starlingsLive.open_offers.length,
    changed: true,
    committed: Boolean(commitSha),
    commitSha,
    pushed,
    dryRun: false,
  };
}
