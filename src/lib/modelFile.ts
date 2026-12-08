import { FEATURES, Weights, sanitizeWeights, seedWeights } from '../engine/model';
import { EloEstimate } from '../engine/training';
import { AIProfile, DEFAULT_STATS } from './types';

export const MODEL_FORMAT = 'noughtmate.bottleneckmaster.model';
export const MODEL_VERSION = 1;

export interface ModelFile {
  format: string;
  formatVersion: number;
  engine: {
    name: string;
    version: string;
    codename: string;
    architecture: string;
    search: string;
    features: { key: string; label: string; group: string; description: string }[];
  };
  profile: {
    name: string;
    generation: number;
    createdAt: number;
    exportedAt: number;
    depth: number;
    noiseCp: number;
  };
  weights: Weights;
  training: {
    trainingGames: number;
    decisiveGames: number;
    positionsLearned: number;
    trainingMs: number;
    lastTrainedAt: number | null;
    history: AIProfile['history'];
  };
  elo: EloEstimate | null;
  license: { model: string; notes: string };
  usage: string;
}

export function buildModelFile(profile: AIProfile): ModelFile {
  return {
    format: MODEL_FORMAT,
    formatVersion: MODEL_VERSION,
    engine: {
      name: 'BottleNeckMaster',
      version: '1.0',
      codename: 'PROJECT ZERO',
      architecture: 'Linear evaluation over 21 interpretable features, negamax alpha-beta search with quiescence.',
      search: `depth ${profile.depth}, noise ${profile.noiseCp} cp, iterative deepening`,
      features: FEATURES.map((feature) => ({
        key: feature.key,
        label: feature.label,
        group: feature.group,
        description: feature.description,
      })),
    },
    profile: {
      name: profile.name,
      generation: profile.generation,
      createdAt: profile.createdAt,
      exportedAt: Date.now(),
      depth: profile.depth,
      noiseCp: profile.noiseCp,
    },
    weights: { ...profile.weights },
    training: {
      trainingGames: profile.stats.trainingGames,
      decisiveGames: profile.stats.decisiveGames,
      positionsLearned: profile.stats.positionsLearned,
      trainingMs: profile.stats.trainingMs,
      lastTrainedAt: profile.stats.lastTrainedAt,
      history: profile.history.slice(-200),
    },
    elo: profile.elo,
    license: {
      model: 'CC0-1.0 — the trained parameters are yours.',
      notes:
        'This file is the complete trained model. It needs no Stockfish and no network. Load it into the NOUGHTMATE engine (or the bundled standalone engine) to keep playing or continue training.',
    },
    usage:
      'const engine = NoughtmateEngine.create(model.weights); engine.bestMove("FEN", { depth: 2 })',
  };
}

export interface ImportedModel {
  name: string;
  weights: Weights;
  generation: number;
  stats: Partial<AIProfile['stats']>;
  history: AIProfile['history'];
  elo: EloEstimate | null;
}

export function parseModelFile(text: string): ImportedModel {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const record = parsed as Record<string, unknown>;
  const weightsSource =
    record.format === MODEL_FORMAT
      ? (record.weights as Record<string, unknown>)
      : record.weights && typeof record.weights === 'object'
        ? (record.weights as Record<string, unknown>)
        : record;
  const weights = sanitizeWeights(weightsSource);
  const provided = Object.keys(weightsSource ?? {}).filter((key) =>
    FEATURES.some((feature) => feature.key === key),
  ).length;
  if (provided < 8) {
    throw new Error('No usable model weights were found in that file.');
  }
  const profile = (record.profile ?? {}) as Record<string, unknown>;
  const training = (record.training ?? {}) as Record<string, unknown>;
  const history = Array.isArray(training.history) ? (training.history as AIProfile['history']) : [];
  const generation = Number(profile.generation ?? training.generation ?? 0);
  return {
    name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : 'Imported unit',
    weights,
    generation: Number.isFinite(generation) ? Math.max(0, Math.round(generation)) : 0,
    stats: {
      trainingGames: Number(training.trainingGames) || 0,
      decisiveGames: Number(training.decisiveGames) || 0,
      positionsLearned: Number(training.positionsLearned) || 0,
      trainingMs: Number(training.trainingMs) || 0,
      lastTrainedAt: typeof training.lastTrainedAt === 'number' ? training.lastTrainedAt : null,
    },
    history: history.filter((entry) => entry && typeof entry.generation === 'number'),
    elo: (record.elo as EloEstimate | null) ?? null,
  };
}

export function summarizeWeights(weights: Weights): { key: string; value: number }[] {
  return FEATURES.map((feature) => ({ key: feature.key, value: Number(weights[feature.key] ?? feature.seed) }));
}

export function weightsFromSliders(values: Record<string, number>): Weights {
  const base = seedWeights();
  for (const feature of FEATURES) {
    const value = Number(values[feature.key]);
    if (Number.isFinite(value)) base[feature.key] = value;
  }
  return sanitizeWeights(base);
}
