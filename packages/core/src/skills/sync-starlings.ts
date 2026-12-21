import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveHomeDir, resolveOrgRepoDir } from "../paths.js";
import { commitRepoChanges, initOrgRepo, writeJsonFile } from "../repo.js";

export interface SyncStarlingsOptions {
  orgSlug: string;
  homeDir?: string;
  repoDir?: string;
  fromDir?: string;
  mcpUrl?: string;
  mcpToken?: string;
  /** The workspace in the browser. Taken from `mcpUrl` when left out. */
  starlingsHome?: string;
  publishLabs?: boolean;
  dryRun?: boolean;
  push?: boolean;
}

/** What the map keeps of a licence, an offer and a lead. The app reads exactly this. */
export interface StarlingsLiveSnapshot {
  /** The day of the records. Everything the app says about time counts from it. */
  synced_at: string;
  /** Where the records live: "https://example.starlings.work". Links to act on a record start here. */
  home: string | null;
  licenses: Array<{
    id: string;
    subject_id: string | null;
    lead_id: string | null;
    subject_title: string;
    client_name: string;
    product: string;
    /** What the client bought: an offering on the map. Null when nobody named one. */
    offering: { id: string; title: string } | null;
    start_date: string | null;
    ends_at: string | null;
    amount: number | null;
    currency: string;
    note: string | null;
  }>;
  open_offers: Array<{
    id: string;
    subject_id: string | null;
    lead_id: string | null;
    title: string;
    subject_title: string;
    status: string;
    raw_status: string;
    currency: string;
    total: number | null;
    valid_until: string | null;
    updated_at: string | null;
  }>;
  leads: Array<{
    id: string;
    subject_id: string | null;
    title: string;
    client_name: string;
    stage: string;
    category: string;
    motion: string | null;
    channel: string | null;
    owner: string | null;
    next_step: string | null;
    next_step_due: string | null;
    last_activity: string | null;
    /** Why it is stuck, by the rule of Starlings (`leadStuck`); empty when it moves */
    stuck: string[];
  }>;
  upcoming_meetings: never[];
  funnel: {
    pipeline_id: string;
    pipeline_label: string;
    total_leads: number;
    channels_count: number;
    offering_uses: number;
    /** What this pipeline sells */
    offering: { id: string; title: string } | null;
    /** In the order of the pipeline */
    stages: Record<string, number>;
  } | null;
}

export interface SyncStarlingsResult {
  orgSlug: string;
  repoDir: string;
  source: "mcp" | "local_dir";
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

const CLOSED_OFFER_STATUSES = new Set([
  "closed",
  "won",
  "lost",
  "rejected",
  "cancelled",
  "canceled",
  "archived",
  "declined",
]);

const INACTIVE_LICENSE_STATUSES = new Set([
  "inactive",
  "expired",
  "cancelled",
  "canceled",
  "revoked",
  "terminated",
]);

const FORBIDDEN_MEETING_KEYS = new Set([
  "meetings",
  "personal_meetings",
  "personalMeetings",
  "calendar",
  "calendar_events",
  "calendarEvents",
]);

function stripMeetings<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripMeetings(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_MEETING_KEYS.has(k)) continue;
      out[k] = stripMeetings(v);
    }
    return out as T;
  }
  return value;
}

function extractRows(raw: unknown, preferredKeys: string[]): Record<string, unknown>[] {
  if (Array.isArray(raw)) {
    return raw.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"));
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const key of [...preferredKeys, "items", "data", "rows", "results"]) {
      const candidate = obj[key];
      if (Array.isArray(candidate)) {
        return candidate.filter((r): r is Record<string, unknown> =>
          Boolean(r && typeof r === "object"),
        );
      }
    }
  }
  return [];
}

function isTestOffer(row: Record<string, unknown>): boolean {
  if (row.is_test === true || row.test === true) return true;
  const fieldsToCheck = [
    row.title,
    row.name,
    row.company,
    row.company_name,
    row.client,
    row.organization,
    row.slug,
    row.email,
    row.contact_email,
  ];
  for (const field of fieldsToCheck) {
    if (typeof field !== "string") continue;
    if (/\btest\b/i.test(field) || /test@/i.test(field) || /^\[?test\]?/i.test(field.trim())) {
      return true;
    }
  }
  return false;
}

function isOpenOffer(row: Record<string, unknown>): boolean {
  if (row.open === false || row.is_open === false) return false;
  if (typeof row.status === "string") {
    if (CLOSED_OFFER_STATUSES.has(row.status.toLowerCase().trim())) return false;
  }
  if (typeof row.stage === "string") {
    if (CLOSED_OFFER_STATUSES.has(row.stage.toLowerCase().trim())) return false;
  }
  return true;
}

