import { Weights, sanitizeWeights, seedWeights } from '../engine/model';
import { depthForGeneration, noiseForGeneration } from '../engine/training';
import { AIProfile, DEFAULT_STATS, TrainingStats } from './types';

export function makeId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`;
}

export function createProfile(name: string, weights?: Weights, stats?: Partial<TrainingStats>, generation = 0): AIProfile {
  const now = Date.now();
  return {
    id: makeId('ai'),
    name,
    createdAt: now,
    updatedAt: now,
    generation,
    weights: weights ? sanitizeWeights(weights) : seedWeights(),
    elo: null,
    stats: { ...DEFAULT_STATS, ...stats },
    history: [],
    depth: depthForGeneration(generation),
    noiseCp: noiseForGeneration(generation),
    currentSession: 0,
  };
}

export function refreshDerived(profile: AIProfile): AIProfile {
  return {
    ...profile,
    depth: depthForGeneration(profile.generation),
    noiseCp: noiseForGeneration(profile.generation),
    updatedAt: Date.now(),
  };
}

export function defaultProfileName(index: number): string {
  const names = ['Unit Alpha', 'Unit Beta', 'Unit Gamma', 'Unit Delta', 'Unit Epsilon', 'Unit Zeta'];
  return names[index % names.length];
}

export function playSettings(profile: AIProfile): { weights: Weights; depth: number; noiseCp: number; nodeLimit: number } {
  const depth = profile.depth;
  return {
    weights: profile.weights,
    depth,
    noiseCp: profile.noiseCp,
    nodeLimit: depth <= 1 ? 3000 : depth === 2 ? 18_000 : 50_000,
  };
}
