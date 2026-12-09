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

/** Real bounds of a human turn, used by the sampler and by the panel copy. */
const HUMAN_MIN_MS = 420;
const HUMAN_MAX_MS = 5200;
/** Usual top of the spread. A rare second look can push past it. */
const HUMAN_BASE_MAX_MS = 4400;
const asSeconds = (ms: number) => (ms / 1000).toFixed(1).replace('.0', '');

/** Last sampled human window, so two turns do not share the same beat. */
let lastHumanMs = 0;

/**
 * Total time for one unit turn. Each call is independent, so two moves in the
 * same game rarely take the same time.
 */
/**
 * One smooth, log-shaped spread. There are no bands and no favourite beats:
 * short replies are common, any value up to the top is possible, and the odd
 * snap reply or second look breaks the rhythm further.
 */
function sampleHumanMs(legal: number, ply: number): ThinkWindow {
  const u = Math.pow(Math.random(), 0.85);
  let ms = HUMAN_MIN_MS * Math.pow(HUMAN_BASE_MAX_MS / HUMAN_MIN_MS, u);
  let label = 'steady think';

  // Real habits: one reply before the expected beat, one after it.
  const habit = Math.random();
  if (habit < 0.06) {
    ms += between(600, 1500);
    label = 'second look';
  } else if (habit < 0.12) {
    ms *= between(0.45, 0.75);
  }

  // More choices and a later position colour the beat a little.
  ms *= 1 + clamp((legal - 14) * 0.004, 0, 0.08);
  ms *= 1 + clamp(ply / 600, 0, 0.08);

  // Nudge away from the previous window. First breath, second beat.
  for (let attempt = 0; attempt < 4 && Math.abs(ms - lastHumanMs) < 110; attempt += 1) {
    ms *= between(1.06, 1.16);
  }
  ms = clamp(ms, 400, HUMAN_MAX_MS);
  lastHumanMs = ms;

  if (label !== 'second look') {
    if (ms < 900) label = 'quick reply';
    else if (ms < 2400) label = 'steady think';
    else if (ms < 3600) label = 'long think';
    else label = 'deep think';
  }
  return { ms: Math.round(ms), label };
}

export function sampleThinkWindow(mood: ThinkMood, context: ThinkContext = {}): ThinkWindow {
  if (mood === 'quick') {
    return { ms: Math.round(between(420, 820)), label: 'quick pace' };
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
    return { ms: Math.round(between(500, 1900)), label: 'book move' };
  }

  return sampleHumanMs(legal, context.ply ?? 0);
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
 * Copy for the setup panel. The human range comes from the same constants as
 * the sampler, so the promise cannot drift away from the timing.
 */
export function paceCopy(mood: ThinkMood): string {
  if (mood === 'quick') return 'Quick: replies in under a second, about as fast as the search allows.';
  if (mood === 'deep') return 'Deep: 3–8 s per move, with a search that looks past its trained baseline.';
  return `Human: about ${asSeconds(HUMAN_MIN_MS)}–${asSeconds(HUMAN_MAX_MS)} s per move. Every move is different; a long think is rare.`;
}
