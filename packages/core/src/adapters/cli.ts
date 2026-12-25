import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { type AdapterRequest, type AdapterResult, extractJsonObject } from "./index.js";

const execFileAsync = promisify(execFile);

const EXTRA_BIN_DIRS = [
  path.join(os.homedir(), ".local", "bin"),
  "/opt/homebrew/bin",
  "/usr/local/bin",
];

function findBinary(name: string): string | null {
  try {
    return execFileSync("which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .trim()
      .split("\n")[0] || null;
  } catch {
    for (const dir of EXTRA_BIN_DIRS) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  }
}

function getBinaryVersion(binaryPath: string): string {
  try {
    const out = execFileSync(binaryPath, ["--version"], {
      encoding: "utf8",
      timeout: 5000,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    return out.split("\n")[0] || "installed";
  } catch {
    return "installed";
  }
}

/**
 * Invokes local subscription CLIs (claude, codex, gemini, agy) as headless subprocesses
 * so pilot runs spend existing subscriptions with zero incremental external API cost.
 *
 * Mirrors Vox Silici's closed-book-by-default invariant: web tools are disabled unless
 * `request.allowWeb === true`.
 */
export async function runCliAdapter(request: AdapterRequest): Promise<AdapterResult> {
  const start = Date.now();
  const { provider, model } = request.spec;
  const bin = findBinary(provider);

  if (!bin) {
    return {
      ok: false,
      rawText: "",
      json: null,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion: "missing",
      webSearchRequests: null,
      error: `Local CLI '${provider}' not found on PATH. Install it or use --model mock:claude / an API key provider.`,
    };
  }

  const cliVersion = getBinaryVersion(bin);
  // claude has a flag for it, which also keeps its own long instructions out of the call.
  const fullPrompt = request.systemPrompt && provider !== "claude"
    ? `${request.systemPrompt}\n\n---\n\n${request.prompt}`
    : request.prompt;

  const args: string[] = [];
  if (provider === "claude") {
    args.push("-p", fullPrompt, "--output-format", "json");
    // Load nothing the prompt does not use: no MCP servers, settings, skills or CLAUDE.md.
    args.push("--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands");
    if (request.systemPrompt) args.push("--system-prompt", request.systemPrompt);
    if (model) args.push("--model", model);
    if (request.allowWeb) {
      args.push("--tools", "WebSearch,WebFetch", "--allowedTools", "WebSearch,WebFetch");
    } else {
      args.push("--tools", "");
    }
  } else if (provider === "codex") {
    args.push("exec", "--skip-git-repo-check");
    if (model) args.push("-m", model);
    if (request.allowWeb) {
      args.push("--search");
    }
    args.push(fullPrompt);
  } else if (provider === "gemini") {
    args.push("-p", fullPrompt, "--output-format", "json");
    if (model) args.push("-m", model);
  } else if (provider === "agy") {
    args.push("-p", fullPrompt);
    if (model) args.push("--model", model);
  } else {
    return {
      ok: false,
      rawText: "",
      json: null,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion,
      webSearchRequests: null,
      error: `Unsupported local CLI provider '${provider}'. Supported: claude, codex, gemini, agy.`,
    };
  }

  try {
    const running = execFileAsync(bin, args, {
      timeout: request.timeoutMs ?? 180_000,
      maxBuffer: 16 * 1024 * 1024,
      env: process.env,
    });
    // The prompt is an argument. An open stdin only makes claude wait for more.
    running.child.stdin?.end();
    const { stdout, stderr } = await running;

    let rawText = stdout.trim();
    let resolvedModel = model ? `${provider}:${model}` : provider;
    let webSearchRequests: number | null = null;
    let tokens: number | undefined;

    // Unwrap JSON envelope returned by claude -p --output-format json or gemini -p --output-format json
    try {
      const envelope = JSON.parse(rawText) as Record<string, unknown>;
      if (typeof envelope.result === "string") {
        rawText = envelope.result;
      } else if (typeof envelope.response === "string") {
        rawText = envelope.response;
      }
      if (typeof envelope.model === "string") {
        resolvedModel = envelope.model;
      }
      const usage = envelope.usage as Record<string, unknown> | undefined;
      if (usage) {
        tokens = [
          "input_tokens",
          "cache_creation_input_tokens",
          "cache_read_input_tokens",
          "output_tokens",
        ].reduce((sum, key) => sum + (Number(usage[key]) || 0), 0);
      }
      const serverToolUse = usage?.server_tool_use as Record<string, unknown> | undefined;
      if (typeof serverToolUse?.web_search_requests === "number") {
        webSearchRequests = serverToolUse.web_search_requests;
      }
    } catch {
      // Plain text stdout (e.g. codex exec)
    }

    const json = extractJsonObject(rawText);
    return {
      ok: true,
      rawText,
      json,
      latencyMs: Date.now() - start,
      resolvedModel,
      cliVersion,
      webSearchRequests,
      tokens,
      error: stderr.trim() && !rawText ? stderr.trim() : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      rawText: "",
      json: null,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion,
      webSearchRequests: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