function isActiveLicense(row: Record<string, unknown>): boolean {
  if (row.active === false || row.is_active === false) return false;
  if (typeof row.status === "string") {
    if (INACTIVE_LICENSE_STATUSES.has(row.status.toLowerCase().trim())) return false;
  }
  return true;
}

type Row = Record<string, unknown>;

/** The first of these fields that holds a text */
function text(row: Row, ...keys: string[]): string | null {
  for (const key of keys) {
    const v = row[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

function amount(row: Row, ...keys: string[]): number | null {
  for (const key of keys) {
    const v = row[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

/** A date as a day, from a day, a timestamp or milliseconds */
function day(value: unknown): string | null {
  if (typeof value === "number") return new Date(value).toISOString().slice(0, 10);
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

/** A short remark about the deal, such as "Renewal in progress, not signed". Longer notes stay in Starlings. */
const NOTE_LENGTH = 240;

const byText = (key: string) => (a: object, b: object) =>
  String((a as Row)[key] ?? "\uffff").localeCompare(String((b as Row)[key] ?? "\uffff"));

function normalizeStarlingsLive(
  home: string | null,
  companyMap: unknown,
  licensesRaw: unknown,
  offersRaw: unknown,
  funnelRaw: unknown,
): StarlingsLiveSnapshot {
  const lastYear = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const offerings = new Map(
    extractRows(companyMap, ["nodes"])
      .filter((n) => n.class === "offering")
      .map((n) => [String(n.id), text(n, "title") ?? String(n.id)]),
  );
  const licenses = extractRows(licensesRaw, ["licenses"])
    .filter((row) => isActiveLicense(row) && !isTestOffer(row))
    .map((row) => {
      const client = text(row, "client_name", "organization_name", "client") ?? "";
      // Imported notes start with "client." or are only that; the row already shows the name.
      const said = text(row, "note", "notes") ?? "";
      const [first = "", ...rest] = said.split(". ");
      const isNamed = first.toLowerCase() === client.toLowerCase();
      const note = (isNamed ? rest.join(". ") : said) || null;
      const offeringId = text(row, "offering_node");
      const offeringTitle = offeringId && offerings.get(offeringId);
      return {
        id: String(row.id),
        subject_id: text(row, "subject_id", "organization_id"),
        lead_id: text(row, "lead_id"),
        subject_title: text(row, "subject_title", "organization_name", "client") ?? client,
        client_name: client,
        product: text(row, "product") ?? "other",
        offering: offeringId && offeringTitle ? { id: offeringId, title: offeringTitle } : null,
        start_date: day(row.start_date),
        ends_at: day(row.ends_at ?? row.renewal_date ?? row.end_date),
        amount: amount(row, "amount", "amount_eur"),
        currency: text(row, "currency") ?? "EUR",
        note: note && note.length <= NOTE_LENGTH ? note : null,
      };
    })
    .sort(byText("id"))
    .sort(byText("ends_at"));

  const openOffers = extractRows(offersRaw, ["offers"])
    .map((row): Row => ({ ...row, status: text(row, "shown_status", "status") ?? "draft", raw_status: text(row, "raw_status", "status") }))
    .filter((row) => isOpenOffer(row) && row.status !== "accepted" && !isTestOffer(row))
    .map((row) => ({
      id: String(row.id),
      subject_id: text(row, "subject_id", "organization_id"),
      lead_id: text(row, "lead_id"),
      title: text(row, "title", "lead_title", "name") ?? "Offer",
      subject_title: text(row, "subject_title", "organization_name", "client") ?? "",
      status: String(row.status),
      raw_status: String(row.raw_status ?? row.status),
      currency: text(row, "currency") ?? "EUR",
      total: amount(row, "total", "total_amount", "value_eur"),
      valid_until: day(row.valid_until),
      updated_at: day(row.updated_at ?? row.created_at),
    }))
    // What ran out long ago says nothing about now.
    .filter((o) => (o.valid_until ?? o.updated_at ?? lastYear) >= lastYear)
    .sort(byText("id"));

  const funnel = funnelRaw && typeof funnelRaw === "object" ? (funnelRaw as Row) : {};
  const leads = extractRows(funnel, ["leads"]).map((row) => {
    const step = (row.next_step ?? null) as Row | null;
    return {
      id: String(row.id),
      subject_id: text(row, "organization_id"),
      title: text(row, "title") ?? "Lead",
      client_name: text(row, "organization", "title") ?? "",
      stage: text(row, "stage") ?? "",
      category: text(row, "category") ?? "open",
      motion: text(row, "motion"),
      channel: text(row, "channel"),
      owner: text(row, "responsible"),
      next_step: step && text(step, "title"),
      next_step_due: step && day(step.due_at),
      last_activity: day(row.last_activity_at),
      stuck: Array.isArray(row.stuck) ? row.stuck.map(String) : [],
    };
  });
  const pipeline = (funnel.pipeline ?? null) as Row | null;
  const sells = (funnel.offering ?? {}) as Row;
  const sellsId = text(sells, "id");
  const stages = extractRows(pipeline ?? {}, ["stages"]).map((s) => text(s, "label") ?? "");

  return {
    synced_at: new Date().toISOString(),
    home,
    licenses,
    open_offers: openOffers,
    leads: leads.sort(byText("id")),
    upcoming_meetings: [],
    funnel: pipeline && {
      pipeline_id: text(pipeline, "id") ?? "",
      pipeline_label: text(pipeline, "label") ?? "",
      total_leads: leads.length,
      channels_count: extractRows(funnel, ["channels"]).length,
      offering: sellsId ? { id: sellsId, title: text(sells, "title") ?? sellsId } : null,
      offering_uses: amount((funnel.offering ?? {}) as Row, "uses") ?? 0,
      stages: Object.fromEntries(stages.map((s) => [s, leads.filter((l) => l.stage === s).length]).filter(([, n]) => n)),
    },
  };
}

/** Nothing but the time of the sync differs */
function sameRecords(filePath: string, next: StarlingsLiveSnapshot): boolean {
  if (!fs.existsSync(filePath)) return false;
  const now = JSON.parse(fs.readFileSync(filePath, "utf8")) as StarlingsLiveSnapshot;
  return JSON.stringify({ ...now, synced_at: "" }) === JSON.stringify({ ...next, synced_at: "" }) &&
    now.synced_at?.slice(0, 10) === next.synced_at.slice(0, 10);
}

function readLocalJson(dir: string, fileName: string): unknown {
  const filePath = path.join(dir, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required Starlings dump file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

async function callMcpTool(
  mcpUrl: string,
  mcpToken: string | undefined,
  toolName: string,
  args: Record<string, unknown>,
  requestId: number,
): Promise<unknown> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  if (mcpToken) {
    headers.authorization = `Bearer ${mcpToken}`;
  }

  const res = await fetch(mcpUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: requestId,
      method: "tools/call",
      params: {
        name: toolName,
        arguments: args,
      },
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`MCP tool '${toolName}' failed (${res.status}): ${body.slice(0, 300)}`);
  }

  const rawText = await res.text();
  let rpcPayload: Record<string, unknown>;
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream") || rawText.trimStart().startsWith("data:")) {
    const dataLines = rawText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter((line) => line.length > 0 && line !== "[DONE]");
    const lastData = dataLines[dataLines.length - 1];
    if (!lastData) {
      throw new Error(`MCP tool '${toolName}' returned empty event stream`);
    }
    rpcPayload = JSON.parse(lastData) as Record<string, unknown>;
  } else {
    rpcPayload = JSON.parse(rawText) as Record<string, unknown>;
  }

  if (rpcPayload.error) {
    throw new Error(`MCP tool '${toolName}' RPC error: ${JSON.stringify(rpcPayload.error)}`);
  }

  const result = rpcPayload.result as Record<string, unknown> | undefined;
  if (!result) return {};

  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }

  const content = result.content;
  if (Array.isArray(content)) {
    const textPart = content.find(
      (c): c is { type: string; text: string } =>
        Boolean(c && typeof c === "object" && "text" in c && typeof c.text === "string"),
    );
    if (textPart) {
      try {
        return JSON.parse(textPart.text);
      } catch {
        return { text: textPart.text };
      }
    }
  }

  return result;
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

  let source: "mcp" | "local_dir";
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
  } else if (mcpUrl) {
    source = "mcp";
    [companyMapRaw, licensesRaw, offersRaw, funnelRaw] = await Promise.all([
      callMcpTool(mcpUrl, mcpToken, "company_map", {}, 1),
      callMcpTool(mcpUrl, mcpToken, "license_list", { active: true, limit: 100 }, 2),
      callMcpTool(mcpUrl, mcpToken, "offer_list", { limit: 100 }, 3),
      callMcpTool(mcpUrl, mcpToken, "signals_funnel", {}, 4),
    ]);
  } else {
    throw new Error(
      "sync-starlings requires either --from-dir <dir> or --mcp-url <url> (or STARLINGS_MCP_URL env var).",
    );
  }

  const companyMap = stripMeetings(companyMapRaw);
  const starlingsLive = normalizeStarlingsLive(
    options.starlingsHome ?? (mcpUrl ? new URL(mcpUrl).origin : null),
    companyMap,
    licensesRaw,
    offersRaw,
    funnelRaw,
  );

  const companyMapPath = path.join(repoDir, "company-map.json");
  const starlingsLivePath = path.join(repoDir, "starlings-live.json");

  if (dryRun) {
    const unchanged =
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
