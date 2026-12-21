import { execFileSync } from "node:child_process";
import { type AdapterRequest, type AdapterResult, extractJsonObject } from "./index.js";

export interface HttpProviderConfig {
  baseUrl: string;
  baseUrlEnv: string;
  defaultModel: string;
  keyEnv: string;
  keychainService: string;
}

/**
 * Own-API-key HTTP providers (Anthropic-compatible Messages API), mirroring Vox Silici's
 * HTTP_PROVIDERS: reads key from env var or macOS Keychain, never writes keys to logs or artifacts.
 */
export const HTTP_PROVIDERS: Record<string, HttpProviderConfig> = {
  anthropic: {
    baseUrl: "https://api.anthropic.com",
    baseUrlEnv: "ANTHROPIC_BASE_URL",
    defaultModel: "claude-sonnet-4-5",
    keyEnv: "ANTHROPIC_API_KEY",
    keychainService: "anthropic-api-key",
  },
  minimax: {
    baseUrl: "https://api.minimax.io/anthropic",
    baseUrlEnv: "MINIMAX_BASE_URL",
    defaultModel: "MiniMax-M4",
    keyEnv: "MINIMAX_API_KEY",
    keychainService: "minimax-api-key",
  },
};

function readApiKey(cfg: HttpProviderConfig): string | null {
  const fromEnv = process.env[cfg.keyEnv]?.trim();
  if (fromEnv) return fromEnv;

  if (process.platform === "darwin") {
    try {
      const fromKeychain = execFileSync(
        "security",
        ["find-generic-password", "-s", cfg.keychainService, "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      if (fromKeychain) return fromKeychain;
    } catch {
      return null;
    }
  }
  return null;
}

export async function runHttpAdapter(request: AdapterRequest): Promise<AdapterResult> {
  const start = Date.now();
  const cfg = HTTP_PROVIDERS[request.spec.provider];
  if (!cfg) {
    return {
      ok: false,
      rawText: "",
      json: null,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion: "http",
      webSearchRequests: null,
      error: `Unknown HTTP provider '${request.spec.provider}'.`,
    };
  }

  const apiKey = readApiKey(cfg);
  if (!apiKey) {
    return {
      ok: false,
      rawText: "",
      json: null,
      latencyMs: Date.now() - start,
      resolvedModel: request.spec.raw,
      cliVersion: `api ${cfg.baseUrl}`,
      webSearchRequests: null,
      error: `Missing API key for '${request.spec.provider}': set ${cfg.keyEnv} or add macOS Keychain item '${cfg.keychainService}'.`,
    };
  }

  const baseUrl = (process.env[cfg.baseUrlEnv] ?? cfg.baseUrl).replace(/\/$/, "");
  const model = request.spec.model ?? cfg.defaultModel;

  try {
    const res = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        ...(request.systemPrompt ? { system: request.systemPrompt } : {}),
        messages: [{ role: "user", content: request.prompt }],
      }),
      signal: AbortSignal.timeout(request.timeoutMs ?? 120_000),
    });

    if (!res.ok) {
      return {
        ok: false,
        rawText: "",
        json: null,
        latencyMs: Date.now() - start,
        resolvedModel: model,
        cliVersion: `api ${baseUrl}`,
        webSearchRequests: null,
        error: `HTTP ${res.status} from ${baseUrl}/v1/messages`,
      };
    }

    const payload = (await res.json()) as {
      model?: string;
      content?: Array<{ type: string; text?: string }>;
    };
    const rawText = (payload.content ?? [])
      .filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text)
      .join("\n")
      .trim();

    return {
      ok: true,
      rawText,
      json: extractJsonObject(rawText),
      latencyMs: Date.now() - start,
      resolvedModel: payload.model ?? model,
      cliVersion: `api ${baseUrl}`,
      webSearchRequests: null,
    };
  } catch (err) {
    return {
      ok: false,
      rawText: "",
      json: null,
      latencyMs: Date.now() - start,
      resolvedModel: model,
      cliVersion: `api ${baseUrl}`,
      webSearchRequests: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
