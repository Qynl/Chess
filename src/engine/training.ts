/**
 * PROJECT ZERO training loop.
 *
 * One generation:
 *   1. Self-play games with the current model (epsilon noise for exploration).
 *   2. Outcome-based gradient step on the evaluation weights.
 *   3. A gating match of the candidate against the incumbent, same depth,
 *      same openings. The candidate is promoted only if it actually scores
 *      well; otherwise the incumbent survives.
 *   4. Periodically, a benchmark gauntlet against fixed anchors measures Elo.
 *
 * Everything here is deterministic given the openings and noise; no result
 * is invented. If a candidate loses its gate, the profile does not advance.
 */
import { MATE_SCORE, Move } from './constants';
import { Game } from './game';
import { Position } from './position';
import { FEATURE_COUNT, FEATURES, Weights, seedWeights, vectorToWeights, weightsVector } from './model';
import { extractFeatures } from './eval';
import { pickMove, randomMove, search } from './search';
import { openingFor, randomOpening } from './openings';

export type GameOutcome = '1-0' | '0-1' | '1/2-1/2';

export interface TrainingSample {
  f: Float64Array;
  turn: 0 | 1;
  /** null when the game was adjudicated at the move limit: no lesson. */
  z: number | null;
}

export interface PlayedGame {
  moves: string[];
  outcome: GameOutcome;
  reason: string;
  plies: number;
  nodes: number;
  samples: TrainingSample[];
  durationMs: number;
  decisive: boolean;
}

export interface ModelPlayer {
  weights: Weights;
  depth: number;
  noiseCp: number;
  nodeLimit: number;
  random?: boolean;
}

export function outcomeValue(outcome: GameOutcome): number {
  if (outcome === '1-0') return 1;
  if (outcome === '0-1') return -1;
  return 0;
}

export function depthForGeneration(generation: number): number {
  if (generation < 3) return 1;
  if (generation < 9) return 2;
  return 3;
}

export function noiseForGeneration(generation: number): number {
  if (generation < 2) return 90;
  if (generation < 5) return 55;
  if (generation < 10) return 25;
  if (generation < 18) return 8;
  return 0;
}

export function nodeLimitForDepth(depth: number): number {
  if (depth <= 1) return 2500;
  if (depth === 2) return 18_000;
  return 60_000;
}

export function chooseMove(game: Game, player: ModelPlayer): { move: Move | null; nodes: number } {
  if (player.random) {
    return { move: randomMove(game.position), nodes: 1 };
  }
  const { move, result } = pickMove(game.position, {
    weights: player.weights,
    depth: player.depth,
    nodeLimit: player.nodeLimit,
    noiseCp: player.noiseCp,
    history: game.hashHistory(),
  });
  return { move, nodes: result.nodes };
}

export function playGame(options: {
  white: ModelPlayer;
  black: ModelPlayer;
  opening?: string[];
  maxPlies?: number;
  collectSamples?: boolean;
  sampleSide?: 0 | 1 | 'both';
  /** Test protocol: award a win when one side is 3.5+ pawns up at the ply cap. */
  adjudicateMaterial?: boolean;
}): PlayedGame {
  const start = Date.now();
  const game = new Game();
  const samples: TrainingSample[] = [];
  const maxPlies = options.maxPlies ?? 140;
  let nodes = 0;

  for (const uci of options.opening ?? []) {
    if (!game.playUci(uci)) break;
  }

  for (let ply = 0; ply < maxPlies; ply += 1) {
    const status = game.status();
    if (status.over) break;
    const player = game.turn === 0 ? options.white : options.black;

    const sampleSide = options.sampleSide ?? 'both';
    if (options.collectSamples && !player.random && (sampleSide === 'both' || sampleSide === game.turn)) {
      samples.push({
        f: extractFeatures(game.position),
        turn: game.turn,
        z: null,
      });
    }

    const { move, nodes: movedNodes } = chooseMove(game, player);
    nodes += movedNodes;
    if (!move) break;
    game.playMove(move, false);
  }

  const status = game.status();
  let outcome: GameOutcome;
  let reason: string;
  let decisive = false;
  if (status.over) {
    outcome = status.code === '*' ? '1/2-1/2' : (status.code as GameOutcome);
    reason = status.reason;
    decisive = outcome !== '1/2-1/2';
    const z = outcomeValue(outcome);
    for (const sample of samples) sample.z = z;
  } else if (options.adjudicateMaterial) {
    const material = game.position.materialCount();
    if (material >= 3.5) {
      outcome = '1-0';
      reason = 'Adjudicated: material advantage at the ply cap';
    } else if (material <= -3.5) {
      outcome = '0-1';
      reason = 'Adjudicated: material advantage at the ply cap';
    } else {
      outcome = '1/2-1/2';
      reason = 'Adjudicated draw at the ply cap';
    }
    // Adjudicated finishes are real test results but deliberately produce no
    // training labels: only checkmates, repetition and the fifty-move rule teach.
  } else {
    outcome = '1/2-1/2';
    reason = 'Adjudicated draw at the move limit';
  }

  return {
    moves: game.history.map((entry) => entry.uci),
    outcome,
    reason,
    plies: game.history.length,
    nodes,
    samples,
    durationMs: Date.now() - start,
    decisive,
  };
}

