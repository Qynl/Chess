import {
  FLAG_CAPTURE,
  FLAG_PROMO,
  INFINITY,
  MATE_SCORE,
  Move,
  moveToUci,
  pieceType,
} from './constants';
import { Position, moveToSan } from './position';
import { Weights } from './model';
import { evaluate } from './eval';

const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;

interface TTEntry {
  depth: number;
  score: number;
  flag: number;
  move: Move | null;
  age: number;
}

export interface SearchOptions {
  depth: number;
  weights: Weights;
  nodeLimit?: number;
  timeMs?: number;
  noiseCp?: number;
  exactRoot?: boolean;
  history?: number[];
  maxCandidates?: number;
  wantSan?: boolean;
}

export interface RootCandidate {
  move: Move;
  uci: string;
  san: string;
  score: number;
  pv: string[];
  /** The same line as SAN, when SAN generation was requested. */
  pvSan?: string[];
}

export interface SearchResult {
  bestMove: Move | null;
  bestUci: string;
  bestSan: string;
  score: number;
  mateIn: number | null;
  depth: number;
  nodes: number;
  timeMs: number;
  pv: string[];
  candidates: RootCandidate[];
  aborted: boolean;
  branching: number;
}

class SearchAbort extends Error {}

const MAT_VALUES = [0, 100, 300, 300, 500, 900, 0];

function sanForMove(position: Position, move: Move): string {
  return moveToSan(position, move);
}

const emptySan = () => '';

function moveScore(move: Move, position: Position, ttMove: Move | null, killer: Move | null): number {
  if (ttMove && move.from === ttMove.from && move.to === ttMove.to && move.promo === ttMove.promo) {
    return 10_000_000;
  }
  let score = 0;
  if (move.flags & FLAG_PROMO) score += 900_000 + MAT_VALUES[move.promo] * 10;
  if (move.flags & FLAG_CAPTURE) {
    const victim = position.board[move.to];
    const attacker = position.board[move.from];
    score += 500_000 + MAT_VALUES[pieceType(victim)] * 10 - MAT_VALUES[pieceType(attacker)];
  }
  if (killer && move.from === killer.from && move.to === killer.to) score += 400_000;
  return score;
}

