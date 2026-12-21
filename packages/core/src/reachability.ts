import type { SourceReachability } from "./schemas.js";

/**
 * Pure reachability decision mirroring Signals AI ADR-0050:
 * - If search tool already returned page content (`evidenceSeen`), page is reachable by definition.
 * - 2xx -> reachable
 * - 401, 403, 405, 407, 429, 451, 501, 3xx -> inconclusive (bot wall / auth / rate-limit; verdict stands)
 * - 404, 410, other 4xx, 5xx, or network failure -> unreachable (overrides verdict to unreachable)
 */
export function classifyReachability(
  httpStatus: number | null,
  evidenceSeen = false,
): SourceReachability {
  if (evidenceSeen) return "reachable";
  if (httpStatus === null) return "unreachable";
  if (httpStatus >= 200 && httpStatus < 300) return "reachable";

  const inconclusive = new Set([401, 403, 405, 407, 429, 451, 501]);
  if (inconclusive.has(httpStatus) || (httpStatus >= 300 && httpStatus < 400)) {
    return "inconclusive";
  }
  return "unreachable";
}

export interface ProbeResult {
  httpStatus: number | null;
  reachability: SourceReachability;
  checkedAt: string;
}

const BROWSER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};

/**
 * Browser-like HTTP reachability probe (ADR-0050):
 * sends HEAD first, falls back to GET (status only, body cancelled) on 403/405/501.
 */
export async function probeUrlReachability(
  url: string,
  options: { evidenceSeen?: boolean; timeoutMs?: number } = {},
): Promise<ProbeResult> {
  const checkedAt = new Date().toISOString();
  if (options.evidenceSeen) {
    return { httpStatus: 200, reachability: "reachable", checkedAt };
  }

  const timeoutMs = options.timeoutMs ?? 8000;
  try {
    let res = await fetch(url, {
      method: "HEAD",
      headers: BROWSER_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 403 || res.status === 405 || res.status === 501) {
      res = await fetch(url, {
        method: "GET",
        headers: BROWSER_HEADERS,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      await res.body?.cancel();
    }

    return {
      httpStatus: res.status,
      reachability: classifyReachability(res.status, false),
      checkedAt,
    };
  } catch {
    return {
      httpStatus: null,
      reachability: "unreachable",
      checkedAt,
    };
  }
}
