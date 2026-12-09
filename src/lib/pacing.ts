/**
 * Human move pacing for the local unit.
 *
 * The unit must not snap the board the instant its search ends, and it must
 * not take the same time on every move. Real people mix short replies with
 * long thinks. This module samples a total turn window from that mix, so the
 * Play page can hold the move for that long and show the window honestly.
 *
 * Ranges are real milliseconds from the start of the unit's turn until its
 * move lands on the board. They are not cosmetic: the search runs inside the
 * window with a time budget taken from it.
 */

export type ThinkMood = 'quick' | 'human' | 'deep';

export interface ThinkContext {
  /** The unit has one legal move. People do not stare at a forced move. */
  forced?: boolean;
  /** The position is still inside a known opening line. */
  book?: boolean;
  /** How many legal moves the position offers. More choice, more thought. */
  legalMoves?: number;
  /** Plies played so far. Later positions get a little more deliberation. */
  ply?: number;
}

export interface ThinkWindow {
  /** Total turn time in ms, from the start of the turn to the move landing. */
  ms: number;
  /** Short reason for the UI: "quick reply", "long think", "forced". */
  label: string;
}

const between = (low: number, high: number) => low + Math.random() * (high - low);
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

const HUMAN_BANDS: { upTo: number; low: number; high: number; label: string }[] = [
  // A mixture, not a bell curve: people snap, think, then occasionally stall.
  { upTo: 0.16, low: 420, high: 1100, label: 'quick reply' },
  { upTo: 0.62, low: 1250, high: 3000, label: 'thinking' },
  { upTo: 0.88, low: 3000, high: 5200, label: 'long think' },
  { upTo: 1, low: 5200, high: 8600, label: 'deep think' },
];

/**
 * Total time for one unit turn. Each call is independent, so two moves in the
 * same game rarely take the same time.
 */
export function sampleThinkWindow(mood: ThinkMood, context: ThinkContext = {}): ThinkWindow {
  if (mood === 'quick') {
    return { ms: Math.round(between(450, 800)), label: 'quick pace' };
  }

  const legal = context.legalMoves ?? 20;
  if (mood === 'deep') {
    const extra = clamp((legal - 10) * 18, 0, 900);
    return { ms: Math.round(between(3000, 6800) + extra), label: 'deep think' };
  }

  // Human mood.
  if (context.forced || legal <= 1) {
    return { ms: Math.round(between(500, 850)), label: 'forced move' };
  }
  if (context.book) {
    return { ms: Math.round(between(550, 1650)), label: 'book move' };
  }

  const roll = Math.random();
  const band = HUMAN_BANDS.find((entry) => roll < entry.upTo) ?? HUMAN_BANDS[HUMAN_BANDS.length - 1];
  const choiceFactor = 1 + clamp((legal - 12) * 0.012, 0, 0.28);
  const clockFactor = 1 + clamp((context.ply ?? 0) / 220, 0, 0.22);
  return {
    ms: Math.round(clamp(between(band.low, band.high) * choiceFactor * clockFactor, 380, 10_000)),
    label: band.label,
  };
}

/** A random mover has no search, but it still must not snap the board. */
export function randomMoverWindow(): ThinkWindow {
  return { ms: Math.round(between(450, 1400)), label: 'random mover' };
}

/**
 * How much of the turn window the search may use. The rest is the visible
 * "settling" time after the engine already knows its move.
 */
export function searchBudgetMs(windowMs: number, mood: ThinkMood): number {
  if (mood === 'quick') return Math.round(clamp(windowMs * 0.7, 120, 420));
  if (mood === 'deep') return Math.round(clamp(windowMs - 650, 900, 4800));
  return Math.round(clamp(windowMs - 480, 280, 3600));
}

/** Keep a short visible hold even when the search overran its budget. */
export function settleMs(remainingMs: number): number {
  return remainingMs >= 140 ? remainingMs : 140;
}

/**
 * Copy for the setup panel. It must stay true to the sampling above:
 * quick 0.45–0.8 s plus a 140 ms floor, human 0.4–10 s, deep 3–7.7 s.
 */
export function paceCopy(mood: ThinkMood): string {
  if (mood === 'quick') return 'Quick: replies in under a second, about as fast as the search allows.';
  if (mood === 'deep') return 'Deep: 3–8 s per move, with a search that looks past its trained baseline.';
  return 'Human: under a second to about 10 s per move. Sometimes a quick reply, sometimes a long think.';
}
