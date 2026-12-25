/** What a signal page shows of a measured subject. Without dependencies, so the app reads it too. */
interface Measured {
  name: string;
  trend: string;
  recent: number;
  signal_ids?: string[];
}

/**
 * The measured subject of a signal: its newsroom counts are the line on the card. A signal can belong to more than
 * one. Then the one with enough stories wins, and of those the one that belongs to the fewest signals: the narrowest.
 */
export function trackOf<T extends Measured>(signalId: string | undefined, tracks: readonly T[] | undefined): T | undefined {
  if (!signalId) return undefined;
  const width = (t: T) => [t.trend === "few" ? 1 : 0, t.signal_ids?.length ?? 0, t.recent];
  return (tracks ?? [])
    .filter((t) => t.signal_ids?.includes(signalId))
    .sort((a, b) => {
      const [x, y] = [width(a), width(b)];
      return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
    })[0];
}

/** The lowest top of a line, in stories for every 10,000: one story must not look like a peak. */
export const LOW_TOP = 5;
