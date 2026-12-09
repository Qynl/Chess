/**
 * Move review: the labels chess players expect, computed from our own engine.
 *
 * The bands follow the expected-points model popularised by chess.com:
 * a move is graded by how much winning chance it gives up compared with the
 * best move in the same position. Brilliant / Great / Miss / Book are special
 * cases that sit outside the ladder. Every number comes from the local search
 * that produced the move — no external engine and no made-up scores.
 */
import { BISHOP, KNIGHT, PAWN, QUEEN, ROOK, START_FEN, pieceColor, pieceType } from '../engine/constants';
import { Position } from '../engine/position';
import { OPENINGS } from '../engine/openings';

export type MoveQuality =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'
  | 'forced'
  | 'unknown';

export interface QualityMeta {
  label: string;
  symbol: string;
  tone: string;
  blurb: string;
}

export const QUALITY_META: Record<MoveQuality, QualityMeta> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    tone: 'brilliant',
    blurb: 'A sound sacrifice that keeps a good position.',
  },
  great: { label: 'Great', symbol: '!', tone: 'great', blurb: 'A critical move — usually the only good one.' },
  best: { label: 'Best', symbol: '★', tone: 'best', blurb: 'The engine’s top choice.' },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    tone: 'excellent',
    blurb: 'Almost identical to the best move.',
  },
  good: { label: 'Good', symbol: '✓', tone: 'good', blurb: 'Solid — gives up a little, nothing more.' },
  book: { label: 'Book', symbol: '▣', tone: 'book', blurb: 'A known opening move.' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', tone: 'inaccuracy', blurb: 'A better move was available.' },
  mistake: { label: 'Mistake', symbol: '?', tone: 'mistake', blurb: 'This gives away a real part of the advantage.' },
  miss: {
    label: 'Miss',
    symbol: '×',
    tone: 'miss',
    blurb: 'A winning chance was there and went unused.',
  },
  blunder: { label: 'Blunder', symbol: '??', tone: 'blunder', blurb: 'A very bad move that changes the result.' },
  forced: { label: 'Forced', symbol: '→', tone: 'forced', blurb: 'The only legal move.' },
  unknown: { label: '—', symbol: '·', tone: 'forced', blurb: 'No search data for this move.' },
};

export const QUALITY_COLOR: Record<MoveQuality, string> = {
  brilliant: '#63d8d3',
  great: '#77a9ff',
  best: '#c6f24e',
  excellent: '#a8e06a',
  good: '#7fbf72',
  book: '#c8a678',
  inaccuracy: '#f0c660',
  mistake: '#e2854a',
  miss: '#f09a5c',
  blunder: '#ff7378',
  forced: '#6b7279',
  unknown: '#4a5057',
};

const QUALITY_ORDER: MoveQuality[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
  'forced',
];

/** Grades that count as errors for the report summary. */
export const ERROR_QUALITIES: ReadonlySet<MoveQuality> = new Set([
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
]);

const MATERIAL_VALUE: Record<number, number> = {
  [PAWN]: 1,
  [KNIGHT]: 3,
  [BISHOP]: 3,
  [ROOK]: 5,
  [QUEEN]: 9,
};

/** Lichess' logistic scale, expressed as expected points (0 = lost, 1 = won). */
const EXPECTED_POINTS_SCALE = 0.00368208;

export function expectedPoints(cp: number | null | undefined): number {
  if (cp == null || !Number.isFinite(cp)) return 0.5;
  if (Math.abs(cp) >= 90_000) return cp > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-EXPECTED_POINTS_SCALE * cp));
}

export function expectedLoss(bestCp: number, playedCp: number): number {
  return Math.max(0, Math.min(1, expectedPoints(bestCp) - expectedPoints(playedCp)));
}

export function materialFor(position: Position, color: 0 | 1): number {
  let total = 0;
  for (let square = 0; square < 128; square += 1) {
    if (square & 0x88) continue;
    const piece = position.board[square];
    if (!piece || pieceColor(piece) !== color) continue;
    total += MATERIAL_VALUE[pieceType(piece)] ?? 0;
  }
  return total;
}