function orderMoves(
  moves: Move[],
  position: Position,
  ttMove: Move | null,
  killer: Move | null,
): Move[] {
  return moves
    .map((move) => ({ move, score: moveScore(move, position, ttMove, killer) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.move);
}

export function search(position: Position, options: SearchOptions): SearchResult {
  const weights = options.weights;
  const sanOf = options.wantSan ? sanForMove : emptySan;
  const maxDepth = Math.max(1, Math.min(6, Math.floor(options.depth)));
  const nodeLimit = options.nodeLimit ?? 250_000;
  const deadline = options.timeMs ? Date.now() + options.timeMs : 0;
  const historyCounts = new Map<number, number>();
  for (const hash of options.history ?? []) {
    historyCounts.set(hash, (historyCounts.get(hash) ?? 0) + 1);
  }
  historyCounts.set(position.hash, (historyCounts.get(position.hash) ?? 0) + 1);

  const start = Date.now();
  let nodes = 0;
  let aborted = false;
  let tt = new Map<number, TTEntry>();
  let killers: (Move | null)[][] = [];
  const rootPosition = position;
  const legal = position.legalMoves();
  const branching = legal.length;

  let bestMove: Move | null = legal[0] ?? null;
  let bestScore = 0;
  let completedDepth = 0;
  let rootLines: RootCandidate[] = [];
  let pv: Move[] = [];

  const checkLimits = () => {
    if (nodes >= nodeLimit) throw new SearchAbort('nodes');
    if (deadline && (nodes & 511) === 0 && Date.now() > deadline) throw new SearchAbort('time');
  };

  const repetitionDraw = (hash: number, halfmove: number): boolean =>
    halfmove >= 100 || (historyCounts.get(hash) ?? 0) >= 2;

  const entryScore = (entry: TTEntry, alpha: number, beta: number, depth: number): number | null => {
    if (entry.depth < depth) return null;
    if (entry.flag === TT_EXACT) return entry.score;
    if (entry.flag === TT_LOWER && entry.score >= beta) return entry.score;
    if (entry.flag === TT_UPPER && entry.score <= alpha) return entry.score;
    return null;
  };

  const quiescence = (alpha: number, beta: number, ply: number): number => {
    nodes += 1;
    if ((nodes & 1023) === 0) checkLimits();

    // In check there is no standing pat: every evasion must be looked at, or
    // the engine will happily walk into a mate it could have seen.
    const inCheck = rootPosition.inCheck();
    if (!inCheck) {
      const standPat = evaluate(rootPosition, weights);
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
    }
    if (ply > 10) return inCheck ? evaluate(rootPosition, weights) : alpha;

    const moves = rootPosition.generateMoves();
    const ordered = orderMoves(
      inCheck ? moves : moves.filter((move) => (move.flags & (FLAG_CAPTURE | FLAG_PROMO)) !== 0),
      rootPosition,
      null,
      null,
    );
    const us = rootPosition.turn;
    const them = (us ^ 1) as 0 | 1;
    let legal = 0;

    for (const move of ordered) {
      const undo = rootPosition.makeMove(move);
      try {
        if (rootPosition.isAttacked(rootPosition.kings[us], them)) continue;
        legal += 1;
        const score = -quiescence(-beta, -alpha, ply + 1);
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
      } finally {
        rootPosition.unmakeMove(undo);
      }
    }
    if (inCheck && legal === 0) return -(MATE_SCORE - ply);
    return alpha;
  };

  const negamax = (depth: number, alpha: number, beta: number, ply: number): number => {
    nodes += 1;
    if ((nodes & 1023) === 0) checkLimits();

    const hash = rootPosition.hash;
    if (ply > 0 && repetitionDraw(hash, rootPosition.halfmove)) return 0;

    const alphaOriginal = alpha;
    const entry = tt.get(hash);
    const ttMove = entry?.move ?? null;
    if (entry) {
      const cached = entryScore(entry, alpha, beta, depth);
      if (cached !== null) return cached;
    }

    if (depth <= 0) return quiescence(alpha, beta, ply);

    const us = rootPosition.turn;
    const them = (us ^ 1) as 0 | 1;
    const inCheck = rootPosition.inCheck();
    // Extend a check: the reply is the part a shallow search usually misses.
    const extension = inCheck && ply < 10 ? 1 : 0;
    const moves = orderMoves(rootPosition.generateMoves(), rootPosition, ttMove, killers[ply]?.[0] ?? null);
    let legalCount = 0;
    let best = -INFINITY;
    let bestMoveHere: Move | null = null;
    let moveIndex = 0;

    for (const move of moves) {
      const quietMove = (move.flags & (FLAG_CAPTURE | FLAG_PROMO)) === 0;
      // Late quiet moves are unlikely to beat the best line. Search them one
      // ply shallower first, then look again if they surprise us.
      const reduction = depth >= 3 && moveIndex >= 3 && quietMove && !inCheck ? 1 : 0;
      moveIndex += 1;
      const undo = rootPosition.makeMove(move);
      let score: number;
      try {
        if (rootPosition.isAttacked(rootPosition.kings[us], them)) continue;
        legalCount += 1;
        historyCounts.set(rootPosition.hash, (historyCounts.get(rootPosition.hash) ?? 0) + 1);
        const nextDepth = depth - 1 + extension;
        try {
          if (reduction) {
            score = -negamax(nextDepth - reduction, -beta, -alpha, ply + 1);
            if (score > alpha) score = -negamax(nextDepth, -beta, -alpha, ply + 1);
          } else {
            score = -negamax(nextDepth, -beta, -alpha, ply + 1);
          }
        } finally {
          historyCounts.set(rootPosition.hash, (historyCounts.get(rootPosition.hash) ?? 1) - 1);
        }
      } finally {
        rootPosition.unmakeMove(undo);
      }

      if (score > best) {
        best = score;
        bestMoveHere = move;
      }
      if (score > alpha) {
        alpha = score;
        if (!killers[ply]) killers[ply] = [null, null];
        if (!(move.flags & (FLAG_CAPTURE | FLAG_PROMO))) {
          const killer = killers[ply][0];
          if (!killer || killer.from !== move.from || killer.to !== move.to) {
            killers[ply][1] = killers[ply][0];
            killers[ply][0] = move;
          }
        }
      }
      if (alpha >= beta) break;
    }

    if (legalCount === 0) {
      return rootPosition.inCheck() ? -(MATE_SCORE - ply) : 0;
    }

    const flag = best <= alphaOriginal ? TT_UPPER : best >= beta ? TT_LOWER : TT_EXACT;
    const previous = tt.get(hash);
    if (!previous || previous.depth <= depth) {
      tt.set(hash, { depth, score: best, flag, move: bestMoveHere, age: 0 });
    }
    return best;
  };

  /** Full-window root scores: slower, but every candidate is a real number. */
  const exactRootScores = (depth: number): RootCandidate[] => {
    const candidates: RootCandidate[] = [];
    for (const move of legal) {
      const undo = rootPosition.makeMove(move);
      let score = -INFINITY;
      try {
        historyCounts.set(rootPosition.hash, (historyCounts.get(rootPosition.hash) ?? 0) + 1);
        try {
          score = -negamax(depth - 1, -INFINITY, INFINITY, 1);
        } finally {
          historyCounts.set(rootPosition.hash, (historyCounts.get(rootPosition.hash) ?? 1) - 1);
        }
      } finally {
        rootPosition.unmakeMove(undo);
      }
      candidates.push({
        move,
        uci: moveToUci(move),
        san: sanOf(rootPosition, move),
        score,
        pv: [],
      });
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  };

  try {
    for (let depth = 1; depth <= maxDepth; depth += 1) {
      killers = [];
      let alpha = -INFINITY;
      const beta = INFINITY;
      let iterationBest: Move | null = null;
      let iterationScore = -INFINITY;
      const iterationCandidates: RootCandidate[] = [];

      if (options.exactRoot) {
        const scored = exactRootScores(depth);
        if (scored.length) {
          iterationBest = scored[0].move;
          iterationScore = scored[0].score;
          iterationCandidates.push(...scored);
        }
      } else {
        for (const move of orderMoves(legal, rootPosition, bestMove, null)) {
          const undo = rootPosition.makeMove(move);
          let score: number;
          try {
            historyCounts.set(rootPosition.hash, (historyCounts.get(rootPosition.hash) ?? 0) + 1);
            try {
              score = -negamax(depth - 1, -beta, -alpha, 1);
            } finally {
              historyCounts.set(rootPosition.hash, (historyCounts.get(rootPosition.hash) ?? 1) - 1);
            }
          } finally {
            rootPosition.unmakeMove(undo);
          }
          iterationCandidates.push({
            move,
            uci: moveToUci(move),
            san: sanOf(rootPosition, move),
            score,
            pv: [],
          });
          if (score > iterationScore) {
            iterationScore = score;
            iterationBest = move;
          }
          if (score > alpha) alpha = score;
        }
      }

      if (iterationBest) {
        bestMove = iterationBest;
        bestScore = iterationScore;
        completedDepth = depth;
        rootLines = iterationCandidates.sort((a, b) => b.score - a.score);
      }

      // Extract the principal variation from the transposition table,
      // starting with the root move (the root itself is never stored).
      const line: Move[] = [];
      const seen = new Set<number>();
      const cursor = rootPosition.clone();
      if (bestMove) {
        const first = cursor.moveFromUci(moveToUci(bestMove));
        if (first) {
          line.push(first);
          cursor.makeMove(first);
          seen.add(cursor.hash);
          for (let i = 0; i < 12; i += 1) {
            const probe = tt.get(cursor.hash);
            if (!probe?.move) break;
            const legal = cursor.moveFromUci(moveToUci(probe.move));
            if (!legal) break;
            line.push(legal);
            cursor.makeMove(legal);
            if (seen.has(cursor.hash)) break;
            seen.add(cursor.hash);
          }
        }
      }
      pv = line;
    }
  } catch (error) {
    if (error instanceof SearchAbort) {
      aborted = true;
    } else {
      throw error;
    }
  }

  // A node/time abort can land before the first iteration commits. Always
  // leave the caller with a legal, scored fallback rather than no move at all.
  if (!rootLines.length && legal.length) {
    const fallback: RootCandidate[] = legal.map((move) => {
      const undo = rootPosition.makeMove(move);
      const score = -evaluate(rootPosition, weights);
      rootPosition.unmakeMove(undo);
      return {
        move,
        uci: moveToUci(move),
        san: sanOf(rootPosition, move),
        score,
        pv: [],
      };
    });
    fallback.sort((a, b) => b.score - a.score);
    rootLines = fallback;
    bestMove = fallback[0].move;
    bestScore = fallback[0].score;
  }

  const pvUci: string[] = [];
  {
    let cursor = rootPosition.clone();
    for (const move of pv) {
      const legalMove = cursor.moveFromUci(moveToUci(move));
      if (!legalMove) break;
      pvUci.push(moveToUci(legalMove));
      cursor.makeMove(legalMove);
    }
  }

  // Give every root candidate a short continuation, so a spectator can read
  // what the engine expects after *each* move rather than only the best one.
  if (options.wantSan) {
    for (const candidate of rootLines.slice(0, 14)) {
      const line: Move[] = [candidate.move];
      const cursor = rootPosition.clone();
      cursor.makeMove(candidate.move);
      const seen = new Set<number>([cursor.hash]);
      for (let index = 0; index < 5; index += 1) {
        const probe = tt.get(cursor.hash);
        if (!probe?.move) break;
        const legalMove = cursor.moveFromUci(moveToUci(probe.move));
        if (!legalMove) break;
        line.push(legalMove);
        cursor.makeMove(legalMove);
        if (seen.has(cursor.hash)) break;
        seen.add(cursor.hash);
      }
      const sanLine: string[] = [];
      const reader = rootPosition.clone();
      for (const move of line) {
        const legalMove = reader.moveFromUci(moveToUci(move));
        if (!legalMove) break;
        sanLine.push(moveToSan(reader, legalMove));
        reader.makeMove(legalMove);
      }
      candidate.pv = line.map((move) => moveToUci(move));
      candidate.pvSan = sanLine;
    }
  }

  // Convert score to side-to-move perspective (negamax root already is).
  const score = rootLines[0]?.score ?? bestScore;
  const mateIn =
    Math.abs(score) > MATE_SCORE - 1000
      ? Math.sign(score) * Math.ceil((MATE_SCORE - Math.abs(score)) / 2)
      : null;

  const candidates = options.maxCandidates
    ? rootLines.slice(0, options.maxCandidates)
    : rootLines;

  return {
    bestMove,
    bestUci: bestMove ? moveToUci(bestMove) : '',
    bestSan: bestMove ? sanOf(rootPosition, bestMove) : '',
    score,
    mateIn,
    depth: completedDepth,
    nodes,
    timeMs: Date.now() - start,
    pv: pvUci,
    candidates,
    aborted,
    branching,
  };
}

export interface PickOptions {
  weights: Weights;
  depth: number;
  nodeLimit?: number;
  timeMs?: number;
  noiseCp?: number;
  history?: number[];
}

/** Pick a move with a controlled amount of randomness for weak/exploratory play. */
export function pickMove(position: Position, options: PickOptions): { move: Move | null; result: SearchResult } {
  const noise = options.noiseCp ?? 0;
  const result = search(position, {
    depth: options.depth,
    weights: options.weights,
    nodeLimit: options.nodeLimit,
    timeMs: options.timeMs,
    // Fail-low root scores are upper bounds, not true values. Any noisy
    // selection needs exact scores or it will happily pick a worse move.
    exactRoot: noise > 0,
    maxCandidates: 40,
    history: options.history,
  });
  if (!result.candidates.length) return { move: null, result };
  if (noise <= 0) return { move: result.candidates[0].move, result };

  const best = result.candidates[0].score;
  const pool = result.candidates.filter((candidate) => candidate.score >= best - noise);
  // Weight toward the better moves, but leave real room for exploration.
  let pick = pool[0];
  if (pool.length > 1) {
    const weights = pool.map((candidate) => 1 + (candidate.score - (best - noise)) / Math.max(1, noise));
    const total = weights.reduce((sum, value) => sum + value, 0);
    let roll = Math.random() * total;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= weights[i];
      if (roll <= 0) {
        pick = pool[i];
        break;
      }
    }
  }
  return { move: pick.move, result };
}

/** Pure random legal mover, used as the lowest benchmark anchor. */
export function randomMove(position: Position): Move | null {
  const legal = position.legalMoves();
  if (!legal.length) return null;
  return legal[Math.floor(Math.random() * legal.length)];
}

/**
 * Pick one of the root candidates with a controllable amount of exploration.
 * `noiseCp = 0` always takes the engine's best move. Otherwise candidates
 * within that many centipawns are weighted toward the top.
 */
export function chooseRootCandidate(candidates: RootCandidate[], noiseCp = 0): RootCandidate | null {
  if (!candidates.length) return null;
  if (noiseCp <= 0) return candidates[0];
  const best = candidates[0].score;
  const pool = candidates.filter((candidate) => candidate.score >= best - noiseCp);
  if (pool.length <= 1) return pool[0] ?? candidates[0];
  const weights = pool.map((candidate) => 1 + (candidate.score - (best - noiseCp)) / Math.max(1, noiseCp));
  const total = weights.reduce((sum, value) => sum + value, 0);
  let roll = Math.random() * total;
  for (let index = 0; index < pool.length; index += 1) {
    roll -= weights[index];
    if (roll <= 0) return pool[index];
  }
  return pool[pool.length - 1];
}

export { MATE_SCORE, INFINITY };
