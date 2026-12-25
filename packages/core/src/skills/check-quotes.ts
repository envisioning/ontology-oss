import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { writeJsonFile } from "../repo.js";
import type { Signal } from "../schemas.js";
import { BROWSER, plainText, pool } from "./collect-signals.js";

/**
 * `quotes.json`: whether the words in a signal's `excerpt` are on the page it names. The audit reads this
 * file, so it needs no network. A changed excerpt or page address is a new line, and unchecked again.
 */
export const QuoteCheckSchema = z.object({
  signal_id: z.string(),
  url: z.string().url(),
  /** Of the excerpt, so the file does not repeat it */
  quote: z.string(),
  /** unread: a script cannot open the page. read: a person or an agent opened it and saw the words. */
  state: z.enum(["found", "missing", "unread", "read"]),
  at: z.string(),
  /** How it was read, needed for `read` */
  note: z.string().min(5).optional(),
});
export type QuoteCheck = z.infer<typeof QuoteCheckSchema>;
const QuotesFileSchema = z.object({ quotes: z.array(QuoteCheckSchema) });

const hash = (excerpt: string) => createHash("sha256").update(excerpt).digest("hex").slice(0, 12);

const words = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A quote may leave words out: "first part … second part". Every part has to be on the page, in order. */
export function quoteMatches(excerpt: string, pages: string[]): boolean {
  const parts = excerpt
    .split(/…|\.{3}|\[[^\]]*\]/)
    .map(words)
    .filter(Boolean);
  if (!parts.length) return false;
  return pages.some((page) => {
    const text = words(page);
    let from = 0;
    return parts.every((p) => {
      const at = text.indexOf(p, from);
      from = at + p.length;
      return at >= 0;
    });
  });
}

const pdfText = (pdf: Buffer) =>
  new Promise<string | null>((done) => {
    const run = execFile(
      "pdftotext",
      ["-", "-"],
      { maxBuffer: 50_000_000, timeout: 30_000 },
      (error, out) => done(error ? null : out),
    );
    run.stdin?.on("error", () => {});
    run.stdin?.end(pdf);
  });

const WALL =
  /just a moment|enable javascript|verify you are|access denied|captcha|are you a robot/i;

/** The text of a page in the ways its words can be cut, or null when a script does not get the page. */
export async function readPage(url: string): Promise<string[] | null> {
  try {
    const res = await fetch(url, { headers: BROWSER, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const body = Buffer.from(await res.arrayBuffer());
    if (body.subarray(0, 4).toString() === "%PDF") {
      const text = await pdfText(body);
      return text ? [text] : null;
    }
    const html = body.toString("utf8");
    const text = plainText(html);
    if (text.length < 400 || (text.length < 3000 && WALL.test(text))) return null;
    // Menus count too, a tag can sit inside a word, and some text is only in the page's own script.
    const whole = html.replace(/<\/?(?:nav|footer|header|noscript)\b[^>]*>/gi, " ");
    const joined = whole.replace(/<\/?(?:a|b|i|em|strong|span|mark|sup|sub)\b[^>]*>/gi, "");
    const script = whole
      .replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
      .replace(/<\/?script\b[^>]*>/gi, " ");
    return [text, plainText(whole), plainText(joined), plainText(script)];
  } catch {
    return null;
  }
}

export function loadQuotes(repoDir: string): QuoteCheck[] {
  const file = path.join(repoDir, "quotes.json");
  if (!fs.existsSync(file)) return [];
  return QuotesFileSchema.parse(JSON.parse(fs.readFileSync(file, "utf8"))).quotes;
}

const excerptsOf = (signals: Signal[]) =>
  signals
    .filter((s) => s.grounding !== "rejected")
    .flatMap((s) =>
      s.sources.flatMap((x) =>
        x.excerpt
          ? [{ signal_id: s.id, url: x.url, excerpt: x.excerpt, quote: hash(x.excerpt) }]
          : [],
      ),
    );

/** The quotes that are not on their page, and those that nobody checked. */
export function judgeQuotes(signals: Signal[], checks: QuoteCheck[]) {
  const key = (q: { signal_id: string; url: string; quote: string }) =>
    `${q.signal_id} ${q.url} ${q.quote}`;
  const states = new Map(
    checks.map((c) => [key(c), c.state === "read" && !c.note ? "unread" : c.state]),
  );
  const all = excerptsOf(signals).map((e) => ({ ...e, state: states.get(key(e)) }));
  return {
    missing: all.filter((e) => e.state === "missing"),
    unchecked: all.filter((e) => !e.state || e.state === "unread"),
  };
}

/** Opens the page of every excerpt that is not yet found, and writes `quotes.json`. */
export async function checkQuotes(
  repoDir: string,
  signals: Signal[],
): Promise<ReturnType<typeof judgeQuotes>> {
  const before = loadQuotes(repoDir);
  const pages = new Map<string, Promise<string[] | null>>();
  const quotes: QuoteCheck[] = [];
  const today = new Date().toISOString().slice(0, 10);
  await pool(excerptsOf(signals), 12, async ({ excerpt, ...q }) => {
    const old = before.find(
      (b) => b.signal_id === q.signal_id && b.url === q.url && b.quote === q.quote,
    );
    if (old && (old.state === "found" || old.state === "read")) {
      quotes.push(old);
      return;
    }
    const page = pages.get(q.url) ?? readPage(q.url);
    pages.set(q.url, page);
    const text = await page;
    const state = !text ? "unread" : quoteMatches(excerpt, text) ? "found" : "missing";
    quotes.push({ ...q, state, at: today });
  });
  quotes.sort((a, b) => a.signal_id.localeCompare(b.signal_id) || a.url.localeCompare(b.url));
  writeJsonFile(path.join(repoDir, "quotes.json"), { quotes });
  return judgeQuotes(signals, quotes);
}