/** Material the mover deliberately leaves on the table, in centipawns. */
export function sacrificeCp(before: Position, after: Position, mover: 0 | 1): number {
  const diffBefore = materialFor(before, mover) - materialFor(before, (mover ^ 1) as 0 | 1);
  const diffAfter = materialFor(after, mover) - materialFor(after, (mover ^ 1) as 0 | 1);
  return Math.max(0, Math.round((diffBefore - diffAfter) * 100));
}

export function isBookMove(startFen: string, movesIncludingPlayed: string[]): boolean {
  if (startFen !== START_FEN) return false;
  if (!movesIncludingPlayed.length || movesIncludingPlayed.length > 8) return false;
  return OPENINGS.some(
    (line) =>
      line.length >= movesIncludingPlayed.length &&
      movesIncludingPlayed.every((move, index) => line[index] === move),
  );
}

export interface ReviewInput {
  ply: number;
  uci: string;
  san: string;
  bestUci: string;
  bestSan: string;
  /** Mover's point of view, in centipawns. */
  bestCp: number;
  playedCp: number;
  secondCp?: number | null;
  legalMoves: number;
  inBook: boolean;
  sacrificeCp: number;
  bestMateIn?: number | null;
  playedMateIn?: number | null;
  evalBeforeWhite: number;
  evalAfterWhite: number;
}

