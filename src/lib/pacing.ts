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
const HUMAN_MIN_MS = 1000;
const HUMAN_MAX_MS = 8800;
/** Usual top of the spread. A second look can push past it. */
const HUMAN_BASE_MAX_MS = 6500;
const asSeconds = (ms: number) => (ms / 1000).toFixed(1).replace('.0', '');

/** Last sampled human window, so two turns do not share the same beat. */
let lastHumanMs = 0;

/**
 * One smooth, log-shaped spread. There are no bands and no favourite beats:
 * a reply can land at any point in the range, and short answers and second
 * looks both occur. A fresh draw replaces a beat that matches the last turn.
 */
function sampleHumanMs(legal: number, ply: number): ThinkWindow {
  let ms = HUMAN_MIN_MS;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const u = Math.pow(Math.random(), 0.9);
    ms = HUMAN_MIN_MS * Math.pow(HUMAN_BASE_MAX_MS / HUMAN_MIN_MS, u);
    if (Math.abs(ms - lastHumanMs) >= 250 || attempt === 4) break;
  }

  // Real habits: sometimes a fast answer, sometimes a second look. These sit
  // on top of the spread, so either can happen at any base beat.
  let habitLabel: string | null = null;
  const habit = Math.random();
  if (habit < 0.13) {
    ms *= between(0.55, 0.8);
    habitLabel = 'quick answer';
  } else if (habit < 0.26) {
    ms += between(500, 1600);
    habitLabel = 'second look';
  }

  // More choices and a later position colour the beat a little.
  ms *= 1 + clamp((legal - 14) * 0.004, 0, 0.08);
  ms *= 1 + clamp(ply / 700, 0, 0.06);
  ms = clamp(ms, HUMAN_MIN_MS, HUMAN_MAX_MS);
  lastHumanMs = ms;

  let label = habitLabel ?? 'steady think';
  if (!habitLabel) {
    if (ms < 1700) label = 'quick reply';
    else if (ms < 3100) label = 'steady think';
    else if (ms < 5000) label = 'long think';
    else label = 'deep think';
  }
  return { ms: Math.round(ms), label };
}

export function sampleThinkWindow(mood: ThinkMood, context: ThinkContext = {}): ThinkWindow {
  if (mood === 'quick') {
    return { ms: Math.round(between(520, 1100)), label: 'quick pace' };
  }

  const legal = context.legalMoves ?? 20;
  if (mood === 'deep') {
    const extra = clamp((legal - 10) * 18, 0, 1200);
    return { ms: Math.round(between(4000, 8800) + extra), label: 'deep think' };
  }

  // Human mood.
  if (context.forced || legal <= 1) {
    // The floor matches the human range: a forced move is quick, not instant.
    return { ms: Math.round(between(HUMAN_MIN_MS, 1700)), label: 'forced move' };
  }
  if (context.book) {
    return { ms: Math.round(between(1200, 2900)), label: 'book move' };
  }

  return sampleHumanMs(legal, context.ply ?? 0);
}

/** A random mover has no search, but it still must not snap the board. */
export function randomMoverWindow(): ThinkWindow {
  return { ms: Math.round(between(800, 2200)), label: 'random mover' };
}

/**
 * How much of the turn window the search may use. The rest is the visible
 * "settling" time after the engine already knows its move.
 */
export function searchBudgetMs(windowMs: number, mood: ThinkMood): number {
  if (mood === 'quick') return Math.round(clamp(windowMs * 0.7, 150, 480));
  if (mood === 'deep') return Math.round(clamp(windowMs - 800, 1200, 8000));
  return Math.round(clamp(windowMs - 420, 700, 7000));
}

/** Keep a short visible hold even when the search overran its budget. */
export function settleMs(remainingMs: number): number {
  return remainingMs >= 260 ? remainingMs : 260;
}

/**
 * Copy for the setup panel. The human range comes from the same constants as
 * the sampler, so the promise cannot drift away from the timing.
 */
export function paceCopy(mood: ThinkMood): string {
  if (mood === 'quick') return 'Quick: replies in about a second, as fast as the search allows.';
  if (mood === 'deep')
    return 'Deep: about 4–10 s per move, with a search that looks past its trained baseline.';
  return `Human: about ${asSeconds(HUMAN_MIN_MS)}–${asSeconds(
    HUMAN_MAX_MS,
  )} s per move. Some replies are quick, some take a long look.`;
}
