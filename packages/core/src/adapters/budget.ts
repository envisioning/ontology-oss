import { type AdapterRequest, type AdapterResult, runModelAdapter } from "./index.js";

export interface BudgetLimits {
  calls: number;
  /** Pages read in full by a model */
  pages: number;
  minutes?: number;
}

/** What one run may use, and what it used. A map gets a budget of its own inside the budget of the run. */
export class RunBudget {
  calls = 0;
  pages = 0;
  tokens = 0;
  private readonly started = Date.now();

  constructor(
    readonly limits: BudgetLimits,
    private readonly parent?: RunBudget,
  ) {}

  /** The limit that is reached, in words. Null while there is room. */
  spent(): string | null {
    const { calls, minutes } = this.limits;
    if (this.calls >= calls) return `the limit of ${calls} model calls`;
    if (minutes !== undefined && Date.now() - this.started > minutes * 60_000)
      return `the limit of ${minutes} minutes`;
    return this.parent?.spent() ?? null;
  }

  /** How many of `wanted` pages may still be read. They count as read. */
  takePages(wanted: number): number {
    const room = Math.max(0, Math.min(wanted, this.limits.pages - this.pages));
    const taken = this.parent ? this.parent.takePages(room) : room;
    this.pages += taken;
    return taken;
  }

  async run(request: AdapterRequest): Promise<AdapterResult> {
    const limit = this.spent();
    if (limit) throw new Error(`Stopped at ${limit}`);
    this.count("calls", 1);
    const res = await runModelAdapter(request);
    this.count("tokens", res.tokens ?? 0);
    return res;
  }

  private count(what: "calls" | "tokens", n: number): void {
    this[what] += n;
    this.parent?.count(what, n);
  }
}
