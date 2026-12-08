/**
 * The trainable part of PROJECT ZERO.
 *
 * The evaluation is a linear model over 20 interpretable chess features.
 * Generation 0 knows only approximate material values; every positional
 * weight starts at zero and is learned from game outcomes.
 */

export type Weights = Record<string, number>;

export interface FeatureSpec {
  key: string;
  label: string;
  group: 'Material' | 'Structure' | 'Activity' | 'King safety' | 'Development';
  description: string;
  /** Multiplier applied to the raw white-minus-black count. */
  scale: number;
  min: number;
  max: number;
  seed: number;
  prior: number;
  learnable: boolean;
}

export const FEATURES: FeatureSpec[] = [
  {
    key: 'mat_pawn',
    label: 'Pawn',
    group: 'Material',
    description: 'What one extra pawn is worth to the model.',
    scale: 1,
    min: 40,
    max: 220,
    seed: 100,
    prior: 100,
    learnable: true,
  },
  {
    key: 'mat_knight',
    label: 'Knight',
    group: 'Material',
    description: 'Value of a knight relative to a pawn.',
    scale: 1,
    min: 120,
    max: 520,
    seed: 280,
    prior: 320,
    learnable: true,
  },
  {
    key: 'mat_bishop',
    label: 'Bishop',
    group: 'Material',
    description: 'Value of a bishop, before the bishop-pair bonus.',
    scale: 1,
    min: 120,
    max: 540,
    seed: 300,
    prior: 330,
    learnable: true,
  },
  {
    key: 'mat_rook',
    label: 'Rook',
    group: 'Material',
    description: 'Value of a rook.',
    scale: 1,
    min: 240,
    max: 800,
    seed: 420,
    prior: 500,
    learnable: true,
  },
  {
    key: 'mat_queen',
    label: 'Queen',
    group: 'Material',
    description: 'Value of the queen.',
    scale: 1,
    min: 500,
    max: 1500,
    seed: 760,
    prior: 900,
    learnable: true,
  },
  {
    key: 'pawn_advance',
    label: 'Pawn advance',
    group: 'Structure',
    description: 'Progress of your pawns up the board.',
    scale: 1 / 8,
    min: -60,
    max: 120,
    seed: 0,
    prior: 8,
    learnable: true,
  },
  {
    key: 'center_pawns',
    label: 'Central pawns',
    group: 'Structure',
    description: 'Pawns standing on d4/e4 (or d5/e5 for Black).',
    scale: 1,
    min: -60,
    max: 100,
    seed: 0,
    prior: 12,
    learnable: true,
  },
  {
    key: 'doubled_pawns',
    label: 'Doubled pawns',
    group: 'Structure',
    description: 'Pawns stacked on one file. Usually a weakness.',
    scale: 1,
    min: -120,
    max: 40,
    seed: 0,
    prior: -14,
    learnable: true,
  },
  {
    key: 'isolated_pawns',
    label: 'Isolated pawns',
    group: 'Structure',
    description: 'Pawns with no friendly pawns on adjacent files.',
    scale: 1,
    min: -120,
    max: 40,
    seed: 0,
    prior: -16,
    learnable: true,
  },
  {
    key: 'passed_pawns',
    label: 'Passed pawns',
    group: 'Structure',
    description: 'Pawns with a clear path, weighted by how far they have run.',
    scale: 1 / 3,
    min: -40,
    max: 160,
    seed: 0,
    prior: 30,
    learnable: true,
  },
  {
    key: 'pawn_islands',
    label: 'Pawn islands',
    group: 'Structure',
    description: 'Separated groups of pawns.',
    scale: 1 / 2,
    min: -100,
    max: 40,
    seed: 0,
    prior: -10,
    learnable: true,
  },
  {
    key: 'mobility',
    label: 'Mobility',
    group: 'Activity',
    description: 'How many squares your pieces control.',
    scale: 1 / 12,
    min: -80,
    max: 80,
    seed: 0,
    prior: 10,
    learnable: true,
  },
  {
    key: 'king_shield',
    label: 'King pawn shield',
    group: 'King safety',
    description: 'Friendly pawns in front of the king.',
    scale: 1 / 3,
    min: -80,
    max: 100,
    seed: 0,
    prior: 14,
    learnable: true,
  },
  {
    key: 'castled',
    label: 'Castled',
    group: 'King safety',
    description: 'Reward for having castled the king to safety.',
    scale: 1,
    min: -40,
    max: 80,
    seed: 0,
    prior: 28,
    learnable: true,
  },
  {
    key: 'bishop_pair',
    label: 'Bishop pair',
    group: 'Activity',
    description: 'Bonus for owning both bishops.',
    scale: 1,
    min: -20,
    max: 90,
    seed: 0,
    prior: 26,
    learnable: true,
  },
  {
    key: 'rook_open_file',
    label: 'Rook open file',
    group: 'Activity',
    description: 'Rooks on files without pawns.',
    scale: 1 / 2,
    min: -40,
    max: 80,
    seed: 0,
    prior: 18,
    learnable: true,
  },
  {
    key: 'rook_seventh',
    label: 'Rook on the 7th',
    group: 'Activity',
    description: 'A rook on the opponent’s second rank.',
    scale: 1,
    min: -20,
    max: 90,
    seed: 0,
    prior: 20,
    learnable: true,
  },
  {
    key: 'development',
    label: 'Development',
    group: 'Development',
    description: 'Knights and bishops moved off their starting squares.',
    scale: 1 / 4,
    min: -40,
    max: 80,
    seed: 0,
    prior: 12,
    learnable: true,
  },
  {
    key: 'early_queen',
    label: 'Early queen',
    group: 'Development',
    description: 'Penalty for bringing the queen out before the minor pieces.',
    scale: 1,
    min: -80,
    max: 20,
    seed: 0,
    prior: -14,
    learnable: true,
  },
  {
    key: 'connected_rooks',
    label: 'Connected rooks',
    group: 'Activity',
    description: 'Rooks defending each other along a rank or file.',
    scale: 1 / 2,
    min: -30,
    max: 60,
    seed: 0,
    prior: 10,
    learnable: true,
  },
  {
    key: 'central_control',
    label: 'Central control',
    group: 'Activity',
    description: 'Attacks on the four central squares by pieces.',
    scale: 1,
    min: -40,
    max: 60,
    seed: 0,
    prior: 5,
    learnable: true,
  },
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);
export const FEATURE_INDEX: Record<string, number> = Object.fromEntries(
  FEATURE_KEYS.map((key, index) => [key, index]),
);
export const FEATURE_COUNT = FEATURES.length;
export const TEMPO = 10;