export interface LearnResult {
  weights: Weights;
  loss: number;
  samples: number;
}

/**
 * One pass of logistic regression on game outcomes.
 * The model's static evaluation is pushed toward the result the game reached.
 */
export function learn(weights: Weights, samples: TrainingSample[], learningRate: number): LearnResult {
  const w = weightsVector(weights);
  const gradient = new Float64Array(FEATURE_COUNT);
  let loss = 0;
  let used = 0;
  let totalWeight = 0;

  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    if (sample.z === null) continue;
    // Positions near the end of a game are better evidence than the quiet opening.
    const recency = Math.max(0.15, Math.pow(0.99, samples.length - index));
    const perspective = sample.turn === 0 ? 1 : -1;
    const target = (sample.z as number) * perspective;
    let dot = 0;
    let norm = 0;
    for (let i = 0; i < FEATURE_COUNT; i += 1) {
      const feature = sample.f[i] * perspective;
      dot += w[i] * feature;
      norm += feature * feature;
    }
    const prediction = Math.tanh(dot / 400);
    const error = target - prediction;
    loss += error * error;
    used += 1;
    totalWeight += recency;
    const scale = (learningRate * error * (1 - prediction * prediction) * recency) / (1 + norm / 40);
    for (let i = 0; i < FEATURE_COUNT; i += 1) {
      gradient[i] += scale * sample.f[i] * perspective;
    }
  }

  if (used === 0) return { weights, loss: 0, samples: 0 };
  const candidate = new Float64Array(FEATURE_COUNT);
  for (let i = 0; i < FEATURE_COUNT; i += 1) {
    const step = gradient[i] / Math.max(1, totalWeight);
    candidate[i] = w[i] + Math.max(-12, Math.min(12, step));
  }
  return {
    weights: vectorToWeights(candidate),
    loss: loss / used,
    samples: used,
  };
}

export interface TrainingBatch {
  samples: TrainingSample[];
  games: number;
  decisive: number;
  nodes: number;
  plies: number;
  lines: string[];
  durationMs: number;
}

/**
 * Mixed experience: self-play plus games against fixed sparring partners.
 * Only our model's positions are sampled; adversarial positions would teach
 * the wrong side of the board. Adjudicated games contribute no labels.
 */
