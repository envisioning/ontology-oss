import { runCliAdapter } from "./cli.js";
import { HTTP_PROVIDERS, runHttpAdapter } from "./http.js";
import { runMockAdapter } from "./mock.js";

export interface ModelSpec {
  raw: string;
  provider: string;
  model?: string;
}

export interface AdapterRequest {
  spec: ModelSpec;
  prompt: string;
  systemPrompt?: string;
  /** Closed-book by default (Vox Silici invariant). Only enable for /map-url and /discover-signals. */
  allowWeb?: boolean;
  timeoutMs?: number;
  /** Optional hint for deterministic mock responses. */
  mockKind?: "map-url" | "run-tests" | "collect" | "generic";
  mockContext?: Record<string, unknown>;
}

export interface AdapterResult {
  ok: boolean;
  rawText: string;
  json: Record<string, unknown> | null;
  latencyMs: number;
  resolvedModel: string;
  cliVersion: string;
  webSearchRequests: number | null;
  /** Read and written, when the CLI says so */
  tokens?: number;
  error?: string;
}

export function parseModelSpec(raw: string): ModelSpec {
  const trimmed = raw.trim();
  const idx = trimmed.indexOf(":");
  if (idx === -1) {
    return { raw: trimmed, provider: trimmed.toLowerCase() };
  }
  return {
    raw: trimmed,
    provider: trimmed.slice(0, idx).toLowerCase(),
    model: trimmed.slice(idx + 1),
  };
}

/**
 * Extracts the first valid JSON object from raw model text (handles markdown code fences).
 */
export function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to fence/brace extraction
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/i);
  if (fenceMatch?.[1]) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fall through
    }
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function runModelAdapter(request: AdapterRequest): Promise<AdapterResult> {
  const { provider } = request.spec;
  if (provider === "mock") {
    return runMockAdapter(request);
  }
  if (provider in HTTP_PROVIDERS) {
    return runHttpAdapter(request);
  }
  return runCliAdapter(request);
}

export { type BudgetLimits, RunBudget } from "./budget.js";