/**
 * Level 0: approximate material values plus a third of the reference
 * positional instinct. Enough to trade and mate, weak enough to lose to
 * a careful beginner, with room for every positional term to be learned.
 */
export function seedWeights(): Weights {
  return Object.fromEntries(
    FEATURES.map((feature) => [
      feature.key,
      feature.group === 'Material' ? feature.seed : Math.round(feature.prior * 0.3),
    ]),
  );
}

/** Hand-tuned reference. Used by benchmark anchors and very soft regularisation. */
export function priorWeights(): Weights {
  return Object.fromEntries(FEATURES.map((feature) => [feature.key, feature.prior]));
}

export function cloneWeights(weights: Weights): Weights {
  return { ...weights };
}

export function sanitizeWeights(input: unknown): Weights {
  const base = seedWeights();
  if (!input || typeof input !== 'object') return base;
  const source = input as Record<string, unknown>;
  for (const spec of FEATURES) {
    const value = Number(source[spec.key]);
    if (!Number.isFinite(value)) continue;
    base[spec.key] = Math.min(spec.max, Math.max(spec.min, value));
  }
  return base;
}

export function weightsVector(weights: Weights): Float64Array {
  const vector = new Float64Array(FEATURE_COUNT);
  for (let i = 0; i < FEATURE_COUNT; i += 1) {
    const value = Number(weights[FEATURE_KEYS[i]]);
    vector[i] = Number.isFinite(value) ? value : FEATURES[i].seed;
  }
  return vector;
}

export function vectorToWeights(vector: Float64Array): Weights {
  const weights: Weights = {};
  for (let i = 0; i < FEATURE_COUNT; i += 1) {
    const spec = FEATURES[i];
    weights[spec.key] = Math.round(Math.min(spec.max, Math.max(spec.min, vector[i])) * 10) / 10;
  }
  return weights;
}

export function weightsL1Distance(a: Weights, b: Weights): number {
  let sum = 0;
  for (const spec of FEATURES) sum += Math.abs((a[spec.key] ?? 0) - (b[spec.key] ?? 0));
  return Math.round(sum);
}

/** A coarse, honest label for the level of a model. Not a rating. */
export function modelStage(generation: number): string {
  if (generation <= 0) return 'Gen 0 · basic instincts';
  if (generation < 5) return 'Beginner';
  if (generation < 12) return 'Apprentice';
  if (generation < 24) return 'Student';
  if (generation < 40) return 'Club';
  return 'Researcher';
}