export function collectTrainingBatch(options: {
  weights: Weights;
  depth: number;
  games: number;
  nodeLimit: number;
  maxPlies?: number;
  onGame?: (info: { index: number; outcome: GameOutcome; decisive: boolean; reason: string; plies: number }) => void;
}): TrainingBatch {
  const batch: TrainingBatch = {
    samples: [],
    games: 0,
    decisive: 0,
    nodes: 0,
    plies: 0,
    lines: [],
    durationMs: 0,
  };
  const start = Date.now();
  const maxPlies = options.maxPlies ?? 140;

  for (let index = 0; index < options.games; index += 1) {
    const modelIsWhite = index % 2 === 0;
    const sparring = index % 4;
    let opponentWeights = options.weights;
    let opponentDepth = options.depth;
    let opponentNoise = 45;
    let opponentLimit = options.nodeLimit;
    let random = false;
    if (sparring === 3) {
      random = true;
    } else if (sparring === 2) {
      opponentWeights = ANCHORS[2].weights;
      opponentDepth = 1;
      opponentNoise = 90;
      opponentLimit = 2500;
    }

    const model: ModelPlayer = {
      weights: options.weights,
      depth: options.depth,
      noiseCp: 35,
      nodeLimit: options.nodeLimit,
    };
    const opponent: ModelPlayer = {
      weights: opponentWeights,
      depth: opponentDepth,
      noiseCp: opponentNoise,
      nodeLimit: opponentLimit,
      random,
    };

    const played = playGame({
      white: modelIsWhite ? model : opponent,
      black: modelIsWhite ? opponent : model,
      opening: randomOpening(),
      maxPlies,
      collectSamples: true,
      sampleSide: modelIsWhite ? 0 : 1,
    });

    batch.samples.push(...played.samples);
    batch.games += 1;
    if (played.decisive) batch.decisive += 1;
    batch.nodes += played.nodes;
    batch.plies += played.plies;
    batch.lines.push(`${played.moves.join(' ')} ${played.outcome}`);
    options.onGame?.({
      index,
      outcome: played.outcome,
      decisive: played.decisive,
      reason: played.reason,
      plies: played.plies,
    });
  }

  batch.durationMs = Date.now() - start;
  return batch;
}

export interface MatchResult {
  score: number;
  wins: number;
  draws: number;
  losses: number;
  games: number;
  nodes: number;
  plies: number;
  durationMs: number;
  lines: string[];
}

export function match(
  first: ModelPlayer,
  second: ModelPlayer,
  options: {
    games: number;
    maxPlies?: number;
    openingOffset?: number;
    onGame?: (index: number, result: { outcome: GameOutcome; firstIsWhite: boolean; moves: string[] }) => void;
  },
): MatchResult {
  const start = Date.now();
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let nodes = 0;
  let plies = 0;
  const lines: string[] = [];

  for (let i = 0; i < options.games; i += 1) {
    const firstIsWhite = i % 2 === 0;
    const opening = openingFor((options.openingOffset ?? 0) + Math.floor(i / 2));
    const game = playGame({
      white: firstIsWhite ? first : second,
      black: firstIsWhite ? second : first,
      opening,
      maxPlies: options.maxPlies ?? 130,
      adjudicateMaterial: true,
    });
    nodes += game.nodes;
    plies += game.plies;
    const firstScore =
      game.outcome === '1/2-1/2' ? 0.5 : (game.outcome === '1-0') === firstIsWhite ? 1 : 0;
    if (firstScore === 1) wins += 1;
    else if (firstScore === 0.5) draws += 1;
    else losses += 1;
    lines.push(`${game.moves.join(' ')} ${game.outcome}`);
    options.onGame?.(i, { outcome: game.outcome, firstIsWhite, moves: game.moves });
  }

  const games = Math.max(1, options.games);
  return {
    score: (wins + draws * 0.5) / games,
    wins,
    draws,
    losses,
    games,
    nodes,
    plies,
    durationMs: Date.now() - start,
    lines,
  };
}

