import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadOrgRepo,
  resolveHomeDir,
  resolveOrgRepoDir,
  resolveOrgsDir,
  triageProposalItem,
} from "@signals-ontology/core";
import { buildOrgGraphPayload as buildOrgGraphPayloadForHome } from "./graph-payload.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");
const PORT = Number(process.env.PORT ?? 4310);
const HOME_DIR = resolveHomeDir(process.env.SIGNALS_HOME);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function listOrgs() {
  const orgsDir = resolveOrgsDir(HOME_DIR);
  if (!fs.existsSync(orgsDir)) return [];
  return fs
    .readdirSync(orgsDir)
    .filter((name) => name.startsWith("org-") && fs.statSync(path.join(orgsDir, name)).isDirectory())
    .sort()
    .map((dirName) => {
      const slug = dirName.replace(/^org-/, "");
      const repoDir = path.join(orgsDir, dirName);
      const snap = loadOrgRepo(repoDir);
      const pendingItems = snap.proposals
        .filter((p) => p.status !== "completed")
        .reduce((sum, p) => sum + p.items.filter((i) => i.triage.status === "pending").length, 0);
      return {
        slug,
        name: snap.org?.name ?? slug,
        url: snap.org?.url ?? "",
        sector: snap.org?.sector ?? "unknown",
        sensitivity_policy: snap.org?.sensitivity_policy ?? "internal_allowed",
        counts: {
          challenges: snap.challenges.length,
          technologies: snap.technologies.length,
          signals: snap.signals.length,
          implications: snap.implications.length,
          pending_triage: pendingItems,
        },
      };
    });
}

function buildOrgGraphPayload(slug: string) {
  return buildOrgGraphPayloadForHome(HOME_DIR, slug);
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
    const pathname = urlObj.pathname;

    if (req.method === "GET" && pathname === "/api/orgs") {
      return sendJson(res, 200, { home_dir: HOME_DIR, orgs: listOrgs() });
    }

    const orgMatch = pathname.match(/^\/api\/orgs\/([a-z0-9-]+)$/);
    if (req.method === "GET" && orgMatch?.[1]) {
      const payload = buildOrgGraphPayload(orgMatch[1]);
      if (!payload) return sendJson(res, 404, { error: "Organization repo not found" });
      return sendJson(res, 200, payload);
    }

    const triageMatch = pathname.match(/^\/api\/orgs\/([a-z0-9-]+)\/triage$/);
    if (req.method === "POST" && triageMatch?.[1]) {
      const slug = triageMatch[1];
      const body = await readJsonBody(req);
      const repoDir = resolveOrgRepoDir(HOME_DIR, slug);
      const result = triageProposalItem(repoDir, String(body.proposalId ?? ""), {
        itemId: String(body.itemId ?? ""),
        action: body.action === "dismiss" ? "dismiss" : "accept",
        actor: String(body.actor ?? process.env.USER ?? "human"),
        reason: typeof body.reason === "string" ? body.reason : undefined,
      });
      return sendJson(res, 200, {
        ok: true,
        commit_sha: result.commitSha,
        proposal: result.proposal,
        graph: buildOrgGraphPayload(slug),
      });
    }

    const measureMatch = pathname.match(/^\/api\/orgs\/([a-z0-9-]+)\/measures$/);
    if (req.method === "POST" && measureMatch?.[1]) {
      const slug = measureMatch[1];
      const body = await readJsonBody(req);
      const repoDir = resolveOrgRepoDir(HOME_DIR, slug);
      const entry = {
        metric: String(body.metric ?? "custom"),
        label: String(body.label ?? body.metric ?? "Metric"),
        value: body.value === null ? null : Number(body.value ?? 0),
        status: body.value === null ? "needs_baseline" : "actual",
        unit: String(body.unit ?? ""),
        node_id: typeof body.node_id === "string" ? body.node_id : undefined,
        as_of: new Date().toISOString().slice(0, 10),
        source: "manual",
        note: typeof body.note === "string" ? body.note : undefined,
      };
      fs.appendFileSync(path.join(repoDir, "measures.jsonl"), `${JSON.stringify(entry)}\n`, "utf8");
      return sendJson(res, 200, { ok: true, entry, graph: buildOrgGraphPayload(slug) });
    }

    // Static files & SPA path-routing fallback (/northport, /northport/radial, /northport/node/...)
    const assetMatch = pathname.match(/\/(assets\/[^/]+)$/);
    const relPath = assetMatch?.[1]
      ? assetMatch[1]
      : pathname === "/"
        ? "index.html"
        : pathname.replace(/^\/+/, "");
    let filePath = path.join(PUBLIC_DIR, relPath);
    if (
      !filePath.startsWith(PUBLIC_DIR) ||
      !fs.existsSync(filePath) ||
      fs.statSync(filePath).isDirectory()
    ) {
      if (req.method === "GET" && !path.extname(pathname)) {
        filePath = path.join(PUBLIC_DIR, "index.html");
      } else {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

const HOST = process.env.HOST ?? "127.0.0.1";
server.listen(PORT, HOST, () => {
  console.log(`signals-ontology web running at http://${HOST}:${PORT} (home: ${HOME_DIR})`);
});