export interface MoveReview {
  ply: number;
  uci: string;
  san: string;
  bestUci: string;
  bestSan: string;
  quality: MoveQuality;
  /** Expected points given up, 0..1. */
  loss: number;
  evalBeforeWhite: number;
  evalAfterWhite: number;
  note: string;
  sacrificeCp: number;
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function classifyMove(input: ReviewInput): MoveReview {
  const bestWin = expectedPoints(input.bestCp);
  const playedWin = expectedPoints(input.playedCp);
  const loss = Math.max(0, bestWin - playedWin);
  const isTop = input.uci === input.bestUci;
  const mateAvailable = input.bestMateIn != null;
  const mateMissed = mateAvailable && input.playedMateIn == null;

  let quality: MoveQuality;
  let note: string;

  if (input.legalMoves <= 1) {
    quality = 'forced';
    note = 'Only one legal move was available.';
  } else if (input.inBook) {
    quality = 'book';
    note = 'A known opening line. No judgement is needed yet.';
  } else if (
    loss <= 0.02 &&
    input.sacrificeCp >= 200 &&
    playedWin >= 0.5 &&
    bestWin < 0.95 &&
    !mateAvailable
  ) {
    quality = 'brilliant';
    note = `A real sacrifice: ${(input.sacrificeCp / 100).toFixed(1)} pawns are left on the table and the position still holds ${pct(
      playedWin,
    )} expected points.`;
  } else if (
    loss <= 0.02 &&
    input.secondCp != null &&
    bestWin - expectedPoints(input.secondCp) >= 0.12 &&
    bestWin >= 0.3
  ) {
    quality = 'great';
    note = `The only move that held: the second-best choice drops ${pct(
      bestWin - expectedPoints(input.secondCp),
    )} expected points.`;
  } else if (mateMissed) {
    quality = 'miss';
    note = `A forced mate was on the board with ${input.bestSan || input.bestUci}. This move lets it slip.`;
  } else if (isTop) {
    quality = 'best';
    note = 'The engine’s first choice.';
  } else if (loss <= 0.02) {
    quality = 'excellent';
    note = `Practically as good as the best move — ${pct(loss)} of expected points given up.`;
  } else if (loss <= 0.05) {
    quality = 'good';
    note = `A sound move, ${pct(loss)} of expected points behind the best.`;
  } else if (loss <= 0.1) {
    quality = 'inaccuracy';
    note = `${pct(loss)} of expected points slipped away. ${input.bestSan || input.bestUci} was stronger.`;
  } else if (loss <= 0.2) {
    quality = 'mistake';
    note = `A mistake: ${pct(loss)} of expected points lost. ${input.bestSan || input.bestUci} keeps the position together.`;
  } else {
    quality = 'blunder';
    note = `A blunder: expected points fell by ${pct(loss)}. ${input.bestSan || input.bestUci} was the move.`;
  }

  return {
    ply: input.ply,
    uci: input.uci,
    san: input.san,
    bestUci: input.bestUci,
    bestSan: input.bestSan,
    quality,
    loss,
    evalBeforeWhite: input.evalBeforeWhite,
    evalAfterWhite: input.evalAfterWhite,
    note,
    sacrificeCp: input.sacrificeCp,
  };
}

export function accuracyFor(reviews: MoveReview[]): number {
  const usable = reviews.filter((review) => review.quality !== 'book' && review.quality !== 'forced');
  if (!usable.length) return 100;
  const average = usable.reduce((sum, review) => sum + review.loss, 0) / usable.length;
  return Math.max(0, Math.min(100, Math.round(100 * Math.exp(-2.6 * average))));
}

/**
 * A rough playing-strength estimate from measured accuracy, in Elo points.
 * The curve is fixed and stated in the report, so the number is reproducible
 * from the moves and never invented per game.
 */
export function ratingFor(reviews: MoveReview[]): number | null {
  const usable = reviews.filter((review) => review.quality !== 'book' && review.quality !== 'forced');
  // One or two moves cannot place a player on a rating scale.
  if (usable.length < 3) return null;
  const accuracy = accuracyFor(usable);
  const t = Math.max(0, Math.min(1, (accuracy - 40) / 60));
  return Math.round((400 + 2200 * Math.pow(t, 1.4)) / 10) * 10;
}

export function reviewsForSide(reviews: MoveReview[], side: 0 | 1): MoveReview[] {
  return reviews.filter((review) => review.ply % 2 === (side === 0 ? 1 : 0));
}

export interface QualityCount {
  quality: MoveQuality;
  count: number;
}

export function qualityCounts(reviews: MoveReview[]): QualityCount[] {
  const counts = new Map<MoveQuality, number>();
  for (const review of reviews) {
    if (review.quality === 'unknown') continue;
    counts.set(review.quality, (counts.get(review.quality) ?? 0) + 1);
  }
  return QUALITY_ORDER.filter((quality) => counts.has(quality)).map((quality) => ({
    quality,
    count: counts.get(quality) ?? 0,
  }));
}

export function keyMoments(reviews: MoveReview[], limit = 6): MoveReview[] {
  const rank: Record<MoveQuality, number> = {
    brilliant: 0,
    great: 1,
    blunder: 2,
    miss: 3,
    mistake: 4,
    inaccuracy: 5,
    best: 6,
    excellent: 7,
    good: 8,
    book: 9,
    forced: 10,
    unknown: 11,
  };
  return [...reviews]
    .filter((review) => rank[review.quality] <= rank.inaccuracy)
    .sort((a, b) => rank[a.quality] - rank[b.quality] || a.ply - b.ply)
    .slice(0, limit);
}

/** Counts the material still on the board for the captured-piece trays. */
export function capturedPieces(startFen: string, currentFen: string): {
  white: number[];
  black: number[];
} {
  const start = new Position(startFen);
  const current = new Position(currentFen);
  const count = (position: Position, color: 0 | 1, type: number) => {
    let total = 0;
    for (let square = 0; square < 128; square += 1) {
      if (square & 0x88) continue;
      const piece = position.board[square];
      if (piece && pieceColor(piece) === color && pieceType(piece) === type) total += 1;
    }
    return total;
  };
  const missing = (color: 0 | 1) => {
    const list: number[] = [];
    for (const type of [QUEEN, ROOK, BISHOP, KNIGHT, PAWN]) {
      const lost = Math.max(0, count(start, color, type) - count(current, color, type));
      for (let i = 0; i < lost; i += 1) list.push(type);
    }
    return list;
  };
  // White's tray shows the black pieces White has captured, and vice versa.
  return { white: missing(1), black: missing(0) };
}