/** A "passed pawn" is nice; a passed gate is better. */
export function gateCandidate(
  candidate: Weights,
  incumbent: Weights,
  options: { games: number; depth: number; nodeLimit: number; maxPlies?: number; openingOffset?: number },
): MatchResult & { promoted: boolean; required: number } {
  const required = 0.55;
  const first = match(
    { weights: candidate, depth: options.depth, noiseCp: 0, nodeLimit: options.nodeLimit },
    { weights: incumbent, depth: options.depth, noiseCp: 0, nodeLimit: options.nodeLimit },
    {
      games: options.games,
      maxPlies: options.maxPlies ?? 120,
      openingOffset: options.openingOffset ?? 0,
    },
  );

  // A borderline pass gets a second, independent set of openings before promotion.
  if (first.score >= 0.53 && first.score < 0.62) {
    const second = match(
      { weights: candidate, depth: options.depth, noiseCp: 0, nodeLimit: options.nodeLimit },
      { weights: incumbent, depth: options.depth, noiseCp: 0, nodeLimit: options.nodeLimit },
      {
        games: options.games,
        maxPlies: options.maxPlies ?? 120,
        openingOffset: (options.openingOffset ?? 0) + 7,
      },
    );
    const combined: MatchResult = {
      score: (first.score * first.games + second.score * second.games) / (first.games + second.games),
      wins: first.wins + second.wins,
      draws: first.draws + second.draws,
      losses: first.losses + second.losses,
      games: first.games + second.games,
      nodes: first.nodes + second.nodes,
      plies: first.plies + second.plies,
      durationMs: first.durationMs + second.durationMs,
      lines: [...first.lines, ...second.lines],
    };
    return { ...combined, promoted: combined.score >= required, required };
  }

  return { ...first, promoted: first.score >= required, required };
}

export interface TrainingStepOptions {
  weights: Weights;
  generation: number;
  games: number;
  gateGames: number;
  depth: number;
  nodeLimit: number;
  learningRate: number;
  maxPlies?: number;
  onGame?: (info: { index: number; outcome: GameOutcome; decisive: boolean; reason: string; plies: number }) => void;
}

export interface TrainingStepResult {
  batch: TrainingBatch;
  candidate: Weights;
  gate: MatchResult & { promoted: boolean; required: number };
  weights: Weights;
  promoted: boolean;
  loss: number;
  samples: number;
  durationMs: number;
}

export function runTrainingStep(options: TrainingStepOptions): TrainingStepResult {
  const start = Date.now();
  const batch = collectTrainingBatch({
    weights: options.weights,
    depth: options.depth,
    games: options.games,
    nodeLimit: options.nodeLimit,
    maxPlies: options.maxPlies ?? 140,
    onGame: options.onGame,
  });
  const learned = learn(options.weights, batch.samples, options.learningRate);
  const gate = gateCandidate(learned.weights, options.weights, {
    games: options.gateGames,
    depth: Math.min(3, options.depth),
    nodeLimit: options.nodeLimit,
    maxPlies: 120,
    openingOffset: options.generation * 2 + 1,
  });
  const weights = gate.promoted ? learned.weights : options.weights;
  return {
    batch,
    candidate: learned.weights,
    gate,
    weights,
    promoted: gate.promoted,
    loss: learned.loss,
    samples: learned.samples,
    durationMs: Date.now() - start,
  };
}

/* ------------------------------------------------------------------ */
/* Fixed benchmark anchors                                             */
/* ------------------------------------------------------------------ */

export interface Anchor {
  id: string;
  name: string;
  rating: number;
  depth: number;
  noiseCp: number;
  nodeLimit: number;
  weights: Weights;
  random?: boolean;
  blurb: string;
}

function blendWeights(a: Weights, b: Weights, t: number): Weights {
  const out: Weights = {};
  for (const spec of FEATURES) out[spec.key] = a[spec.key] * (1 - t) + b[spec.key] * t;
  return out;
}

const seed = seedWeights();
const prior = Object.fromEntries(FEATURES.map((feature) => [feature.key, feature.prior])) as Weights;

export const ANCHORS: Anchor[] = [
  {
    id: 'random',
    name: 'Random mover',
    rating: 300,
    depth: 0,
    noiseCp: 0,
    nodeLimit: 0,
    weights: seed,
    random: true,
    blurb: 'Legal moves only. The bottom of the ladder.',
  },
  {
    id: 'novice',
    name: 'Novice',
    rating: 550,
    depth: 1,
    noiseCp: 150,
    nodeLimit: 4000,
    weights: seed,
    blurb: 'Gen-0 material values, one ply, heavy noise.',
  },
  {
    id: 'student',
    name: 'Student',
    rating: 850,
    depth: 2,
    noiseCp: 55,
    nodeLimit: 6000,
    weights: blendWeights(seed, prior, 0.45),
    blurb: 'Two plies with half the hand-tuned reference.',
  },
  {
    id: 'club',
    name: 'Club player',
    rating: 1150,
    depth: 2,
    noiseCp: 0,
    nodeLimit: 14_000,
    weights: prior,
    blurb: 'Two plies and the full hand-tuned reference evaluation.',
  },
];

export interface AnchorResult {
  id: string;
  name: string;
  rating: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  score: number;
}

export interface EloEstimate {
  rating: number;
  ci95: number;
  games: number;
  provisional: boolean;
  method: string;
  updatedAt: number;
  anchors: AnchorResult[];
}

const LN10_400 = Math.LN10 / 400;

function expectedScore(rating: number, opponent: number): number {
  return 1 / (1 + Math.pow(10, (opponent - rating) / 400));
}

/**
 * Maximum-likelihood Elo from a gauntlet against anchors with known ratings.
 * A 0/1 score is smoothed by half a game so the estimate stays finite; the
 * reported interval widens accordingly.
 */
export function estimateElo(results: AnchorResult[]): { rating: number; ci95: number } {
  const games = results.reduce((sum, result) => sum + result.games, 0);
  if (!games) return { rating: 0, ci95: 0 };
  const observed = results.map((result) => ({
    ...result,
    score: Math.min(1 - 0.5 / result.games, Math.max(0.5 / result.games, result.score)),
  }));

  let low = 100;
  let high = 2800;
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const mid = (low + high) / 2;
    let gradient = 0;
    for (const result of observed) {
      const expected = expectedScore(mid, result.rating);
      gradient += result.games * (result.score - expected) * LN10_400;
    }
    // Score increases with rating, so a positive gradient means go higher.
    if (gradient > 0) low = mid;
    else high = mid;
  }
  const rating = Math.round((low + high) / 2);

  let fisher = 0;
  for (const result of observed) {
    const expected = expectedScore(rating, result.rating);
    fisher += result.games * LN10_400 * LN10_400 * expected * (1 - expected);
  }
  const ci95 = fisher > 0 ? Math.round(196 * (1 / Math.sqrt(fisher)) / 100) : 0;
  return { rating, ci95 };
}

export function runBenchmark(options: {
  weights: Weights;
  depth: number;
  noiseCp: number;
  gamesPerAnchor: number;
  nodeLimit: number;
  onAnchor?: (result: AnchorResult, index: number) => void;
}): EloEstimate {
  const anchorResults: AnchorResult[] = [];
  ANCHORS.forEach((anchor, index) => {
    const player: ModelPlayer = {
      weights: options.weights,
      depth: options.depth,
      noiseCp: options.noiseCp,
      nodeLimit: options.nodeLimit,
    };
    const opponent: ModelPlayer = {
      weights: anchor.weights,
      depth: anchor.depth,
      noiseCp: anchor.noiseCp,
      nodeLimit: anchor.nodeLimit,
      random: anchor.random,
    };
    const result = match(player, opponent, {
      games: options.gamesPerAnchor,
      maxPlies: 120,
      openingOffset: index * 3,
    });
    const entry: AnchorResult = {
      id: anchor.id,
      name: anchor.name,
      rating: anchor.rating,
      games: result.games,
      wins: result.wins,
      draws: result.draws,
      losses: result.losses,
      score: result.score,
    };
    anchorResults.push(entry);
    options.onAnchor?.(entry, index);
  });

  const { rating, ci95 } = estimateElo(anchorResults);
  const games = anchorResults.reduce((sum, result) => sum + result.games, 0);
  return {
    rating,
    ci95,
    games,
    provisional: games < 40,
    method: 'Maximum likelihood over a fixed four-opponent gauntlet. Internal lab scale.',
    updatedAt: Date.now(),
    anchors: anchorResults,
  };
}

/** Classic logistic mapping, used only to display a win probability between two models. */
export function winProbability(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

export { MATE_SCORE, search, Position };
